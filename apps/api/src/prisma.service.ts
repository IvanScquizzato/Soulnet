import { Injectable, OnModuleDestroy } from '@nestjs/common';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from './generated/prisma/client.js';
import { config } from './config.js';

@Injectable()
export class PrismaService extends PrismaClient implements OnModuleDestroy {
  constructor() {
    // errores cortos: los largos repiten los datos del pedido (emails, textos), que no pueden ir a los logs ni a las trazas
    super({ adapter: new PrismaPg({ connectionString: config.databaseUrl }), errorFormat: 'minimal' });
  }

  async onModuleDestroy() {
    await this.$disconnect();
  }
}
