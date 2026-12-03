// Configuración común de la app (la usan main.ts y los tests).
// La app se crea con OPTIONS: el cuerpo de los pedidos lo lee el módulo de Better Auth (los de /auth/* los lee él mismo).
import type { NestExpressApplication } from '@nestjs/platform-express';
import { config } from './config.js';
import { KNOWN_HEADER } from './versions.js';

export const OPTIONS = { bodyParser: false } as const;

export function setup(app: NestExpressApplication) {
  app.set('trust proxy', config.trustProxy);
  // la sesión va en una cookie: solo el origen de la aplicación puede mandarla
  app.enableCors({ origin: config.corsOrigin, credentials: true, allowedHeaders: ['Content-Type', KNOWN_HEADER] });
  app.enableShutdownHooks();
}
