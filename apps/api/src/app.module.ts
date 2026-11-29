import { Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { DevAuthGuard } from './auth.js';
import { FeedController } from './feed.controller.js';
import { FilesController } from './files.controller.js';
import { FontsController } from './fonts.controller.js';
import { PostsController } from './posts.controller.js';
import { PrismaService } from './prisma.service.js';
import { StorageService } from './storage.service.js';
import { StylesController } from './styles.controller.js';
import { UsersController } from './users.controller.js';

@Module({
  controllers: [UsersController, StylesController, PostsController, FeedController, FontsController, FilesController],
  providers: [PrismaService, StorageService, { provide: APP_GUARD, useClass: DevAuthGuard }],
})
export class AppModule {}
