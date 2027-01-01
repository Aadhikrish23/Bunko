-- Earlier finish dates, and who made an edition (from the standalone app of 2026-12-23). Additive only.
ALTER TABLE "UserWork" ADD COLUMN "earlierFinishes" TIMESTAMP(3)[] DEFAULT ARRAY[]::TIMESTAMP(3)[];
ALTER TABLE "Edition" ADD COLUMN "createdById" TEXT;
