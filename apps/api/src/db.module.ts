import { Module } from '@nestjs/common';
import { PrismaService } from './prisma.service.js';

// La base, para todos los módulos (una sola conexión).
@Module({ providers: [PrismaService], exports: [PrismaService] })
export class DbModule {}
