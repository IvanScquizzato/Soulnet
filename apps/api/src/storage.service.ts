// Almacenamiento de archivos compatible con S3 (MinIO en desarrollo). Solo usa la API de S3: pasar a otro
// proveedor es cambiar la configuración. TODO(producto): el proveedor de producción está pendiente en CLAUDE.md.
import { Injectable, OnModuleInit } from '@nestjs/common';
import {
  CreateBucketCommand,
  PutBucketCorsCommand,
  GetObjectCommand,
  HeadBucketCommand,
  HeadObjectCommand,
  PutObjectCommand,
  S3Client,
} from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { config } from './config.js';

export const UPLOAD_TTL_S = 15 * 60; // la URL de subida vale 15 minutos

// URLs para bajar archivos (CLAUDE.md, "Archivos: URLs firmadas que viajan con los datos"): se firman con la hora de
// comienzo de la franja actual de 12 h (franjas que empiezan a las 0 y a las 12 UTC) y valen 24 h. Así, durante una
// franja la URL de cada archivo es siempre la misma, y toda URL que recibe el cliente vale por lo menos 12 h más.
export const WINDOW_MS = 12 * 3600 * 1000;
export const DOWNLOAD_TTL_S = 24 * 3600;
export const windowStart = (now = Date.now()) => new Date(Math.floor(now / WINDOW_MS) * WINDOW_MS);

// Un archivo nunca cambia (cada uno tiene su propia clave), así que el navegador lo puede guardar para siempre.
export const OBJECT_CACHE_CONTROL = 'private, max-age=31536000, immutable';

@Injectable()
export class StorageService implements OnModuleInit {
  private readonly cfg = config.s3;
  readonly client = new S3Client({
    endpoint: this.cfg.endpoint,
    region: this.cfg.region,
    forcePathStyle: this.cfg.forcePathStyle,
    credentials: { accessKeyId: this.cfg.accessKeyId, secretAccessKey: this.cfg.secretAccessKey },
  });

  // En desarrollo el bucket se crea solo si no existe.
  async onModuleInit() {
    try {
      await this.client.send(new HeadBucketCommand({ Bucket: this.cfg.bucket }));
    } catch {
      await this.client.send(new CreateBucketCommand({ Bucket: this.cfg.bucket }));
    }
    // CORS para el origen de la aplicación: el service worker baja los archivos en modo "cors" (sin CORS, las respuestas
    // son opacas y no se puede saber si son un error). MinIO no lo acepta por bucket: en desarrollo se configura con
    // MINIO_API_CORS_ALLOW_ORIGIN en docker-compose.yml.
    try {
      await this.client.send(new PutBucketCorsCommand({
        Bucket: this.cfg.bucket,
        CORSConfiguration: {
          CORSRules: [{ AllowedOrigins: config.corsOrigin, AllowedMethods: ['GET', 'HEAD', 'PUT'], AllowedHeaders: ['*'], ExposeHeaders: ['ETag'], MaxAgeSeconds: 3600 }],
        },
      }));
    } catch {
      // el almacenamiento no lo permite por bucket (MinIO)
    }
  }

  // URL firmada para que el cliente suba el archivo directo al almacenamiento (no pasa por el servidor).
  // Firma el tipo, el tamaño y el Cache-Control: si el cliente manda otra cosa, el almacenamiento la rechaza (por eso
  // el cliente tiene que mandar los encabezados que le da POST /files).
  uploadUrl(key: string, mime: string, size: number) {
    return getSignedUrl(
      this.client,
      new PutObjectCommand({ Bucket: this.cfg.bucket, Key: key, ContentType: mime, ContentLength: size, CacheControl: OBJECT_CACHE_CONTROL }),
      { expiresIn: UPLOAD_TTL_S },
    );
  }

  // URL firmada para bajar un archivo, con la franja de `now`. Devuelve también su vencimiento real.
  async downloadUrl(key: string, now = Date.now()) {
    const start = windowStart(now);
    const url = await getSignedUrl(this.client, new GetObjectCommand({ Bucket: this.cfg.bucket, Key: key }), {
      expiresIn: DOWNLOAD_TTL_S,
      signingDate: start,
    });
    return { url, expiresAt: new Date(start.getTime() + DOWNLOAD_TTL_S * 1000) };
  }

  // Lo que hay realmente en el bucket (null si todavía no se subió).
  async head(key: string): Promise<{ size: number; mime: string } | null> {
    try {
      const r = await this.client.send(new HeadObjectCommand({ Bucket: this.cfg.bucket, Key: key }));
      return { size: r.ContentLength ?? -1, mime: r.ContentType ?? '' };
    } catch {
      return null;
    }
  }
}
