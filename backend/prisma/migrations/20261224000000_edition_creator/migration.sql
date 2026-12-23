-- Editions are shared rows; one with no copy yet belongs to whoever made it. Null for older rows.
ALTER TABLE "Edition" ADD COLUMN "createdById" TEXT;
