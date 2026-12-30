-- T-175: books found by catalogue and web searches, kept so the next search for them needs no outside call.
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

    CONSTRAINT "CatalogueBook_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "CatalogueBook_titleKey_authorKey_key" ON "CatalogueBook"("titleKey", "authorKey");
CREATE INDEX "CatalogueBook_isbn_idx" ON "CatalogueBook"("isbn");
CREATE INDEX "CatalogueBook_authorKey_idx" ON "CatalogueBook"("authorKey");
