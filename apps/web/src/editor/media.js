// Fotos y videos de la galería: los archivos van aparte del post, por id ('m1', 'm2'…).
// En el prototipo se guardan en IndexedDB (16 fotos y videos no entran en localStorage); en el producto real serán
// archivos subidos al servidor y el post seguirá guardando solo los ids.
import { GAL_VIDEO_MAX_S, GAL_VIDEO_MAX_BYTES } from '@soulnet/model/constants';

let dbP = null;
function db() {
  if (!dbP) {
    dbP = new Promise((res, rej) => {
      try {
        const r = indexedDB.open('soulnet-demo', 1);
        r.onupgradeneeded = () => r.result.createObjectStore('media');
        r.onsuccess = () => res(r.result);
        r.onerror = () => rej(r.error);
      } catch (e) { rej(e); }
    });
  }
  return dbP;
}

export const idbPut = (id, blob) => db().then((d) => new Promise((res, rej) => {
  const tx = d.transaction('media', 'readwrite');
  tx.objectStore('media').put(blob, id);
  tx.oncomplete = res;
  tx.onerror = () => rej(tx.error);
})).catch(() => {});

export const idbGet = (id) => db().then((d) => new Promise((res) => {
  const q = d.transaction('media').objectStore('media').get(id);
  q.onsuccess = () => res(q.result || null);
  q.onerror = () => res(null);
})).catch(() => null);

export const idbClear = () => db().then((d) => new Promise((res, rej) => {
  const tx = d.transaction('media', 'readwrite');
  tx.objectStore('media').clear();
  tx.oncomplete = res;
  tx.onerror = () => rej(tx.error);
})).catch(() => {});

export const idbDelete = (id) => db().then((d) => new Promise((res, rej) => {
  const tx = d.transaction('media', 'readwrite');
  tx.objectStore('media').delete(id);
  tx.oncomplete = res;
  tx.onerror = () => rej(tx.error);
})).catch(() => {});

// Las fotos se achican a 1600 px de lado como máximo (mismo criterio de formato que las imágenes de decoración);
// los GIF de menos de 8 MB se guardan tal cual, así siguen animados.
export function shrinkImage(f) {
  return new Promise((res, rej) => {
    const url = URL.createObjectURL(f);
    const im = new Image();
    im.onload = () => {
      const W = im.naturalWidth;
      const H = im.naturalHeight;
      const ar = W / H;
      if (f.type === 'image/gif' && f.size < 8e6) { URL.revokeObjectURL(url); res({ blob: f, ar }); return; }
      const k = Math.min(1, 1600 / Math.max(W, H));
      const c = document.createElement('canvas');
      c.width = Math.max(1, Math.round(W * k));
      c.height = Math.max(1, Math.round(H * k));
      c.getContext('2d').drawImage(im, 0, 0, c.width, c.height);
      URL.revokeObjectURL(url);
      c.toBlob((b) => (b ? res({ blob: b, ar }) : rej(new Error('img'))), /png|gif|webp/.test(f.type) ? 'image/png' : 'image/jpeg', 0.85);
    };
    im.onerror = () => { URL.revokeObjectURL(url); rej(new Error('img')); };
    im.src = url;
  });
}

// duración y proporción de un video (si el navegador no lo puede reproducir, falla)
export function videoMeta(f) {
  return new Promise((res, rej) => {
    const url = URL.createObjectURL(f);
    const v = document.createElement('video');
    v.preload = 'metadata';
    v.muted = true;
    v.onloadedmetadata = () => {
      const o = { dur: v.duration, ar: v.videoWidth && v.videoHeight ? v.videoWidth / v.videoHeight : 16 / 9 };
      URL.revokeObjectURL(url);
      res(o);
    };
    v.onerror = () => { URL.revokeObjectURL(url); rej(new Error('vid')); };
    v.src = url;
  });
}

const isVideo = (f) => /^video\//.test(f.type) || /\.(mov|mp4|m4v|webm)$/i.test(f.name);

// Lee los archivos elegidos, hasta `room` lugares. Devuelve los items nuevos (con su url para mostrarlos ya) y los avisos.
export async function readMedia(files, room, firstId) {
  const add = [];
  const notes = [];
  let id = firstId;
  let tried = 0;
  for (const f of files) {
    if (add.length >= room) break;
    tried++;
    if (isVideo(f)) {
      if (f.size > GAL_VIDEO_MAX_BYTES) { notes.push(`"${f.name}" pesa más de 100 MB.`); continue; }
      let m;
      try { m = await videoMeta(f); } catch { notes.push('Este navegador no puede reproducir ese video.'); continue; }
      if (!(m.dur <= GAL_VIDEO_MAX_S + 0.5)) { notes.push(`"${f.name}" dura más de 60 s.`); continue; }
      const mid = 'm' + id++;
      idbPut(mid, f);
      add.push({ item: { id: mid, type: 'video', ar: m.ar, dur: Math.min(GAL_VIDEO_MAX_S, Math.round(m.dur * 10) / 10) }, url: URL.createObjectURL(f) });
    } else {
      try {
        const { blob, ar } = await shrinkImage(f);
        const mid = 'm' + id++;
        idbPut(mid, blob);
        add.push({ item: { id: mid, type: 'image', ar }, url: URL.createObjectURL(blob) });
      } catch { notes.push('Este navegador no puede leer esa imagen.'); }
    }
  }
  if (tried < files.length) notes.unshift(`Se agregaron ${add.length}. El máximo es 16.`);
  return { add, notes };
}
