// Las feeds (docs/feed.md): "Para vos", con y sin cuenta, y "Siguiendo". Ninguna tiene respuestas ni posts borrados.
import { Controller, Get, Query } from '@nestjs/common';
import { z } from 'zod';
import { Me, Public } from '../auth.js';
import { PrismaService } from '../prisma.service.js';
import { Known, listResponse } from '../versions.js';
import { postSelect, postView } from '../views.js';
import { Page, PageQuery, Zod, page } from '../zod.js';
import { FeedLimit } from './limit.js';
import { FeedService } from './feed.service.js';

// el cursor de la feed sin cuenta lleva además las huellas de la página anterior
const FeedQuery = PageQuery.extend({ cursor: z.string().max(240).optional() });

@Controller('feed')
export class FeedController {
  constructor(private readonly db: PrismaService, private readonly feed: FeedService, private readonly limit: FeedLimit) {}

  // "Para vos": con sesión, personalizada; sin sesión, la misma para todos, por popularidad.
  @Public()
  @Get()
  async get(@Query(new Zod(FeedQuery)) q: Page, @Known() known: Set<number>, @Me() me?: string) {
    if (me) this.limit.check(me);
    const r = me ? await this.feed.forYou(me, q.cursor, q.limit) : await this.feed.global(q.cursor, q.limit);
    return listResponse(this.db, known, { items: r.posts.map(postView), next: r.next });
  }

  // "Siguiendo": los posts de quienes sigo, del más nuevo al más viejo, sin algoritmo. El cursor es el id del último post
  // recibido (que se pudo haber borrado mientras tanto: se sigue desde su fecha).
  @Get('following')
  async following(@Me() me: string, @Query(new Zod(PageQuery)) q: Page, @Known() known: Set<number>) {
    const last = q.cursor ? await this.db.post.findUnique({ where: { id: q.cursor }, select: { id: true, publishedAt: true } }) : null;
    const rows = await this.db.post.findMany({
      where: {
        replyToId: null,
        deletedAt: null,
        author: { followers: { some: { followerId: me } } },
        ...(last ? { OR: [{ publishedAt: { lt: last.publishedAt } }, { publishedAt: last.publishedAt, id: { lt: last.id } }] } : {}),
      },
      orderBy: [{ publishedAt: 'desc' }, { id: 'desc' }],
      take: q.limit + 1,
      select: postSelect(me),
    });
    const r = page(rows, q.limit);
    return listResponse(this.db, known, { items: r.items.map(postView), next: r.next });
  }
}
