// Cómo se devuelven las entidades al cliente. Los archivos se devuelven como URL de esta API
// (GET /files/:id redirige a una URL firmada del almacenamiento).
import { Prisma } from './generated/prisma/client.js';
import { config } from './config.js';

export const fileUrl = (id: string) => `${config.publicUrl}/files/${id}`;

export const userSelect = {
  id: true,
  username: true,
  displayName: true,
  bio: true,
  avatarId: true,
  createdAt: true,
} satisfies Prisma.UserSelect;

type UserRow = Prisma.UserGetPayload<{ select: typeof userSelect }>;

export const userView = (u: UserRow) => ({
  id: u.id,
  username: u.username,
  displayName: u.displayName,
  bio: u.bio,
  avatarUrl: u.avatarId ? fileUrl(u.avatarId) : null,
  createdAt: u.createdAt,
});

export const fileView = (f: { id: string; kind: string; mime: string; size: number; status: string; width: number | null; height: number | null; duration: number | null }) => ({
  id: f.id,
  kind: f.kind,
  mime: f.mime,
  size: f.size,
  status: f.status,
  width: f.width,
  height: f.height,
  duration: f.duration,
  url: f.status === 'ready' ? fileUrl(f.id) : null,
});

// ---------- Estilos ----------

export const versionSelect = {
  id: true,
  styleId: true,
  number: true,
  name: true,
  basedOnId: true,
  isPublic: true,
  publishedAt: true,
  createdAt: true,
  author: { select: userSelect },
  // el estilo al que pertenece (para la hoja de Estilo del pie del post)
  style: { select: { name: true, originalAuthor: { select: userSelect } } },
  // cuántos posts usan esta versión (métrica; los borrados no cuentan)
  _count: { select: { posts: { where: { deletedAt: null } } } },
} satisfies Prisma.StyleVersionSelect;

type VersionRow = Prisma.StyleVersionGetPayload<{ select: typeof versionSelect }>;

export const versionView = (v: VersionRow) => ({
  id: v.id,
  styleId: v.styleId,
  number: v.number,
  name: v.name,
  styleName: v.style.name,
  originalAuthor: userView(v.style.originalAuthor),
  author: userView(v.author),
  postCount: v._count.posts,
  basedOnId: v.basedOnId,
  isPublic: v.isPublic,
  publishedAt: v.publishedAt,
  createdAt: v.createdAt,
});

export const imagesOf = (rows: { assetId: string; fileId: string }[]) =>
  Object.fromEntries(rows.map((r) => [r.assetId, fileUrl(r.fileId)]));

// Versión con sus datos: lo que el cliente necesita para dibujar ({ style, images } como en el editor).
export const versionFullSelect = {
  ...versionSelect,
  data: true,
  images: { select: { assetId: true, fileId: true } },
} satisfies Prisma.StyleVersionSelect;

type VersionFullRow = Prisma.StyleVersionGetPayload<{ select: typeof versionFullSelect }>;

export const versionFullView = (v: VersionFullRow) => ({
  ...versionView(v),
  data: v.data,
  images: imagesOf(v.images),
});

// ---------- Posts ----------

export const postSelect = (me?: string) =>
  ({
    id: true,
    replyToId: true,
    publishedAt: true,
    deletedAt: true,
    text: true,
    gallery: true,
    author: { select: userSelect },
    styleVersion: { select: versionFullSelect },
    galleryFiles: { select: { mediaId: true, fileId: true } },
    _count: { select: { likes: true, replies: true } },
    likes: { where: { userId: me ?? '' }, select: { userId: true } },
  }) satisfies Prisma.PostSelect;

type PostRow = Prisma.PostGetPayload<{ select: ReturnType<typeof postSelect> }>;

type GalleryJson = { at: number; items: { id: string; type: string; ar: number; dur?: number }[] } | null;

// Un post borrado conserva todos sus datos, pero se muestra solo que fue borrado (y sus respuestas siguen).
export const postView = (p: PostRow) => {
  const base = {
    id: p.id,
    author: userView(p.author),
    replyToId: p.replyToId,
    publishedAt: p.publishedAt,
    replyCount: p._count.replies,
  };
  if (p.deletedAt) return { ...base, deleted: true as const, deletedAt: p.deletedAt };
  const files = Object.fromEntries(p.galleryFiles.map((g) => [g.mediaId, g.fileId]));
  const g = p.gallery as GalleryJson;
  return {
    ...base,
    deleted: false as const,
    text: p.text,
    style: versionFullView(p.styleVersion),
    gallery: g && { at: g.at, items: g.items.map((it) => ({ ...it, url: fileUrl(files[it.id]) })) },
    likeCount: p._count.likes,
    likedByMe: p.likes.length > 0,
  };
};
