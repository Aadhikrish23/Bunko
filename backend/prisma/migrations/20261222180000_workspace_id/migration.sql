-- workspace_id on every user table (Hina module contract). Standalone keeps one personal workspace
-- per user, whose id is the user's own id. Every step is safe to run a second time.
ALTER TABLE "User" ADD COLUMN IF NOT EXISTS "workspace_id" UUID;
ALTER TABLE "UserWork" ADD COLUMN IF NOT EXISTS "workspace_id" UUID;
ALTER TABLE "Review" ADD COLUMN IF NOT EXISTS "workspace_id" UUID;
ALTER TABLE "Copy" ADD COLUMN IF NOT EXISTS "workspace_id" UUID;
ALTER TABLE "UploadedImage" ADD COLUMN IF NOT EXISTS "workspace_id" UUID;
ALTER TABLE "ReadingJourney" ADD COLUMN IF NOT EXISTS "workspace_id" UUID;
ALTER TABLE "ReadingSession" ADD COLUMN IF NOT EXISTS "workspace_id" UUID;
ALTER TABLE "Annotation" ADD COLUMN IF NOT EXISTS "workspace_id" UUID;
ALTER TABLE "Note" ADD COLUMN IF NOT EXISTS "workspace_id" UUID;
ALTER TABLE "Shelf" ADD COLUMN IF NOT EXISTS "workspace_id" UUID;
ALTER TABLE "ShelfArrangement" ADD COLUMN IF NOT EXISTS "workspace_id" UUID;
ALTER TABLE "Soundtrack" ADD COLUMN IF NOT EXISTS "workspace_id" UUID;
ALTER TABLE "SoundtrackMapping" ADD COLUMN IF NOT EXISTS "workspace_id" UUID;
ALTER TABLE "DeviceSession" ADD COLUMN IF NOT EXISTS "workspace_id" UUID;
ALTER TABLE "SyncEvent" ADD COLUMN IF NOT EXISTS "workspace_id" UUID;
ALTER TABLE "Bookmark" ADD COLUMN IF NOT EXISTS "workspace_id" UUID;
ALTER TABLE "UserPreference" ADD COLUMN IF NOT EXISTS "workspace_id" UUID;
ALTER TABLE "AiConsent" ADD COLUMN IF NOT EXISTS "workspace_id" UUID;
ALTER TABLE "AiEmbedding" ADD COLUMN IF NOT EXISTS "workspace_id" UUID;
ALTER TABLE "ChapterTranslation" ADD COLUMN IF NOT EXISTS "workspace_id" UUID;
ALTER TABLE "ShelfWork" ADD COLUMN IF NOT EXISTS "workspace_id" UUID;
ALTER TABLE "DigitalFile" ADD COLUMN IF NOT EXISTS "workspace_id" UUID;
ALTER TABLE "ReadingPosition" ADD COLUMN IF NOT EXISTS "workspace_id" UUID;
ALTER TABLE "Edition" ADD COLUMN IF NOT EXISTS "workspace_id" UUID;

-- Backfill. Only rows without a workspace are touched.
UPDATE "User" SET "workspace_id" = "id"::uuid WHERE "workspace_id" IS NULL;
UPDATE "UserWork" t SET "workspace_id" = u."workspace_id" FROM "User" u WHERE t."userId" = u."id" AND t."workspace_id" IS NULL;
UPDATE "Review" t SET "workspace_id" = u."workspace_id" FROM "User" u WHERE t."userId" = u."id" AND t."workspace_id" IS NULL;
UPDATE "Copy" t SET "workspace_id" = u."workspace_id" FROM "User" u WHERE t."userId" = u."id" AND t."workspace_id" IS NULL;
UPDATE "UploadedImage" t SET "workspace_id" = u."workspace_id" FROM "User" u WHERE t."userId" = u."id" AND t."workspace_id" IS NULL;
UPDATE "ReadingJourney" t SET "workspace_id" = u."workspace_id" FROM "User" u WHERE t."userId" = u."id" AND t."workspace_id" IS NULL;
UPDATE "ReadingSession" t SET "workspace_id" = u."workspace_id" FROM "User" u WHERE t."userId" = u."id" AND t."workspace_id" IS NULL;
UPDATE "Annotation" t SET "workspace_id" = u."workspace_id" FROM "User" u WHERE t."userId" = u."id" AND t."workspace_id" IS NULL;
UPDATE "Note" t SET "workspace_id" = u."workspace_id" FROM "User" u WHERE t."userId" = u."id" AND t."workspace_id" IS NULL;
UPDATE "Shelf" t SET "workspace_id" = u."workspace_id" FROM "User" u WHERE t."userId" = u."id" AND t."workspace_id" IS NULL;
UPDATE "ShelfArrangement" t SET "workspace_id" = u."workspace_id" FROM "User" u WHERE t."userId" = u."id" AND t."workspace_id" IS NULL;
UPDATE "Soundtrack" t SET "workspace_id" = u."workspace_id" FROM "User" u WHERE t."userId" = u."id" AND t."workspace_id" IS NULL;
UPDATE "SoundtrackMapping" t SET "workspace_id" = u."workspace_id" FROM "User" u WHERE t."userId" = u."id" AND t."workspace_id" IS NULL;
UPDATE "DeviceSession" t SET "workspace_id" = u."workspace_id" FROM "User" u WHERE t."userId" = u."id" AND t."workspace_id" IS NULL;
UPDATE "SyncEvent" t SET "workspace_id" = u."workspace_id" FROM "User" u WHERE t."userId" = u."id" AND t."workspace_id" IS NULL;
UPDATE "Bookmark" t SET "workspace_id" = u."workspace_id" FROM "User" u WHERE t."userId" = u."id" AND t."workspace_id" IS NULL;
UPDATE "UserPreference" t SET "workspace_id" = u."workspace_id" FROM "User" u WHERE t."userId" = u."id" AND t."workspace_id" IS NULL;
UPDATE "AiConsent" t SET "workspace_id" = u."workspace_id" FROM "User" u WHERE t."userId" = u."id" AND t."workspace_id" IS NULL;
UPDATE "AiEmbedding" t SET "workspace_id" = u."workspace_id" FROM "User" u WHERE t."userId" = u."id" AND t."workspace_id" IS NULL;
UPDATE "ChapterTranslation" t SET "workspace_id" = u."workspace_id" FROM "User" u WHERE t."userId" = u."id" AND t."workspace_id" IS NULL;
UPDATE "ShelfWork" t SET "workspace_id" = s."workspace_id" FROM "Shelf" s WHERE t."shelfId" = s."id" AND t."workspace_id" IS NULL;
UPDATE "DigitalFile" t SET "workspace_id" = c."workspace_id" FROM "Copy" c WHERE c."digitalFileId" = t."id" AND t."workspace_id" IS NULL;
-- An upload never attached to a copy: the storage key names its owner (digital-files/<userId>/<fileId>).
UPDATE "DigitalFile" t SET "workspace_id" = u."workspace_id" FROM "User" u WHERE split_part(t."storageKey", '/', 2) = u."id" AND t."workspace_id" IS NULL;
UPDATE "DigitalFile" SET "workspace_id" = '00000000-0000-0000-0000-000000000000' WHERE "workspace_id" IS NULL;
UPDATE "ReadingPosition" t SET "workspace_id" = j."workspace_id" FROM "ReadingJourney" j WHERE j."canonicalPositionId" = t."id" AND t."workspace_id" IS NULL;
UPDATE "ReadingPosition" SET "workspace_id" = '00000000-0000-0000-0000-000000000000' WHERE "workspace_id" IS NULL;

-- Editions carry text read from a reader's own file, so each belongs to one workspace: first that of
-- its oldest copy, then that of the first reader who has the book.
UPDATE "Edition" e SET "workspace_id" = (
  SELECT c."workspace_id" FROM "Copy" c WHERE c."editionId" = e."id" ORDER BY c."acquiredAt", c."id" LIMIT 1
) WHERE e."workspace_id" IS NULL;
UPDATE "Edition" e SET "workspace_id" = (
  SELECT w."workspace_id" FROM "UserWork" w WHERE w."workId" = e."workId" ORDER BY w."addedAt", w."id" LIMIT 1
) WHERE e."workspace_id" IS NULL;
UPDATE "Edition" SET "workspace_id" = '00000000-0000-0000-0000-000000000000' WHERE "workspace_id" IS NULL;

-- Another reader's copy or translation of the same edition: they get their own copy of the edition row.
INSERT INTO "Edition" ("id", "workId", "publisher", "language", "format", "isbn", "pageCount", "chapterGraph", "createdAt", "workspace_id")
SELECT DISTINCT md5(e."id" || o."workspace_id"::text)::uuid::text, e."workId", e."publisher", e."language", e."format", e."isbn",
       e."pageCount", e."chapterGraph", e."createdAt", o."workspace_id"
  FROM "Edition" e
  JOIN (SELECT "editionId", "workspace_id" FROM "Copy" UNION SELECT "editionId", "workspace_id" FROM "ChapterTranslation") o
    ON o."editionId" = e."id" AND o."workspace_id" <> e."workspace_id"
ON CONFLICT ("id") DO NOTHING;
UPDATE "Copy" c SET "editionId" = md5(c."editionId" || c."workspace_id"::text)::uuid::text
  FROM "Edition" e WHERE e."id" = c."editionId" AND e."workspace_id" <> c."workspace_id";
UPDATE "ChapterTranslation" t SET "editionId" = md5(t."editionId" || t."workspace_id"::text)::uuid::text
  FROM "Edition" e WHERE e."id" = t."editionId" AND e."workspace_id" <> t."workspace_id";

ALTER TABLE "User" ALTER COLUMN "workspace_id" SET DEFAULT (NULLIF(current_setting('app.workspace_id'::text, true), ''::text))::uuid, ALTER COLUMN "workspace_id" SET NOT NULL;
ALTER TABLE "UserWork" ALTER COLUMN "workspace_id" SET DEFAULT (NULLIF(current_setting('app.workspace_id'::text, true), ''::text))::uuid, ALTER COLUMN "workspace_id" SET NOT NULL;
ALTER TABLE "Review" ALTER COLUMN "workspace_id" SET DEFAULT (NULLIF(current_setting('app.workspace_id'::text, true), ''::text))::uuid, ALTER COLUMN "workspace_id" SET NOT NULL;
ALTER TABLE "Copy" ALTER COLUMN "workspace_id" SET DEFAULT (NULLIF(current_setting('app.workspace_id'::text, true), ''::text))::uuid, ALTER COLUMN "workspace_id" SET NOT NULL;
ALTER TABLE "UploadedImage" ALTER COLUMN "workspace_id" SET DEFAULT (NULLIF(current_setting('app.workspace_id'::text, true), ''::text))::uuid, ALTER COLUMN "workspace_id" SET NOT NULL;
ALTER TABLE "ReadingJourney" ALTER COLUMN "workspace_id" SET DEFAULT (NULLIF(current_setting('app.workspace_id'::text, true), ''::text))::uuid, ALTER COLUMN "workspace_id" SET NOT NULL;
ALTER TABLE "ReadingSession" ALTER COLUMN "workspace_id" SET DEFAULT (NULLIF(current_setting('app.workspace_id'::text, true), ''::text))::uuid, ALTER COLUMN "workspace_id" SET NOT NULL;
ALTER TABLE "Annotation" ALTER COLUMN "workspace_id" SET DEFAULT (NULLIF(current_setting('app.workspace_id'::text, true), ''::text))::uuid, ALTER COLUMN "workspace_id" SET NOT NULL;
ALTER TABLE "Note" ALTER COLUMN "workspace_id" SET DEFAULT (NULLIF(current_setting('app.workspace_id'::text, true), ''::text))::uuid, ALTER COLUMN "workspace_id" SET NOT NULL;
ALTER TABLE "Shelf" ALTER COLUMN "workspace_id" SET DEFAULT (NULLIF(current_setting('app.workspace_id'::text, true), ''::text))::uuid, ALTER COLUMN "workspace_id" SET NOT NULL;
ALTER TABLE "ShelfArrangement" ALTER COLUMN "workspace_id" SET DEFAULT (NULLIF(current_setting('app.workspace_id'::text, true), ''::text))::uuid, ALTER COLUMN "workspace_id" SET NOT NULL;
ALTER TABLE "Soundtrack" ALTER COLUMN "workspace_id" SET DEFAULT (NULLIF(current_setting('app.workspace_id'::text, true), ''::text))::uuid, ALTER COLUMN "workspace_id" SET NOT NULL;
ALTER TABLE "SoundtrackMapping" ALTER COLUMN "workspace_id" SET DEFAULT (NULLIF(current_setting('app.workspace_id'::text, true), ''::text))::uuid, ALTER COLUMN "workspace_id" SET NOT NULL;
ALTER TABLE "DeviceSession" ALTER COLUMN "workspace_id" SET DEFAULT (NULLIF(current_setting('app.workspace_id'::text, true), ''::text))::uuid, ALTER COLUMN "workspace_id" SET NOT NULL;
ALTER TABLE "SyncEvent" ALTER COLUMN "workspace_id" SET DEFAULT (NULLIF(current_setting('app.workspace_id'::text, true), ''::text))::uuid, ALTER COLUMN "workspace_id" SET NOT NULL;
ALTER TABLE "Bookmark" ALTER COLUMN "workspace_id" SET DEFAULT (NULLIF(current_setting('app.workspace_id'::text, true), ''::text))::uuid, ALTER COLUMN "workspace_id" SET NOT NULL;
ALTER TABLE "UserPreference" ALTER COLUMN "workspace_id" SET DEFAULT (NULLIF(current_setting('app.workspace_id'::text, true), ''::text))::uuid, ALTER COLUMN "workspace_id" SET NOT NULL;
ALTER TABLE "AiConsent" ALTER COLUMN "workspace_id" SET DEFAULT (NULLIF(current_setting('app.workspace_id'::text, true), ''::text))::uuid, ALTER COLUMN "workspace_id" SET NOT NULL;
ALTER TABLE "AiEmbedding" ALTER COLUMN "workspace_id" SET DEFAULT (NULLIF(current_setting('app.workspace_id'::text, true), ''::text))::uuid, ALTER COLUMN "workspace_id" SET NOT NULL;
ALTER TABLE "ChapterTranslation" ALTER COLUMN "workspace_id" SET DEFAULT (NULLIF(current_setting('app.workspace_id'::text, true), ''::text))::uuid, ALTER COLUMN "workspace_id" SET NOT NULL;
ALTER TABLE "ShelfWork" ALTER COLUMN "workspace_id" SET DEFAULT (NULLIF(current_setting('app.workspace_id'::text, true), ''::text))::uuid, ALTER COLUMN "workspace_id" SET NOT NULL;
ALTER TABLE "DigitalFile" ALTER COLUMN "workspace_id" SET DEFAULT (NULLIF(current_setting('app.workspace_id'::text, true), ''::text))::uuid, ALTER COLUMN "workspace_id" SET NOT NULL;
ALTER TABLE "ReadingPosition" ALTER COLUMN "workspace_id" SET DEFAULT (NULLIF(current_setting('app.workspace_id'::text, true), ''::text))::uuid, ALTER COLUMN "workspace_id" SET NOT NULL;
ALTER TABLE "Edition" ALTER COLUMN "workspace_id" SET DEFAULT (NULLIF(current_setting('app.workspace_id'::text, true), ''::text))::uuid, ALTER COLUMN "workspace_id" SET NOT NULL;
ALTER TABLE "User" ALTER COLUMN "email" SET DEFAULT '', ALTER COLUMN "passwordHash" SET DEFAULT '';

-- Uniques and indexes per workspace.
DROP INDEX IF EXISTS "UserWork_userId_workId_key";
DROP INDEX IF EXISTS "Review_userId_workId_key";
DROP INDEX IF EXISTS "UploadedImage_userId_idx";
DROP INDEX IF EXISTS "ReadingJourney_userId_workId_key";
DROP INDEX IF EXISTS "ReadingSession_userId_startTime_idx";
DROP INDEX IF EXISTS "Annotation_userId_copyId_idx";
DROP INDEX IF EXISTS "Note_userId_workId_idx";
DROP INDEX IF EXISTS "Shelf_userId_name_key";
DROP INDEX IF EXISTS "ShelfArrangement_userId_tabKey_key";
DROP INDEX IF EXISTS "Soundtrack_userId_idx";
DROP INDEX IF EXISTS "SoundtrackMapping_userId_targetType_targetKey_key";
DROP INDEX IF EXISTS "DeviceSession_userId_deviceId_key";
DROP INDEX IF EXISTS "SyncEvent_userId_status_idx";
DROP INDEX IF EXISTS "SyncEvent_userId_clientEventId_key";
DROP INDEX IF EXISTS "Bookmark_userId_copyId_idx";
DROP INDEX IF EXISTS "AiEmbedding_userId_idx";
DROP INDEX IF EXISTS "AiEmbedding_sourceType_sourceId_key";
DROP INDEX IF EXISTS "ChapterTranslation_userId_editionId_idx";
DROP INDEX IF EXISTS "ChapterTranslation_userId_editionId_structuralId_targetLang_key";
ALTER TABLE "UserPreference" DROP CONSTRAINT IF EXISTS "UserPreference_pkey";
ALTER TABLE "UserPreference" ADD CONSTRAINT "UserPreference_pkey" PRIMARY KEY ("workspace_id", "userId", "key");
ALTER TABLE "AiConsent" DROP CONSTRAINT IF EXISTS "AiConsent_pkey";
ALTER TABLE "AiConsent" ADD CONSTRAINT "AiConsent_pkey" PRIMARY KEY ("workspace_id", "userId");
CREATE INDEX IF NOT EXISTS "User_workspace_id_idx" ON "User"("workspace_id");
CREATE UNIQUE INDEX IF NOT EXISTS "UserWork_workspace_id_userId_workId_key" ON "UserWork"("workspace_id", "userId", "workId");
CREATE UNIQUE INDEX IF NOT EXISTS "Review_workspace_id_userId_workId_key" ON "Review"("workspace_id", "userId", "workId");
CREATE INDEX IF NOT EXISTS "Edition_workspace_id_workId_idx" ON "Edition"("workspace_id", "workId");
CREATE INDEX IF NOT EXISTS "Copy_workspace_id_userId_idx" ON "Copy"("workspace_id", "userId");
CREATE INDEX IF NOT EXISTS "DigitalFile_workspace_id_idx" ON "DigitalFile"("workspace_id");
CREATE INDEX IF NOT EXISTS "UploadedImage_workspace_id_userId_idx" ON "UploadedImage"("workspace_id", "userId");
CREATE UNIQUE INDEX IF NOT EXISTS "ReadingJourney_workspace_id_userId_workId_key" ON "ReadingJourney"("workspace_id", "userId", "workId");
CREATE INDEX IF NOT EXISTS "ReadingPosition_workspace_id_idx" ON "ReadingPosition"("workspace_id");
CREATE INDEX IF NOT EXISTS "ReadingSession_workspace_id_userId_startTime_idx" ON "ReadingSession"("workspace_id", "userId", "startTime");
CREATE INDEX IF NOT EXISTS "Annotation_workspace_id_userId_copyId_idx" ON "Annotation"("workspace_id", "userId", "copyId");
CREATE INDEX IF NOT EXISTS "Note_workspace_id_userId_workId_idx" ON "Note"("workspace_id", "userId", "workId");
CREATE UNIQUE INDEX IF NOT EXISTS "Shelf_workspace_id_userId_name_key" ON "Shelf"("workspace_id", "userId", "name");
CREATE INDEX IF NOT EXISTS "ShelfWork_workspace_id_idx" ON "ShelfWork"("workspace_id");
CREATE UNIQUE INDEX IF NOT EXISTS "ShelfArrangement_workspace_id_userId_tabKey_key" ON "ShelfArrangement"("workspace_id", "userId", "tabKey");
CREATE INDEX IF NOT EXISTS "Soundtrack_workspace_id_userId_idx" ON "Soundtrack"("workspace_id", "userId");
CREATE UNIQUE INDEX IF NOT EXISTS "SoundtrackMapping_workspace_id_userId_targetType_targetKey_key" ON "SoundtrackMapping"("workspace_id", "userId", "targetType", "targetKey");
CREATE UNIQUE INDEX IF NOT EXISTS "DeviceSession_workspace_id_userId_deviceId_key" ON "DeviceSession"("workspace_id", "userId", "deviceId");
CREATE INDEX IF NOT EXISTS "SyncEvent_workspace_id_userId_status_idx" ON "SyncEvent"("workspace_id", "userId", "status");
CREATE UNIQUE INDEX IF NOT EXISTS "SyncEvent_workspace_id_userId_clientEventId_key" ON "SyncEvent"("workspace_id", "userId", "clientEventId");
CREATE INDEX IF NOT EXISTS "Bookmark_workspace_id_userId_copyId_idx" ON "Bookmark"("workspace_id", "userId", "copyId");
CREATE INDEX IF NOT EXISTS "AiEmbedding_workspace_id_userId_idx" ON "AiEmbedding"("workspace_id", "userId");
CREATE UNIQUE INDEX IF NOT EXISTS "AiEmbedding_workspace_id_sourceType_sourceId_key" ON "AiEmbedding"("workspace_id", "sourceType", "sourceId");
CREATE INDEX IF NOT EXISTS "ChapterTranslation_workspace_id_userId_editionId_idx" ON "ChapterTranslation"("workspace_id", "userId", "editionId");
CREATE UNIQUE INDEX IF NOT EXISTS "ChapterTranslation_workspace_id_userId_editionId_structural_key" ON "ChapterTranslation"("workspace_id", "userId", "editionId", "structuralId", "targetLanguage");
