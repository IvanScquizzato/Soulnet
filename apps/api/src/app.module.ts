import { Module } from '@nestjs/common';
import { APP_INTERCEPTOR } from '@nestjs/core';
import { AuthModule } from './auth.module.js';
import { DbModule } from './db.module.js';
import { FeedModule } from './feed/feed.module.js';
import { FilesController } from './files.controller.js';
import { FontsController } from './fonts.controller.js';
import { PostsController } from './posts.controller.js';
import { SearchModule } from './search/search.module.js';
import { FileSigner, FilesInterceptor } from './signer.js';
import { StorageService } from './storage.service.js';
import { StylesController } from './styles.controller.js';
import { TelemetryModule } from './telemetry.module.js';
import { UsersController } from './users.controller.js';
import { VersionsController } from './versions.js';

@Module({
  // (TelemetryModule primero: el span del handler incluye lo que hacen los demás interceptores)
  imports: [TelemetryModule, DbModule, AuthModule, FeedModule, SearchModule],
  controllers: [UsersController, StylesController, PostsController, FontsController, FilesController, VersionsController],
  providers: [
    StorageService,
    FileSigner,
    // le suma a cada respuesta las URLs firmadas de los archivos que nombra
    { provide: APP_INTERCEPTOR, useClass: FilesInterceptor },
  ],
})
export class AppModule {}
