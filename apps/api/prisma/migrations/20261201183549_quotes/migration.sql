-- AlterTable
ALTER TABLE "Post" ADD COLUMN     "quoteId" TEXT;

-- CreateIndex
CREATE INDEX "Post_quoteId_idx" ON "Post"("quoteId");

-- AddForeignKey
ALTER TABLE "Post" ADD CONSTRAINT "Post_quoteId_fkey" FOREIGN KEY ("quoteId") REFERENCES "Post"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Un post nunca se cita a sí mismo.
ALTER TABLE "Post" ADD CONSTRAINT "Post_not_self_quote" CHECK ("quoteId" <> "id");
