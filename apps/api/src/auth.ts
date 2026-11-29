// Identificación del usuario.
// TODO(producto): CLAUDE.md todavía no define cómo se registra e inicia sesión un usuario. Mientras tanto, solo
// para desarrollo, cada pedido dice quién es con el encabezado "X-User-Id" (el id de un usuario existente).
// Reemplazar por la autenticación real cuando esté definida.
import {
  CanActivate,
  ExecutionContext,
  Injectable,
  SetMetadata,
  UnauthorizedException,
  createParamDecorator,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { PrismaService } from './prisma.service.js';

const PUBLIC = 'soulnet:public';
// Rutas que se pueden usar sin identificarse (si hay encabezado, igual se identifica).
export const Public = () => SetMetadata(PUBLIC, true);

@Injectable()
export class DevAuthGuard implements CanActivate {
  constructor(private readonly reflector: Reflector, private readonly db: PrismaService) {}

  async canActivate(ctx: ExecutionContext) {
    const req = ctx.switchToHttp().getRequest();
    const isPublic = this.reflector.getAllAndOverride<boolean>(PUBLIC, [ctx.getHandler(), ctx.getClass()]);
    const id = req.headers['x-user-id'];
    if (typeof id === 'string' && id) {
      const u = await this.db.user.findUnique({ where: { id }, select: { id: true } });
      if (u) req.userId = u.id;
    }
    if (!req.userId && !isPublic) throw new UnauthorizedException('Falta identificarse (encabezado X-User-Id)');
    return true;
  }
}

// El id del usuario que hace el pedido (en rutas públicas puede ser undefined).
export const Me = createParamDecorator((_: unknown, ctx: ExecutionContext): string => {
  return ctx.switchToHttp().getRequest().userId;
});
