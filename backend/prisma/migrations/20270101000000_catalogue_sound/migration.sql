-- T-178: title and author as sounds, so a search typed in one spelling scheme finds a book written in another
-- ("Vishnupuram" finds "Viṣṇupuram", "Sujatha" finds "Cujātā"). Filled by the catalogue import and by every save.
ALTER TABLE "CatalogueBook" ADD COLUMN "titleSound" TEXT, ADD COLUMN "authorSound" TEXT;
CREATE INDEX "CatalogueBook_titleSound_trgm_idx" ON "CatalogueBook" USING GIN ("titleSound" gin_trgm_ops);
CREATE INDEX "CatalogueBook_authorSound_trgm_idx" ON "CatalogueBook" USING GIN ("authorSound" gin_trgm_ops);
