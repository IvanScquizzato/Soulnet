// Archivos subidos (imágenes, videos y fuentes). El cliente sube directo al almacenamiento S3:
// 1. POST /files con el tipo y el tamaño → el servidor crea el Archivo (pendiente) y devuelve una URL firmada.
// 2. El cliente hace PUT del archivo a esa URL.
// 3. POST /files/:id/complete con sus medidas → el servidor comprueba que el objeto está y coincide, y lo deja listo.
// Para bajarlos, las respuestas traen URLs firmadas en el mapa `files` (signer.ts); POST /files/urls las renueva.
import { BadRequestException, Body, Controller, HttpCode, NotFoundException, Param, Post } from '@nestjs/common';
import { z } from 'zod';
import { GAL_VIDEO_MAX_BYTES, GAL_VIDEO_MAX_S } from '@soulnet/model';
import { Me, Public } from './auth.js';
import { PrismaService } from './prisma.service.js';
import { FileSigner } from './signer.js';
import { OBJECT_CACHE_CONTROL, StorageService, UPLOAD_TTL_S } from './storage.service.js';
import { fileView, visibleTo } from './views.js';
import { Zod } from './zod.js';

// Tipos aceptados y tamaño máximo de cada clase de archivo.
// Las imágenes llegan ya achicadas por el cliente (1600 px de lado como máximo); los GIF animados de menos de
// 8 MB se suben tal cual, así que 8 MB es el tope. Videos: hasta 100 MB y 60 s (CLAUDE.md, "Galería").
// TODO(producto): el tamaño máximo de una fuente no está definido en CLAUDE.md; 10 MB es provisorio.
export const FILE_RULES = {
  image: { mimes: ['image/jpeg', 'image/png', 'image/webp', 'image/gif'], max: 8e6 },
  video: { mimes: ['video/mp4', 'video/webm', 'video/quicktime'], max: GAL_VIDEO_MAX_BYTES },
  font: { mimes: ['font/woff2', 'font/woff', 'font/ttf', 'font/otf'], max: 10e6 },
} as const;

const CreateFile = z.object({
  kind: z.enum(['image', 'video', 'font']),
  mime: z.string().max(100),
  size: z.number().int().positive(),
});

// Renovar URLs: hasta 100 ids por pedido.
const Urls = z.object({ ids: z.array(z.string().max(40)).max(100) });

const dim = z.number().int().min(1).max(20000);
const Complete = z.object({
  width: dim.optional(),
  height: dim.optional(),
  duration: z.number().min(0).optional(),
});

@Controller('files')
export class FilesController {
  constructor(private readonly db: PrismaService, private readonly storage: StorageService, private readonly signer: FileSigner) {}

  @Post()
  async create(@Body(new Zod(CreateFile)) b: z.infer<typeof CreateFile>) {
    const rule = FILE_RULES[b.kind];
    if (!(rule.mimes as readonly string[]).includes(b.mime)) throw new BadRequestException(`Tipo de archivo no aceptado: ${b.mime}`);
    if (b.size > rule.max) throw new BadRequestException(`El archivo pesa más de ${rule.max / 1e6} MB`);
    const f = await this.db.$transaction(async (tx) => {
      const f = await tx.file.create({ data: { kind: b.kind, mime: b.mime, size: b.size, key: `pending/${Date.now()}-${Math.random()}` } });
      return tx.file.update({ where: { id: f.id }, data: { key: `${b.kind}s/${f.id}` } });
    });
    return {
      file: fileView(f),
      upload: {
        method: 'PUT',
        url: await this.storage.uploadUrl(f.key, f.mime, f.size),
        headers: { 'Content-Type': f.mime, 'Cache-Control': OBJECT_CACHE_CONTROL },
        expiresIn: UPLOAD_TTL_S,
      },
    };
  }

  @Post(':id/complete')
  async complete(@Param('id') id: string, @Body(new Zod(Complete)) b: z.infer<typeof Complete>) {
    const f = await this.db.file.findUnique({ where: { id } });
    if (!f) throw new NotFoundException('No existe ese archivo');
    if (f.status === 'ready') return fileView(f);
    const obj = await this.storage.head(f.key);
    if (!obj) throw new BadRequestException('El archivo todavía no se subió');
    if (obj.size !== f.size || obj.mime !== f.mime) throw new BadRequestException('Lo subido no coincide con lo anunciado');
    // TODO: las medidas las informa el cliente; más adelante, medirlas en el servidor.
    const data: { width?: number; height?: number; duration?: number } = {};
    if (f.kind !== 'font') {
      if (!b.width || !b.height) throw new BadRequestException('Faltan el ancho y el alto');
      data.width = b.width;
      data.height = b.height;
    }
    if (f.kind === 'video') {
      if (b.duration === undefined) throw new BadRequestException('Falta la duración del video');
      // medio segundo de tolerancia: los videos de 60 s suelen medir un poco más
      if (b.duration > GAL_VIDEO_MAX_S + 0.5) throw new BadRequestException(`El video dura más de ${GAL_VIDEO_MAX_S} s`);
      data.duration = Math.min(b.duration, GAL_VIDEO_MAX_S);
    }
    return fileView(await this.db.file.update({ where: { id }, data: { ...data, status: 'ready' } }));
  }

  // Renovar URLs firmadas: el mismo mapa `files`, solo con los archivos que quien pide puede ver. Los demás no aparecen,
  // sin error y sin distinguir si no existen o si no los puede ver. Se puede ver un archivo listo si es:
  // - el avatar de alguien o el archivo de una fuente (cualquiera);
  // - una foto o un video de la galería de un post no borrado (los de un post borrado, nadie, tampoco su autor);
  // - una imagen de decoración de una versión que quien pide puede ver (públicas, y privadas a su autor).
  // Alcanza con una vía (por ejemplo, un archivo que está en un post borrado y en otro que no).
  @Public()
  @Post('urls')
  @HttpCode(200)
  async urls(@Body(new Zod(Urls)) b: z.infer<typeof Urls>, @Me() me?: string) {
    const ids = [...new Set(b.ids)];
    if (!ids.length) return { files: {} };
    const rows = await this.db.file.findMany({
      where: {
        id: { in: ids },
        status: 'ready',
        OR: [
          { avatarOf: { some: {} } },
          { fonts: { some: {} } },
          { galleryItems: { some: { post: { deletedAt: null } } } },
          { styleImages: { some: { version: visibleTo(me) } } },
        ],
      },
      select: { id: true },
    });
    return { files: await this.signer.sign(rows.map((r) => r.id)) };
  }
}

// Comprueba que los ids sean archivos listos de la clase pedida. Devuelve los archivos por id.
export async function readyFiles(db: PrismaService, ids: string[], kinds: string[]) {
  const uniq = [...new Set(ids)];
  if (!uniq.length) return new Map<string, { id: string; kind: string; duration: number | null }>();
  const rows = await db.file.findMany({ where: { id: { in: uniq } }, select: { id: true, kind: true, status: true, duration: true } });
  const by = new Map(rows.map((r) => [r.id, r]));
  for (const id of uniq) {
    const f = by.get(id);
    if (!f || f.status !== 'ready') throw new BadRequestException(`El archivo ${id} no existe o no terminó de subirse`);
    if (!kinds.includes(f.kind)) throw new BadRequestException(`El archivo ${id} no es ${kinds.join(' ni ')}`);
  }
  return by;
}
