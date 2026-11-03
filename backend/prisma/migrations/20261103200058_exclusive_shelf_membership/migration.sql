-- Exclusive shelf membership (SRS §15.2, Phase 14, T-115): a book can only
-- be on one custom shelf at a time. Earlier rounds left some UserWork rows
-- on more than one shelf (multi-shelf membership was a first-class feature
-- before this change) -- de-duplicate those down to one row each (keeping
-- whichever row was inserted first) before the unique constraint can be
-- added, since it would otherwise fail against the existing data.
DELETE FROM "ShelfWork" a
USING "ShelfWork" b
WHERE a."userWorkId" = b."userWorkId"
  AND a.ctid > b.ctid;

-- CreateIndex
CREATE UNIQUE INDEX "ShelfWork_userWorkId_key" ON "ShelfWork"("userWorkId");
