// Tipografías: un catálogo global de fuentes. Las 13 familias iniciales vienen del modelo (FONTS); los usuarios
// pueden agregar fuentes nuevas (con su archivo) sin que se registre quién las agregó. Cada usuario tiene además
// sus fuentes guardadas. Las fuentes no tienen versiones.
// TODO(producto): hoy los estilos solo aceptan las 13 familias del modelo (`font` es una lista cerrada en clean());
// falta definir en CLAUDE.md cómo un estilo usa una fuente agregada por un usuario.
import { Body, Controller, Delete, Get, HttpCode, NotFoundException, OnApplicationBootstrap, Param, Post, Put } from '@nestjs/common';
import { FONTS } from '@soulnet/model';
import { z } from 'zod';
import { Me, Public } from './auth.js';
import { readyFiles } from './files.controller.js';
import { PrismaService } from './prisma.service.js';
import { fileUrl } from './views.js';
import { Zod } from './zod.js';

const CreateFont = z.object({
  name: z.string().trim().min(1).max(40),
  // nombre de la familia para CSS (sin comillas ni signos raros)
  family: z.string().trim().regex(/^[\p{L}\p{N} _-]{1,60}$/u, 'Solo letras, números, espacios, "-" y "_"'),
  fileId: z.string().max(40),
});

const fontSelect = { id: true, name: true, family: true, fileId: true } as const;
const fontView = (f: { id: string; name: string; family: string; fileId: string | null }) => ({
  id: f.id,
  name: f.name,
  family: f.family,
  url: f.fileId ? fileUrl(f.fileId) : null, // las del catálogo inicial se cargan por su nombre
});

@Controller()
export class FontsController implements OnApplicationBootstrap {
  constructor(private readonly db: PrismaService) {}

  // El catálogo inicial (las 13 familias del modelo) siempre está en la base, con el id que usa el modelo.
  async onApplicationBootstrap() {
    for (const [id, name] of FONTS as unknown as [string, string][]) {
      await this.db.font.upsert({ where: { id }, create: { id, name, family: name }, update: { name, family: name } });
    }
  }

  @Public()
  @Get('fonts')
  async list() {
    return (await this.db.font.findMany({ orderBy: { name: 'asc' }, select: fontSelect })).map(fontView);
  }

  @Post('fonts')
  async create(@Me() me: string, @Body(new Zod(CreateFont)) b: z.infer<typeof CreateFont>) {
    await readyFiles(this.db, [b.fileId], ['font']);
    // quien la agrega la tiene guardada, pero no queda registrado que la agregó
    const f = await this.db.font.create({
      data: { name: b.name, family: b.family, fileId: b.fileId, savedBy: { connect: { id: me } } },
      select: fontSelect,
    });
    return fontView(f);
  }

  @Get('me/fonts')
  async mine(@Me() me: string) {
    const u = await this.db.user.findUniqueOrThrow({ where: { id: me }, select: { fonts: { orderBy: { name: 'asc' }, select: fontSelect } } });
    return u.fonts.map(fontView);
  }

  @Put('me/fonts/:id')
  @HttpCode(204)
  async save(@Me() me: string, @Param('id') id: string) {
    if (!(await this.db.font.findUnique({ where: { id }, select: { id: true } }))) throw new NotFoundException('No existe esa fuente');
    await this.db.user.update({ where: { id: me }, data: { fonts: { connect: { id } } } });
  }

  @Delete('me/fonts/:id')
  @HttpCode(204)
  async unsave(@Me() me: string, @Param('id') id: string) {
    if (!(await this.db.font.findUnique({ where: { id }, select: { id: true } }))) return;
    await this.db.user.update({ where: { id: me }, data: { fonts: { disconnect: { id } } } });
  }
}
