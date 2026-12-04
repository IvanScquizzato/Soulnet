// Subir archivos al almacenamiento (CLAUDE.md, "Tecnología"): el servidor da una URL firmada, el cliente sube directo
// (el archivo no pasa por NestJS) y después confirma con sus medidas.
import { api } from './api.js';
import { idOfRef } from './files.js';

const VIDEO_EXT = { mov: 'video/quicktime', mp4: 'video/mp4', m4v: 'video/mp4', webm: 'video/webm' };

// tipo del archivo (algunos navegadores no informan el de los .mov)
export function mimeOf(blob, name = '') {
  if (blob.type) return blob.type;
  const ext = (name.split('.').pop() || '').toLowerCase();
  return VIDEO_EXT[ext] || '';
}

export function imageSize(blob) {
  return new Promise((res, rej) => {
    const url = URL.createObjectURL(blob);
    const im = new Image();
    im.onload = () => { URL.revokeObjectURL(url); res({ width: im.naturalWidth, height: im.naturalHeight }); };
    im.onerror = () => { URL.revokeObjectURL(url); rej(new Error('No se pudo leer la imagen')); };
    im.src = url;
  });
}

export function videoSize(blob) {
  return new Promise((res, rej) => {
    const url = URL.createObjectURL(blob);
    const v = document.createElement('video');
    v.preload = 'metadata';
    v.muted = true;
    v.onloadedmetadata = () => {
      const o = { width: v.videoWidth || 1, height: v.videoHeight || 1, duration: v.duration };
      URL.revokeObjectURL(url);
      res(o);
    };
    v.onerror = () => { URL.revokeObjectURL(url); rej(new Error('No se pudo leer el video')); };
    v.src = url;
  });
}

// Sube un blob y devuelve el id de su Archivo.
export async function uploadBlob(kind, blob, name = '') {
  const mime = mimeOf(blob, name);
  const meta = kind === 'image' ? await imageSize(blob) : kind === 'video' ? await videoSize(blob) : {};
  const { file, upload } = await api.createFile({ kind, mime, size: blob.size });
  const r = await fetch(upload.url, { method: upload.method, headers: upload.headers, body: blob });
  if (!r.ok) throw new Error('No se pudo subir el archivo');
  await api.completeFile(file.id, meta);
  return file.id;
}

// URL (data: o blob:) o referencia a un archivo del servidor ("file:<id>") -> id de Archivo. Lo que ya está en el
// servidor no se vuelve a subir.
export async function ensureFile(kind, url) {
  const id = idOfRef(url);
  if (id) return id;
  const blob = await (await fetch(url)).blob();
  return uploadBlob(kind, blob);
}
