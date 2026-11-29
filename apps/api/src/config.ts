// Configuración del servidor, leída de las variables de entorno (ver .env.example).
import 'dotenv/config';

const env = (k: string, d?: string): string => {
  const v = process.env[k] ?? d;
  if (v === undefined) throw new Error(`Falta la variable de entorno ${k}`);
  return v;
};

export const config = {
  get port() { return Number(env('PORT', '3000')); },
  get databaseUrl() { return env('DATABASE_URL'); },
  get publicUrl() { return env('PUBLIC_URL', 'http://localhost:3000').replace(/\/$/, ''); },
  get corsOrigin() { return env('CORS_ORIGIN', 'http://localhost:5173').split(','); },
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
