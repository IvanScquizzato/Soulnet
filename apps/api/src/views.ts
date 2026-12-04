// Cómo se devuelven las entidades al cliente. Los archivos se nombran por su id (`avatar`, `file`, `images`), nunca
// por su URL: sus URLs firmadas viajan aparte, en el mapa `files` que suma el interceptor de signer.ts.
import { Prisma } from './generated/prisma/client.js';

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
  bio: u.bio, // fragmentos { t, s, f? }
  avatar: u.avatarId, // id del archivo, o null
  createdAt: u.createdAt,
});

// Un perfil: el usuario, la clave de su versión de perfil puesta y sus cantidades.
export const profileSelect = (me?: string) =>
  ({
    ...userSelect,
    profileVersion: { select: { key: true } },
    _count: { select: { followers: true, following: true, posts: { where: { replyToId: null, deletedAt: null } } } },
    followers: { where: { followerId: me ?? '' }, select: { followerId: true } },
  }) satisfies Prisma.UserSelect;

type ProfileRow = Prisma.UserGetPayload<{ select: ReturnType<typeof profileSelect> }>;

export const profileView = (u: ProfileRow) => ({
  ...userView(u),
  // null: el aspecto de la aplicación
  profileVersion: u.profileVersion && u.profileVersion.key.toString(36),
  followerCount: u._count.followers,
  followingCount: u._count.following,
  postCount: u._count.posts,
  followedByMe: u.followers.length > 0,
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
});

// ---------- Estilos ----------

// Versiones que puede ver un usuario: las públicas y las privadas de las que es autor.
export const visibleTo = (me?: string): Prisma.StyleVersionWhereInput =>
  me ? { OR: [{ isPublic: true }, { authorId: me }] } : { isPublic: true };

export const versionSelect = {
  id: true,
  key: true,
  styleId: true,
  number: true,
  type: true, // de post o de perfil
  name: true,
  basedOnId: true,
  isPublic: true,
  publishedAt: true,
  createdAt: true,
  author: { select: userSelect },
  // el estilo al que pertenece (para la hoja de Estilo del pie del post)
  style: { select: { name: true, originalAuthor: { select: userSelect } } },
  // cuántos posts usan esta versión (métrica; los borrados no cuentan) y, si es de perfil, cuántos perfiles
  _count: { select: { posts: { where: { deletedAt: null } }, profiles: true } },
} satisfies Prisma.StyleVersionSelect;

type VersionRow = Prisma.StyleVersionGetPayload<{ select: typeof versionSelect }>;

export const versionView = (v: VersionRow) => ({
  id: v.id,
  key: v.key.toString(36), // la misma clave corta con la que viaja en los posts
  styleId: v.styleId,
  number: v.number,
  type: v.type,
  name: v.name,
  styleName: v.style.name,
  originalAuthor: userView(v.style.originalAuthor),
  author: userView(v.author),
  postCount: v._count.posts,
  profileCount: v._count.profiles,
  basedOnId: v.basedOnId,
  isPublic: v.isPublic,
  publishedAt: v.publishedAt,
  createdAt: v.createdAt,
});

// Las imágenes de decoración de una versión: a1 → id del archivo.
export const imagesOf = (rows: { assetId: string; fileId: string }[]) =>
  Object.fromEntries(rows.map((r) => [r.assetId, r.fileId]));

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

// Lo de un post en sí (sin su cita).
const postBaseSelect = (me?: string) =>
  ({
    id: true,
    replyToId: true,
    quoteId: true,
    publishedAt: true,
    deletedAt: true,
    text: true,
    gallery: true,
    author: { select: userSelect },
    // solo la clave de su versión: los datos viajan aparte, una sola vez (versions.ts)
    styleVersion: { select: { key: true } },
    galleryFiles: { select: { mediaId: true, fileId: true } },
    // las citas que cuentan son las de posts no borrados
    _count: { select: { likes: true, replies: true, quotedBy: { where: { deletedAt: null } } } },
    likes: { where: { userId: me ?? '' }, select: { userId: true } },
  }) satisfies Prisma.PostSelect;

// Un post y, si cita a otro, el citado (con su versión de estilo, su texto y su galería). Del post que cite el citado,
// solo el @usuario de su autor (la mini no muestra su propia cita).
export const postSelect = (me?: string) =>
  ({
    ...postBaseSelect(me),
    quote: { select: { ...postBaseSelect(me), quote: { select: { author: { select: { username: true } } } } } },
  }) satisfies Prisma.PostSelect;

type PostBaseRow = Prisma.PostGetPayload<{ select: ReturnType<typeof postBaseSelect> }>;
type PostRow = Prisma.PostGetPayload<{ select: ReturnType<typeof postSelect> }>;

type GalleryJson = { at: number; items: { id: string; type: string; ar: number; dur?: number }[] } | null;

// Un post borrado conserva todos sus datos, pero se muestra solo que fue borrado (y sus respuestas siguen).
const postBaseView = (p: PostBaseRow) => {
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
    quoteId: p.quoteId,
    text: p.text,
    styleVersion: p.styleVersion.key.toString(36), // la clave de su versión de estilo (ver versions.ts)
    gallery: g && { at: g.at, items: g.items.map((it) => ({ ...it, file: files[it.id] })) },
    likeCount: p._count.likes,
    quoteCount: p._count.quotedBy,
    likedByMe: p.likes.length > 0,
  };
};

// Si el post cita a otro, va con el citado (`quote`); si el citado cita a su vez a otro, solo el @usuario de ese otro
// (`quote.quotesUser`). Un post borrado no muestra nada, tampoco su cita.
export const postView = (p: PostRow) => {
  const v = postBaseView(p);
  if (v.deleted || !p.quote) return v;
  const q = p.quote;
  const qv = postBaseView(q);
  return { ...v, quote: qv.deleted ? qv : { ...qv, quotesUser: q.quote ? q.quote.author.username : null } };
};
