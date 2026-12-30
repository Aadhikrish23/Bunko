-- T-176: popularity, languages and tier for books imported in bulk, and trigram indexes so a substring lookup stays fast.
ALTER TABLE "CatalogueBook"
  ADD COLUMN "workKey" TEXT,
  ADD COLUMN "languages" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  ADD COLUMN "titleScript" TEXT,
  ADD COLUMN "ratingAvg" DOUBLE PRECISION,
  ADD COLUMN "ratingsCount" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN "readers" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN "wantToRead" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN "editionCount" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN "tier" TEXT;

CREATE UNIQUE INDEX "CatalogueBook_workKey_key" ON "CatalogueBook"("workKey");
CREATE INDEX "CatalogueBook_tier_idx" ON "CatalogueBook"("tier");

CREATE EXTENSION IF NOT EXISTS pg_trgm;
CREATE INDEX "CatalogueBook_titleKey_trgm_idx" ON "CatalogueBook" USING gin ("titleKey" gin_trgm_ops);
CREATE INDEX "CatalogueBook_authorKey_trgm_idx" ON "CatalogueBook" USING gin ("authorKey" gin_trgm_ops);
