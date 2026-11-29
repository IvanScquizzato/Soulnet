import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module.js';
import { config } from './config.js';
import { setup } from './setup.js';

async function main() {
  const app = await NestFactory.create(AppModule);
  setup(app);
  await app.listen(config.port);
  console.log(`Soulnet API en ${config.publicUrl}`);
}

main();
