// Configuración común de la app (la usan main.ts y los tests).
import { INestApplication } from '@nestjs/common';
import { config } from './config.js';

export function setup(app: INestApplication) {
  app.enableCors({ origin: config.corsOrigin, allowedHeaders: ['Content-Type', 'X-User-Id'] });
  app.enableShutdownHooks();
}
