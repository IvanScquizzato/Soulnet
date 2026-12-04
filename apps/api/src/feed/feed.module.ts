// Las feeds y su algoritmo (docs/feed.md).
import { Module } from '@nestjs/common';
import { ScheduleModule } from '@nestjs/schedule';
import { config } from '../config.js';
import { DbModule } from '../db.module.js';
import { Candidates } from './candidates.js';
import { FeedController } from './feed.controller.js';
import { FeedService } from './feed.service.js';
import { FeedJobs } from './jobs.js';
import { FeedLimit } from './limit.js';
import { FeedMemory } from './memory.js';
import { Ranker } from './ranker.js';

@Module({
  imports: [DbModule, ScheduleModule.forRoot({ cronJobs: config.jobs })],
  controllers: [FeedController],
  providers: [FeedService, Candidates, FeedMemory, Ranker, FeedJobs, FeedLimit],
  exports: [Ranker, FeedJobs], // los usa la búsqueda
})
export class FeedModule {}
