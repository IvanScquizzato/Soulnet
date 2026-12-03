// Usuarios y seguimientos.
import {
  BadRequestException,
  Body,
  ConflictException,
  Controller,
  Delete,
  Get,
  HttpCode,
  NotFoundException,
  Param,
  Patch,
  Post,
  Put,
  Query,
} from '@nestjs/common';
import { z } from 'zod';
import { MAX_BIO } from '@soulnet/model';
import { AccountInfo, AccountOnly, Me, MyAccount, Public } from './auth.js';
import { readyFiles } from './files.controller.js';
import { Prisma } from './generated/prisma/client.js';
import { PrismaService } from './prisma.service.js';
import { styleSummary } from './styles.controller.js';
import { UsernameReason, suggestUsername, usernameProblem } from './usernames.js';
import { cleanText } from './text.js';
import { Known, keyText, listResponse, profileResponse } from './versions.js';
import { postSelect, postView, userSelect, userView, visibleTo } from './views.js';
import { Page, PageQuery, Zod, page } from './zod.js';

const username = z.string().max(200).transform((s) => s.toLowerCase());

// si el nombre visible queda vacío, se usa el @usuario
const CreateUser = z.object({ username, displayName: z.string().trim().max(50).default('') });
const Available = z.object({ username });
const WHY: Record<UsernameReason, string> = {
  taken: 'Ya está en uso',
  reserved: 'Ese nombre está reservado',
  format: 'Solo letras sin acentos, números y _',
  length: 'Entre 3 y 30 caracteres',
};
// El contenido del perfil (nombre visible, bio y avatar) y la versión de perfil puesta (null: el aspecto de la aplicación).
const UpdateMe = z.object({
  displayName: z.string().trim().max(50).optional(), // vacío: se usa el @usuario
  bio: z.unknown().optional(),
  avatarId: z.string().max(40).nullable().optional(),
  profileVersionId: z.string().max(40).nullable().optional(),
});

@Controller()
export class UsersController {
  constructor(private readonly db: PrismaService) {}

  // Crea el perfil de la cuenta que entró ("Elegí tu nombre"). Una cuenta tiene uno solo.
  @AccountOnly()
  @Post('users')
  async create(@MyAccount() account: AccountInfo, @Body(new Zod(CreateUser)) b: z.infer<typeof CreateUser>, @Me() me?: string) {
    const hasProfile = () => new ConflictException({ code: 'has_profile', message: 'Esta cuenta ya tiene su @usuario' });
    const taken = () => new ConflictException({ code: 'taken', message: WHY.taken });
    if (me) throw hasProfile();
    const why = usernameProblem(b.username);
    if (why) throw new BadRequestException({ code: why, message: WHY[why] });
    if (await this.isTaken(b.username)) throw taken();
    try {
      const u = await this.db.user.create({
        data: { accountId: account.id, username: b.username, displayName: b.displayName || b.username, feed: { create: {} } },
        select: userSelect,
      });
      return userView(u);
    } catch (e) {
      // dos pedidos a la vez: lo decide la base
      if (!(e instanceof Prisma.PrismaClientKnownRequestError) || e.code !== 'P2002') throw e;
      throw (await this.isTaken(b.username)) ? taken() : hasProfile();
    }
  }

  // Si un @usuario está libre y, si no, por qué (para avisar mientras se escribe).
  @AccountOnly()
  @Get('users/available')
  async available(@Query(new Zod(Available)) q: z.infer<typeof Available>): Promise<{ available: boolean; reason: UsernameReason | null }> {
    const reason = usernameProblem(q.username) ?? ((await this.isTaken(q.username)) ? 'taken' : null);
    return { available: !reason, reason };
  }

  // Quién soy. Responde siempre 200: sin sesión, `user` es null; con una cuenta que todavía no eligió su @usuario,
  // `needsProfile` es true y `suggested` trae con qué prellenar "Elegí tu nombre". Es la única respuesta con el email.
  @Public()
  @Get('me')
  async me(@MyAccount() account?: AccountInfo, @Me() me?: string) {
    if (!account) return { user: null, needsProfile: false, suggested: null };
    if (!me) {
      const suggested = { username: await suggestUsername(this.db, account.name, account.email), displayName: account.name.trim().slice(0, 50) };
      return { user: null, needsProfile: true, suggested };
    }
    return { user: { ...(await this.profile(me, me)), email: account.email }, needsProfile: false, suggested: null };
  }

  @Patch('me')
  async update(@Me() me: string, @Body(new Zod(UpdateMe)) b: z.infer<typeof UpdateMe>, @Known() known: Set<number>) {
    const data: Prisma.UserUncheckedUpdateInput = {};
    if (b.avatarId) await readyFiles(this.db, [b.avatarId], ['image']);
    if (b.avatarId !== undefined) data.avatarId = b.avatarId;
    if (b.displayName !== undefined)
      data.displayName = b.displayName || (await this.db.user.findUniqueOrThrow({ where: { id: me }, select: { username: true } })).username;
    if (b.bio !== undefined) {
      const bio = await cleanText(this.db, b.bio, MAX_BIO);
      if (!bio) throw new BadRequestException('La bio es una lista de fragmentos { t, s }');
      // solo espacios es vacía
      data.bio = (bio.some((r) => r.t.trim()) ? bio : []) as Prisma.InputJsonValue;
    }
    let publish: string | null = null;
    if (b.profileVersionId) {
      const v = await this.db.styleVersion.findFirst({ where: { id: b.profileVersionId, ...visibleTo(me) }, select: { id: true, type: true, isPublic: true } });
      if (!v) throw new BadRequestException('No existe esa versión de estilo o no la podés usar');
      if (v.type !== 'profile') throw new BadRequestException('Un perfil usa una versión de perfil, no una de post');
      if (!v.isPublic) publish = v.id;
    }
    if (b.profileVersionId !== undefined) data.profileVersionId = b.profileVersionId;
    await this.db.$transaction(async (tx) => {
      // ponerse una versión privada propia la hace pública
      if (publish) await tx.styleVersion.update({ where: { id: publish }, data: { isPublic: true, publishedAt: new Date() } });
      await tx.user.update({ where: { id: me }, data });
    });
    return profileResponse(this.db, known, await this.profile(me, me));
  }

  @Public()
  @Get('users/:username')
  async get(@Param('username') name: string, @Known() known: Set<number>, @Me() me?: string) {
    return profileResponse(this.db, known, await this.profile((await this.byName(name)).id, me));
  }

  // Posts del usuario (sin respuestas), del más nuevo al más viejo. Los borrados se muestran como borrados.
  @Public()
  @Get('users/:username/posts')
  async posts(@Param('username') name: string, @Query(new Zod(PageQuery)) q: Page, @Known() known: Set<number>, @Me() me?: string) {
    const u = await this.byName(name);
    const rows = await this.db.post.findMany({
      where: { authorId: u.id, replyToId: null },
      orderBy: [{ publishedAt: 'desc' }, { id: 'desc' }],
      take: q.limit + 1,
      ...(q.cursor ? { cursor: { id: q.cursor }, skip: 1 } : {}),
      select: postSelect(me),
    });
    const r = page(rows, q.limit);
    return listResponse(this.db, known, { items: r.items.map(postView), next: r.next });
  }

  // Respuestas del usuario (posts que responden a otro), de la más nueva a la más vieja, cada una con el post al que
  // responde (replyTo), para mostrarlo arriba de la respuesta.
  @Public()
  @Get('users/:username/replies')
  async replies(@Param('username') name: string, @Query(new Zod(PageQuery)) q: Page, @Known() known: Set<number>, @Me() me?: string) {
    const u = await this.byName(name);
    const rows = await this.db.post.findMany({
      where: { authorId: u.id, replyToId: { not: null } },
      orderBy: [{ publishedAt: 'desc' }, { id: 'desc' }],
      take: q.limit + 1,
      ...(q.cursor ? { cursor: { id: q.cursor }, skip: 1 } : {}),
      select: { ...postSelect(me), replyTo: { select: postSelect(me) } },
    });
    const r = page(rows, q.limit);
    return listResponse(this.db, known, { items: r.items.map((p) => ({ ...postView(p), replyTo: p.replyTo && postView(p.replyTo) })), next: r.next });
  }

  // Posts a los que el usuario les dio me gusta, del me gusta más nuevo al más viejo.
  @Public()
  @Get('users/:username/likes')
  async liked(@Param('username') name: string, @Query(new Zod(PageQuery)) q: Page, @Known() known: Set<number>, @Me() me?: string) {
    const u = await this.byName(name);
    const rows = await this.db.like.findMany({
      where: { userId: u.id },
      orderBy: [{ createdAt: 'desc' }, { postId: 'desc' }],
      take: q.limit + 1,
      ...(q.cursor ? { cursor: { userId_postId: { userId: u.id, postId: q.cursor } }, skip: 1 } : {}),
      select: { post: { select: postSelect(me) } },
    });
    const items = rows.slice(0, q.limit).map((r) => r.post);
    return listResponse(this.db, known, { items: items.map(postView), next: rows.length > q.limit ? items[items.length - 1].id : null });
  }

  // Estilos que el usuario tiene guardados (con las versiones que puede ver quien pregunta).
  @Public()
  @Get('users/:username/styles')
  async styles(@Param('username') name: string, @Me() me?: string) {
    const u = await this.byName(name);
    const rows = await this.db.savedStyle.findMany({ where: { userId: u.id }, orderBy: { savedAt: 'desc' }, select: { styleId: true } });
    const items = [];
    for (const r of rows) {
      try {
        items.push(await styleSummary(this.db, r.styleId, me));
      } catch {
        // un estilo sin ninguna versión visible para quien pregunta no se muestra
      }
    }
    return { items };
  }

  @Put('users/:username/follow')
  @HttpCode(204)
  async follow(@Me() me: string, @Param('username') name: string) {
    const u = await this.byName(name);
    if (u.id === me) throw new BadRequestException('No podés seguirte a vos mismo');
    await this.db.follow.upsert({
      where: { followerId_followedId: { followerId: me, followedId: u.id } },
      create: { followerId: me, followedId: u.id },
      update: {},
    });
  }

  @Delete('users/:username/follow')
  @HttpCode(204)
  async unfollow(@Me() me: string, @Param('username') name: string) {
    const u = await this.byName(name);
    await this.db.follow.deleteMany({ where: { followerId: me, followedId: u.id } });
  }

  @Public()
  @Get('users/:username/followers')
  async followers(@Param('username') name: string) {
    const u = await this.byName(name);
    const rows = await this.db.follow.findMany({
      where: { followedId: u.id },
      orderBy: { createdAt: 'desc' },
      select: { createdAt: true, follower: { select: userSelect } },
    });
    return { items: rows.map((r) => ({ user: userView(r.follower), since: r.createdAt })) };
  }

  @Public()
  @Get('users/:username/following')
  async following(@Param('username') name: string) {
    const u = await this.byName(name);
    const rows = await this.db.follow.findMany({
      where: { followerId: u.id },
      orderBy: { createdAt: 'desc' },
      select: { createdAt: true, followed: { select: userSelect } },
    });
    return { items: rows.map((r) => ({ user: userView(r.followed), since: r.createdAt })) };
  }

  private async isTaken(name: string) {
    return !!(await this.db.user.findUnique({ where: { username: name }, select: { id: true } }));
  }

  private async byName(name: string) {
    const u = await this.db.user.findUnique({ where: { username: name.toLowerCase() }, select: { id: true } });
    if (!u) throw new NotFoundException('No existe ese usuario');
    return u;
  }

  private async profile(id: string, me?: string) {
    const u = await this.db.user.findUniqueOrThrow({
      where: { id },
      select: {
        ...userSelect,
        profileVersion: { select: { key: true } },
        _count: { select: { followers: true, following: true, posts: { where: { replyToId: null, deletedAt: null } } } },
        followers: { where: { followerId: me ?? '' }, select: { followerId: true } },
      },
    });
    return {
      ...userView(u),
      // la clave de la versión de perfil puesta, o null: el aspecto de la aplicación
      profileVersion: u.profileVersion && keyText(u.profileVersion.key),
      followerCount: u._count.followers,
      followingCount: u._count.following,
      postCount: u._count.posts,
      followedByMe: u.followers.length > 0,
    };
  }
}
