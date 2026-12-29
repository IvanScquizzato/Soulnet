// Cuentas e inicio de sesión (docs/cuentas.md): Better Auth dentro del servidor, con sus rutas bajo /auth/*, y el guard
// que identifica a quien hace cada pedido.
import { Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { AuthModule as BetterAuthModule } from '@thallesp/nestjs-better-auth';
import type { NextFunction, Request, Response } from 'express';
import { SessionGuard } from './auth.js';
import { IP_HEADER, makeAuth } from './auth.config.js';
import { DbModule } from './db.module.js';
import { MailService } from './mail.service.js';
import { PrismaService } from './prisma.service.js';

@Module({ providers: [MailService], exports: [MailService] })
class MailModule {}

@Module({
  imports: [
    DbModule,
    BetterAuthModule.forRootAsync({
      imports: [DbModule, MailModule],
      inject: [PrismaService, MailService],
      disableGlobalAuthGuard: true, // el guard es el nuestro
      useFactory: (db: PrismaService, mail: MailService) => ({
        auth: makeAuth(db, mail),
        disableTrustedOriginsCors: true, // el CORS de toda la API está en setup.ts
        // la IP la pone el servidor (la de la conexión, o la que da el proxy de confianza: TRUST_PROXY)
        middleware: (req: Request, _res: Response, next: NextFunction) => {
          req.headers[IP_HEADER] = req.ip ?? '';
          next();
        },
      }),
    }),
  ],
  providers: [{ provide: APP_GUARD, useClass: SessionGuard }],
})
export class AuthModule {}
