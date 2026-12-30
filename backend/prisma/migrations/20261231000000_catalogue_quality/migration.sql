-- T-177: how much a record tells the reader (0-100), to pick between duplicates and order equal matches.
ALTER TABLE "CatalogueBook" ADD COLUMN "quality" INTEGER NOT NULL DEFAULT 0;
