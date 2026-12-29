// Configuración del servidor, leída de las variables de entorno (ver .env.example).
import 'dotenv/config';

const env = (k: string, d?: string): string => {
  const v = process.env[k] ?? d;
  if (v === undefined) throw new Error(`Falta la variable de entorno ${k}`);
  return v;
};

const credentials = (provider: string) => {
  const clientId = env(`${provider}_CLIENT_ID`, '');
  const clientSecret = env(`${provider}_CLIENT_SECRET`, '');
  return clientId && clientSecret ? { clientId, clientSecret } : null;
};

export const config = {
  get port() { return Number(env('PORT', '3000')); },
  get databaseUrl() { return env('DATABASE_URL'); },
  get publicUrl() { return env('PUBLIC_URL', 'http://localhost:3000').replace(/\/$/, ''); },
  get corsOrigin() { return env('CORS_ORIGIN', 'http://localhost:5173').split(','); },
  // El proceso programado (puntos y feed sin cuenta). Con 'false' no corre: los tests lo llaman a mano.
  get jobs() { return env('JOBS', 'true') === 'true'; },
  // Desde qué nivel se loguea (docs/tecnologia.md, "Observabilidad": solo avisos y errores).
  get logLevel() { return env('LOG_LEVEL', 'warn'); },
  get production() { return process.env.NODE_ENV === 'production'; },
  // Cuántos proxies de confianza hay adelante (para saber la IP de quien pide). 0: ninguno, se usa la de la conexión.
  get trustProxy() { return Number(env('TRUST_PROXY', '0')); },
  // ---------- cuentas (docs/cuentas.md) ----------
  get authSecret() { return env('BETTER_AUTH_SECRET'); },
  // Un proveedor sin credenciales no se configura, y su botón no aparece.
  get google() { return credentials('GOOGLE'); },
  get apple() { return credentials('APPLE'); },
  // Sin SMTP_URL no hay entrada por email.
  get smtpUrl() { return env('SMTP_URL', ''); },
  get mailFrom() { return env('MAIL_FROM', 'Soulnet <entrar@soulnet.test>'); },
  get s3() {
    return {
      endpoint: env('S3_ENDPOINT'),
      region: env('S3_REGION', 'us-east-1'),
      bucket: env('S3_BUCKET'),
      accessKeyId: env('S3_ACCESS_KEY'),
      secretAccessKey: env('S3_SECRET_KEY'),
      forcePathStyle: env('S3_FORCE_PATH_STYLE', 'true') === 'true',
    };
  },
};
