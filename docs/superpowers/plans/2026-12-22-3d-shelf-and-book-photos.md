# 3D shelf and book photos: Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Books on the shelf are 3D objects, and each reader can add their own front, spine and back photos.

**Architecture:** A `Book3D` component (five CSS 3D faces) replaces the flat images inside `BookSpine`, keeping its props. Photos are straightened in the browser and stored per reader on `UserWork`; reads fall back to the shared catalogue or generated art on `Work`.

**Tech Stack:** React 18, Tailwind 3, canvas 2D, Express, Prisma, sharp. No new dependencies.

**Spec:** `docs/superpowers/specs/2026-12-22-3d-shelf-and-book-photos-design.md`

## Global Constraints

- Front and back output 600x900 JPEG. Spine output 900 high, width 40 to 300.
- Book thickness at shelf size 26 to 64 px; default 36.
- Reduced motion turns all movement off.
- Drag to reorder, move buttons, remove button, language badge, filters and sorting keep working.
- No new public endpoint. Uploads stay under the user's own prefix and quota.
- `DATA_MODEL.md`, `openapi.yaml`, `TASKS.md` change with the code. No `console.log`.
- Backend tests run against a throwaway database, never the dev one.
- Done for every task: `npm run lint && npm run typecheck` in the package touched.

## Review Focus

- A sideways phone photo (EXIF orientation): the editor shows it upright and the output matches what was shown.
- A very large photo (48 MP): the editor stays usable; the source is scaled to at most 2400 px before warping (test in Task 3).
- Corners dragged into a bow-tie or a line: Save is disabled, nothing crashes (test in Task 3).
- A second reader of the same book never sees the first reader's photos (test in Task 1).
- A photo URL that fails to load: that face falls back to the generated one (Task 4).

---

### Task 1: Per-reader photos (backend)

**Files:**
- Modify: `backend/prisma/schema.prisma`, `backend/src/modules/library/library.service.ts`, `library.schema.ts`, `backend/src/modules/journal/journal.service.ts`, `docs/DATA_MODEL.md`, `docs/openapi.yaml`, `docs/TASKS.md` (new ticket T-134)
- Create: `backend/prisma/migrations/<stamp>_user_book_photos/migration.sql`
- Test: `backend/tests/book-photos.spec.ts`

**Interfaces:**
- Produces: `UserWork.coverImageUrl|spineImageUrl|backImageUrl: String?`. Work DTO gains `backImageUrl: string | null`; `coverImageUrl`/`spineImageUrl` mean "this reader's photo, else the shared art". `PATCH /works/:workId` accepts `backImageUrl`.

- [ ] **Step 1: Write failing tests**, two users adding the same `externalSource`/`externalId` book:
  - `one reader's photos are not seen by another`: A patches all three; B's `GET` shows the catalogue cover and `backImageUrl === null`.
  - `removing a photo returns to the shared art`: A patches `coverImageUrl: null`; A sees the catalogue cover again.
  - `an uploaded cover sent when adding a book is private`: `POST` with `coverImageSource: 'upload'`; B does not see it.
  - `the journal shows the reader's own cover`.
- [ ] **Step 2:** Run `npx playwright test --config=tests/playwright.config.ts book-photos`. Expected: FAIL.
- [ ] **Step 3: Implement.** Writes: in `updateWork`, the three fields go to `UserWork`; in `createWork`, `spineImageUrl` and an `upload` cover go to `UserWork`, a metadata cover still goes to `Work`. Reads: every place that returns a work's cover or spine to a reader (DTO, series siblings, journal) prefers the `UserWork` value.
- [ ] **Step 4: Migration.** Add the columns, then move existing uploads to their uploader and clear them from `Work`:

```sql
UPDATE "UserWork" uw SET "coverImageUrl" = w."coverImageUrl"
FROM "Work" w, "UploadedImage" i
WHERE w.id = uw."workId" AND i."userId" = uw."userId" AND i."publicUrl" = w."coverImageUrl";
UPDATE "Work" w SET "coverImageUrl" = NULL, "coverImageSource" = 'metadata'
WHERE EXISTS (SELECT 1 FROM "UploadedImage" i WHERE i."publicUrl" = w."coverImageUrl");
```

Repeat both statements for `spineImageUrl` (no `coverImageSource` change).
- [ ] **Step 5:** Run the new spec, then `npm run test`. Expected: PASS.
- [ ] **Step 6: Commit** `feat: keep each reader's book photos to themselves`

### Task 2: Processing by kind (backend)

**Files:** Modify `backend/src/modules/images/images.schema.ts`, `images.service.ts`, `docs/openapi.yaml`. Test `backend/tests/images.spec.ts`.

**Interfaces:**
- Produces: `POST /images/:imageId/process` body `{ kind?: 'cover'|'spine'|'back', crop?: {x,y,width,height} }`; `kind` defaults to `cover`, `crop` to the whole image.

- [ ] **Step 1: Failing tests** (real upload, then process): `a spine keeps its shape` (100x900 in, 100x900 out); `a very wide or thin spine is clamped` (500x900 gives width 300; 10x900 gives 40); `cover and back are 600x900`.
- [ ] **Step 2:** Run the images spec. Expected: FAIL.
- [ ] **Step 3: Implement.** Spine: `width = clamp(round(w * 900 / h), 40, 300)`, height 900.
- [ ] **Step 4:** Run the images spec. Expected: PASS.
- [ ] **Step 5: Commit** `feat: process spine and back photos in their own shapes`

### Task 3: Straightening (frontend, pure)

**Files:** Create `frontend/src/features/library/photos/homography.ts`, `homography.spec.ts`.

**Interfaces:**
- Produces:
  - `type Point = {x:number;y:number}`; `type Quad = [Point,Point,Point,Point]` (top-left, top-right, bottom-right, bottom-left, in source pixels)
  - `isUsableQuad(q: Quad): boolean` (convex, clockwise, area at least 400 px²)
  - `outputSize(q: Quad, kind: 'cover'|'spine'|'back'): {width:number;height:number}`
  - `warp(src: ImageData, q: Quad, width: number, height: number): ImageData` (inverse homography, bilinear)
  - `fitWithin(width: number, height: number, max = 2400): {width:number;height:number}`
  - `rotateQuad(q: Quad, width: number, height: number): Quad` (90° clockwise)

- [ ] **Step 1: Failing tests:** `square quad is an identity crop`; `a trapezoid's corners land on the output corners`; `bow-tie and collinear quads are unusable`; `spine output is 900 high and clamped 40..300`; `cover output is 600x900`; `8000x6000 fits to 2400x1800`; `rotating four times returns the quad`.
- [ ] **Step 2:** Run `npm run test -- homography`. Expected: FAIL.
- [ ] **Step 3: Implement.** Solve the 8x8 system by Gaussian elimination. `warp` must not need a DOM (build the result as a plain `{data,width,height}`).
- [ ] **Step 4:** Run the same. Expected: PASS. **Step 5: Commit** `feat: perspective straightening for book photos`

### Task 4: `Book3D`

**Files:** Create `frontend/src/features/shelves/book-geometry.ts`, `book-geometry.spec.ts`, `Book3D.tsx`; modify `frontend/src/index.css`.

**Interfaces:**
- Produces:
  - `bookDepth(spineRatio: number|null, pageCount: number|null|undefined, height: number): number`
  - `slotWidth(coverWidth: number, depth: number, angleDeg: number): number`
  - `<Book3D width height depth angle title author? color front? spine? back? backText? onSpineRatio? />`; images are URLs; `angle` is rotateY in degrees (0 front on, 90 spine on).

- [ ] **Step 1: Failing tests:** `spine ratio wins over page count`; `page count maps into 26..64` (0 gives 36 as unknown, 5000 gives 64); `no information gives 36`; `slotWidth at 0° is the cover width, at 90° the depth`.
- [ ] **Step 2:** Run `npm run test -- book-geometry`. Expected: FAIL.
- [ ] **Step 3: Implement** geometry, then the five faces. Generated spine and back use `color` with the title (back adds the first 200 characters of `backText`). A failed image shows the generated face. All transitions under `motion-safe:`.
- [ ] **Step 4:** Tests PASS. **Step 5: Commit** `feat: a 3D book component`

### Task 5: Book photos editor

**Files:** Create `photos/CornerEditor.tsx`, `photos/BookPhotos.tsx` under `features/library/`; modify `BookDetailPage.tsx`, `AddBookDialog.tsx`, `frontend/src/lib/api/images.ts`, `lib/api/types.ts`; delete `CoverPhotoUpload.tsx`. Test `frontend/e2e/book-photos.spec.ts`.

**Interfaces:**
- Consumes: Task 2's `kind`; Task 3; `Book3D`.
- Produces: `<BookPhotos title author pageCount workId urls={{front,spine,back}} onChange={(slot, url|null)=>void} />`; `useProcessImage` takes `{imageId, kind}`.

- [ ] **Step 1: Failing e2e test** `a reader adds a spine photo`: open a book, "Book photos", choose a file for Spine, "Use this photo", expect the spine image on the book page and after reload.
- [ ] **Step 2:** Run it. Expected: FAIL.
- [ ] **Step 3: Implement.** Three slots labelled Front, Spine, Back. File input `accept="image/jpeg,image/png,image/webp"`. Decode with `createImageBitmap(file, {imageOrientation: 'from-image'})`, scale with `fitWithin`, corners start at a 5% inset, each corner a focusable button moved by pointer or arrow keys (Shift for 10 px), "Rotate", live flat preview, "Use this photo" disabled unless `isUsableQuad`. Export JPEG 0.92, then upload, confirm, process. A turnable `Book3D` preview (drag, or a range input labelled "Turn the book").
- [ ] **Step 4:** Test PASS; check by hand with a tilted photo. **Step 5: Commit** `feat: four-corner book photo editor`

### Task 6: 3D shelf

**Files:** Modify `shelves/BookSpine.tsx`, `ShelfRow.tsx`, `ShelfSection.tsx`, `rack-layout.ts`, `index.css`. Test `shelves/rack-layout.spec.ts`.

**Interfaces:**
- Consumes: `Book3D`, `bookDepth`, `slotWidth`.
- Produces: `chunkByWidth(works: Work[], widthOf: (w: Work) => number, available: number, gap: number): Work[][]`, replacing `chunkWorks`/`computeBooksPerRack`.

- [ ] **Step 1: Failing tests:** `books fill a rack by their own widths`; `a book wider than the rack still gets one`; `no books gives one empty rack`; `unmeasured cabinet keeps 7 covers or 14 spines`.
- [ ] **Step 2:** Run `npm run test -- rack-layout`. Expected: FAIL.
- [ ] **Step 3: Implement.** Covers mode `angle=28`, spines mode `angle=90`. Hover and focus-within: tip forward and turn 18° further toward the reader (spines mode turns toward 60). Open: slide out to `angle=0`, call `onOpen` after 350 ms; immediately under reduced motion; ignore a second click meanwhile. One settle-in when a shelf first appears. Plank gets a top face and front lip. Leave room so the hover lift is not clipped by the row's `overflow-hidden`.
- [ ] **Step 4:** Tests PASS, then `npm run test && npm run test:e2e`.
- [ ] **Step 5:** Back up the dev database to the scratchpad, apply the migration to it, screenshot the shelf and editor at 1440 and 390 wide, check drag, keyboard move and reduced motion.
- [ ] **Step 6: Commit** `feat: 3D books on the shelves`
