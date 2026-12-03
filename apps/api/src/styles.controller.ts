// Estilos con versiones (CLAUDE.md, "Modelo de dominio").
// - Un estilo es un conjunto de versiones numeradas desde 1. Una versión no se modifica nunca.
// - Modificar un estilo es crear una versión nueva del mismo estilo; puede hacerlo cualquiera que lo tenga guardado.
// - Una versión nueva es privada (solo su autor la ve) hasta que su autor la hace pública: publicando un post con
//   ella, poniéndola en su perfil o desde POST /styles/:id/versions/:n/publish. Una versión pública no vuelve a ser privada.
// - Una versión es de post o de perfil (lo dicen sus datos: `type`); comparten la numeración y una se puede basar en otra
//   del otro tipo (docs/editor-de-perfil.md).
// - Nadie elimina un estilo: solo deja de tenerlo guardado.
import {
  Body,
  Controller,
  Delete,
  ForbiddenException,
  Get,
  HttpCode,
  NotFoundException,
  Param,
  ParseIntPipe,
  Post,
  Put,
  Query,
} from '@nestjs/common';
import { z } from 'zod';
import { ASSET_ID, clean } from '@soulnet/model';
import { Me, Public } from './auth.js';
import { readyFiles } from './files.controller.js';
import { Prisma } from './generated/prisma/client.js';
import { PrismaService } from './prisma.service.js';
import { vectorOf } from './style-vectors.js';
import { Known, listResponse } from './versions.js';
import { postSelect, postView, userSelect, userView, versionFullSelect, versionFullView, versionSelect, versionView, visibleTo } from './views.js';
import { Page, PageQuery, Zod, page } from './zod.js';

// TODO(producto): CLAUDE.md no define el largo máximo de los nombres; 40 es provisorio.
const name = z.string().trim().min(1).max(40);
// Imágenes de decoración: id del modelo ("a1"…) → id del Archivo subido.
const images = z.record(z.string(), z.string().max(40)).optional();

const CreateStyle = z.object({ name, data: z.unknown(), images, versionName: name.optional() });
// el post desde cuyo pie se guarda (opcional)
const SaveStyle = z.object({ fromPostId: z.string().max(40).optional() }).default({});
const CreateVersion = z.object({ basedOn: z.number().int().min(1), data: z.unknown(), images, name: name.optional() });

// Versiones que puede ver un usuario (vive en views.ts para que versions.ts la use sin un import circular).
export { visibleTo };

@Controller()
export class StylesController {
  constructor(private readonly db: PrismaService) {}

  // Crea un estilo con su versión 1 (privada). Quien lo crea es su autor original y lo tiene guardado.
  @Post('styles')
  async create(@Me() me: string, @Body(new Zod(CreateStyle)) b: z.infer<typeof CreateStyle>) {
    const v = await this.versionData(b.data, b.images);
    const style = await this.db.style.create({
      data: {
        name: b.name,
        originalAuthorId: me,
        savedBy: { create: { userId: me } },
        versions: {
          create: { number: 1, name: b.versionName, authorId: me, ...v.row, images: { create: v.images } },
        },
      },
    });
    return this.style(style.id, me);
  }

  @Public()
  @Get('styles/:id')
  async get(@Param('id') id: string, @Me() me?: string) {
    return this.style(id, me);
  }

  // Los estilos que tengo guardados.
  @Get('me/styles')
  async mine(@Me() me: string) {
    const rows = await this.db.savedStyle.findMany({
      where: { userId: me },
      orderBy: { savedAt: 'desc' },
      select: { savedAt: true, styleId: true },
    });
    return { items: await Promise.all(rows.map(async (r) => ({ savedAt: r.savedAt, style: await this.style(r.styleId, me) }))) };
  }

  // Guardar un estilo (por ejemplo, copiar el del post de otro usuario): no se crea uno nuevo. Si se guarda desde el pie de
  // un post, queda registrado cuál (le suma puntos: docs/feed.md). Si ya lo tenía, no cambia nada.
  @Put('me/styles/:id')
  @HttpCode(204)
  async save(@Me() me: string, @Param('id') id: string, @Body(new Zod(SaveStyle)) b: z.infer<typeof SaveStyle>) {
    await this.style(id, me); // tiene que existir y tener alguna versión que pueda ver
    // tiene que ser un post de otro, no borrado y que use este estilo; si no, queda vacío
    const from = b.fromPostId
      ? await this.db.post.findFirst({ where: { id: b.fromPostId, deletedAt: null, authorId: { not: me }, styleVersion: { styleId: id } }, select: { id: true } })
      : null;
    await this.db.savedStyle.upsert({
      where: { userId_styleId: { userId: me, styleId: id } },
      create: { userId: me, styleId: id, fromPostId: from?.id },
      update: {},
    });
  }

  // Dejar de tener un estilo. El estilo y sus versiones siguen existiendo.
  @Delete('me/styles/:id')
  @HttpCode(204)
  async unsave(@Me() me: string, @Param('id') id: string) {
    await this.db.savedStyle.deleteMany({ where: { userId: me, styleId: id } });
  }

  @Public()
  @Get('styles/:id/versions/:n')
  async version(@Param('id') id: string, @Param('n', ParseIntPipe) n: number, @Me() me?: string) {
    return versionFullView(await this.findVersion(id, n, me, versionFullSelect));
  }

  // Modificar un estilo: crea una versión nueva, privada, con el número siguiente.
  @Post('styles/:id/versions')
  async createVersion(@Me() me: string, @Param('id') id: string, @Body(new Zod(CreateVersion)) b: z.infer<typeof CreateVersion>) {
    const saved = await this.db.savedStyle.findUnique({ where: { userId_styleId: { userId: me, styleId: id } } });
    if (!saved) throw new ForbiddenException('Para modificar un estilo tenés que tenerlo guardado');
    const base = await this.findVersion(id, b.basedOn, me, { id: true });
    const v = await this.versionData(b.data, b.images);
    // el número siguiente; si dos versiones se crean a la vez, la restricción única hace reintentar
    for (let i = 0; ; i++) {
      try {
        const last = await this.db.styleVersion.aggregate({ where: { styleId: id }, _max: { number: true } });
        const created = await this.db.styleVersion.create({
          data: {
            styleId: id,
            number: (last._max.number ?? 0) + 1,
            name: b.name,
            authorId: me,
            basedOnId: base.id,
            ...v.row,
            images: { create: v.images },
          },
          select: versionFullSelect,
        });
        return versionFullView(created);
      } catch (e) {
        if (i < 4 && e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') continue;
        throw e;
      }
    }
  }

  // Hacer pública una versión propia. Una vez pública no vuelve a ser privada.
  @Post('styles/:id/versions/:n/publish')
  async publish(@Me() me: string, @Param('id') id: string, @Param('n', ParseIntPipe) n: number) {
    const v = await this.findVersion(id, n, me, { id: true, authorId: true, isPublic: true });
    if (v.authorId !== me) throw new ForbiddenException('Solo el autor de una versión puede hacerla pública');
    if (!v.isPublic) await this.db.styleVersion.update({ where: { id: v.id }, data: { isPublic: true, publishedAt: new Date() } });
    return versionView(await this.db.styleVersion.findUniqueOrThrow({ where: { id: v.id }, select: versionSelect }));
  }

  // Qué posts usan una versión (métrica). Del más nuevo al más viejo.
  @Public()
  @Get('styles/:id/versions/:n/posts')
  async posts(@Param('id') id: string, @Param('n', ParseIntPipe) n: number, @Query(new Zod(PageQuery)) q: Page, @Known() known: Set<number>, @Me() me?: string) {
    const v = await this.findVersion(id, n, me, { id: true });
    const rows = await this.db.post.findMany({
      where: { styleVersionId: v.id },
      orderBy: [{ publishedAt: 'desc' }, { id: 'desc' }],
      take: q.limit + 1,
      ...(q.cursor ? { cursor: { id: q.cursor }, skip: 1 } : {}),
      select: postSelect(me),
    });
    const r = page(rows, q.limit);
    return listResponse(this.db, known, { items: r.items.map(postView), next: r.next });
  }

  // ---------- auxiliares ----------

  // Valida los datos del estilo con clean() (principio 2) y las imágenes que usan sus elementos.
  private async versionData(raw: unknown, imgs: Record<string, string> | undefined) {
    const data = clean(raw);
    const used = new Set(data.layers.filter((l: { kind: string }) => l.kind === 'image').map((l: { src: string }) => l.src));
    // solo se guardan las imágenes que algún elemento usa (si falta una, el cliente dibuja un recuadro gris)
    const pairs = Object.entries(imgs ?? {}).filter(([k]) => ASSET_ID.test(k) && used.has(k));
    await readyFiles(this.db, pairs.map(([, f]) => f), ['image']);
    const type: 'post' | 'profile' = data.type === 'profile' ? 'profile' : 'post';
    // la feed no usa las versiones de perfil: no tienen vector estético
    const vector = type === 'post' ? vectorOf(data) : {};
    return { row: { type, data: data as Prisma.InputJsonValue, ...vector }, images: pairs.map(([assetId, fileId]) => ({ assetId, fileId })) };
  }

  private async findVersion<S extends Prisma.StyleVersionSelect>(styleId: string, n: number, me: string | undefined, select: S) {
    const v = await this.db.styleVersion.findFirst({ where: { styleId, number: n, ...visibleTo(me) }, select });
    if (!v) throw new NotFoundException('No existe esa versión o no la podés ver');
    return v as Prisma.StyleVersionGetPayload<{ select: S }>;
  }

  private style(id: string, me?: string) {
    return styleSummary(this.db, id, me);
  }
}

// Un estilo con sus versiones visibles para `me`, y los datos de la última de post (o, si solo tiene de perfil, de la
// última), para dibujar su muestra.
export async function styleSummary(db: PrismaService, id: string, me?: string) {
  const s = await db.style.findUnique({
    where: { id },
    select: {
      id: true,
      name: true,
      createdAt: true,
      originalAuthor: { select: userSelect },
      versions: { where: visibleTo(me), orderBy: { number: 'asc' }, select: versionSelect },
      _count: { select: { savedBy: true } },
      savedBy: { where: { userId: me ?? '' }, select: { userId: true } },
    },
  });
  if (!s || !s.versions.length) throw new NotFoundException('No existe ese estilo o no lo podés ver');
  const last = s.versions.filter((v) => v.type === 'post').pop() ?? s.versions[s.versions.length - 1];
  const latest = await db.styleVersion.findUniqueOrThrow({ where: { id: last.id }, select: versionFullSelect });
  return {
    id: s.id,
    name: s.name,
    createdAt: s.createdAt,
    originalAuthor: userView(s.originalAuthor),
    savedCount: s._count.savedBy, // cuántos usuarios lo tienen guardado
    savedByMe: s.savedBy.length > 0,
    versions: s.versions.map(versionView),
    latest: versionFullView(latest),
  };
}
