-- The shared book catalogue (standalone T-175 to T-178): one table everybody reads, owned by no workspace. Additive only.
-- The trigram indexes of the standalone database are left out: they need an extension the module's schema may not see.
CREATE TABLE "CatalogueBook" (
    "id" TEXT NOT NULL,
    "titleKey" TEXT NOT NULL,
    "authorKey" TEXT NOT NULL,
    "isbn" TEXT,
    "title" TEXT NOT NULL,
    "authors" TEXT[],
    "language" TEXT,
    "firstPublishYear" INTEGER,
    "pageCount" INTEGER,
    "publisher" TEXT,
    "description" TEXT,
    "coverImageUrl" TEXT,
    "genres" TEXT[],
    "source" TEXT NOT NULL,
    "sourceId" TEXT NOT NULL,
    "confirmed" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lastCheckedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "workKey" TEXT,
    "languages" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
    "titleScript" TEXT,
    "ratingAvg" DOUBLE PRECISION,
    "ratingsCount" INTEGER NOT NULL DEFAULT 0,
    "readers" INTEGER NOT NULL DEFAULT 0,
    "wantToRead" INTEGER NOT NULL DEFAULT 0,
    "editionCount" INTEGER NOT NULL DEFAULT 0,
    "tier" TEXT,
    "quality" INTEGER NOT NULL DEFAULT 0,
    "titleSound" TEXT,
    "authorSound" TEXT,

    CONSTRAINT "CatalogueBook_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "CatalogueBook_titleKey_authorKey_key" ON "CatalogueBook"("titleKey", "authorKey");
CREATE UNIQUE INDEX "CatalogueBook_workKey_key" ON "CatalogueBook"("workKey");
CREATE INDEX "CatalogueBook_isbn_idx" ON "CatalogueBook"("isbn");
CREATE INDEX "CatalogueBook_authorKey_idx" ON "CatalogueBook"("authorKey");
CREATE INDEX "CatalogueBook_tier_idx" ON "CatalogueBook"("tier");
