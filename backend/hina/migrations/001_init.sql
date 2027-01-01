-- CreateEnum
CREATE TYPE "CoverImageSource" AS ENUM ('metadata', 'upload', 'generated');

-- CreateEnum
CREATE TYPE "ReadingStatus" AS ENUM ('WANT_TO_READ', 'READING', 'FINISHED', 'DID_NOT_FINISH');

-- CreateEnum
CREATE TYPE "EditionFormat" AS ENUM ('PHYSICAL', 'EPUB', 'PDF');

-- CreateEnum
CREATE TYPE "SessionStatus" AS ENUM ('ACTIVE', 'PAUSED', 'ENDED');

-- CreateEnum
CREATE TYPE "AnnotationKind" AS ENUM ('HIGHLIGHT', 'QUOTE');

-- CreateEnum
CREATE TYPE "NoteScope" AS ENUM ('BOOK', 'CHAPTER', 'SECTION', 'PAGE', 'PASSAGE', 'SESSION');

-- CreateEnum
CREATE TYPE "SoundtrackProvider" AS ENUM ('SPOTIFY', 'YOUTUBE', 'APPLE_MUSIC', 'SOUNDCLOUD');

-- CreateEnum
CREATE TYPE "SoundtrackTargetType" AS ENUM ('WORK', 'SHELF', 'GENRE', 'MOOD', 'SITUATION');

-- CreateEnum
CREATE TYPE "SyncEventType" AS ENUM ('SESSION_RECORDED', 'ANNOTATION_CREATED', 'ANNOTATION_UPDATED', 'ANNOTATION_DELETED', 'NOTE_CREATED', 'NOTE_UPDATED', 'NOTE_DELETED', 'BOOKMARK_CREATED', 'BOOKMARK_DELETED', 'PREFERENCE_SET');

-- CreateEnum
CREATE TYPE "SyncEventStatus" AS ENUM ('APPLIED', 'SKIPPED', 'CONFLICT', 'REJECTED');

-- CreateEnum
CREATE TYPE "SyncConflictResolution" AS ENUM ('SERVER', 'DEVICE');

-- CreateEnum
CREATE TYPE "TranslationStatus" AS ENUM ('PENDING', 'READY', 'FAILED');

-- CreateTable
CREATE TABLE "User" (
    "id" TEXT NOT NULL,
    "workspace_id" UUID NOT NULL DEFAULT (NULLIF(current_setting('app.workspace_id'::text, true), ''::text))::uuid,
    "email" TEXT NOT NULL DEFAULT '',
    "passwordHash" TEXT NOT NULL DEFAULT '',
    "displayName" TEXT NOT NULL,
    "currentRefreshTokenId" TEXT,
    "previousRefreshTokenId" TEXT,
    "previousRefreshTokenExpiresAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "User_pkey" PRIMARY KEY ("workspace_id","id")
);

-- CreateTable
CREATE TABLE "Author" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,

    CONSTRAINT "Author_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Series" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,

    CONSTRAINT "Series_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Work" (
    "id" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "seriesId" TEXT,
    "description" TEXT,
    "genres" TEXT[],
    "coverImageUrl" TEXT,
    "coverImageSource" "CoverImageSource" NOT NULL DEFAULT 'metadata',
    "spineImageUrl" TEXT,
    "originalLanguage" TEXT,
    "language" TEXT,
    "partsCount" INTEGER,
    "chaptersCount" INTEGER,
    "firstPublishYear" INTEGER,
    "pageCount" INTEGER,
    "publisher" TEXT,
    "externalSource" TEXT,
    "externalId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Work_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "WorkAuthor" (
    "workId" TEXT NOT NULL,
    "authorId" TEXT NOT NULL,

    CONSTRAINT "WorkAuthor_pkey" PRIMARY KEY ("workId","authorId")
);

-- CreateTable
CREATE TABLE "UserWork" (
    "id" TEXT NOT NULL,
    "workspace_id" UUID NOT NULL DEFAULT (NULLIF(current_setting('app.workspace_id'::text, true), ''::text))::uuid,
    "userId" TEXT NOT NULL,
    "workId" TEXT NOT NULL,
    "status" "ReadingStatus" NOT NULL DEFAULT 'WANT_TO_READ',
    "addedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "finishedAt" TIMESTAMP(3),
    "coverImageUrl" TEXT,
    "spineImageUrl" TEXT,
    "backImageUrl" TEXT,
    "details" JSONB,

    CONSTRAINT "UserWork_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Review" (
    "id" TEXT NOT NULL,
    "workspace_id" UUID NOT NULL DEFAULT (NULLIF(current_setting('app.workspace_id'::text, true), ''::text))::uuid,
    "userId" TEXT NOT NULL,
    "workId" TEXT NOT NULL,
    "rating" INTEGER,
    "body" TEXT,
    "isFavourite" BOOLEAN NOT NULL DEFAULT false,
    "rereadIntention" BOOLEAN NOT NULL DEFAULT false,
    "metadata" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Review_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Edition" (
    "id" TEXT NOT NULL,
    "workspace_id" UUID NOT NULL DEFAULT (NULLIF(current_setting('app.workspace_id'::text, true), ''::text))::uuid,
    "workId" TEXT NOT NULL,
    "publisher" TEXT,
    "language" TEXT,
    "format" "EditionFormat" NOT NULL,
    "isbn" TEXT,
    "pageCount" INTEGER,
    "chapterGraph" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Edition_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Copy" (
    "id" TEXT NOT NULL,
    "workspace_id" UUID NOT NULL DEFAULT (NULLIF(current_setting('app.workspace_id'::text, true), ''::text))::uuid,
    "userId" TEXT NOT NULL,
    "editionId" TEXT NOT NULL,
    "digitalFileId" TEXT,
    "acquiredAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Copy_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DigitalFile" (
    "id" TEXT NOT NULL,
    "workspace_id" UUID NOT NULL DEFAULT (NULLIF(current_setting('app.workspace_id'::text, true), ''::text))::uuid,
    "storageKey" TEXT NOT NULL,
    "originalName" TEXT NOT NULL,
    "mimeType" TEXT NOT NULL,
    "sizeBytes" INTEGER NOT NULL,
    "checksum" TEXT NOT NULL,
    "uploadedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "DigitalFile_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "UploadedImage" (
    "id" TEXT NOT NULL,
    "workspace_id" UUID NOT NULL DEFAULT (NULLIF(current_setting('app.workspace_id'::text, true), ''::text))::uuid,
    "userId" TEXT NOT NULL,
    "storageKey" TEXT NOT NULL,
    "publicUrl" TEXT NOT NULL,
    "originalName" TEXT NOT NULL,
    "mimeType" TEXT NOT NULL,
    "sizeBytes" INTEGER NOT NULL,
    "checksum" TEXT NOT NULL,
    "uploadedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "UploadedImage_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ReadingJourney" (
    "id" TEXT NOT NULL,
    "workspace_id" UUID NOT NULL DEFAULT (NULLIF(current_setting('app.workspace_id'::text, true), ''::text))::uuid,
    "userId" TEXT NOT NULL,
    "workId" TEXT NOT NULL,
    "canonicalPositionId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ReadingJourney_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ReadingPosition" (
    "id" TEXT NOT NULL,
    "workspace_id" UUID NOT NULL DEFAULT (NULLIF(current_setting('app.workspace_id'::text, true), ''::text))::uuid,
    "structuralId" TEXT,
    "chapterLabel" TEXT,
    "textAnchor" TEXT,
    "pageNumber" INTEGER,
    "confidence" DOUBLE PRECISION,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "updatedByDeviceId" TEXT,

    CONSTRAINT "ReadingPosition_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ReadingSession" (
    "id" TEXT NOT NULL,
    "workspace_id" UUID NOT NULL DEFAULT (NULLIF(current_setting('app.workspace_id'::text, true), ''::text))::uuid,
    "userId" TEXT NOT NULL,
    "journeyId" TEXT NOT NULL,
    "copyId" TEXT NOT NULL,
    "status" "SessionStatus" NOT NULL DEFAULT 'ACTIVE',
    "medium" "EditionFormat" NOT NULL,
    "startTime" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "endTime" TIMESTAMP(3),
    "durationSeconds" INTEGER,
    "startPosition" TEXT,
    "endPosition" TEXT,
    "reflection" TEXT,
    "device" TEXT,
    "pausedAt" TIMESTAMP(3),
    "pausedSeconds" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ReadingSession_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Annotation" (
    "id" TEXT NOT NULL,
    "workspace_id" UUID NOT NULL DEFAULT (NULLIF(current_setting('app.workspace_id'::text, true), ''::text))::uuid,
    "userId" TEXT NOT NULL,
    "copyId" TEXT NOT NULL,
    "sessionId" TEXT,
    "kind" "AnnotationKind" NOT NULL,
    "position" TEXT NOT NULL,
    "text" TEXT NOT NULL,
    "color" TEXT,
    "note" TEXT,
    "tags" TEXT[],
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Annotation_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Note" (
    "id" TEXT NOT NULL,
    "workspace_id" UUID NOT NULL DEFAULT (NULLIF(current_setting('app.workspace_id'::text, true), ''::text))::uuid,
    "userId" TEXT NOT NULL,
    "workId" TEXT NOT NULL,
    "copyId" TEXT,
    "sessionId" TEXT,
    "scope" "NoteScope" NOT NULL,
    "position" TEXT,
    "body" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Note_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Shelf" (
    "id" TEXT NOT NULL,
    "workspace_id" UUID NOT NULL DEFAULT (NULLIF(current_setting('app.workspace_id'::text, true), ''::text))::uuid,
    "userId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Shelf_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ShelfWork" (
    "shelfId" TEXT NOT NULL,
    "workspace_id" UUID NOT NULL DEFAULT (NULLIF(current_setting('app.workspace_id'::text, true), ''::text))::uuid,
    "userWorkId" TEXT NOT NULL,

    CONSTRAINT "ShelfWork_pkey" PRIMARY KEY ("shelfId","userWorkId")
);

-- CreateTable
CREATE TABLE "ShelfArrangement" (
    "id" TEXT NOT NULL,
    "workspace_id" UUID NOT NULL DEFAULT (NULLIF(current_setting('app.workspace_id'::text, true), ''::text))::uuid,
    "userId" TEXT NOT NULL,
    "tabKey" TEXT NOT NULL,
    "workIds" TEXT[],
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ShelfArrangement_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Soundtrack" (
    "id" TEXT NOT NULL,
    "workspace_id" UUID NOT NULL DEFAULT (NULLIF(current_setting('app.workspace_id'::text, true), ''::text))::uuid,
    "userId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "url" TEXT NOT NULL,
    "provider" "SoundtrackProvider" NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Soundtrack_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SoundtrackMapping" (
    "id" TEXT NOT NULL,
    "workspace_id" UUID NOT NULL DEFAULT (NULLIF(current_setting('app.workspace_id'::text, true), ''::text))::uuid,
    "userId" TEXT NOT NULL,
    "soundtrackId" TEXT NOT NULL,
    "targetType" "SoundtrackTargetType" NOT NULL,
    "targetKey" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SoundtrackMapping_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DeviceSession" (
    "id" TEXT NOT NULL,
    "workspace_id" UUID NOT NULL DEFAULT (NULLIF(current_setting('app.workspace_id'::text, true), ''::text))::uuid,
    "userId" TEXT NOT NULL,
    "deviceId" TEXT NOT NULL,
    "label" TEXT NOT NULL,
    "lastSeenAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lastSyncAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "DeviceSession_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SyncEvent" (
    "id" TEXT NOT NULL,
    "workspace_id" UUID NOT NULL DEFAULT (NULLIF(current_setting('app.workspace_id'::text, true), ''::text))::uuid,
    "userId" TEXT NOT NULL,
    "deviceId" TEXT NOT NULL,
    "clientEventId" TEXT NOT NULL,
    "type" "SyncEventType" NOT NULL,
    "payload" JSONB NOT NULL,
    "clientCreatedAt" TIMESTAMP(3) NOT NULL,
    "receivedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "status" "SyncEventStatus" NOT NULL,
    "detail" JSONB,
    "resolvedAt" TIMESTAMP(3),
    "resolution" "SyncConflictResolution",

    CONSTRAINT "SyncEvent_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Bookmark" (
    "id" TEXT NOT NULL,
    "workspace_id" UUID NOT NULL DEFAULT (NULLIF(current_setting('app.workspace_id'::text, true), ''::text))::uuid,
    "userId" TEXT NOT NULL,
    "copyId" TEXT NOT NULL,
    "position" TEXT NOT NULL,
    "label" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Bookmark_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "UserPreference" (
    "userId" TEXT NOT NULL,
    "workspace_id" UUID NOT NULL DEFAULT (NULLIF(current_setting('app.workspace_id'::text, true), ''::text))::uuid,
    "key" TEXT NOT NULL,
    "value" JSONB NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "updatedByDeviceId" TEXT,

    CONSTRAINT "UserPreference_pkey" PRIMARY KEY ("workspace_id","userId","key")
);

-- CreateTable
CREATE TABLE "AiConsent" (
    "userId" TEXT NOT NULL,
    "workspace_id" UUID NOT NULL DEFAULT (NULLIF(current_setting('app.workspace_id'::text, true), ''::text))::uuid,
    "semanticSearch" BOOLEAN NOT NULL DEFAULT false,
    "generative" BOOLEAN NOT NULL DEFAULT false,
    "translation" BOOLEAN NOT NULL DEFAULT false,
    "policyVersion" TEXT NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "AiConsent_pkey" PRIMARY KEY ("workspace_id","userId")
);

-- CreateTable
CREATE TABLE "ChapterTranslation" (
    "id" TEXT NOT NULL,
    "workspace_id" UUID NOT NULL DEFAULT (NULLIF(current_setting('app.workspace_id'::text, true), ''::text))::uuid,
    "userId" TEXT NOT NULL,
    "editionId" TEXT NOT NULL,
    "structuralId" TEXT NOT NULL,
    "targetLanguage" TEXT NOT NULL,
    "sourceHash" TEXT NOT NULL,
    "charCount" INTEGER NOT NULL,
    "status" "TranslationStatus" NOT NULL,
    "segmentsDone" INTEGER NOT NULL DEFAULT 0,
    "segmentsTotal" INTEGER NOT NULL,
    "text" TEXT NOT NULL DEFAULT '',
    "error" TEXT,
    "model" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ChapterTranslation_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "User_workspace_id_idx" ON "User"("workspace_id");

-- CreateIndex
CREATE UNIQUE INDEX "Work_externalSource_externalId_key" ON "Work"("externalSource", "externalId");

-- CreateIndex
CREATE UNIQUE INDEX "UserWork_workspace_id_userId_workId_key" ON "UserWork"("workspace_id", "userId", "workId");

-- CreateIndex
CREATE UNIQUE INDEX "Review_workspace_id_userId_workId_key" ON "Review"("workspace_id", "userId", "workId");

-- CreateIndex
CREATE INDEX "Edition_workspace_id_workId_idx" ON "Edition"("workspace_id", "workId");

-- CreateIndex
CREATE UNIQUE INDEX "Copy_digitalFileId_key" ON "Copy"("digitalFileId");

-- CreateIndex
CREATE INDEX "Copy_workspace_id_userId_idx" ON "Copy"("workspace_id", "userId");

-- CreateIndex
CREATE INDEX "DigitalFile_workspace_id_idx" ON "DigitalFile"("workspace_id");

-- CreateIndex
CREATE INDEX "UploadedImage_workspace_id_userId_idx" ON "UploadedImage"("workspace_id", "userId");

-- CreateIndex
CREATE UNIQUE INDEX "ReadingJourney_canonicalPositionId_key" ON "ReadingJourney"("canonicalPositionId");

-- CreateIndex
CREATE UNIQUE INDEX "ReadingJourney_workspace_id_userId_workId_key" ON "ReadingJourney"("workspace_id", "userId", "workId");

-- CreateIndex
CREATE INDEX "ReadingPosition_workspace_id_idx" ON "ReadingPosition"("workspace_id");

-- CreateIndex
CREATE INDEX "ReadingSession_workspace_id_userId_startTime_idx" ON "ReadingSession"("workspace_id", "userId", "startTime");

-- CreateIndex
CREATE INDEX "Annotation_workspace_id_userId_copyId_idx" ON "Annotation"("workspace_id", "userId", "copyId");

-- CreateIndex
CREATE INDEX "Annotation_sessionId_idx" ON "Annotation"("sessionId");

-- CreateIndex
CREATE INDEX "Note_workspace_id_userId_workId_idx" ON "Note"("workspace_id", "userId", "workId");

-- CreateIndex
CREATE INDEX "Note_sessionId_idx" ON "Note"("sessionId");

-- CreateIndex
CREATE UNIQUE INDEX "Shelf_workspace_id_userId_name_key" ON "Shelf"("workspace_id", "userId", "name");

-- CreateIndex
CREATE INDEX "ShelfWork_workspace_id_idx" ON "ShelfWork"("workspace_id");

-- CreateIndex
CREATE UNIQUE INDEX "ShelfWork_userWorkId_key" ON "ShelfWork"("userWorkId");

-- CreateIndex
CREATE UNIQUE INDEX "ShelfArrangement_workspace_id_userId_tabKey_key" ON "ShelfArrangement"("workspace_id", "userId", "tabKey");

-- CreateIndex
CREATE INDEX "Soundtrack_workspace_id_userId_idx" ON "Soundtrack"("workspace_id", "userId");

-- CreateIndex
CREATE INDEX "SoundtrackMapping_soundtrackId_idx" ON "SoundtrackMapping"("soundtrackId");

-- CreateIndex
CREATE UNIQUE INDEX "SoundtrackMapping_workspace_id_userId_targetType_targetKey_key" ON "SoundtrackMapping"("workspace_id", "userId", "targetType", "targetKey");

-- CreateIndex
CREATE UNIQUE INDEX "DeviceSession_workspace_id_userId_deviceId_key" ON "DeviceSession"("workspace_id", "userId", "deviceId");

-- CreateIndex
CREATE INDEX "SyncEvent_workspace_id_userId_status_idx" ON "SyncEvent"("workspace_id", "userId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "SyncEvent_workspace_id_userId_clientEventId_key" ON "SyncEvent"("workspace_id", "userId", "clientEventId");

-- CreateIndex
CREATE INDEX "Bookmark_workspace_id_userId_copyId_idx" ON "Bookmark"("workspace_id", "userId", "copyId");

-- CreateIndex
CREATE INDEX "ChapterTranslation_workspace_id_userId_editionId_idx" ON "ChapterTranslation"("workspace_id", "userId", "editionId");

-- CreateIndex
CREATE UNIQUE INDEX "ChapterTranslation_workspace_id_userId_editionId_structural_key" ON "ChapterTranslation"("workspace_id", "userId", "editionId", "structuralId", "targetLanguage");

-- AddForeignKey
ALTER TABLE "Work" ADD CONSTRAINT "Work_seriesId_fkey" FOREIGN KEY ("seriesId") REFERENCES "Series"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WorkAuthor" ADD CONSTRAINT "WorkAuthor_workId_fkey" FOREIGN KEY ("workId") REFERENCES "Work"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WorkAuthor" ADD CONSTRAINT "WorkAuthor_authorId_fkey" FOREIGN KEY ("authorId") REFERENCES "Author"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "UserWork" ADD CONSTRAINT "UserWork_workId_fkey" FOREIGN KEY ("workId") REFERENCES "Work"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Review" ADD CONSTRAINT "Review_workId_fkey" FOREIGN KEY ("workId") REFERENCES "Work"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Edition" ADD CONSTRAINT "Edition_workId_fkey" FOREIGN KEY ("workId") REFERENCES "Work"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Copy" ADD CONSTRAINT "Copy_editionId_fkey" FOREIGN KEY ("editionId") REFERENCES "Edition"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Copy" ADD CONSTRAINT "Copy_digitalFileId_fkey" FOREIGN KEY ("digitalFileId") REFERENCES "DigitalFile"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ReadingJourney" ADD CONSTRAINT "ReadingJourney_canonicalPositionId_fkey" FOREIGN KEY ("canonicalPositionId") REFERENCES "ReadingPosition"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ReadingSession" ADD CONSTRAINT "ReadingSession_journeyId_fkey" FOREIGN KEY ("journeyId") REFERENCES "ReadingJourney"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ReadingSession" ADD CONSTRAINT "ReadingSession_copyId_fkey" FOREIGN KEY ("copyId") REFERENCES "Copy"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Annotation" ADD CONSTRAINT "Annotation_copyId_fkey" FOREIGN KEY ("copyId") REFERENCES "Copy"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Annotation" ADD CONSTRAINT "Annotation_sessionId_fkey" FOREIGN KEY ("sessionId") REFERENCES "ReadingSession"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Note" ADD CONSTRAINT "Note_workId_fkey" FOREIGN KEY ("workId") REFERENCES "Work"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Note" ADD CONSTRAINT "Note_copyId_fkey" FOREIGN KEY ("copyId") REFERENCES "Copy"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Note" ADD CONSTRAINT "Note_sessionId_fkey" FOREIGN KEY ("sessionId") REFERENCES "ReadingSession"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ShelfWork" ADD CONSTRAINT "ShelfWork_shelfId_fkey" FOREIGN KEY ("shelfId") REFERENCES "Shelf"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ShelfWork" ADD CONSTRAINT "ShelfWork_userWorkId_fkey" FOREIGN KEY ("userWorkId") REFERENCES "UserWork"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SoundtrackMapping" ADD CONSTRAINT "SoundtrackMapping_soundtrackId_fkey" FOREIGN KEY ("soundtrackId") REFERENCES "Soundtrack"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Bookmark" ADD CONSTRAINT "Bookmark_copyId_fkey" FOREIGN KEY ("copyId") REFERENCES "Copy"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ChapterTranslation" ADD CONSTRAINT "ChapterTranslation_editionId_fkey" FOREIGN KEY ("editionId") REFERENCES "Edition"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
