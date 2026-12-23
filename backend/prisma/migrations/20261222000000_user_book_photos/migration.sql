-- Photos a reader uploads are theirs, not part of the shared book.
ALTER TABLE "UserWork" ADD COLUMN "coverImageUrl" TEXT, ADD COLUMN "spineImageUrl" TEXT, ADD COLUMN "backImageUrl" TEXT;

-- Existing uploads move to the reader who uploaded them.
UPDATE "UserWork" uw SET "coverImageUrl" = w."coverImageUrl"
FROM "Work" w, "UploadedImage" i
WHERE w.id = uw."workId" AND i."userId" = uw."userId" AND i."publicUrl" = w."coverImageUrl";
UPDATE "Work" w SET "coverImageUrl" = NULL, "coverImageSource" = 'metadata'
WHERE EXISTS (SELECT 1 FROM "UploadedImage" i WHERE i."publicUrl" = w."coverImageUrl");

UPDATE "UserWork" uw SET "spineImageUrl" = w."spineImageUrl"
FROM "Work" w, "UploadedImage" i
WHERE w.id = uw."workId" AND i."userId" = uw."userId" AND i."publicUrl" = w."spineImageUrl";
UPDATE "Work" w SET "spineImageUrl" = NULL
WHERE EXISTS (SELECT 1 FROM "UploadedImage" i WHERE i."publicUrl" = w."spineImageUrl");
