// Almacenamiento de archivos compatible con S3 (MinIO en desarrollo). Solo usa la API de S3: pasar a otro
// proveedor es cambiar la configuración. TODO(producto): el proveedor de producción está pendiente en CLAUDE.md.
import { Injectable, OnModuleInit } from '@nestjs/common';
import {
  CreateBucketCommand,
  GetObjectCommand,
  HeadBucketCommand,
  HeadObjectCommand,
  PutObjectCommand,
  S3Client,
} from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { config } from './config.js';

export const UPLOAD_TTL_S = 15 * 60; // la URL de subida vale 15 minutos
export const DOWNLOAD_TTL_S = 60 * 60;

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
  }

  // URL firmada para que el cliente suba el archivo directo al almacenamiento (no pasa por el servidor).
  // Firma el tipo y el tamaño: si el cliente manda otra cosa, el almacenamiento la rechaza.
  uploadUrl(key: string, mime: string, size: number) {
    return getSignedUrl(
      this.client,
      new PutObjectCommand({ Bucket: this.cfg.bucket, Key: key, ContentType: mime, ContentLength: size }),
      { expiresIn: UPLOAD_TTL_S },
    );
  }

  downloadUrl(key: string) {
    return getSignedUrl(this.client, new GetObjectCommand({ Bucket: this.cfg.bucket, Key: key }), {
      expiresIn: DOWNLOAD_TTL_S,
    });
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
