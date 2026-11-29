// La feed de cada usuario: la lista ordenada de posts que se le van a mostrar (sin respuestas).
// TODO(producto): el algoritmo que la arma está pendiente en CLAUDE.md. Hasta que se defina, la feed solo se lee;
// en desarrollo la llena el seed (prisma/seed.ts).
import { Controller, Get, Query } from '@nestjs/common';
import { Me } from './auth.js';
import { PrismaService } from './prisma.service.js';
import { postSelect, postView } from './views.js';
import { Page, PageQuery, Zod } from './zod.js';

@Controller('feed')
export class FeedController {
  constructor(private readonly db: PrismaService) {}

  // ?limit=20&cursor=<posición del último que recibiste>
  @Get()
  async get(@Me() me: string, @Query(new Zod(PageQuery)) q: Page) {
    const after = q.cursor !== undefined ? Number(q.cursor) : -1;
    const rows = await this.db.feedEntry.findMany({
      where: { feedId: me, position: { gt: Number.isFinite(after) ? after : -1 }, post: { replyToId: null } },
      orderBy: { position: 'asc' },
      take: q.limit + 1,
      select: { position: true, post: { select: postSelect(me) } },
    });
    const items = rows.slice(0, q.limit);
    return {
      items: items.map((r) => postView(r.post)),
      next: rows.length > q.limit ? String(items[items.length - 1].position) : null,
    };
  }
}
