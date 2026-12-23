-- Earlier times this reader finished the book, kept when they start it again.
ALTER TABLE "UserWork" ADD COLUMN "earlierFinishes" TIMESTAMP(3)[] NOT NULL DEFAULT ARRAY[]::TIMESTAMP(3)[];
