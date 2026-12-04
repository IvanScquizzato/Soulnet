// La búsqueda (docs/busqueda.md).
import { Module, OnModuleInit } from '@nestjs/common';
import { DbModule } from '../db.module.js';
import { FEED } from '../feed/config.js';
import { FeedModule } from '../feed/feed.module.js';
import { FeedJobs } from '../feed/jobs.js';
import { PrismaService } from '../prisma.service.js';
import { SearchMemory } from './memory.js';
import { recalcSamples } from './queries.js';
import { SearchController, SearchLimit } from './search.controller.js';
import { SearchService } from './search.service.js';

@Module({
  imports: [DbModule, FeedModule],
  controllers: [SearchController],
  providers: [SearchService, SearchMemory, SearchLimit],
})
export class SearchModule implements OnModuleInit {
  constructor(private readonly jobs: FeedJobs, private readonly memory: SearchMemory, private readonly db: PrismaService) {}

  // en el proceso programado, después de los puntos
  onModuleInit() {
    this.jobs.add('muestras', false, (now) => recalcSamples(this.db, now - FEED.pointsWindow));
    this.jobs.add('vectores', true, (now) => this.memory.refresh(now));
  }
}
