// Lo que se guarda de un post al publicarlo para poder buscarlo (docs/busqueda.md, "Implementación"): el texto de sus
// fragmentos juntos y qué tiene su galería. Un post no se edita, así que no cambia.
import type { Run } from '../text.js';

export const searchOf = (text: Pick<Run, 't'>[], gallery: { items: { type: string }[] } | null = null) => ({
  plainText: text.map((r) => r.t).join(''),
  hasPhotos: !!gallery?.items.some((it) => it.type === 'image'),
  hasVideos: !!gallery?.items.some((it) => it.type === 'video'),
});
