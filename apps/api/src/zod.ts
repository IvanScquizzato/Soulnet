// Validación de los cuerpos de los pedidos. Los datos del estilo, el texto y la galería no se validan acá:
// pasan por clean(), cleanRuns() y cleanGallery() de @soulnet/model (principio 2).
import { BadRequestException, PipeTransform } from '@nestjs/common';
import { z } from 'zod';

export class Zod<T extends z.ZodType> implements PipeTransform {
  constructor(private readonly schema: T) {}
  transform(value: unknown): z.infer<T> {
    const r = this.schema.safeParse(value);
    if (!r.success) {
      throw new BadRequestException({
        message: 'Datos inválidos',
        issues: r.error.issues.map((i) => ({ path: i.path.join('.'), message: i.message })),
      });
    }
    return r.data;
  }
}

export const cuid = z.string().min(1).max(40);

// Paginación: ?limit=20&cursor=<id del último que recibiste>
export const PageQuery = z.object({
  limit: z.coerce.number().int().min(1).max(50).default(20),
  cursor: z.string().max(40).optional(),
});
export type Page = z.infer<typeof PageQuery>;

export const page = <T extends { id: string }>(rows: T[], limit: number) => ({
  items: rows.slice(0, limit),
  next: rows.length > limit ? rows[limit - 1].id : null,
});
