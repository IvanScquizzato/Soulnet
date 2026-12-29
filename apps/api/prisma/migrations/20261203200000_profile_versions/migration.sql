-- Versiones de perfil (docs/editor-de-perfil.md): una versión es de post o de perfil, un usuario puede tener puesta una
-- de perfil, y la bio pasa a ser texto con estilos.

-- CreateEnum
CREATE TYPE "VersionType" AS ENUM ('post', 'profile');

-- AlterTable: las versiones que ya existen son de post
ALTER TABLE "StyleVersion" ADD COLUMN     "type" "VersionType" NOT NULL DEFAULT 'post';

-- AlterTable
ALTER TABLE "User" ADD COLUMN     "profileVersionId" TEXT;

-- AddForeignKey
ALTER TABLE "User" ADD CONSTRAINT "User_profileVersionId_fkey" FOREIGN KEY ("profileVersionId") REFERENCES "StyleVersion"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- CreateIndex: cuántos perfiles usan una versión
CREATE INDEX "User_profileVersionId_idx" ON "User"("profileVersionId");

-- Las bios de antes (texto plano) pasan a un fragmento con el estilo Base; las vacías, a ninguno.
ALTER TABLE "User" ALTER COLUMN "bio" DROP DEFAULT;
ALTER TABLE "User" ALTER COLUMN "bio" TYPE JSONB USING
  CASE WHEN btrim("bio") = '' THEN '[]'::jsonb
  ELSE jsonb_build_array(jsonb_build_object('t', left(replace("bio", E'\r\n', E'\n'), 300), 's', 'base')) END;
ALTER TABLE "User" ALTER COLUMN "bio" SET DEFAULT '[]';

-- El tipo tampoco cambia nunca.
CREATE OR REPLACE FUNCTION style_version_immutable() RETURNS trigger AS $$
BEGIN
  IF NEW."styleId" IS DISTINCT FROM OLD."styleId"
    OR NEW."key" IS DISTINCT FROM OLD."key"
    OR NEW."number" IS DISTINCT FROM OLD."number"
    OR NEW."type" IS DISTINCT FROM OLD."type"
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
