// La configuración de Better Auth (docs/cuentas.md, "Implementación"). Sus rutas van bajo /auth/*.
// - Métodos: Google, Apple y un código de 6 dígitos por email. Sin contraseñas. Entrar y crear una cuenta son el mismo
//   camino.
// - Solo responden las rutas que usa la aplicación (ROUTES); todo lo demás que trae Better Auth da 404.
// - Dos rutas propias: GET /auth/methods (qué métodos hay) y, fuera de producción, POST /auth/dev-login.
import { createHmac } from 'node:crypto';
import { Logger } from '@nestjs/common';
import { betterAuth, type BetterAuthPlugin } from 'better-auth';
import { prismaAdapter } from 'better-auth/adapters/prisma';
import { APIError, createAuthEndpoint, createAuthMiddleware, getIP, isAPIError } from 'better-auth/api';
import { setSessionCookie } from 'better-auth/cookies';
import { emailOTP } from 'better-auth/plugins/email-otp';
import { z } from 'zod';
import { config } from './config.js';
import { MailService } from './mail.service.js';
import { PrismaService } from './prisma.service.js';
import { setRoute } from './telemetry.js';

const MINUTE = 60;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

export const AUTH_PATH = '/auth';
// La IP de quien pide, que pone el servidor en cada pedido (auth.module.ts). Nunca se lee la que manda el cliente.
export const IP_HEADER = 'x-soulnet-ip';

export const CODE_TTL_S = 10 * MINUTE;
export const CODE_ATTEMPTS = 5;
// Como mucho, códigos enviados a cada email por minuto y por hora, y pedidos por cada IP por hora.
export const CODE_LIMITS = { emailPerMinute: 1, emailPerHour: 5, ipPerHour: 20 };
export const SESSION_DAYS = 60;

const SEND_CODE = '/email-otp/send-verification-otp';
const SIGN_IN_CODE = '/sign-in/email-otp';
const DEV_LOGIN = '/dev-login';

const ROUTES = new Set([SEND_CODE, SIGN_IN_CODE, '/sign-in/social', '/callback/:id', '/sign-out', '/revoke-sessions', '/error', '/methods', DEV_LOGIN]);

// Qué métodos están configurados, en el orden en que se muestran.
export const authMethods = () => [...(config.google ? ['google'] : []), ...(config.apple ? ['apple'] : []), ...(config.smtpUrl ? ['email'] : [])];

// Anota que se va a mandar un código, si no se pasa de los límites; si se pasa, da 429 con los segundos que faltan.
// Los pedidos del mismo email y de la misma IP van de a uno (si no, varios a la vez pasarían todos).
async function reserveCode(db: PrismaService, email: string, ip: string) {
  const wait = await db.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(1, hashtext(${email}))`;
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(2, hashtext(${ip}))`;
    const now = Date.now();
    const since = (s: number) => new Date(now - s * 1000);
    await tx.codeSend.deleteMany({ where: { sentAt: { lte: since(HOUR) } } });
    const byEmail = await tx.codeSend.findMany({ where: { email }, orderBy: { sentAt: 'desc' }, select: { sentAt: true } });
    const byIp = await tx.codeSend.findMany({ where: { ip }, orderBy: { sentAt: 'desc' }, select: { sentAt: true } });
    // cuánto falta para que haya menos de `max` en los últimos `s` segundos
    const left = (rows: { sentAt: Date }[], max: number, s: number) => {
      const r = rows[max - 1];
      return r ? Math.ceil((r.sentAt.getTime() + s * 1000 - now) / 1000) : 0;
    };
    const w = Math.max(
      left(byEmail, CODE_LIMITS.emailPerMinute, MINUTE),
      left(byEmail, CODE_LIMITS.emailPerHour, HOUR),
      left(byIp, CODE_LIMITS.ipPerHour, HOUR),
    );
    if (w <= 0) await tx.codeSend.create({ data: { email, ip, sentAt: new Date(now) } });
    return w;
  });
  if (wait > 0) throw new APIError('TOO_MANY_REQUESTS', { code: 'TOO_MANY_CODES', message: 'Esperá un momento antes de pedir otro código.', retryAfter: wait });
}

// Las rutas propias.
const own = (db: PrismaService) => {
  const list = authMethods();
  const methods = createAuthEndpoint('/methods', { method: 'GET' }, async (ctx) => ctx.json(list));
  // Abre una sesión para un usuario que ya existe. En producción no se registra.
  const devLogin = createAuthEndpoint(DEV_LOGIN, { method: 'POST', body: z.object({ username: z.string().max(40) }) }, async (ctx) => {
    const u = await db.user.findUnique({ where: { username: ctx.body.username.toLowerCase() }, select: { accountId: true } });
    const account = u && (await ctx.context.internalAdapter.findUserById(u.accountId));
    if (!account) throw new APIError('NOT_FOUND', { message: 'No existe ese usuario' });
    const session = await ctx.context.internalAdapter.createSession(account.id);
    await setSessionCookie(ctx, { session, user: account });
    return ctx.json({ ok: true });
  });
  return { id: 'soulnet', endpoints: { methods, ...(config.production ? {} : { devLogin }) } } satisfies BetterAuthPlugin;
};

const log = new Logger('Cuentas');

export function makeAuth(db: PrismaService, mail: MailService) {
  const secret = config.authSecret;
  const app = config.corsOrigin;
  const local = ['localhost', '127.0.0.1'].includes(new URL(config.publicUrl).hostname);
  // solo se entra yendo a la página del proveedor, no con un token suelto
  const provider = { disableIdTokenSignIn: true };
  // pedidos cuyo email no salió (Better Auth se traga el error del envío; la respuesta se cambia en hooks.after)
  const unsent = new WeakSet<Request>();

  return betterAuth({
    appName: 'Soulnet',
    baseURL: config.publicUrl,
    basePath: AUTH_PATH,
    secret,
    trustedOrigins: app,
    database: prismaAdapter(db, { provider: 'postgresql' }),
    telemetry: { enabled: false },
    // sus avisos van al log del servidor, sin lo que traen aparte del mensaje (puede tener emails)
    logger: {
      level: 'warn',
      log: (level, message, ...rest) => {
        const err = rest.find((x) => x instanceof Error);
        log[level === 'error' ? 'error' : 'warn'](err ? { err: { type: err.name, message: err.message, stack: err.stack } } : {}, message);
      },
    },

    // Las tablas, con los nombres de prisma/schema.prisma
    user: { modelName: 'account' },
    session: {
      modelName: 'session',
      fields: { userId: 'accountId' },
      expiresIn: SESSION_DAYS * DAY,
      updateAge: DAY, // se renueva con el uso, como mucho una vez por día
    },
    account: {
      modelName: 'accountProvider',
      fields: { userId: 'ownerId', accountId: 'idInProvider' },
      updateAccountOnSignIn: false,
      // Google o Apple con el mismo email que ya entró con un código (o al revés) es la misma cuenta, solo si el
      // proveedor da el email como verificado (ninguno es "de confianza" sin eso)
      accountLinking: { enabled: true, trustedProviders: [] },
    },
    verification: { modelName: 'verification' },

    emailAndPassword: { enabled: false },
    socialProviders: {
      ...(config.google ? { google: { ...config.google, ...provider, prompt: 'select_account' as const } } : {}),
      ...(config.apple ? { apple: { ...config.apple, ...provider } } : {}),
    },
    plugins: [
      emailOTP({
        otpLength: 6,
        expiresIn: CODE_TTL_S,
        allowedAttempts: CODE_ATTEMPTS,
        resendStrategy: 'rotate', // pedir uno nuevo invalida el anterior
        // un código de 6 dígitos con un hash común se adivina probando: va con el secreto del servidor
        storeOTP: { hash: async (code) => createHmac('sha256', secret).update(code).digest('base64url') },
        sendVerificationOTP: async ({ email, otp }, ctx) => {
          try {
            await mail.sendCode(email, otp);
          } catch (e) {
            // no salió: no cuenta para los límites
            const last = await db.codeSend.findFirst({ where: { email }, orderBy: { sentAt: 'desc' }, select: { id: true } });
            if (last) await db.codeSend.deleteMany({ where: { id: last.id } });
            // (el mensaje del servidor de correo puede traer el email)
            const { code, responseCode } = e as { code?: string; responseCode?: number };
            log.error({ code, responseCode }, 'No se pudo mandar el código por email');
            if (ctx?.request) unsent.add(ctx.request);
          }
        },
      }),
      own(db),
    ],

    databaseHooks: {
      // los tokens del proveedor no se usan: no se guardan
      account: {
        create: {
          before: async (a) => ({
            data: { ...a, accessToken: null, refreshToken: null, idToken: null, accessTokenExpiresAt: null, refreshTokenExpiresAt: null },
          }),
        },
      },
    },

    hooks: {
      before: createAuthMiddleware(async (ctx) => {
        // (las llamadas del propio servidor, como leer la sesión, no tienen `request`)
        if (!ctx.request) return;
        if (!ROUTES.has(ctx.path)) throw new APIError('NOT_FOUND');
        setRoute(AUTH_PATH + ctx.path);
        if (ctx.path !== SEND_CODE) return;
        if (!config.smtpUrl || ctx.body?.type !== 'sign-in') throw new APIError('NOT_FOUND');
        const email = z.email().safeParse(String(ctx.body.email).toLowerCase());
        // el límite va antes de crear el código: uno que no se va a mandar no puede invalidar al anterior
        if (email.success) await reserveCode(db, email.data, getIP(ctx.request, ctx.context.options) ?? '');
      }),
      after: createAuthMiddleware(async (ctx) => {
        if (!ctx.request) return;
        if (unsent.has(ctx.request)) throw new APIError('BAD_GATEWAY', { code: 'MAIL_FAILED', message: 'No se pudo mandar el email. Probá de nuevo.' });
        if (ctx.path !== SIGN_IN_CODE) return;
        const r = ctx.context.returned;
        // la sesión va solo en la cookie: ni el token ni la cuenta viajan en la respuesta
        if (!isAPIError(r)) return ctx.json({ ok: true });
        if (r.body?.code !== 'INVALID_OTP') return;
        // cuántos intentos quedan; si ya no hay un código para ese email (venció y se borró, o se usó), hay que pedir otro
        const v = await ctx.context.internalAdapter.findVerificationValue(`sign-in-otp-${String(ctx.body.email).toLowerCase()}`);
        if (!v || new Date(v.expiresAt).getTime() < Date.now()) throw new APIError('BAD_REQUEST', { code: 'OTP_EXPIRED', message: 'El código venció. Pedí uno nuevo.' });
        const used = Number(v.value.slice(v.value.lastIndexOf(':') + 1)) || 0;
        throw new APIError('BAD_REQUEST', { code: 'INVALID_OTP', message: 'El código no es correcto.', attemptsLeft: Math.max(0, CODE_ATTEMPTS - used) });
      }),
    },

    // Todas las rutas de Better Auth tienen límite de pedidos por IP (en memoria: es un solo servidor).
    rateLimit: {
      enabled: true,
      window: MINUTE,
      max: 100,
      customRules: {
        // el límite de envíos es el de reserveCode; el de probar códigos, los intentos de cada código
        [SEND_CODE]: { window: MINUTE, max: 30 },
        [SIGN_IN_CODE]: { window: MINUTE, max: 30 },
        '/sign-in/social': { window: MINUTE, max: 20 },
        ...(config.production ? {} : { [DEV_LOGIN]: false as const }),
      },
    },

    // Si Google o Apple vuelven con un error que no se puede atribuir a un pedido, se vuelve a la aplicación.
    onAPIError: { errorURL: app[0] },

    advanced: {
      cookiePrefix: 'soulnet',
      useSecureCookies: !local,
      defaultCookieAttributes: { httpOnly: true, sameSite: 'lax' },
      ipAddress: { ipAddressHeaders: [IP_HEADER] },
      // (Better Auth los apaga en los tests si no se dice nada)
      disableCSRFCheck: false,
      disableOriginCheck: false,
    },
  });
}

export type Auth = ReturnType<typeof makeAuth>;
