-- Búsqueda (docs/busqueda.md): el texto de los posts, los perfiles y los estilos sin acentos ni mayúsculas, los rasgos de
-- cada versión y el post de muestra de cada una.
-- Los rasgos de las versiones que ya existen los calcula prisma/vectors.ts (npm run db:migrate lo corre después de las
-- migraciones): la fórmula es styleTraits() de @soulnet/model. Hasta entonces quedan con "traitsVersion" 0.

CREATE EXTENSION IF NOT EXISTS unaccent;
CREATE EXTENSION IF NOT EXISTS pg_trgm;

-- Un texto en minúsculas, sin acentos y con un espacio en lugar de cada cosa que no es letra ni número. `unaccent` solo
-- es STABLE (su diccionario se podría cambiar); envuelta así se puede usar en columnas generadas y en índices. Si un día
-- cambian las reglas del diccionario, hay que rehacer las columnas y los índices que la usan. Los acentos se quitan
-- primero separándolos de su letra (como plainText() de @soulnet/model); el diccionario se ocupa del resto (ß, ø, œ…).
CREATE FUNCTION soulnet_plano(text) RETURNS text
  LANGUAGE sql IMMUTABLE STRICT PARALLEL SAFE
  AS $$ SELECT btrim(regexp_replace(lower(public.unaccent('public.unaccent'::regdictionary, normalize(regexp_replace(normalize($1, NFD), '[\u0300-\u036F]+', '', 'g'), NFC))), '[^[:alnum:]]+', ' ', 'g')) $$;

-- Los fragmentos { t, s, f? } de un post o de una bio, juntos.
CREATE FUNCTION soulnet_texto(jsonb) RETURNS text
  LANGUAGE sql IMMUTABLE STRICT PARALLEL SAFE
  AS $$ SELECT coalesce(string_agg(x.r ->> 't', '' ORDER BY x.n), '')
        FROM jsonb_array_elements(CASE WHEN jsonb_typeof($1) = 'array' THEN $1 ELSE '[]'::jsonb END) WITH ORDINALITY x(r, n) $$;

-- `simple`: los posts están en cualquier idioma.
CREATE FUNCTION soulnet_palabras(text) RETURNS tsvector
  LANGUAGE sql IMMUTABLE STRICT PARALLEL SAFE
  AS $$ SELECT to_tsvector('pg_catalog.simple'::regconfig, public.soulnet_plano($1)) $$;

-- ---------- posts ----------

ALTER TABLE "Post"
  ADD COLUMN "plainText" TEXT NOT NULL DEFAULT '',
  ADD COLUMN "hasPhotos" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN "hasVideos" BOOLEAN NOT NULL DEFAULT false;

UPDATE "Post" SET
  "plainText" = soulnet_texto("text"),
  "hasPhotos" = coalesce("gallery" -> 'items' @> '[{"type": "image"}]', false),
  "hasVideos" = coalesce("gallery" -> 'items' @> '[{"type": "video"}]', false);

ALTER TABLE "Post" ADD COLUMN "search" tsvector GENERATED ALWAYS AS (soulnet_palabras("plainText")) STORED;

CREATE INDEX "Post_search_idx" ON "Post" USING GIN ("search");

-- los posts de una versión, del más nuevo al más viejo (reemplaza al de la versión sola)
DROP INDEX "Post_styleVersionId_idx";
CREATE INDEX "Post_styleVersionId_publishedAt_idx" ON "Post"("styleVersionId", "publishedAt");

-- ---------- perfiles ----------

ALTER TABLE "User" ADD COLUMN "bioSearch" tsvector GENERATED ALWAYS AS (soulnet_palabras(soulnet_texto("bio"))) STORED;

CREATE INDEX "User_bioSearch_idx" ON "User" USING GIN ("bioSearch");
-- con un espacio adelante, "empieza una palabra con…" es LIKE '% …%'
CREATE INDEX "User_username_trgm" ON "User" USING GIN ((' ' || soulnet_plano("username")) gin_trgm_ops);
CREATE INDEX "User_displayName_trgm" ON "User" USING GIN ((' ' || soulnet_plano("displayName")) gin_trgm_ops);

-- ---------- estilos ----------

ALTER TABLE "StyleVersion"
  ADD COLUMN "traits" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  ADD COLUMN "traitsVersion" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN "sampleId" TEXT;

ALTER TABLE "StyleVersion" ADD CONSTRAINT "StyleVersion_sampleId_fkey" FOREIGN KEY ("sampleId") REFERENCES "Post"("id") ON DELETE SET NULL ON UPDATE CASCADE;

CREATE INDEX "StyleVersion_traits_idx" ON "StyleVersion" USING GIN ("traits");
CREATE INDEX "StyleVersion_sampleId_idx" ON "StyleVersion"("sampleId");
CREATE INDEX "Style_originalAuthorId_idx" ON "Style"("originalAuthorId");
CREATE INDEX "Style_name_trgm" ON "Style" USING GIN ((' ' || soulnet_plano("name")) gin_trgm_ops);
CREATE INDEX "StyleVersion_name_trgm" ON "StyleVersion" USING GIN ((' ' || soulnet_plano("name")) gin_trgm_ops);

-- el post de muestra de cada versión: el no borrado con más puntos que la usa
UPDATE "StyleVersion" v SET "sampleId" = b."id"
  FROM (SELECT DISTINCT ON ("styleVersionId") "styleVersionId", "id" FROM "Post" WHERE "deletedAt" IS NULL ORDER BY "styleVersionId", "points" DESC, "publishedAt" DESC, "id" DESC) b
  WHERE b."styleVersionId" = v."id";
