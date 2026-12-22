# 3D shelf and book photos (design)

Approved by the owner in conversation on 2026-12-22. First part of the UI improvement on `feat/redesign`.

## Why

The bookcase looks static and flat, and uploading your own book photos works badly. Keep Bunko's
screens and features; make the books feel physical.

## Goals

- Books on the shelf are 3D objects with front, spine, back and page edges, and they move.
- A reader can add their own front, spine and back photos, straightened from a phone picture.

## Non-goals

Layout/navigation, settings, reader animation, statistics and journal (later parts, own designs).
No redesign of screens. No automatic book detection in photos. No three.js.

## Approaches

| Approach | Trade-off |
|---|---|
| CSS 3D transforms (**chosen**) | Keeps drag, keyboard and phone support; no new dependency; lighting is simulated |
| three.js, as in RoninArc | Truer light, but drag, keyboard and accessibility would be rebuilt |

Photos: four draggable corners with perspective straightening (**chosen**) over a rectangular crop,
which leaves angled photos crooked on a 3D book.

## Book photos

- Three slots: front, spine, back. JPEG, PNG or WebP; the file input offers the phone camera.
- Editor: four corners (pointer and arrow keys), rotate 90 degrees, preview of the flat result.
- Straightening happens in the browser (homography on a canvas); the flat JPEG goes through the
  existing upload-url and confirm flow, then `process` with `kind`.
- Output: front and back 600x900. Spine is 900 high, width from the dragged shape, 40 to 300.
- A turnable 3D preview shows the whole book.
- Used when adding a book by hand and from the book page.
- Fallbacks: no spine photo, the existing generated art, else colour and title; no back, colour with
  the title and the start of the synopsis.

## Per-user storage

`Work` rows are shared by every user who added the same catalogue book, and uploads are written
there today. Uploaded photos move to `UserWork` (`coverImageUrl`, `spineImageUrl`, `backImageUrl`,
all nullable). Reads return the user's photo, else the shared catalogue or generated art. Removing a
photo returns to the shared art. Catalogue covers and generated spines stay on `Work`.

Migration: an existing upload (`Work.coverImageSource = 'upload'`) on a book only one user has moves
to that user's row. Uploads on books several users share stay where they are, because the uploader
cannot be known.

## 3D shelf

- `Book3D`: a box of five faces (front, back, spine, top and fore-edge page blocks).
- Thickness comes from the spine photo's shape when there is one, else from page count (26 to 64 px
  at shelf size), else a default.
- Covers mode shows books turned slightly so the spine shows; Spines mode shows them spine out.
- Hover or focus: the book tips forward and turns toward the reader.
- Open: the book slides out and turns face on, then the existing quick-action window opens.
- Shelves load with one short settle-in. Reduced motion turns all movement off.
- Drag to reorder, move buttons, remove button, language badge, filters and sorting keep working.
- The painted plank gets real depth (top face and front lip). Colours change with the later
  layout part.

## Constraints

AGENTS.md: update `DATA_MODEL.md`, `openapi.yaml` and `TASKS.md` with the change; add tests; no new
public endpoint. Images stay under the user's own prefix and quota.

## Left to the builder

Component boundaries, exact timings and angles, preview rendering.
