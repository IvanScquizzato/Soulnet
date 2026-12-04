-- La última feed de cada usuario va del lote "firstBatch" al lote "batch" (docs/feed.md, "Cuando no quedan posts nuevos").
ALTER TABLE "Feed" ADD COLUMN "firstBatch" INTEGER NOT NULL DEFAULT 0;
UPDATE "Feed" SET "firstBatch" = "batch";
