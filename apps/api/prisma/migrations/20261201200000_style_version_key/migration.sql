-- Clave corta de cada versión de estilo (CLAUDE.md, "Versiones de estilo: se mandan una sola vez").
-- SERIAL le asigna una a cada versión que ya existe.
ALTER TABLE "StyleVersion" ADD COLUMN "key" SERIAL NOT NULL;

-- CreateIndex
CREATE UNIQUE INDEX "StyleVersion_key_key" ON "StyleVersion"("key");

-- La clave tampoco cambia nunca (el cliente guarda las versiones por clave).
CREATE OR REPLACE FUNCTION style_version_immutable() RETURNS trigger AS $$
BEGIN
  IF NEW."styleId" IS DISTINCT FROM OLD."styleId"
    OR NEW."key" IS DISTINCT FROM OLD."key"
    OR NEW."number" IS DISTINCT FROM OLD."number"
    OR NEW."name" IS DISTINCT FROM OLD."name"
    OR NEW."authorId" IS DISTINCT FROM OLD."authorId"
    OR NEW."basedOnId" IS DISTINCT FROM OLD."basedOnId"
    OR NEW."data" IS DISTINCT FROM OLD."data"
    OR NEW."createdAt" IS DISTINCT FROM OLD."createdAt" THEN
    RAISE EXCEPTION 'Una versión de estilo no se puede modificar';
  END IF;
  IF OLD."isPublic" AND NOT NEW."isPublic" THEN
    RAISE EXCEPTION 'Una versión pública no vuelve a ser privada';
  END IF;
  IF OLD."isPublic" AND NEW."publishedAt" IS DISTINCT FROM OLD."publishedAt" THEN
    RAISE EXCEPTION 'La fecha de publicación de una versión no cambia';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;
