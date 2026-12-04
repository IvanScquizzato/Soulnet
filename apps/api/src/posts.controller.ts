// Posts, respuestas y me gusta.
// - Al publicar se elige una versión de estilo entre las que el usuario puede ver; si es una versión privada suya,
//   pasa a ser pública.
// - Una respuesta es un post con "replyToId"; se ve debajo del post que responde, no en la feed.
// - Un post puede citar a otro ("quoteId"): solo a uno publicado antes y que no esté borrado. Si el citado se borra
//   después, la cita se conserva (y muestra que fue borrado).
// - Borrar un post solo lo marca como borrado: se conservan todos sus datos y sus respuestas.
import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  ForbiddenException,
  Get,
  GoneException,
  HttpCode,
  NotFoundException,
  Param,
  Post,
  Put,
  Query,
} from '@nestjs/common';
import { z } from 'zod';
import { cleanGallery } from '@soulnet/model';
import { Me, Public } from './auth.js';
import { cleanText } from './text.js';
import { readyFiles } from './files.controller.js';
import { Prisma } from './generated/prisma/client.js';
import { PrismaService } from './prisma.service.js';
import { searchOf } from './search/text.js';
import { visibleTo } from './styles.controller.js';
import { Known, listResponse, postResponse } from './versions.js';
import { postSelect, postView, userSelect, userView } from './views.js';
import { Page, PageQuery, Zod, page } from './zod.js';

const CreatePost = z.object({
  styleVersionId: z.string().max(40),
  text: z.unknown(),
  gallery: z.unknown().optional(),
  // fotos y videos de la galería: id del modelo ("m1"…) → id del Archivo subido
  media: z.record(z.string(), z.string().max(40)).optional(),
  replyToId: z.string().max(40).optional(),
  // el post que cita (publicado antes, no borrado y que no sea él mismo)
  quoteId: z.string().max(40).optional(),
});

type GalleryItem = { id: string; type: 'image' | 'video'; ar: number; dur?: number };

@Controller('posts')
export class PostsController {
  constructor(private readonly db: PrismaService) {}

  @Post()
  async create(@Me() me: string, @Body(new Zod(CreatePost)) b: z.infer<typeof CreatePost>, @Known() known: Set<number>) {
    // texto y galería pasan por el modelo compartido (principio 2)
    const text = await cleanText(this.db, b.text);
    if (!text || !text.length) throw new BadRequestException('El post necesita texto');
    const gallery = cleanGallery(b.gallery, text) as { at: number; items: GalleryItem[] } | null;

    const version = await this.db.styleVersion.findFirst({
      where: { id: b.styleVersionId, ...visibleTo(me) },
      select: { id: true, type: true, authorId: true, isPublic: true, styleId: true },
    });
    if (!version) throw new BadRequestException('No existe esa versión de estilo o no la podés usar');
    if (version.type !== 'post') throw new BadRequestException('Un post usa una versión de post, no una de perfil');

    if (b.replyToId && !(await this.db.post.findUnique({ where: { id: b.replyToId }, select: { id: true } })))
      throw new BadRequestException('El post al que respondés no existe');

    // la fecha del post nuevo se fija acá, para comparar con la del citado
    const now = new Date();
    if (b.quoteId) {
      const q = await this.db.post.findUnique({ where: { id: b.quoteId }, select: { deletedAt: true, publishedAt: true } });
      if (!q) throw new BadRequestException('El post que citás no existe');
      if (q.deletedAt) throw new BadRequestException('No se puede citar un post borrado');
      if (q.publishedAt >= now) throw new BadRequestException('Solo se puede citar un post publicado antes');
    }

    const links: { mediaId: string; fileId: string; position: number }[] = [];
    if (gallery) {
      const media = b.media ?? {};
      const ids = gallery.items.map((it) => media[it.id]);
      if (ids.some((x) => !x)) throw new BadRequestException('Falta el archivo de algún elemento de la galería');
      const files = await readyFiles(this.db, ids, ['image', 'video']);
      gallery.items.forEach((it, i) => {
        const f = files.get(ids[i])!;
        if (f.kind !== it.type) throw new BadRequestException(`El elemento ${it.id} de la galería no es ${it.type === 'image' ? 'una imagen' : 'un video'}`);
        if (f.kind === 'video' && f.duration != null) it.dur = f.duration; // la duración es la del archivo
        links.push({ mediaId: it.id, fileId: ids[i], position: i });
      });
    }

    const post = await this.db.$transaction(async (tx) => {
      // publicar con una versión privada propia la hace pública
      if (!version.isPublic && version.authorId === me)
        await tx.styleVersion.update({ where: { id: version.id }, data: { isPublic: true, publishedAt: new Date() } });
      // si el estilo se había guardado desde un post, el post nuevo recuerda cuál (le suma puntos: docs/feed.md)
      const saved = await tx.savedStyle.findUnique({ where: { userId_styleId: { userId: me, styleId: version.styleId } }, select: { fromPostId: true } });
      return tx.post.create({
        data: {
          authorId: me,
          styleFromId: saved?.fromPostId,
          replyToId: b.replyToId,
          quoteId: b.quoteId,
          publishedAt: now,
          styleVersionId: version.id,
          text: text as Prisma.InputJsonValue,
          gallery: gallery ? (gallery as Prisma.InputJsonValue) : Prisma.JsonNull,
          galleryFiles: { create: links },
          ...searchOf(text, gallery),
        },
        select: postSelect(me),
      });
    });
    return postResponse(this.db, known, postView(post));
  }

  @Public()
  @Get(':id')
  async get(@Param('id') id: string, @Known() known: Set<number>, @Me() me?: string) {
    const p = await this.db.post.findUnique({ where: { id }, select: postSelect(me) });
    if (!p) throw new NotFoundException('No existe ese post');
    return postResponse(this.db, known, postView(p));
  }

  // Borrar: solo el autor. El post queda marcado como borrado (se conservan sus datos y sus respuestas).
  @Delete(':id')
  @HttpCode(204)
  async remove(@Me() me: string, @Param('id') id: string) {
    const p = await this.find(id);
    if (p.authorId !== me) throw new ForbiddenException('Solo el autor puede borrar su post');
    if (!p.deletedAt) await this.db.post.update({ where: { id }, data: { deletedAt: new Date() } });
  }

  // Respuestas de un post, de la más vieja a la más nueva.
  @Public()
  @Get(':id/replies')
  async replies(@Param('id') id: string, @Query(new Zod(PageQuery)) q: Page, @Known() known: Set<number>, @Me() me?: string) {
    await this.find(id);
    const rows = await this.db.post.findMany({
      where: { replyToId: id },
      orderBy: [{ publishedAt: 'asc' }, { id: 'asc' }],
      take: q.limit + 1,
      ...(q.cursor ? { cursor: { id: q.cursor }, skip: 1 } : {}),
      select: postSelect(me),
    });
    const r = page(rows, q.limit);
    return listResponse(this.db, known, { items: r.items.map(postView), next: r.next });
  }

  @Put(':id/like')
  @HttpCode(204)
  async like(@Me() me: string, @Param('id') id: string) {
    const p = await this.find(id);
    if (p.deletedAt) throw new GoneException('El post fue borrado');
    await this.db.like.upsert({
      where: { userId_postId: { userId: me, postId: id } },
      create: { userId: me, postId: id },
      update: {},
    });
  }

  @Delete(':id/like')
  @HttpCode(204)
  async unlike(@Me() me: string, @Param('id') id: string) {
    await this.find(id);
    await this.db.like.deleteMany({ where: { userId: me, postId: id } });
  }

  // Quiénes le dieron me gusta y cuándo.
  @Public()
  @Get(':id/likes')
  async likes(@Param('id') id: string) {
    const p = await this.find(id);
    if (p.deletedAt) throw new GoneException('El post fue borrado');
    const rows = await this.db.like.findMany({
      where: { postId: id },
      orderBy: { createdAt: 'desc' },
      select: { createdAt: true, user: { select: userSelect } },
    });
    return { items: rows.map((r) => ({ user: userView(r.user), at: r.createdAt })) };
  }

  private async find(id: string) {
    const p = await this.db.post.findUnique({ where: { id }, select: { id: true, authorId: true, deletedAt: true } });
    if (!p) throw new NotFoundException('No existe ese post');
    return p;
  }
}
