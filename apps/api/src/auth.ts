// Quién hace cada pedido (docs/cuentas.md, "Guard"). Un guard global lee la sesión de la cookie y deja en el pedido la
// cuenta y su usuario. Por defecto una ruta pide una cuenta con perfil:
// - sin sesión: 401 { code: "no_session" };
// - con sesión, pero sin haber elegido el @usuario: 401 { code: "no_profile" }.
// @Public(): funciona sin sesión (y si hay, identifica al usuario). @AccountOnly(): alcanza con la cuenta, sin perfil.
import { CanActivate, ExecutionContext, Injectable, SetMetadata, UnauthorizedException, createParamDecorator } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { AuthService } from '@thallesp/nestjs-better-auth';
import { fromNodeHeaders } from 'better-auth/node';
import type { Request, Response } from 'express';
import type { Auth } from './auth.config.js';
import { PrismaService } from './prisma.service.js';

const ACCESS = 'soulnet:access';
type Access = { need: 'nothing' | 'account'; shared?: boolean };

// `shared`: la respuesta se puede guardar en cachés compartidos, así que nunca lleva la cookie de la sesión.
export const Public = (o: { shared?: boolean } = {}) => SetMetadata(ACCESS, { need: 'nothing', ...o } satisfies Access);
export const AccountOnly = () => SetMetadata(ACCESS, { need: 'account' } satisfies Access);

export type AccountInfo = { id: string; email: string; name: string };
type Req = Request & { userId?: string; account?: AccountInfo };

@Injectable()
export class SessionGuard implements CanActivate {
  constructor(private readonly reflector: Reflector, private readonly auth: AuthService<Auth>, private readonly db: PrismaService) {}

  async canActivate(ctx: ExecutionContext) {
    const http = ctx.switchToHttp();
    const req = http.getRequest<Req>();
    const access = this.reflector.getAllAndOverride<Access | undefined>(ACCESS, [ctx.getHandler(), ctx.getClass()]);
    await this.identify(req, http.getResponse<Response>(), !access?.shared);
    if (access?.need === 'nothing') return true;
    if (!req.account) throw new UnauthorizedException({ code: 'no_session', message: 'Para hacer esto hay que entrar.' });
    if (!req.userId && access?.need !== 'account') throw new UnauthorizedException({ code: 'no_profile', message: 'Falta elegir el @usuario.' });
    return true;
  }

  private async identify(req: Req, res: Response, refresh: boolean) {
    if (!req.headers.cookie?.includes('soulnet.session_token=')) return;
    const { response, headers } = await this.auth.api.getSession({
      headers: fromNodeHeaders(req.headers),
      query: { disableRefresh: !refresh },
      returnHeaders: true,
    });
    // al renovarse (o si ya no vale), la cookie también cambia
    if (refresh) for (const c of headers?.getSetCookie() ?? []) res.append('Set-Cookie', c);
    if (!response) return;
    const { id, email, name } = response.user;
    req.account = { id, email, name };
    req.userId = (await this.db.user.findUnique({ where: { accountId: id }, select: { id: true } }))?.id;
  }
}

// El id del usuario que hace el pedido (en rutas públicas puede ser undefined).
export const Me = createParamDecorator((_: unknown, ctx: ExecutionContext): string | undefined => ctx.switchToHttp().getRequest<Req>().userId);

// Su cuenta (en rutas públicas puede ser undefined).
export const MyAccount = createParamDecorator((_: unknown, ctx: ExecutionContext): AccountInfo | undefined => ctx.switchToHttp().getRequest<Req>().account);
