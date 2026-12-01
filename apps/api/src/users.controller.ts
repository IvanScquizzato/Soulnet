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
import { Me, Public } from './auth.js';
import { readyFiles } from './files.controller.js';
import { PrismaService } from './prisma.service.js';
import { styleSummary } from './styles.controller.js';
import { postSelect, postView, userSelect, userView } from './views.js';
import { Page, PageQuery, Zod, page } from './zod.js';

// TODO(producto): CLAUDE.md no define el formato del nombre de usuario ni los largos máximos; estos son provisorios.
const username = z.string().regex(/^[a-zA-Z0-9_]{3,30}$/, 'De 3 a 30 letras, números o "_"').transform((s) => s.toLowerCase());
const displayName = z.string().trim().min(1).max(50);
const bio = z.string().max(300);

const CreateUser = z.object({ username, displayName, bio: bio.optional() });
const UpdateMe = z.object({ displayName: displayName.optional(), bio: bio.optional(), avatarId: z.string().max(40).nullable().optional() });

@Controller()
export class UsersController {
  constructor(private readonly db: PrismaService) {}

  // TODO(producto): registro provisorio, solo para desarrollo (no hay contraseña ni sesión; ver auth.ts).
  @Public()
  @Post('users')
  async create(@Body(new Zod(CreateUser)) b: z.infer<typeof CreateUser>) {
    if (await this.db.user.findUnique({ where: { username: b.username } })) throw new ConflictException('Ese nombre de usuario ya existe');
    const u = await this.db.user.create({
      data: { username: b.username, displayName: b.displayName, bio: b.bio ?? '', feed: { create: {} } },
      select: userSelect,
    });
    return userView(u);
  }

  @Get('me')
  async me(@Me() me: string) {
    return this.profile(me, me);
  }

  @Patch('me')
  async update(@Me() me: string, @Body(new Zod(UpdateMe)) b: z.infer<typeof UpdateMe>) {
    if (b.avatarId) await readyFiles(this.db, [b.avatarId], ['image']);
    await this.db.user.update({ where: { id: me }, data: b });
    return this.profile(me, me);
  }

  @Public()
  @Get('users/:username')
  async get(@Param('username') name: string, @Me() me?: string) {
    return this.profile((await this.byName(name)).id, me);
  }

  // Posts del usuario (sin respuestas), del más nuevo al más viejo. Los borrados se muestran como borrados.
  @Public()
  @Get('users/:username/posts')
  async posts(@Param('username') name: string, @Query(new Zod(PageQuery)) q: Page, @Me() me?: string) {
    const u = await this.byName(name);
    const rows = await this.db.post.findMany({
      where: { authorId: u.id, replyToId: null },
      orderBy: [{ publishedAt: 'desc' }, { id: 'desc' }],
      take: q.limit + 1,
      ...(q.cursor ? { cursor: { id: q.cursor }, skip: 1 } : {}),
      select: postSelect(me),
    });
    const r = page(rows, q.limit);
    return { items: r.items.map(postView), next: r.next };
  }

  // Respuestas del usuario (posts que responden a otro), de la más nueva a la más vieja, cada una con el post al que
  // responde (replyTo), para mostrarlo arriba de la respuesta.
  @Public()
  @Get('users/:username/replies')
  async replies(@Param('username') name: string, @Query(new Zod(PageQuery)) q: Page, @Me() me?: string) {
    const u = await this.byName(name);
    const rows = await this.db.post.findMany({
      where: { authorId: u.id, replyToId: { not: null } },
      orderBy: [{ publishedAt: 'desc' }, { id: 'desc' }],
      take: q.limit + 1,
      ...(q.cursor ? { cursor: { id: q.cursor }, skip: 1 } : {}),
      select: { ...postSelect(me), replyTo: { select: postSelect(me) } },
    });
    const r = page(rows, q.limit);
    return { items: r.items.map((p) => ({ ...postView(p), replyTo: p.replyTo && postView(p.replyTo) })), next: r.next };
  }

  // Posts a los que el usuario les dio me gusta, del me gusta más nuevo al más viejo.
  @Public()
  @Get('users/:username/likes')
  async liked(@Param('username') name: string, @Query(new Zod(PageQuery)) q: Page, @Me() me?: string) {
    const u = await this.byName(name);
    const rows = await this.db.like.findMany({
      where: { userId: u.id },
      orderBy: [{ createdAt: 'desc' }, { postId: 'desc' }],
      take: q.limit + 1,
      ...(q.cursor ? { cursor: { userId_postId: { userId: u.id, postId: q.cursor } }, skip: 1 } : {}),
      select: { post: { select: postSelect(me) } },
    });
    const items = rows.slice(0, q.limit).map((r) => r.post);
    return { items: items.map(postView), next: rows.length > q.limit ? items[items.length - 1].id : null };
  }

  // Estilos que el usuario tiene guardados (con las versiones que puede ver quien pregunta).
  @Public()
  @Get('users/:username/styles')
  async styles(@Param('username') name: string, @Me() me?: string) {
    const u = await this.byName(name);
    const rows = await this.db.savedStyle.findMany({ where: { userId: u.id }, orderBy: { savedAt: 'desc' }, select: { styleId: true } });
    const out = [];
    for (const r of rows) {
      try {
        out.push(await styleSummary(this.db, r.styleId, me));
      } catch {
        // un estilo sin ninguna versión visible para quien pregunta no se muestra
      }
    }
    return out;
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
    return rows.map((r) => ({ user: userView(r.follower), since: r.createdAt }));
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
    return rows.map((r) => ({ user: userView(r.followed), since: r.createdAt }));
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
        _count: { select: { followers: true, following: true, posts: { where: { replyToId: null, deletedAt: null } } } },
        followers: { where: { followerId: me ?? '' }, select: { followerId: true } },
      },
    });
    return {
      ...userView(u),
      followerCount: u._count.followers,
      followingCount: u._count.following,
      postCount: u._count.posts,
      followedByMe: u.followers.length > 0,
    };
  }
}
