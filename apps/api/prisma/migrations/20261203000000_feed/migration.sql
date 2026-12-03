-- Feed y recomendación (docs/feed.md): puntos de los posts, de qué post vino cada estilo, vector estético de cada versión,
-- lotes de "Para vos" e instantáneas de la feed sin cuenta.
-- Los vectores de las versiones que ya existen los calcula prisma/vectors.ts (npm run db:migrate lo corre después de
-- las migraciones): la fórmula es styleVector() de @soulnet/model. Hasta entonces quedan con "vectorVersion" 0.

-- Las feeds guardadas las llenaba el seed de desarrollo; ahora se arman solas.
DELETE FROM "FeedEntry";

-- CreateEnum
CREATE TYPE "FeedSource" AS ENUM ('following', 'yourStyles', 'popular', 'similar', 'fresh');

-- DropIndex
DROP INDEX "FeedEntry_feedId_position_idx";

-- AlterTable
ALTER TABLE "Post" ADD COLUMN     "points" DOUBLE PRECISION NOT NULL DEFAULT 0,
ADD COLUMN     "styleFromId" TEXT;

-- AlterTable
ALTER TABLE "Feed" ADD COLUMN     "batch" INTEGER NOT NULL DEFAULT 0,
ALTER COLUMN "updatedAt" SET DEFAULT CURRENT_TIMESTAMP;

-- AlterTable
ALTER TABLE "FeedEntry" DROP CONSTRAINT "FeedEntry_pkey",
ADD COLUMN     "batch" INTEGER NOT NULL,
ADD COLUMN     "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
ADD COLUMN     "shownAt" TIMESTAMP(3),
ADD COLUMN     "sources" "FeedSource"[] NOT NULL DEFAULT ARRAY[]::"FeedSource"[],
ADD CONSTRAINT "FeedEntry_pkey" PRIMARY KEY ("feedId", "batch", "position");

-- AlterTable
ALTER TABLE "StyleVersion" ADD COLUMN     "vector" REAL[] NOT NULL DEFAULT ARRAY[]::REAL[],
ADD COLUMN     "vectorVersion" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "SavedStyle" ADD COLUMN     "fromPostId" TEXT;

-- CreateTable
CREATE TABLE "GlobalFeed" (
    "id" SERIAL NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "GlobalFeed_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "GlobalFeedEntry" (
    "feedId" INTEGER NOT NULL,
    "position" INTEGER NOT NULL,
    "postId" TEXT NOT NULL,

    CONSTRAINT "GlobalFeedEntry_pkey" PRIMARY KEY ("feedId","position")
);

-- CreateIndex
CREATE INDEX "Post_publishedAt_idx" ON "Post"("publishedAt");

-- CreateIndex
CREATE INDEX "Post_styleFromId_idx" ON "Post"("styleFromId");

-- CreateIndex
CREATE INDEX "FeedEntry_feedId_shownAt_idx" ON "FeedEntry"("feedId", "shownAt");

-- CreateIndex
CREATE INDEX "FeedEntry_createdAt_idx" ON "FeedEntry"("createdAt");

-- CreateIndex
CREATE INDEX "SavedStyle_fromPostId_idx" ON "SavedStyle"("fromPostId");

-- AddForeignKey
ALTER TABLE "Post" ADD CONSTRAINT "Post_styleFromId_fkey" FOREIGN KEY ("styleFromId") REFERENCES "Post"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "GlobalFeedEntry" ADD CONSTRAINT "GlobalFeedEntry_feedId_fkey" FOREIGN KEY ("feedId") REFERENCES "GlobalFeed"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "GlobalFeedEntry" ADD CONSTRAINT "GlobalFeedEntry_postId_fkey" FOREIGN KEY ("postId") REFERENCES "Post"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SavedStyle" ADD CONSTRAINT "SavedStyle_fromPostId_fkey" FOREIGN KEY ("fromPostId") REFERENCES "Post"("id") ON DELETE SET NULL ON UPDATE CASCADE;

