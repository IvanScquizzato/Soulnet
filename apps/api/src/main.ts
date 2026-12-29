import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { Logger } from 'nestjs-pino';
import { AppModule } from './app.module.js';
import { config } from './config.js';
import { OPTIONS, setup } from './setup.js';

async function main() {
  const app = await NestFactory.create<NestExpressApplication>(AppModule, { ...OPTIONS, bufferLogs: true });
  app.useLogger(app.get(Logger));
  setup(app);
  await app.listen(config.port);
  console.log(`Soulnet API en ${config.publicUrl}`);
}

main();
