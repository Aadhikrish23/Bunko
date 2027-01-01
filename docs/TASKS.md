# Bunko — MVP Task Backlog

Tickets for Phases 1-7 (`SRS.md` §36.1; Phases 6-7 are the
fast-follow v1.1 phases per `IMPLEMENTATION_PLAN.md` §5-6). Work top-to-bottom
within a phase; do not start a later phase until the current one's
tickets are merged, unless a ticket's "Depends on" field says
otherwise. See `AGENTS.md` for how to pick up a ticket.

Format: **ID — Title** · Depends on · SRS refs, then description and
acceptance criteria.

---

## Phase 1 — Foundation

### T-001 — Repo scaffolding and tooling
Depends on: none · SRS: —

Initialise `backend/` (Express + TypeScript) and `frontend/` (Vite +
React) apps with strict TypeScript, ESLint, Prettier configured per
`CODING_STANDARDS.md`. Install Zod for validation.

- [x] `npm run lint`, `typecheck`, `test` scripts exist in both apps
- [x] Strict TS config in both apps
- [x] `backend/src/app.ts` assembles Express with a placeholder health
      check route (`GET /health`) — proves the base server runs
- [x] `.gitignore` covers `node_modules`, `.env`, build output

### T-001a — Playwright test harness
Depends on: T-001 · SRS: —

Set up `backend/tests/playwright.config.ts` and
`frontend/e2e/playwright.config.ts` per `docs/TESTING_STRATEGY.md` §2.

- [x] `npm run test` (backend) runs Playwright API tests against
      `GET /health` successfully as a smoke test
- [x] `npm run test:e2e` (frontend) runs a trivial Playwright browser
      test successfully as a smoke test
- [x] Both configs support headless CI execution

### T-001b — Swagger UI setup
Depends on: T-001 · SRS: §28

Wire `swagger-ui-express` to serve `docs/openapi.yaml` at
`GET /api/docs`, per `ARCHITECTURE.md` §7.

- [x] `/api/docs` renders the interactive Swagger UI from the YAML
      file directly (no build/codegen step)
- [x] `/api/openapi.yaml` serves the raw file for tooling

### T-002 — Local dev environment (Docker Compose)
Depends on: T-001 · SRS: §34

Docker Compose brings up Postgres 16, Redis, and MinIO with sane
defaults matching `.env.example`.

- [x] `docker compose up -d` starts all three services healthy
- [x] MinIO console reachable locally; bucket auto-created on startup

### T-003 — Database connection and Prisma setup
Depends on: T-002 · SRS: §27

Wire Prisma to Postgres; commit the initial schema from
`docs/DATA_MODEL.md` §2 as the first migration.

- [x] `npm run prisma:migrate` applies cleanly on a fresh DB
- [x] Schema matches `docs/DATA_MODEL.md` exactly

### T-004 — CI pipeline
Depends on: T-001 · SRS: —

GitHub Actions workflow running lint, typecheck, unit tests on every
PR (per `docs/TESTING_STRATEGY.md` §5, integration/e2e steps stubbed
until T-003 lands).

- [x] PR blocked from merging if any step fails
- [x] Runs on both `backend/` and `frontend/` independently (path filters)

### T-005 — Response envelope and global error handling
Depends on: T-003 · SRS: §30

Implement the success/error envelope from `API_SPEC.md` §3: a small
response-shaping helper used by every controller for success, and a
single global `errorHandler` middleware (registered last in `app.ts`,
per `CODING_STANDARDS.md` §5) for errors.

- [x] Every response (success or error) matches the envelope shape
- [x] Error codes match `API_SPEC.md` §4; no stack traces leak to client
- [x] `AppError` class exists (`code`, `message`, `statusCode`) for
      controllers/services to throw

### T-006 — User registration
Depends on: T-005 · SRS: §23, FR-001

`POST /auth/register` per `openapi.yaml`.

- [x] Password hashed with Argon2id, never returned in response
- [x] Duplicate email returns 409 `CONFLICT`
- [x] Unit + integration tests per `TESTING_STRATEGY.md`

### T-007 — Login and JWT issuance
Depends on: T-006 · SRS: §23, FR-002

`POST /auth/login` issuing short-lived access token + httpOnly refresh
cookie.

- [x] Wrong password returns 401, does not reveal whether email exists
- [x] Access token expires in 15 min (configurable)

### T-008 — Refresh token rotation
Depends on: T-007 · SRS: §23

`POST /auth/refresh`; each use invalidates the prior refresh token.

- [x] Reusing an already-rotated refresh token is rejected and logged
- [x] New access token issued on success

### T-009 — Auth middleware
Depends on: T-007 · SRS: §25

`authMiddleware` (`middleware/auth.ts`) that verifies the JWT and sets
`req.user`, applied explicitly on every route that needs it (see
`CODING_STANDARDS.md` §6 — there is no global framework guard).

- [x] Missing/invalid/expired token returns 401 `UNAUTHENTICATED`
- [x] `req.user.id` never derived from a client-supplied field

### T-010 — User profile endpoint
Depends on: T-009 · SRS: §23

Get/update the authenticated user's own profile.

- [x] Cannot fetch or modify another user's profile by ID

### T-011 — Observability baseline
Depends on: T-005 · SRS: §32

Structured JSON logging with a `requestId` correlated across a
request's lifecycle.

- [x] Every log line includes `requestId`, `userId` (if authenticated)
- [x] Errors logged with enough context to debug without reproducing

---

## Phase 2 — Book Management

### T-012 — Work/Author/Series schema and migration
Depends on: T-003 · SRS: §16, §27

- [x] Migration matches `DATA_MODEL.md`; `WorkAuthor` join table present

### T-013 — Work CRUD endpoints
Depends on: T-012, T-009 · SRS: §15, §16, FR-003

`POST/GET/PATCH/DELETE /works` per `openapi.yaml`.

- [x] All endpoints scoped to caller's `UserWork` rows
- [x] 404 (not 403) when accessing another user's work
- [x] `POST` with a matching `externalSource`+`externalId` reuses the
      existing `Work` row instead of creating a duplicate
      (`DATA_MODEL.md` §4)

### T-013a — External book metadata search (Open Library)
Depends on: T-012 · SRS: §16, `ARCHITECTURE.md` §11

`GET /metadata/search` proxying Open Library per `openapi.yaml`, so
adding a book can start from a search-and-pick flow instead of fully
manual entry.

- [x] Response shape matches `MetadataCandidate` regardless of
      provider (provider-agnostic, per `ARCHITECTURE.md` §11)
- [x] Open Library queried only on explicit user search, never
      re-queried automatically after a `Work` is created
- [x] Handles Open Library rate-limit/error responses gracefully
      (returns an empty list with a retryable error code, not a 500)
- [x] No API key/secret required or referenced anywhere in this ticket

### T-014 — Edition endpoints
Depends on: T-013 · SRS: §16

`POST /editions`; edition nested in `GET /works/:id` response.

- [x] `format` enum enforced (`PHYSICAL`/`EPUB`/`PDF`)

### T-015 — Copy endpoints
Depends on: T-014 · SRS: §16

`POST /copies` linking a user to an edition (+ optional digital file).

- [x] A copy cannot reference a `digitalFileId` already attached to a
      different copy

### T-016 — Shelf CRUD and assignment
Depends on: T-013 · SRS: §15

- [x] Shelf name unique per user
- [x] Assigning/removing a work from a shelf doesn't affect other shelves

### T-017 — Library search and filter
Depends on: T-013 · SRS: §18

`GET /works` with `q`, `status`, `shelfId` params per `openapi.yaml`.

- [x] Search matches title and author name (case-insensitive)
- [x] Combining filters (status + shelf) narrows correctly

---

## Phase 3 — Reading Tracking

### T-018 — ReadingJourney and ReadingPosition schema
Depends on: T-012 · SRS: §27, §11.2

- [x] One `ReadingJourney` per `(userId, workId)` pair (unique constraint)

### T-019 — Reading session state machine (backend)
Depends on: T-018, T-015 · SRS: §12.7

Implement `ACTIVE → PAUSED → ACTIVE → ENDED` transitions as described
in `SRS.md` §12.7.

- [x] Starting a session while one is `ACTIVE` for the user returns 409
- [x] State transitions match the diagram in SRS §12.7 exactly
- [x] Encodes the worked idle-timeout example from SRS §12.8 as a test

### T-020 — Idle-timeout auto-pause job
Depends on: T-019 · SRS: §12.8 steps 4-5

Background job (BullMQ) that pauses sessions idle beyond the
configured threshold, and ends sessions paused beyond the grace window.

- [x] Thresholds configurable via env vars, defaults match SRS (5
      min idle → pause, 15 min grace → end)
- [x] Test uses a mocked clock, not real sleeps

### T-021 — Session end + reflection
Depends on: T-019 · SRS: §12.9 steps 4-6, §12.10

`POST /reading-sessions/:id/end` — idempotent, accepts optional
`reflection`.

- [x] Calling `end` twice with the same payload does not error
- [x] Physical sessions require `endPosition` before ending (§12.9 step 4)

### T-022 — Journal endpoint
Depends on: T-021 · SRS: §12.5

`GET /journal`, paginated, optionally filtered by `workId`.

- [x] Ordered reverse-chronological by `startTime`
- [x] Same-day/same-book sessions remain separate records (§12.11)

### T-023 — Basic reading statistics
Depends on: T-021 · SRS: §19 (baseline only — full stats dashboard is Phase 7)

Minimum: total books read, total minutes read, current streak.

- [x] Numbers reconcile against a fixture set of known sessions

---

## Phase 4 — Digital Reading

### T-024 — File upload-url and confirm endpoints
Depends on: T-002, T-009 · SRS: §24, §38.2, §38.3

Two-step upload per `API_SPEC.md` §7.

- [x] Declared MIME type verified against actual file content on confirm
- [x] Upload rejected if it would exceed the user's quota (`DATA_MODEL.md` §5)
- [x] Signed URLs are time-limited

### T-025 — EPUB import and structural indexing
Depends on: T-024 · SRS: §11.6, §38.3

Implements the import-time indexing pipeline (SRS §11.6 steps 1-4) for
EPUB: parse spine/TOC, build `chapterGraph`, generate text anchors.

- [x] Malformed/malicious EPUB (script injection attempt) is neutralised,
      not executed, and does not crash the pipeline
- [x] `chapterGraph` stored on `Edition` matches the schema in `DATA_MODEL.md`

### T-026 — PDF import and page-fallback indexing
Depends on: T-024 · SRS: §11.6 step 5, §38.2

Handles the PDF variability risk (scanned pages, missing text layer)
with graceful degradation.

- [x] A scanned PDF with no text layer still imports, with mapping
      capability limited to page-fallback only (documented in response)

### T-027 — Reader manifest endpoint
Depends on: T-025, T-026, T-019 · SRS: §10, §11

`GET /editions/:id/reader-manifest` — signed file URL + resolved start
position + auto-started session, per `openapi.yaml`.

- [x] Auto-starts a `ReadingSession` per SRS §12.8 step 2

### T-028 — Frontend: EPUB reader (epub.js)
Depends on: T-027 · SRS: §10

- [x] Renders EPUB content, supports location-based navigation
- [x] Reports position updates on a debounced interval, not every scroll event

### T-029 — Frontend: PDF reader (pdf.js)
Depends on: T-027 · SRS: §10

- [x] Renders PDF content with page navigation
- [x] Handles the page-fallback-only case from T-026 gracefully in the UI

### T-030 — Automatic progress reporting
Depends on: T-028, T-029 · SRS: §12.8 step 3

`PATCH /reading-sessions/:id/progress` wired from both readers.

- [x] Debounced (not on every event) to avoid request flooding

### T-031 — Bookmarks (basic)
Depends on: T-028, T-029 · SRS: §10

Minimal manual bookmark within a digital edition (separate from
canonical position).

- [x] User can set/jump to a bookmark within their own copy only

---

## Phase 5 — Unified Physical/Digital Reading

### T-032 — Canonical mapping: structural ID and title match
Depends on: T-025, T-018 · SRS: §11.7 steps 1-2

- [x] Encodes the worked example from `SRS.md` §11.9 as a literal test case
- [x] Structural ID match always wins over title match when both are available

### T-033 — Text-anchor fingerprint matching
Depends on: T-032 · SRS: §11.6 step 4, §11.7 step 3

- [x] Fingerprint search returns a confidence proportional to match
      strength, per §11.8 ordering (never overrides a stronger structural signal)

### T-034 — Proportional/page fallback and confidence threshold
Depends on: T-033 · SRS: §11.7 steps 4-5, §11.8

- [x] Below-threshold confidence sets `requiresConfirmation: true` and
      does not auto-navigate

### T-035 — Resolve-position endpoint
Depends on: T-034 · SRS: §11

`POST /reading-journeys/:id/resolve-position` per `openapi.yaml`.

### T-036 — Frontend: low-confidence confirmation prompt
Depends on: T-035 · SRS: §11.4

- [x] Shows "We found a likely match near Chapter X. Continue here?"
      exactly when `requiresConfirmation` is true, per SRS §11.4

### T-037 — Manual position correction
Depends on: T-035 · SRS: §11.5

Endpoint + UI for the user to correct a mapped location; correction
stored to improve future mapping for that user's edition pair.

- [x] Correction is scoped to the user (does not affect other users'
      mappings)

### T-037a — OCR backfill for scanned PDFs
Depends on: T-026 · SRS: §11.6 step 1, §38.2

Pulled into Phase 5 as a requirement change (see SRS.md's Requirement
Change Policy → Change Log, 2026-09) — was previously deliberately out
of scope (T-026 chose graceful degradation instead). For a PDF with
`hasTextLayer: false` (`pdf-indexer.ts`), run OCR to produce a text
layer before the existing indexing pipeline (chapter graph, text
anchors) runs over it, rather than leaving every unit's `text` empty.

- [x] A scanned PDF with a bookmark outline gets real per-chapter OCR
      text (not just page-fallback navigation)
- [x] A scanned PDF with no outline gets real per-page OCR text
- [x] OCR runs as a background job (BullMQ), not inline in the
      request/response cycle — a large scanned book must not block
      opening the reader or time out the HTTP request
- [x] The scanned page image remains what the reader displays; OCR
      text is index-only (search/chapters/continuity anchors), per the
      chapter-extraction plan's scope decision — this ticket does not
      change T-026/T-029's rendering behavior
- [x] OCR failure/low-confidence output degrades gracefully back to
      T-026's existing page-fallback-only behavior, not a hard error
- [x] No OCR is attempted for a PDF that already has a text layer
      (`hasTextLayer: true` short-circuits before this ticket's code
      path, matching the existing check)

---

## Cross-Cutting Frontend Tickets (interleave with backend phases above)

### T-038 — Library UI (browse/add/search)
Depends on: T-013, T-017 · SRS: §15, §18, §29

- [x] Widescreen/4K responsive layout, 3D spine views, candidate preview info screen, multi-language filter dropdown

### T-039 — Physical session UX flow
Depends on: T-021 · SRS: §12.9

Implements the manual start/end flow described step-by-step in SRS
§12.9, including the chapter/position picker and forgotten-session
reminder (step 6).

- [x] Interactive start/pause/end physical session UI panel and position inputs

### T-040 — Digital session auto-start/pause integration
Depends on: T-027, T-020 · SRS: §12.8

Frontend reflects session state (Active/Paused/Ended) surfaced by the
backend without the user manually managing it, per §12.8.

- [x] Reader manifest auto-starts session, handles active session conflicts cleanly

### T-041 — Reflection prompt UI
Depends on: T-021 · SRS: §12.10

Non-blocking optional reflection field on session-end, matching the
flow diagram in SRS §12.10 exactly (skip must be one tap).

- [x] Non-blocking optional reflection modal with single-tap skip/submit

---

## Phase 6 — Annotations (Fast-Follow v1.1)

Scoped per `IMPLEMENTATION_PLAN.md` §5. The MVP reader already ships a
localStorage-only highlight/quote UI (`lib/annotations.ts`,
`AnnotationsDrawer.tsx`) as a stopgap — this phase gives it a real,
cross-device backend (same class of fix as the Shelves drag-order
bug) and adds the standalone-note and search capabilities SRS §13
describes that the stopgap never built. Depends on Phase 4 (reader)
and Phase 5 (location/structural-ID anchoring), both already shipped.

### T-042 — Annotation & Note data model
Depends on: T-011, T-032 · SRS: §13, §27

Adds the Highlight/Quote storage (one `Annotation` table with a `kind`
discriminator — the two share nearly every field per §13.2/§13.3) and
a separate `Note` table for standalone notes not anchored to a text
selection (book/chapter/section/page/passage/session-level per
§13.1). Both were deferred from `DATA_MODEL.md` §5 until now.
`position` follows the same "opaque string, format depends on medium"
convention already established by `ReadingSession.startPosition`.

- [x] `Annotation` model: kind (HIGHLIGHT\|QUOTE), copyId, sessionId?, position, text, color?, note?, tags[]
- [x] `Note` model: workId, copyId?, sessionId?, scope enum (BOOK\|CHAPTER\|SECTION\|PAGE\|PASSAGE\|SESSION), position?, body
- [x] Prisma migration generated and applied
- [x] `DATA_MODEL.md` updated (models moved out of §5's deferred list)

### T-043 — Annotation CRUD API (highlights & quotes)
Depends on: T-042 · SRS: §13.2, §13.3, §13.4

- [x] `POST /editions/:editionId/annotations` — resolves the copy from editionId+userId, same ownership pattern as `reader.service.ts`
- [x] `GET /editions/:editionId/annotations`
- [x] `PATCH /annotations/:id` (note/tags/color)
- [x] `DELETE /annotations/:id`
- [x] Ownership checked server-side on every route
- [x] `openapi.yaml` updated
- [x] Integration tests: create, list, update, delete, cross-user isolation

### T-044 — Standalone Note CRUD API
Depends on: T-042 · SRS: §13.1

- [x] `POST /works/:workId/notes` — scope required; `position` required unless scope is BOOK or SESSION
- [x] `GET /works/:workId/notes`
- [x] `PATCH /notes/:id`
- [x] `DELETE /notes/:id`
- [x] `openapi.yaml` updated
- [x] Integration tests

### T-045 — Annotation & note search
Depends on: T-043, T-044 · SRS: §13 (notes/highlights are only useful if findable at scale)

Postgres full-text search, scoped to the authenticated user's own
content only. Semantic/pgvector search is explicitly Phase 10 (SRS
§36.2) — not this ticket.

- [x] `GET /annotations/search?q=` across the user's highlights, quotes, and notes
- [x] `openapi.yaml` updated
- [x] Integration tests (correctness and cross-user isolation; relevance ranking is not a requirement here)

### T-046 — Migrate reader highlight/quote UI off localStorage
Depends on: T-043 · SRS: §13.2, §13.3, §13.4, §6.3 (manual override — edit/delete stays available)

Replaces `lib/annotations.ts`'s localStorage implementation with
T-043's API in both `FlowReaderPage.tsx` and `ReaderPage.tsx`, so
highlights/quotes follow the account across devices.

- [x] `lib/api/annotations.ts` React Query hooks (list/create/update/delete)
- [x] `AnnotationsDrawer.tsx` and both readers' `handleSaveHighlight` wired to the API
- [x] `lib/annotations.ts` (localStorage) removed once nothing references it
- [x] Loading/error/empty states in the drawer
- [x] Frontend tests updated; no regression in the create/edit/delete flow

### T-047 — Standalone note UI
Depends on: T-044 · SRS: §13.1

New UI surface — standalone notes aren't a highlight's margin note
(T-046 already covers that); this is the book/chapter/session-level
note §13.1 describes, with no required text selection.

- [x] "Add note" entry point in the reader (book-level, current-chapter-level) and in the physical session flow (session-level)
- [x] Notes list/edit/delete UI
- [x] Frontend tests

### T-048 — Annotation search UI
Depends on: T-045, T-046 · SRS: §13

- [x] Search box in `AnnotationsDrawer` hitting T-045's endpoint
- [x] Empty/no-results state
- [x] Frontend tests

### T-049 — Journal integration
Depends on: T-046, T-047 · SRS: §12.5, §13

Annotations and notes made during a session appear inline in that
session's journal entry, per the Phase 6 objective in
`IMPLEMENTATION_PLAN.md` §5.

- [x] `journal.service.ts` includes each session's linked annotations/notes (via `sessionId`)
- [x] `JournalPage.tsx` renders them inline per entry
- [x] Backend + frontend tests

---

## Phase 7 — Reviews & Reading Insights (Fast-Follow v1.1)

Scoped per `IMPLEMENTATION_PLAN.md` §6. Lets users rate/review
finished books (SRS §14) and replaces T-023's three-number baseline
with the real stats/trends picture SRS §19 describes. The plan itself
notes this phase is most useful once the MVP has real usage data —
nothing technically blocks starting now, but the analytics tickets
(T-053 onward) will read better against real session history than
fixtures alone.

### T-050 — Review & Rating schema
Depends on: none · SRS: §14

`Review` model: one per user per work, optional 1-5 `rating` (SRS §14's
"configurable scale, 5-star default" — MVP hardcodes 5; nullable
because SRS §14 lists rating, review text, favourite and reread
intention as independent actions), optional `body`, `isFavourite`,
`rereadIntention`, and an open `metadata` field for structured extras
(e.g. favourite character) per SRS §14's "other structured metadata"
line. Add to `DATA_MODEL.md` (removing it from the Phase 7+ deferred
list) and generate the Prisma migration in the same change, per
`AGENTS.md` §3.

- [x] `Review` model added to `schema.prisma` + migration
- [x] `DATA_MODEL.md` updated (schema block + relations list)
- [x] One review per `(userId, workId)` enforced at the DB level

### T-051 — Review & Rating CRUD API
Depends on: T-050 · SRS: §14

`GET/PUT/PATCH/DELETE /works/:workId/review` — singular, since there's
one review per user per work. `PUT` is create-or-replace (no separate
"rate" vs "review" endpoints, no "already reviewed" error), `PATCH`
partially updates an existing review, `GET` returns the caller's own
(404 when none).

- [x] Create, update, delete, and get-own-review endpoints
- [x] Authorisation scoped to the review's owner
- [x] `openapi.yaml` updated
- [x] Integration tests (CRUD, ownership isolation, the one-per-work constraint) — *`backend/tests/reviews.spec.ts`, run and passing (2026-10-22)*

### T-052 — Review & Rating UI
Depends on: T-051 · SRS: §14

Star-rating widget, review text, and favourite/reread toggles on
`BookDetailPage.tsx` — same "add a panel to the book detail page"
pattern as `ShelfAssignmentPanel`/`NotesPanel` (T-047).

- [x] Star rating input (1-5) with the caller's existing rating pre-filled
- [x] Review body textarea (create/edit/delete)
- [x] Favourite and reread-intention toggles
- [x] Frontend tests

### T-053 — Extended statistics service & API
Depends on: T-023 · SRS: §19.1

Replaces `BasicStatistics`'s three fields with the full SRS §19.1
list this phase is scoped to land: pages read (estimated for
reflowable formats per §19.3), total reading sessions, average
session duration, longest streak (current streak already exists —
T-023), and breakdowns by genre/author/language/format (all already
on `Work`/`Edition` — no new schema needed, just aggregation).

- [x] `getExtendedStatistics` computes every SRS §19.1 field
- [x] Breakdowns by genre, author, language, and format
- [x] `GET /statistics` response extended (`openapi.yaml` updated — note any field removed/renamed from the T-023 shape)
- [x] Fixture-based tests (numbers reconcile against a known session set, same bar T-023 set) — *`backend/tests/statistics.spec.ts`, run and passing (2026-10-22)*

### T-054 — Streak logic hardening
Depends on: T-023 · SRS: §19.1 (edge cases flagged in `IMPLEMENTATION_PLAN.md` §6)

`computeCurrentStreak` (`statistics.service.ts`) currently buckets
sessions by UTC calendar day via `toISOString().slice(0, 10)` — a
session just after local midnight but before UTC midnight (or vice
versa) can land on the wrong day, and DST transitions aren't
considered at all. Harden this before building trends on top of it.

Decision: the client sends its IANA zone as `?tz=` on each stats
request (default `UTC`, so T-023's behaviour is unchanged when it's
omitted) — no new `User.timezone` column. Sessions are bucketed into
local calendar dates via `Intl`, and all streak/trend arithmetic then
runs on those plain dates, so DST never enters the math
(`statistics/day-buckets.ts`). Trade-off: reading done while travelling
is bucketed by the zone in effect when the stats are viewed.

- [x] Day-bucketing uses a day boundary the user actually experiences, not a bare UTC slice (document the chosen approach — e.g. a user-level timezone field vs. request-supplied offset — since none exists in the schema yet)
- [x] Longest-streak calculation (new, for T-053) shares this same day-bucketing logic — not a second implementation
- [x] Tests covering a DST transition, a session just before/after local midnight, and a multi-day gap — *`backend/tests/statistics.spec.ts`, run and passing (2026-10-22)*

### T-055 — Time-based statistics views
Depends on: T-053 · SRS: §19.2

Daily/weekly/monthly/yearly/all-time aggregation of the T-053 metrics,
per SRS §19.2.

Decision: a separate `GET /statistics/trends?range=` endpoint (its
response is a bucket series, a different shape from `/statistics`).
daily = last 30 days, weekly = last 12 ISO weeks, monthly = last 12
months, yearly = first session's year to now, all-time = one bucket.

- [x] `GET /statistics/trends?range=daily|weekly|monthly|yearly|all-time` (or equivalent query param on the existing endpoint — pick one, document the choice)
- [x] Each range buckets correctly at its boundaries (reuses T-054's day-bucketing)
- [x] `openapi.yaml` updated
- [x] Tests across all five ranges — *`backend/tests/statistics.spec.ts`, run and passing (2026-10-22)*

### T-056 — Reading pace calculations
Depends on: T-053 · SRS: §19.3

Pages/hour and pages/session, computed only where SRS §19.3's "enough
reliable data exists" — for reflowable digital formats, uses an
estimated equivalent-progress figure rather than literal pages (same
spirit as the continuity engine's proportional-position fallback).

- [x] Pace fields return `null` rather than a misleading number when data is insufficient (define and document the threshold)
- [x] Reflowable-format progress uses an estimated-equivalent-pages figure, not a literal page count
- [x] Tests for both the "enough data" and "not enough data" paths — *`backend/tests/statistics.spec.ts`, run and passing (2026-10-22)*

### T-057 — Frontend stats dashboard
Depends on: T-053, T-055, T-056 · SRS: §19

Replaces `StatisticsPage.tsx`'s current three-number display with a
real dashboard: the extended metrics, the time-range views, and the
breakdowns, each as an appropriate chart/visualization rather than
bare numbers.

- [x] Extended metrics, breakdowns, and time-range views all rendered
- [x] Time-range selector (daily/weekly/monthly/yearly/all-time)
- [x] Loading/error/empty states (a new account with no sessions yet)
- [x] Frontend tests

---

## Phase 8 — Soundtrack (Future v2+)

Scoped per `IMPLEMENTATION_PLAN.md` §7 and SRS §17. Optional music
alongside reading — never a replacement for a streaming service
(§17.1), always off until the reader turns it on, and independent of
reading progress. SRS §38.4's risk (providers restricting playback or
API access) drives T-058's decision, which shapes everything after it.

### T-058 — Soundtrack provider abstraction (spike)
Depends on: none · SRS: §17.6, §38.4

Decision: Bunko plays music by embedding each provider's **official
embed player** for a playlist link the user pastes (Spotify, YouTube,
Apple Music, SoundCloud) — no API keys, no OAuth, no audio ever passing
through or stored on Bunko's servers (§17.6 "shall not store or
redistribute copyrighted music"). A link is parsed against a strict
host allowlist into `{ provider, embedUrl, capabilities }`; anything
else is rejected with a clear message (§38.4 "graceful fallback").
Full-account integrations (Spotify Web Playback SDK, Apple MusicKit)
need developer credentials and paid user accounts — deferred until a
real need justifies them.

- [x] URL → provider/embed parser with a strict host allowlist (arbitrary URLs never become iframes)
- [x] Per-provider capability flags (e.g. whether volume is controllable from Bunko or only in the provider's player — §17.7 "where permitted")
- [x] Decision recorded in `ARCHITECTURE.md`
- [x] Tests covering each provider's link shapes and the rejection cases — *`backend/tests/soundtracks.spec.ts`, run and passing (2026-10-22)*

### T-059 — Soundtrack & SoundtrackMapping schema
Depends on: T-058 · SRS: §17.2, §17.3

`Soundtrack` = one of the user's playlists (name, source URL,
provider). `SoundtrackMapping` = an association of a soundtrack with a
target — a book (`WORK`, §17.3's "dedicated soundtrack"), a `SHELF`, a
`GENRE`, a `MOOD`, or a reading `SITUATION` (§17.2) — one playlist per
target. Free-text keys (genre/mood/situation) are normalised
(trimmed, lowercased) so "Fantasy" and "fantasy" are one target.

- [x] Both models + migration; `DATA_MODEL.md` updated
- [x] One mapping per `(userId, targetType, targetKey)`; deleting a soundtrack removes its mappings
- [x] Deleting a shelf or removing a book from the library removes mappings that pointed at it

### T-060 — Soundtrack library & association API
Depends on: T-059 · SRS: §17.2, §17.4

- [x] `GET/POST /soundtracks`, `PATCH/DELETE /soundtracks/:id` (URL validated through T-058's parser); each soundtrack carries its mappings, so there's no separate mapping list endpoint
- [x] `PUT /soundtrack-mappings` (upsert by target), `DELETE /soundtrack-mappings/:id`
- [x] `WORK`/`SHELF` targets must belong to the caller; a soundtrack can only be mapped by its owner
- [x] `openapi.yaml` updated
- [x] Integration tests (CRUD, validation, ownership isolation) — *`backend/tests/soundtracks.spec.ts`, run and passing (2026-10-22)*

### T-061 — Automatic soundtrack resolution
Depends on: T-060 · SRS: §17.2, §17.3, §17.7

`GET /works/:workId/soundtrack` picks what "automatic" mode plays for a
book: its own soundtrack first, then a shelf it's on, then one of its
genres. Moods and situations aren't attributes of a book, so they're
manual picks in the player (T-064), not automatic inputs.

- [x] Precedence book → shelf → genre, deterministic within each tier; response says which association matched
- [x] `null` (not an error) when nothing matches
- [x] `openapi.yaml` updated
- [x] Integration tests for each tier and the no-match case — *`backend/tests/soundtracks.spec.ts`, run and passing (2026-10-22)*

### T-062 — Soundtracks page
Depends on: T-060 · SRS: §17.2, §17.4

A page to add/rename/remove playlists and associate them with genres,
shelves, moods (SRS §17.4's twelve defaults plus custom ones —
"configurable"), and reading situations.

- [x] Add a playlist by link, with the parser's error shown inline
- [x] Associate each playlist with moods, situations, genres, and shelves; remove associations
- [x] No third-party player loads until the reader explicitly previews a playlist (privacy: an embed contacts the provider)
- [x] Loading/error/empty states; frontend tests

### T-063 — Book soundtrack
Depends on: T-060, T-061 · SRS: §17.3

- [x] Panel on `BookDetailPage.tsx`: choose one of the reader's playlists as this book's soundtrack, or clear it
- [x] Shows what automatic mode would play when no book soundtrack is set, and why (shelf/genre)

### T-064 — Reader soundtrack player
Depends on: T-061 · SRS: §17.7

- [x] Toolbar entry in both readers opening a small player: enable/disable, automatic vs manual (pick a playlist, mood, or situation)
- [x] "Stop" ends playback immediately (unmounts the player); hiding the panel keeps music playing with a visible now-playing control
- [x] Volume from Bunko only where the provider permits it; otherwise the provider's own controls
- [x] Off by default; on/off and mode are per-device preferences (music on a laptop shouldn't start it on a phone)
- [x] Playback is independent of reading progress (page turns never interrupt or change it)
- [x] Frontend tests

---

## Phase 9 — Offline & Sync (Future v2+)

Scoped per `IMPLEMENTATION_PLAN.md` §8 and SRS §21 (plus FR-021/022,
E2E-007/008, and §30's sync-conflict copy). T-065 is the design ticket
the plan requires before the rest; everything after it implements that
decision.

### T-065 — Sync & conflict-resolution design
Depends on: none · SRS: §21.1, §21.2, §21.3

Decision (full rationale in `ARCHITECTURE.md` §13):

- **The server stays the source of truth.** Devices only diverge while
  offline; online writes keep going straight to the existing REST API.
- **Devices** get a client-generated id (`X-Device-Id` on every request)
  registered as a `DeviceSession`, so writes can be attributed to a device.
- **Offline writes become events** in a client outbox (IndexedDB), each
  with a client-generated id and timestamp, replayed in order through
  `POST /sync/events`. Every event is recorded in `SyncEvent`, unique per
  user + client event id, so a retried batch never applies twice.
  Entities created offline use client-generated UUIDs as their real ids,
  so later offline edits/deletes can reference them.
- **Per-type rules (§21.2):** sessions are **append-only** (an offline
  session uploads as a finished session and never conflicts);
  annotations, notes, and bookmarks **merge** (creates are unioned, edits
  apply field-by-field only if the server copy hasn't changed since the
  edit was made, deletes win over concurrent edits); preferences are
  **last-write-wins per key** by client timestamp; the canonical reading
  position goes to **user resolution** when it was moved by a different
  device while this one was offline and the two positions differ — both
  are kept and the reader chooses (§30: "This book was updated on another
  device. Choose which reading position to continue from.").
- **Offline reading:** a service worker serves the app shell offline; a
  reader explicitly downloads a book they own, which stores the file, its
  manifest, and its chapters in IndexedDB. Offline, the reader runs from
  that store with a local session, and its writes go to the outbox.
- **Not synced, by design:** whether music is playing on a device (the
  soundtrack on/off switch — device state, not a preference); `Tag`s
  (§21.1 lists them, but no tagging feature exists to sync).

- [x] Decision recorded in `ARCHITECTURE.md` §13
- [x] Every §21.1 item mapped to a mechanism (server-native, merged event, LWW preference, or out of scope with reason)

### T-066 — Sync schema
Depends on: T-065 · SRS: §21, §27.1

`DeviceSession`, `SyncEvent` (with conflict status/resolution), `Bookmark`
(server-side, replacing per-browser `localStorage`), `UserPreference`
(per-key LWW), and `ReadingPosition.updatedByDeviceId` (who last moved the
canonical position — what conflict detection needs).

- [x] Models + migration; `DATA_MODEL.md` updated
- [x] `SyncEvent` unique per `(userId, clientEventId)`

### T-067 — Server-synced bookmarks
Depends on: T-066 · SRS: §21.1 (bookmarks)

- [x] `GET/POST /editions/:editionId/bookmarks`, `DELETE /bookmarks/:id` (owner-scoped like annotations)
- [x] Both readers use it instead of `lib/bookmarks.ts`'s `localStorage`; existing local bookmarks are imported once rather than dropped
- [x] `openapi.yaml` updated; integration tests — *`backend/tests/bookmarks-preferences.spec.ts`, run and passing (2026-10-22)*

### T-068 — Synced preferences
Depends on: T-066 · SRS: §21.1, §21.2 (LWW for simple preferences), FR-021

- [x] `GET /preferences`, `PUT /preferences/:key` — applies only if the incoming client timestamp is newer than the stored one
- [x] Reader settings and soundtrack mode/volume/manual choice sync through it; the soundtrack on/off switch stays per-device (T-065)
- [x] `openapi.yaml` updated; integration tests for the LWW rule — *`backend/tests/bookmarks-preferences.spec.ts`, run and passing (2026-10-22)*

### T-069 — Sync event ingestion
Depends on: T-066, T-067, T-068 · SRS: §21.2, §21.3

- [x] `POST /sync/events`: ordered batch, per-event result (`APPLIED`/`SKIPPED`/`CONFLICT`/`REJECTED`/`DUPLICATE`), idempotent replay
- [x] Handlers: offline session (append-only), annotation/note/bookmark create/update/delete (merge rules), preference set (LWW)
- [x] All ownership checks the online endpoints make, made here too
- [x] `openapi.yaml` updated; integration tests (idempotency, each merge rule, cross-user isolation) — *`backend/tests/sync.spec.ts`, run and passing (2026-10-22)*

### T-070 — Reading-position conflicts
Depends on: T-069 · SRS: §21.2, §30, E2E-008

- [x] An offline session whose end position would overwrite a canonical position another device moved during that session is recorded as a conflict instead — nothing overwritten
- [x] `GET /sync/conflicts`, `POST /sync/conflicts/:id/resolve` (`SERVER` or `DEVICE`)
- [x] Integration tests for conflict / no-conflict / same-position / resolution — *`backend/tests/sync.spec.ts`, run and passing (2026-10-22)*

### T-071 — Device identity
Depends on: T-066 · SRS: §21

- [x] Client device id + `X-Device-Id` header on every request; `POST /sync/devices` registers it on sign-in
- [x] Canonical position writes record the device; `GET /sync/devices` lists the account's devices (Settings)

### T-072 — Offline app shell & sign-in
Depends on: none · SRS: §21.3, FR-022

- [x] Service worker (production builds) serving the app shell and built assets offline; API calls are never cached
- [x] Offline start: a failed session refresh due to *no network* (not a 401) keeps the last signed-in user, scoped to this device's offline data, and retries when the network returns
- [x] Signing out clears that user's offline data on this device (warning first if changes are still waiting to sync)

### T-073 — Offline book downloads
Depends on: T-072 · SRS: §21.3, FR-022, §25

- [x] `GET /editions/:id/download` (file URL without starting a reading session, unlike the reader manifest)
- [x] "Download for offline" / "Remove download" per digital edition; stores file, manifest, chapters, and an annotation snapshot in a per-user IndexedDB database
- [x] Shows device storage use; only the reader's own copies can be downloaded

### T-074 — Offline reader
Depends on: T-073, T-075 · SRS: §21.3

- [x] Both readers open a downloaded book with no network (file from the local store), resuming from the last local position
- [x] An offline reading session is recorded locally and queued as one event when it ends; a session left open (tab closed) is closed and queued on next start
- [x] Annotations, notes, and bookmarks made offline appear immediately and queue for sync

### T-075 — Client sync outbox
Depends on: T-069, T-071 · SRS: §21.3

- [x] IndexedDB outbox; flushes on reconnect, on start, and periodically while non-empty; holds back events tied to a still-open offline session
- [x] Visible status: offline / "N changes waiting to sync" / syncing
- [x] Refreshes affected data after a flush

### T-076 — Conflict resolution UI
Depends on: T-070, T-075 · SRS: §21.2, §30

- [x] After a sync, unresolved position conflicts prompt the reader with §30's copy and both positions (chapter, device, time)
- [x] Choosing one resolves it; dismissing keeps it pending for later
- [x] Frontend tests for the client-side pieces (outbox ordering/hold-back, device label, offline detection)

---

## Phase 10 — AI Layer (Future v2+)

Scoped per `IMPLEMENTATION_PLAN.md` §9, SRS §20, §38.5, and
`ARCHITECTURE.md` §8. The plan is explicit that privacy controls are
part of this phase, not polish after it.

### T-077 — AI architecture & data-processing design
Depends on: none · SRS: §20, §20.4, §38.5

Decision (full rationale in `ARCHITECTURE.md` §8 and the in-app
disclosure, mirrored in `docs/AI_DATA_POLICY.md`):

- **Two separate, opt-in consents, both off by default.** *Semantic
  search* runs entirely inside Bunko: a local embedding model in
  `ai-service` indexes the reader's own highlights, notes, and reviews
  into pgvector — nothing leaves Bunko's infrastructure. *Generated
  insights* (assistant answers, book summaries, reading insights,
  recommendations) send the minimum relevant excerpts of the reader's own
  data to Anthropic's Claude API and return an interpretation. Generated
  insights need semantic search on (they retrieve through it).
- **Revoking is real:** turning semantic search off deletes that user's
  embeddings; nothing is retained by Bunko from generation requests
  beyond the response shown.
- **Every generated output is labelled** as an AI interpretation, not a
  fact (§20.3), and grounded answers cite the notes they used.
- **Boundaries** (`ARCHITECTURE.md` §8): only the Express API talks to
  `ai-service`, over internal HTTP with a shared token; consent, auth,
  user-scoping, and a per-user daily generation cap live in Express.
  `ai-service` connects with its own least-privilege DB role.
- **Degrades cleanly:** with no `ai-service` configured, or no
  `ANTHROPIC_API_KEY` in it, the app reports the feature unavailable
  instead of failing.

- [x] Decision recorded in `ARCHITECTURE.md` §8 and `docs/AI_DATA_POLICY.md`
- [x] In-app disclosure text states what is processed, where, and how to revoke

### T-078 — AI consent schema & API
Depends on: T-077 · SRS: §20.4, §38.5

- [x] `AiConsent` model + migration (per user; semantic search, generated insights, policy version)
- [x] `GET /ai/status` (availability + consent), `PUT /ai/consent` — generated insights require semantic search; revoking semantic search deletes the user's embeddings
- [x] `openapi.yaml` updated
- [x] Integration tests — *`backend/tests/ai.spec.ts`, run and passing (2026-10-22)*

### T-079 — `ai-service` scaffold
Depends on: T-077 · SRS: §20

- [x] `ai-service/` (Python 3.12, FastAPI): config, internal-token auth, health, Postgres access, Dockerfile, compose service
- [x] Least-privilege DB role script (read-only on the content it needs, write only to its own table)
- [x] pytest suite for the pieces that need neither a database nor a model

### T-080 — Embedding index
Depends on: T-078, T-079 · SRS: §20.1

- [x] `AiEmbedding` table (pgvector, migration enables the extension) — one row per highlight/quote, note, and review, with a content hash
- [x] `ai-service` indexes a user incrementally (only new/changed content re-embedded; removed content dropped); purge on revoke
- [x] Express re-indexes after annotation/note/review changes (debounced, only with consent) and on first consent

### T-081 — Semantic search
Depends on: T-080 · SRS: §20.1 ("Show me the quotes I saved about courage")

- [x] `GET /ai/search?q=` (semantic-search consent required) → ranked excerpts with their book
- [x] "Search by meaning" option in the annotations drawer

### T-082 — Personal reading assistant
Depends on: T-080 · SRS: §20.1

- [x] `POST /ai/ask` — answers from the reader's own retrieved notes/highlights/reviews, cites them, says so when they don't cover the question
- [x] Assistant page; answers labelled as AI interpretations

### T-083 — "Summarize my thoughts on this book"
Depends on: T-082 · SRS: §20.1

- [x] `POST /ai/works/:workId/summary` from that book's highlights, notes, review, and sessions' reflections
- [x] Button on the book page; labelled output

### T-084 — Reading insights
Depends on: T-082 · SRS: §20.3

- [x] `POST /ai/insights` — patterns over genres, authors, pace, ratings, and recurring note themes, built from reading totals (sessions, minutes, days, books finished — queried by `ai-service` directly) plus a sample of notes
- [x] Shown on the assistant page with the §20.3 label

### T-085 — Recommendations
Depends on: T-082 · SRS: §20.2

- [x] `POST /ai/recommendations` — structured `{ title, author, reason }` items based primarily on the reader's own completed books, ratings, reviews, genres, and shelves; excludes books already in the library
- [x] Shown on the assistant page; each links to adding the book via the normal metadata search

### T-086 — AI settings & limits
Depends on: T-078 · SRS: §20.4, §38.5

- [x] Settings card with the two consents and the disclosure; revoking explains what's deleted
- [x] Per-user daily cap on generation requests (`AI_DAILY_GENERATION_LIMIT`), `RATE_LIMITED` past it
- [x] Frontend tests for the client-side pieces

---

## Phase 11 — AI Chapter Translation (Future v2+)

Added by requirement change (SRS §20.5 and its Change Log entry). Builds
on the chapter text extracted at import (§11.6, `Edition.chapterGraph`)
and on Phase 10's `ai-service`, consent model, and limits.

### T-087 — Translation requirement & data-processing design
Depends on: T-077 · SRS: §20.5, §25.4, §38.5

Decision:

- **A third consent, `translation`, off by default and independent of
  the other two.** It sends the book's own text (not the reader's notes)
  to the Claude API, which is a different category of data. It doesn't
  need semantic search.
- **Per chapter, on request.** Express splits the chapter at paragraph
  boundaries into segments of about 6,000 characters and a background
  job translates them one at a time through `ai-service`. Express sends
  the text, so `ai-service` gains no new database access.
- **Stored per user** (`ChapterTranslation`, keyed by user, edition,
  chapter, and language), never shared across users (§25.4). A
  `sourceHash` marks a translation stale if the chapter's text is
  re-extracted.
- **Limits:** chapters over 120,000 characters are refused with a clear
  message, and a daily character budget (`AI_DAILY_TRANSLATION_CHARS`,
  default 200,000) is charged when a translation is requested.
- **Target languages** come from a fixed list; the source language is
  detected by the model.

- [x] SRS §20.5 and Change Log entry
- [x] `docs/AI_DATA_POLICY.md` §3, `ARCHITECTURE.md` §8, and the in-app disclosure updated; `AI_POLICY_VERSION` bumped

### T-088 — Translation consent & schema
Depends on: T-087, T-078 · SRS: §20.5

- [x] `AiConsent.translation` + `ChapterTranslation` model + migration
- [x] `GET /ai/status` reports translation availability and consent; `PUT /ai/consent` accepts `translation`; turning it off deletes the user's translations
- [x] `openapi.yaml` updated
- [x] Integration tests — *`backend/tests/ai.spec.ts`, run and passing (2026-10-22)*

### T-089 — `ai-service` translation endpoint
Depends on: T-079 · SRS: §20.5

- [x] `POST /internal/translate` translates one segment into the target language, keeping paragraph breaks; the text is passed as data, never as instructions
- [x] Streams the response; a refusal, a cut-off reply, or a provider error surfaces as a clean failure
- [x] pytest coverage for the prompt and the error mapping

### T-090 — Translation jobs & API
Depends on: T-088, T-089 · SRS: §20.5, §25.2

- [x] Paragraph-boundary segmentation (pure, unit-tested in `backend/tests/segment-text.spec.ts`, passing)
- [x] `POST /ai/editions/:editionId/translations` (`{ structuralId, targetLanguage }`) checks consent, ownership of a copy, chapter length, and the daily budget, then queues a job; asking again for a ready, current translation returns it without re-charging
- [x] `GET /ai/editions/:editionId/translations?targetLanguage=` lists the caller's translations of that edition, with progress, staleness, and text
- [x] The BullMQ worker translates segment by segment, records progress, stops if consent is revoked, and marks failures with a message
- [x] `openapi.yaml` updated
- [x] Integration tests (consent, ownership, length limit, cross-user isolation) — *`backend/tests/ai.spec.ts`, run and passing (2026-10-22)*

### T-091 — Reader translation UI
Depends on: T-090 · SRS: §20.5

- [x] A Translate control in the flow reader: pick a language, translate the current chapter, see progress, and switch between original and translation
- [x] Translated chapters render in the same template, labelled as machine translation; highlighting is paused on translated text (annotations anchor to the original)
- [x] Consent off or service unavailable leads to a clear message with a link to Settings

### T-092 — Translation settings
Depends on: T-088 · SRS: §20.5, §38.5

- [x] Third toggle in the AI settings card with its disclosure; turning it off warns that saved translations are deleted
- [x] Frontend tests for the client-side pieces (consent rules, language list, paragraph-aware display helpers)

---

## Phase 12 — Library Assistant Chat (Future v2+)

Added by requirement change (SRS §20.6 and its Change Log entry). Reuses
the RoninArc AI module: its domain-neutral **core** is copied into
`backend/src/modules/assistant/`, and Bunko supplies a **books domain
pack** (`assistant/domains/books/`). Core files never import the pack or
Bunko's modules; only the composition root (`aiController.ts`) does.

### T-093 — Assistant requirement & design
Depends on: T-077 · SRS: §20.4, §20.6, §25

- [x] SRS §20.6 and Change Log entry; `docs/AI_DATA_POLICY.md` names NVIDIA NIM for the assistant; `AI_POLICY_VERSION` bumped
- [x] `ARCHITECTURE.md` §8: core vs. pack, provider registry, consent and cap at the composition root

### T-094 — Import the AI core
Depends on: T-093

- [x] Core copied into `backend/src/modules/assistant/`; compiles under Bunko's TypeScript settings with type-only fixes
- [x] Purity test: no core file imports `domains/` or Bunko's own modules (only the composition root may)
- [x] Request trace files are off by default (they contain the reader's library) and console output goes through one switchable core logger

### T-095 — Book vocabulary in the core
Depends on: T-094

- [x] Mechanical rename: `IntentTargetType.Game` → `Book`, `gameId`/`gameName` → `bookId`/`bookName`, `currentGame` → `currentBook`, library snapshot `games` → `books`

### T-096 — Providers, consent, cap, and API
Depends on: T-094 · SRS: §20.4, §20.6

- [x] Provider registry: `AI_PROVIDER` picks `nvidia`, `ollama`, or `mock`; adding a provider is one class plus one registry line
- [x] Chat requires generated-insights consent; every model call counts toward `AI_DAILY_GENERATION_LIMIT` (`LIMITED` reply past it)
- [x] `POST /assistant/chat`, `POST /assistant/reset` in Bunko's response envelope; `openapi.yaml` updated

### T-097 — Books pack skeleton
Depends on: T-095, T-096

- [x] Intents, capabilities, context providers (books, shelves, reviews), fuzzy title + author resolution
- [x] Planner and answer prompts, phrases, slang/typo normalisation ("TBR", "DNF'd", "finsihed")
- [x] Plan correction, grounding, and shaping: no unrequested changes, only named or referred-to books, one step per book

### T-098 — Library tools
Depends on: T-097

- [x] `add_book` (metadata search, best title + author match), `remove_book` (asks first), `update_status`

### T-099 — Review and note tools
Depends on: T-097

- [x] `create_review` (1–5 rating, optional text), `delete_review`, `add_note`

### T-100 — Shelf tools
Depends on: T-097

- [x] `create_shelf`, `add_to_shelf`, `remove_from_shelf`

### T-101 — Questions and recommendations
Depends on: T-097

- [x] `search_library`, `library_question` (answered from the reader's data), `recommend_books` (from their own to-read list and taste)

### T-102 — Assistant chat UI
Depends on: T-096 · SRS: §20.6

- [x] Chat replaces the Assistant page: message list, "which one?" choices, yes/no cards, clear conversation
- [x] Consent off, daily limit reached, and model unavailable each get a clear state; library views refresh after a change
- [x] *Superseded 2026-10-28 by T-112* — the dedicated `/assistant` page is gone; this UI now lives in the floating launcher's drawer. The criteria above (message list, choices, consent/limit/unavailable states) still hold, just in that new shell.

### T-103 — Tests
Depends on: T-098 – T-101

- [x] Mock books model (`AI_PROVIDER=mock`); API tests for every intent through `POST /assistant/chat`, each checking the database changed — *`backend/tests/assistant.spec.ts`, 21 passing*
- [x] Removal asks first; an unknown book is reported missing; a question never changes anything
- [x] Unit tests for title resolution and message normalisation

### T-104 — Undo
Depends on: T-103

- [x] "undo" puts back the last change (status, rating/review, notes, shelf moves, an added book); a removal can't be undone and says so

### T-105 — Black-box usability rounds
Depends on: T-102, T-104

- [x] A code-blind tester (a book-loving reader persona) scores the whole app; issues are fixed, design polish applied, and each round's issues and fixes logged in `docs/qa/blackbox-rounds.json` (source of truth; `blackbox-test-log.xlsx` is generated from it via `docs/qa/build_blackbox_log.py` and is currently stale as of round 10 -- no local Python available to regenerate it this session)
- [ ] Repeat until every score is at least 8/10 — 10 rounds completed (1-5 pre-existing, 6-10 this session, covering Phase 13: Shelves/Library merge, cover/spine upload, responsive rows+sort, the floating Assistant launcher, and the NVIDIA migration). 17 issues found and fixed across rounds 6-10 (R6-01–R6-07, R7-01, R8-01–R8-04, R9-01–R9-02, R10-01–R10-03), several of them genuine multi-layer bugs (e.g. R10-03's shelf-name truncation traced through both prompt behavior and a tool-execution helper). Round 10's scores: library_adding_finding_books 8, shelves_organizing 7, assistant_chat 6, notes_highlights_reviews 7, look_and_feel 9, speed_reliability 6, overall 7 — not yet all ≥8 (assistant_chat and speed_reliability are the lowest, both for reasons already diagnosed: assistant_chat's remaining gap is the inherent difficulty of 100%-reliable LLM title/entity parsing on compound edge cases, not a known-unfixed bug; speed_reliability's is R10-04, a slow AI call with no progress indicator, deliberately left as a future UX polish item rather than rushed). Continuing would mean further rounds in a later session.
  - Round 11 (2026-11-04, first round on Phase 14): scores 8/7/9/8/7/8/9/7, overall 8; 19 issues (R11-01–R11-19), 12 fixed in-round (incl. invisible new-shelf text, blank no-match filter, assistant casual phrasing, case-insensitive duplicate shelf names, Original-file loading overlay), 7 documented as by-design/inherent/backlog in `docs/qa/blackbox-rounds.json`.
  - Round 12 (2026-11-04): scores 7/8/8/7/8/7/9/7, overall 8; 11 issues (R12-01–R12-11), 6 fixed in-round (incl. the reader's single-page layout after returning from Original file — a StrictMode-disconnected ResizeObserver — the off-screen duplicate-shelf error, dropped ticked books in the bookcase search, highlight-colour discarding a note), the rest not reproduced / model-side / backlog.
  - Round 13 (2026-11-04, fresh-eyes): scores 8/8/8/7/8/8/9/7, overall 8; 14 issues (R13-01–R13-14), 8 fixed in-round (Original-file progress bar and slow-load message, stale book status after a session, field-specific validation messages, dead "+2 more", note overflow, toast, author-sort particles, stale shelf error); the rest backlog/inherent (incl. R13-04: editing a custom book's details needs an SRS/API change). Every score is now 7–9 with overall 8, but reading_experience and speed_reliability are still 7, so the "all ≥8" criterion stays open.

---

## Phase 13 — NVIDIA Migration, Shelves Merge & Assistant Launcher (Future v2+)

Added by requirement change (SRS Change Log, 2026-10-28), dictated by the
product owner in session. Ships as six sequenced PRs rather than one
change — see the plan this phase was drafted from for the full rationale.

### T-106 — Migrate ai-service generation (ask/summary/insights/recommendations) from Claude to NVIDIA NIM
Depends on: T-096

- [x] `ai-service/app/llm.py`'s `Llm` interface (`generate_json`, `generate_text`, `.available`, `.model`) now calls NVIDIA NIM's OpenAI-compatible chat-completions endpoint instead of Anthropic's Claude API
- [x] `generate_json` (used by `ask`/`summarize_work`/`insights`/`recommendations` in `features.py`) parses and retries once on malformed JSON rather than depending solely on strict JSON mode
- [x] `ai-service/requirements.txt` drops `anthropic`; `docker-compose.yml`'s `ai-service` env drops `ANTHROPIC_API_KEY`
- [x] `docs/ARCHITECTURE.md` §8, `docs/AI_DATA_POLICY.md` §2, and the in-app disclosure (`frontend/src/features/ai/ai-disclosure.ts`) name NVIDIA NIM instead of Claude for generated insights; `AI_POLICY_VERSION` bumped
- [x] `features.py`/`prompts.py` unchanged

### T-107 — Migrate chapter translation from Claude to NVIDIA NIM
Depends on: T-106, T-087 – T-092 · SRS: §20.5

- [x] `translate()`'s streamed-text path in `llm.py` calls NVIDIA NIM instead of Claude
- [x] `docs/AI_DATA_POLICY.md` §3 names NVIDIA NIM instead of Claude for chapter translation

### T-108 — Generic image-upload backend capability
Depends on: T-024

- [x] New module (`backend/src/modules/images/`) accepts image uploads via the existing upload-url/confirm pattern (`files.service.ts`'s shape), with its own MIME allowlist and magic-byte sniffing for JPEG/PNG/WebP — *`backend/tests/images.spec.ts`, `backend/tests/sniff-mime-type.spec.ts`, run and passing; full upload-url → PUT → confirm → public GET cycle verified manually against live MinIO*
- [x] Uploaded images resolve to a stable, publicly fetchable URL (not exposed by the existing `files` module, which has no read-URL capability today) — a `covers/` bucket prefix with anonymous read access
- [x] New `UploadedImage` Prisma model with its own storage-quota accounting, separate from the digital-file quota

### T-109 — Cover-photo crop/upscale and NVIDIA-generated spine/cover art
Depends on: T-108

- [x] A reader can upload a photo of a book's front and back cover; Bunko crops/extracts and upscales it for use as the book's cover — available both when adding a book (`AddBookDialog.tsx`) and afterward from the book's detail page (`BookDetailPage.tsx`'s "Change cover", added once round-6 black-box testing found the detail page had no cover-editing affordance at all; backend `PATCH /works/:workId` extended with `coverImageUrl`/`spineImageUrl`, `openapi.yaml` and a backend test updated to match)
- [x] When no cover or spine image is supplied, Bunko generates a spine image via NVIDIA NIM, titled in the book's own language
- [x] `Work.spineImageUrl` and `Work.coverImageSource` (`'metadata' | 'upload' | 'generated'`) added to the schema; `fillCoverInBackground`'s background auto-fill never overwrites an uploaded or generated cover
- [x] `docs/DATA_MODEL.md` and `docs/AI_DATA_POLICY.md` updated for the new fields and data flow

### T-110 — Merge Library into Shelves
Depends on: none · SRS: §15, §29.2

- [x] The `/library` route and its nav entry are removed; Shelves absorbs Library's status filters (its existing status-tabs already covered this), free-text search (its existing per-shelf filter already covered this), and "Add a book" entry point — verified live (registered a fresh account, added a book manually, confirmed it shows under "All books" and the matching status tab, filters correctly, and disappears from an unrelated status tab)
- [x] Offline fallback and first-run onboarding move from `LibraryPage` to `ShelvesPage`; `LibraryPage.tsx` deleted once absorbed
- [x] Found and fixed along the way: `components/ui/Input`'s `label` was never associated with its `<input>` (no `id`/`htmlFor` pairing unless a caller passed its own `id`, which almost none did) — a real accessibility gap across ~25 call sites, not just this page. Fixed with `useId()`.

### T-111 — Responsive shelf-row width and sort options
Depends on: T-110

- [x] The fixed 7-covers/14-spines-per-row cap is replaced by a measured value based on actual container width, recalculated on resize — `ShelvesPage.tsx`'s cabinet uses a callback ref (`setCabinetEl`) + `ResizeObserver` (a plain `useRef` + empty-deps effect was tried first and found broken: the cabinet doesn't exist on first mount while works/shelves are loading, so the effect captured a null ref and never re-observed once the real div appeared — verified live by resizing to 320px width and confirming the rack count actually increases, not just CSS wrapping)
- [x] Sort options (title, author, date added, status, rating) added alongside the existing manual drag-to-reorder; applying a sort persists through the same `shelf-order.ts`/server-arrangement stack as a manual reorder (`shelf-sort.ts`, unit-tested) — backend `GET/POST /works` extended with `addedAt`/`rating` (from `UserWork.addedAt` and `Review.rating`) since neither was exposed before; `openapi.yaml` and a backend test updated to match
- [x] Drag-and-drop and the keyboard/touch `MoveButtons` fallback keep working at every row width (unchanged code paths, re-verified live)
- [x] Bonus fix found while testing live: the "Add a book" button in the normal (non-empty-shelf) view was dead — T-110's Shelves/Library merge only wired `<AddBookDialog>` into the empty-state branch, not the main render path. Fixed in `ShelvesPage.tsx`.

### T-112 — Floating Assistant launcher
Depends on: T-102 · SRS: §20.6

- [x] The `/assistant` page and its nav entry are removed; a bottom-right floating launcher (`AssistantLauncher.tsx`) opens the chat as an overlay (`AssistantDrawer.tsx`) from anywhere except the reader — verified live at desktop width (420px panel, bottom-right) and mobile width (full-bleed bottom sheet with backdrop). Old `/assistant` links still work: `AssistantRedirect.tsx` opens the drawer and redirects to `/shelves`, via `AppShell`'s `openAssistant` passed through `useOutletContext`.
- [x] `Prose`/`AssistantTurn`/`Starters`/`ConsentGate` extracted from the old `AssistantChatPage.tsx` into their own files under `features/assistant/`; `thread.ts` and `lib/api/assistant.ts` (including the delayed `['works']` re-invalidation) are unchanged — only the shell around them moved into `AssistantDrawer.tsx`
- [x] Text only, no voice input (no new dependency added); SRS §20.6 updated to describe the launcher instead of "the Assistant page"

---

## Phase 14 — Shelves Redesign, Session Management & Reader Fixes

*Added 2026-11-03 by requirement change — the product owner reviewed the live app against seeded demo data and gave 6 rounds of feedback. See the SRS Change Log.*

### T-113 — Reading sessions: cancel and edit
Depends on: none

- [x] An active/open reading session can be cancelled (discarded without being logged), not just ended; `PhysicalSessionPanel.tsx` offers this alongside "End Session"
- [x] An already-logged session's minutes/date/position/reflection can be edited, not just deleted; `JournalPage.tsx` gets an edit action per entry alongside the existing delete

### T-114 — Reader: clarify "View Original," fix drag-to-turn-page
Depends on: none

- [x] Reproduced live with a real EPUB first, to confirm what's actually happening with page-turn-by-drag before changing anything — found that `useMouseEvents={false}` (set for R2-08, so mouse/touch select text instead of dragging) disables the library's own mouse drag page-by-page-wide, with no corner-only middle ground in `react-pageflip`
- [x] Small bottom-corner drag hotzones (`FlowReaderPage.tsx`) restore "grab the corner and pull it over" without reopening R2-08 — text elsewhere stays selectable; verified live (a clean drag turns the page, dragging through ordinary text still selects it)
- [x] "View Original" relabeled "Original Layout" (button, mobile menu, tooltip, and the file's own comment) — no longer collides with the Translate panel's own "— Original only —" (source-language) wording, and reads as a layout switch rather than a vague "original" without hovering
- [x] Fixed the separate pre-existing bug found while verifying the above (page turns silently stopping after the first one, by any method, reproduced with this ticket's other changes reverted via `git stash`): `disableFlipByClick` on `HTMLFlipBook` made `page-flip`'s internal corner-hit-test also gate `flipNext()`/`flipPrev()`'s own synthetic `flip()` call, not just real click/drag input. Since `useMouseEvents={false}` already fully covers the "clicking/dragging the page selects text instead" goal (R2-08), `disableFlipByClick` was both redundant and the actual cause — removed.

### T-115 — Exclusive shelf membership
Depends on: none

- [x] A book can be on at most one custom shelf at a time (schema constraint); adding it to a second shelf while already on one prompts to move it rather than silently allowing both
- [x] `ShelfAssignmentPanel.tsx` is single-select; the Assistant's shelf tool has the same move-not-duplicate behavior

### T-116 — Shelves page: always-visible multi-row view
Depends on: T-115

- [x] Every shelf (plus unshelved books) renders as its own row, always, instead of picking one tab to view
- [x] The status buttons (All books/Currently Reading/Want to Read/Finished) filter every row simultaneously; a row with zero matches after the filter is hidden

### T-117 — New Shelf creation moves into the bookcase
Depends on: T-116

- [x] "New Shelf" opens a new rack at the bottom of the bookcase with an inline name field, instead of a form at the top of the page

### T-118 — AddToShelfDialog: global search
Depends on: T-115

- [x] Searching from a shelf shows both library matches and external (not-yet-added) results, same split as the main Add-a-book dialog; picking an external result adds it to the library and shelf in one step
- [x] Renamed from "Add books" to "Search book"

### T-119 — Add-a-book flow simplification
Depends on: T-115

- [x] Status and shelf are both chosen in the same dialog as the initial add, in one submit
- [x] Adding a book no longer auto-opens the quick-action modal's "no copy yet" detour

---

## Phase 15 — Single Bookcase, One Reader, Page Translation & a Smarter Assistant

*Requirement change 2026-11-04 (SRS Change Log; §15.2, §20.5, §20.6, §29.4). Product-owner feedback after testing Phase 14.*

### T-120 — Shelves: one bookcase, Unshelved row, drag between rows, library search box
Depends on: T-116

- [x] The shelves are rows of one wooden bookcase, not separate cabinets
- [x] The "Unshelved" row is always shown; a book added without a shelf lands there
- [x] Dragging a book onto another row moves it (an exclusive-membership move), onto Unshelved takes it off its shelf; the page says what moved and offers Undo
- [x] The per-shelf "Search book" button and its dialog are removed
- [x] The header "Add a book" button becomes one search box: books in the library first, then books not yet in it (external search); picking one of those opens the add dialog on that book; a custom-book link is in the results

### T-121 — Reader: one reader, floating settings, page-and-selection translation
Depends on: T-114

- [x] The "Original file" view is removed (`/read/:id` redirects to the one reader); the dead PdfReader/EpubReader/ReaderPage/BookFlipWrapper are deleted
- [x] The reading theme changes the book's pages only, not the toolbar and bars around them
- [x] Reader Appearance and Translate are draggable floating panels (bottom sheets on a phone), position remembered
- [x] The page-corner drag zones sit on the book's own corners and are larger; grabbing one does not start a text selection; reader chrome text is not selectable
- [x] Translate this page (or spread): small requests, kept per reader (`POST /ai/editions/:id/translate-passage`), so turning back is free
- [x] Translate a selection from the selection popup
- [x] Chapter translation segments are ~1,500 characters (were 6,000); ai-service skips a model the account cannot use (NIM 404), and rejects a translation far shorter than its source (retries once)
- [x] An interrupted scanned-book read resumes from the pages it finished (and only those) instead of starting over
- [x] Scanned PDFs (no usable text layer) read into text again: OCR had failed on every page of books that draw their text as glyphs (two copies of the canvas library); it now renders through pdfjs's own canvas, saves progress every 20 pages so text appears as it is read, restarts a stalled run when the book is opened, and the reader shows "reading its pages into text: N of M" instead of blank pages
- [x] Root cause of "The AI service could not complete this request": a listed-but-unusable fallback model and a primary model too slow for long passages (not chapter size alone)

### T-122 — Assistant: book questions, chapter summaries, in the reader
Depends on: T-103

- [x] A question about a book ("tell me about X", "is X worth reading?") is answered by the model from verified facts about the book instead of being planned as a library search
- [x] "Summarize chapter N of this/that book" summarizes that chapter (`/internal/chapter-summary` on ai-service), under the translation (book-text) consent plus the generated-insights consent and daily allowance; stores nothing
- [x] The book page and the reader tell the Assistant which book "this book" is (`client.pageBookId`)
- [x] External book facts: a question about a book (owned or not), "who wrote X" for a book not in the library, and "something like X" look X up in the metadata catalogues (year, language, series, blurb; 8 s limit, cached) and hand the model only what the catalogue gives — the books pack's counterpart of RoninArc's game-database lookup
- [x] A reader's taste (loved / didn't finish / reading now) grounds "what should I read next?" suggestions
- [x] The compact Assistant launcher is available in the reader
- [x] Consent label and AI_DATA_POLICY updated (policy version 2026-11-04.1)

### T-123 — Black-box round 14 on Phase 15
Depends on: T-120, T-121, T-122

- [x] Round 14 run (scores 8/6/7/8/7/7/7/8/8/5, overall 7; 18 issues R14-01–R14-18); 12 fixed (incl. Tamil translation made fast and clean by switching translation to better models and rejecting garbled output, typo-tolerant library search, selection popup placement and visibility, undoable shelf removal, assistant "it" on a book page), the rest by design, not reproduced, or backlog — see `docs/qa/blackbox-rounds.json`

### T-124 — Black-box round 15 fixes (scores 7/6/6/7/8/7/7/5/8/5, overall 6)
Depends on: T-120, T-121, T-122

- [x] Sign out ends the session on the server (`POST /auth/logout` revokes the refresh token and clears its cookie); before, the cookie signed the browser straight back in on the next page load
- [x] Assistant: "it" is the book the reader last named or asked about (held or not), the page's book first; adding a book already held (typo, missing article) says so instead of creating a duplicate; factual questions about an owned book ("narrator of X", "how many pages") go to the model with the book's facts instead of a status reply; "add X and tell me what it is about" does both; "summarize the chapter <name>" and "this chapter" work (the reader sends the open chapter); logging a session by chat says it cannot rather than guessing a status; markdown shown as bold/italic; no quoting of book text
- [x] Catalogue search: Open Library's title search no longer waits on its slower free-text one, and cover lookups are capped at 1.5 s (searches ~3-4 s, were 4-7 s)
- [x] Reader: the "Mark as finished" bar overlays the book instead of taking its height (which re-flowed the pages and changed the count); the highlight popup only opens for text in the book and closes when the selection goes or the layout changes
- [x] Shelves: a new shelf goes at the bottom (`Shelf.createdAt`); sort can be reversed and the picker shows the current sort; bigger move arrows
- [x] Smaller: the custom-book form keeps what was searched for; the end-of-session field is marked required with a reason; the journal note sits under its quote; search by meaning shows the book and the best five; a missing synopsis is filled from the catalogues in the background

### T-125 — Black-box round 16 fixes (scores 7/5/4/8/7/7/6/6/8/6, overall 6)
Depends on: T-124

- [x] Book pages say what is known: first published, pages, publisher, genres, languages (new `Work.firstPublishYear/pageCount/publisher`; catalogue entries carry pages, publisher and subjects; older books are filled in the background; the assistant knows them)
- [x] Catalogue search: one entry per book (not per edition), no summaries or box sets, nothing that does not hold most of what was typed, a typo gets a second try on the rest of the title; uncached searches ~2-3 s
- [x] Assistant: a shelf named like a status ("Winter tbr") stays a shelf (the message as typed reaches the commands); "dnf X and started Y" and "finished X and Y" do every part; "what happens in <chapter title>" and "summarize the <title> chapter"; "remove the <shelf> shelf" says it can't; "what did I think of X" quotes the reader's own review; the whole waiting list in recommendations
- [x] Search by meaning only shows close matches (similarity at least 0.5 and near the best)
- [x] Smaller: the sidebar name updates after saving a profile; signing in returns to the page asked for; the shelf sort is remembered; "Back to search" keeps the query; the chapters list is a styled panel over the page; the finish prompt is a small pill; a note shows as a dotted underline and a quote as a solid one

### T-126 — Black-box round 17 fixes (scores 7/6/5/9/7/7/7/6/8/6, overall 7)
Depends on: T-125

- [x] Assistant: "who's the author of X and when ...", short shelf names, a garbled clause never becomes a shelf, new-shelf names keep their shorthand, a title one letter off a held book is that book, one unsupported part (logging a session) no longer costs the rest of the message, typos of "summarize", owned books use their own page count, a blank line between a list and the model's text
- [x] Catalogue search: the three fallback catalogues run together (10-14 s worst cases), an entry without an author loses to the same book with one; stored year is the earliest across entries, pages prefer Open Library, up to five genres
- [x] Frontend: series list shows each title once (at most eight), logging/editing a session confirms with a toast, quotes are double-underlined and notes thick-dotted, dialogs sit above the assistant, title sort ignores leading articles, the book quick-action popup carries the shelf picker, cover/spine slots stack, sign-in says what Bunko is for, queries stay fresh for 20 s, clearer Statistics labels

### T-127 — Black-box round 18 fixes (scores 8/6/6/8/8/7/8/6/9/6, overall 7)
Depends on: T-126

- [x] Assistant: "gave X 4 stars and make a note that ..." does both, an "ok" before a command of its own no longer answers a pending question, "undo that, I haven't ..." is an undo, "summarizing" chapter asks, "im dnf'ing", a plain note when nothing on the list matches the mood asked for
- [x] Catalogue search: every optional lookup is capped, Open Library is retried once, fallback-only answers are cached for 90 s, essays about a book and author-less duplicates are dropped, the earliest year wins (and a recent stored year is re-checked once)
- [x] Synopsis cleaner trims award lines, film tie-ins and review-quote walls; reader panels close each other; shelf chips tick at once; sort direction labels name the real order; the shelf filter forgives typos; the session-saved line fades

### T-128 — Black-box round 19 fixes (scores 8/6/6/8/6/7/8/5/9/5, overall 7)
Depends on: T-127

- [x] Assistant: a pronoun is never added as a book, "it" after a clause is the book that clause named, "favourite it", several books onto a brand-new shelf in one message, a reason after a command is ignored, "get rid of X", "undo all that, ...", two questions in one message, trilogy/sequel questions
- [x] Statistics and journal: pages logged by hand count (any format) and show as "p. N"
- [x] Catalogue search answered within 12 s (a typo gets the main catalogue's second try before the others are asked); ai-service gives a short passage a short patience per model
- [x] Shelves: the title sort ignores leading articles again (a lost regex backslash had broken it; tests added), a picked sort keeps its order on every rack, swapped letters count as one typo in filters
- [x] Synopsis taglines and film-cast banners trimmed; stale selection popup closed on chapter change; page locked behind dialogs

### T-129 — Black-box round 20 fixes (partial round; scores 8/6/7/7/8/8/7/–/9/6, overall 7)
Depends on: T-128

- [x] Catalogue search: Open Library always starts at once, the franchise check no longer adds its own wait, a thin answer from a keyed catalogue is joined with Open Library's; a swap of two letters is one typo ("the name of the wnid" finds the book); "Unknown" is no author; a search for a person lists her own books first
- [x] End Session form no longer jumps, "Just started" for a session under a minute, a session note confirms, the custom-book form asks for pages and first-published year

### T-130 — Black-box round 21 fixes (scores 8/8/7/9/8/8/9/6/9/8, overall 8)
Depends on: T-129

- [x] Privacy: all cached data is cleared on sign-in, sign-up and sign-out, so a second account on the same browser never sees the first one's library
- [x] Assistant: undo with any reason, a favourite rides on the rating, "mark it dnf" / "its a dnf" / "no, i meant ...", "im on page 50" answered honestly, two questions joined by a comma, mood recommendations also answered from the reader's taste (adult readers), the assistant knows it can favourite
- [x] Book page: a book without a cover shows the same stand-in everywhere as on its shelf; series named from sibling books; author records dropped from search; four-letter typo forgiven in the shelf filter

### T-131 — Black-box round 22 fixes (scores 8/6/6/9/8/7/8/5/9/6, overall 7)
Depends on: T-130

- [x] Assistant: compound "finished X, move Y to a shelf, mark Z dnf" (polite lead-ins, "move" as a clause start), favourite inside a rating clause, removal with a trailing reason, "and also" between questions, delete-shelf requests answered, a mood nothing on the list matches is answered by the model alone, undo of only the named part
- [x] Book page: only an English-reading, synopsis-length description is kept (Open Library's work description is fetched when no other catalogue has one), other-language genres dropped, "More in <series>" leaves out the book itself, a cover that fails to load shows the stand-in

### T-132 — Black-box round 23 fixes (scores 7/5/5/–/8/8/8/5/8/6, overall 6)
Depends on: T-131

- [x] Assistant: partial undo wired in, commands joined by commas, one rating with its favourite, "whats"/"who's" question pairs, a warning before removing a book with an uploaded file
- [x] Book page: the series the siblings agree on, in publication order; bookseller bullet banners trimmed

### T-133 — Black-box round 24
Depends on: T-132

- [ ] Run the next round; every module must score at least 8

### T-134 — 3D shelf and book photos
Spec: `docs/superpowers/specs/2026-12-22-3d-shelf-and-book-photos-design.md`

- [x] Reader photos (front, spine, back) stored per reader
- [x] Spine and back processing
- [x] Four-corner photo editor
- [x] 3D books on the shelf


### T-135 — Top bar, settings tabs and themes
The layout Akiba and RoninArc use, in place of the sidebar (owner request, 2026-12-22).

- [x] Top bar with book search on every page; bottom tabs on a phone; account menu
- [x] Settings: reader card beside You / Reading / Devices / AI / Your data
- [x] Dark by default, with light and follow-the-device

### T-136 — A real bookcase, roomier shelf hover, journal by day
Owner feedback on T-134/T-135, 2026-12-22.

- [x] Narrower, centred bookcase with uprights, top, plinth, lamp-lit alcoves and ornaments in spare room
- [x] A pulled-out book never covers its neighbours, which lean aside
- [x] New Shelf as an empty shelf in the case
- [x] Journal grouped by day, then book; sessions are not merged (SRS §12.11); quotes and notes given room

### T-137 — Shelves side by side on one page, and a better drag
Owner feedback on T-136, 2026-12-22.

- [x] Two or three shelves stand side by side; the bookcase turns in pages instead of scrolling down
- [x] One rack per shelf; a crowded one scrolls sideways
- [x] Move and remove buttons appear for keyboard use only
- [x] Dragging shows a held book, neighbours part to make room, books slide into place
- [x] The move notice floats, so it does not push the bookcase down

---

## Ticket Count Summary

| Phase | Tickets | Status |
|---|---|---|
| 1 — Foundation | T-001, T-001a, T-001b, T-002 – T-011 (13) | **100% Complete** |
| 2 — Book Management | T-012 – T-017 + T-013a (7) | **100% Complete** |
| 3 — Reading Tracking | T-018 – T-023 (6) | **100% Complete** |
| 4 — Digital Reading | T-024 – T-031 (8) | **100% Complete** |
| 5 — Unified Reading | T-032 – T-037 + T-037a (7) | **100% Complete** |
| Cross-cutting Frontend | T-038 – T-041 (4) | **100% Complete** |
| **Total (MVP)** | **45** | **100% Complete** |
| 6 — Annotations | T-042 – T-049 (8) | **100% Complete** |
| 7 — Reviews & Reading Insights | T-050 – T-057 (8) | **100% Complete** |
| 8 — Soundtrack | T-058 – T-064 (7) | **100% Complete** |
| 9 — Offline & Sync | T-065 – T-076 (12) | **100% Complete** |
| 10 — AI Layer | T-077 – T-086 (10) | **100% Complete** |
| 11 — AI Chapter Translation | T-087 – T-092 (6) | **100% Complete** |
| 12 — Library Assistant Chat | T-093 – T-105 (13) | **In Progress** |
| 13 — NVIDIA Migration, Shelves Merge & Assistant Launcher | T-106 – T-112 (7) | **100% Complete** |
| 14 — Shelves Redesign, Session Management & Reader Fixes | T-113 – T-119 (7) | **100% Complete** |
| 15 — Single Bookcase, One Reader, Page Translation & a Smarter Assistant | T-120 – T-126 (7) | **In Progress** |

All ten roadmap phases are ticketed, plus Phase 11 (chapter translation, SRS §20.5) and Phase 12 (library assistant chat, SRS §20.6), both added by requirement change. Phase 10 lives in a separate
`ai-service/` (Python/FastAPI) per `ARCHITECTURE.md` §8 — not a module
inside `backend/`.

### T-138 — One library bookcase
Owner feedback on T-137 with two reference photos, 2026-12-22.

- [x] One piece of furniture: thin boards, bays side by side, a name label on each board's edge
- [x] A shelf with more books than a board holds carries on to the board below; no scrolling
- [x] Honey-wood finish; unused boards stay standing, some with an ornament
- [x] Spines view is the default (a saved choice still wins)

### T-139 — One rack to a shelf
Owner feedback on T-138, 2026-12-22.

- [x] Each shelf is its own free-standing rack, as many boards tall as its books need (two at least, as the screen allows)
- [x] Racks stand side by side and turn in pages; a shelf too tall for the screen takes a second rack
- [x] New Shelf is an empty rack after the last one

### T-140 — Faster book search, one entry per book
Owner feedback, 2026-12-22.

- [x] Hardcover is asked alongside Open Library, not after it
- [x] Google Books is skipped for an hour once it answers 429
- [x] Spellings of a name, pen names and joined translator credits count as one author
- [x] Bare records without cover or year, and summary booklets, are hidden

### T-141 — Search order, leftovers and spine art
Owner feedback, 2026-12-22.

- [x] Books sharing a title are ordered by how many readers have them (Hardcover)
- [x] Possessive author labels, language suffixes, volume sets and authorless strays are cleaned up
- [x] Volumes are listed in order after the whole work
- [x] Generated spine art (T-109) is off unless NVIDIA_IMAGE_MODEL names a working model

### T-142 — Reader: page turning, long books and controls
Owner feedback, 2026-12-22 (tried with an EPUB, an English PDF and a 4,000-page Tamil PDF).

- [x] Own 3D page turner that builds only the pages in view; react-pageflip removed
- [x] Long books are laid out in short turns and open at the reader's place
- [x] PDF line breaks are rejoined without moving saved places or highlights
- [x] Reader bars and panels follow the page theme; one panel at a time, toolbar kept in reach
- [x] Switching between scroll and book view keeps the place

### T-143 — Assistant: books you don't own, and "that book"
Owner feedback, 2026-12-22.

- [x] "X books" / "X series" questions look X up
- [x] "That book" means the book last asked about, owned or not
- [x] The answer describes the book instead of leading with the library

### T-144 — Rename shelves
Owner request, 2026-12-22.

- [x] PATCH /shelves/{shelfId}; duplicate and blank names refused
- [x] Pencil on the rack's name plate; Enter saves, Escape cancels

### T-145 — Bunko on a phone as an installable web app
Owner decision, 2026-12-22.

- [x] Web app manifest and icons; no page scrolls sideways at 390px
- [x] Scan a book's barcode in "Add a book"
- [x] ISBN search (Hardcover, Open Library, Google Books)
- [ ] HTTPS hosting, then install and camera check on a real phone


### T-146 — Phone fixes: shelves, settings and book photos
Owner feedback, 2026-12-22 (tried the installed web app on a phone).

- [x] On a phone the shelves run down one scrolling page, one rack each; wider screens keep side-by-side pages
- [x] Status filters all on screen; on a phone a book is moved by tapping it and choosing a shelf
- [x] Settings: compact reader card, all five tabs visible, AI switches and device rows fit
- [x] Book photos: "Take photo" (rear camera) and "Choose file" for front, spine and back

### T-151 — Shelf look and Select / Move (steps 1–2 of the SlowRead-inspired polish)
Owner request, 2026-12-27 (reference: the SlowRead app reel).

- [x] Page summary under the title: "6 books · 17% read"
- [x] Bookcase finish choice on the Shelves toolbar: Seasonal (winter lights in December, honey wood otherwise), Honey wood, Forest, Midnight, Winter lights; kept on the device
- [x] Three more things for a rack's spare room: a candle, a lamp, a globe, all drawn with shading, rims and contact shadows (the candle flame flickers unless reduced motion is on)
- [x] Select mode on the Shelves toolbar: tap books to pick them (tick and glow), choose a shelf or Unshelved, Move; one Undo brings them all back
- [ ] Richer spines (cover colours / cover art on the spine): later step
- [x] "Change cover" on the book page opens the photo choices in a dialog
- [ ] Camera check on a real phone

- [x] **T-147** Reader's own book details and volumes (API). `PATCH /works/{id}` takes `details` (title, authors, description,
  pageCount, publisher, firstPublishYear, seriesName, seriesPosition, volumeSet; null restores the original), stored on the
  reader's `UserWork`. `POST /works` takes `seriesPosition` and `volumeSet`.
- [x] **T-148** Volumes and book editing in the app: add several volumes at once, list them on each other, edit details.
- [x] **T-149** Search: Hardcover spelling-tolerant search when exact titles are few; series books kept apart. Library lists load every book.
- [x] **T-150** Phone screens from the approved mockup: Add-book tab, Assistant in the top bar, bottom sheets, settings list,
  book page header and status buttons, view-and-arrange sheet, reader tools in a bottom row, quick session lengths.

### T-152 — Assistant round 26 (natural messages)
- [x] Several ratings in one message each go to their own book ("gave piranesi 5 stars and klara 3")
- [x] "make that 4 stars", "klara should be 3 stars not 5", "start reading emma", "actually reading it now"
- [x] A review with no rating is saved; notes and reviews keep the reader's own words
- [x] "it" / "that" in a plain command is the book the conversation is about
- [x] Fixing the wrong book: "no, i mean the susanna clarke one" asks, then swaps it in (same status) and takes the old copy out by id
- [x] Adding "X by Author" is not blocked by a same-titled book by someone else; the catalogue pick prefers an exact title and the book more readers have
- [x] Honest replies for rename shelf, reading progress and plot/spoiler questions; delete-shelf help names the ⋯ menu
- [ ] Compound question ("how many finished and what is the longest"), "emma: currently reading" asked a status it was given, bare undo while a question is pending

### T-153 — Assistant round 27
- [x] Lists of books not yet in the library ("finished emma and circe", "add the hobbit and the martian to my tbr") are split into one command each, unless the whole is a title the catalogue knows
- [x] "review emma 4 stars: ..." is a rating with its words; a typed "review:" label is not part of the review; "note: ..." after another clause is a note on that book; "emma 5 stars, circe 3 stars"
- [x] "which books did i give 5 stars", "rated 4 or higher", "what is on my finished list"
- [x] Vague follow-ups, "undo that too", "delete my account" and "rename X to Y" (no word shelf) get a straight answer
- [ ] Still open: compound questions answered in full, one pending question at a time, review text next to a messy status clause, "rate dune 10 stars" clamped silently, reading progress cannot be saved

### T-154 — Assistant round 28
- [x] An offer ("mark it Finished?") waits out an unrelated message instead of being lost; a reply that answers an older question says so
- [x] Two-part questions answer both halves (and say what they could not answer); average rating
- [x] "rate dune 10 stars" asks instead of picking 5; a review that ends with its stars keeps the words and the rating
- [x] Recommendations no longer justify a pick by a shared broad genre ("Fiction"); the model is told to suggest a series by its first book
- [x] Chat panel stays pinned to the latest message as cards and buttons lay out
- [ ] Not done: saving reading progress ("page 120") needs a ticket and an SRS decision first; the assistant says so honestly

### T-155 — Spoiler-aware answers (step 4)
- [x] A plot question about a book in the library ("who is the Other in Piranesi", "does he turn out to be bad") is answered from the chapters the reader has read: up to their saved place, or the whole book once Finished. Later chapters are never sent. Needs the book-text setting and a digital copy; otherwise the reply says what is missing
- [x] ai-service `/internal/book-answer` (answers only from the text given, says so when it has not come up, never hints at later events)
- [ ] Not yet checked end to end with a real EPUB and a saved place; the excerpt picker and the prompt are covered by tests
- [ ] Later: a page-bound answer for books read as physical copies (no text), notes and highlights as extra context

### T-156 — Catalogue search: the book most people mean (step 5)
- [x] A catalogue entry that only lost its leading article ("Stand") no longer renames the merged book ("The Stand")
- [x] A search Google Books already answered now waits up to 2.5 s for Hardcover's reader counts, so the widely read book leads ("the stand" is Stephen King's, "it" is King's It, not a 2010 booklet); search cache key bumped to v9
- [ ] Not done: search speed when Open Library times out (5-6 s on a cold search); richer duplicate merging for translated editions

### T-157 — Richer spines and a faster cold search
- [x] A book without its own spine photo takes its spine colour from its cover (deep tone, lettering stays readable); books whose cover cannot be read keep the fixed palette
- [x] Open Library timing out once is skipped for a minute, so the next searches do not each wait the full timeout
- [x] Round 29 ran (assistant 6, search 6, shelves 8, speed 5, overall 7)

### T-158 — Round 29 fixes
- [x] "add dracula and mark it": the status applies to the book just added, not the one talked about before
- [x] "put it on a shelf" asks which shelf instead of creating one called "A"
- [x] "thats the wrong edition of emma" says how to fix it; "im halfway through X, whats going on…?" is answered as a question; undo of a rating alone no longer mentions a review
- [x] Author searches list her novels before interviews and studies carrying her name; "- Slytherin Edition" variants stand after the plain book; database-down answers 503 with a plain message
- [ ] Open: a pending question is lost when another question is asked in between (a bare "5" after "which rating?"); assistant replies take 8-20 s with the live model; no button to Settings in the book-text message; many search results have no cover

### T-159 — Goodreads library import
- [x] `POST /imports/goodreads` (preview, then commit): reads the reader's own Goodreads CSV export; shelves become statuses, rating, review and finish date kept; series split off the title; books already in the library skipped; nothing fetched from Goodreads
- [x] Settings, Your data: choose a file, see "N new books to add", press Import
- [ ] Later: Goodreads custom shelves as Bunko shelves; a one-step undo for a whole import

### T-160 — Kindle highlights import
- [x] `POST /imports/kindle` (preview, then commit): reads `My Clippings.txt`; highlights become book notes on the matching book; a note joins the highlight it sits on; bookmarks and the "clipping limit" notice ignored; re-importing adds nothing twice; books not in the library are added only when asked
- [ ] Later: place highlights in the reader for books the reader also holds as EPUB (needs matching Kindle locations to chapters, which Amazon does not publish)

### T-178 — Black-box round 37 fixes: catalogue search, clean results, assistant
- [x] A book typed in by hand now gets the "added to the catalogue" line in the toast (the manual-add path dropped `catalogueAdded`)
- [x] Local search matches every typed word in the title or the author (so "author title" finds a typed book) and matches by sound: new columns `titleSound`, `authorSound` (migration `20270101000000_catalogue_sound`, pg_trgm indexes), so "Vishnupuram" finds "Viṣṇupuram" and "Sujatha" finds "Cujātā"
- [x] Live results are tidied and joined with the books we hold (`tidyCandidates`): one entry per book, "(novel)" / "(author)" labels and repeated words out, names in capitals written as names, an impossible year dropped; search cache key bumped to v20
- [x] A query of one or two Latin letters returns nothing (it matched random Polish titles)
- [x] Assistant: a part of a compound question about a book the library does not hold ("whats ponniyin selvan about") is answered from the catalogues instead of dropped; a catalogue year is described as an edition date, not the first publication
- [x] Search box: "Searching the catalogues and the web. Books in other languages can take up to 15 seconds."; "Found online" note in a calm colour; long titles wrap
- [ ] Open: Tamil-script books on a shelf cannot be found by typing English letters; some live results still carry a wrong author or description from the source; reader-typed books stay public at once

### T-177 — Clean data, more data, and readers' books join the catalogue
- [x] Cleaning rules (`src/modules/metadata/catalogue-clean.ts`), used by the bulk import and by every live save: titles tidied (whitespace, stray punctuation, "=:" and "/" forms, shouting capitals, phone numbers and links removed); a record with no usable title (empty, symbols or digits only, "untitled") is not stored; authors tidied ("Tolstoy, Leo" to "Leo Tolstoy", titles like Dr./Pr. and dates removed); placeholders (Unknown, Anonymous, [name missing], Various), phone numbers and links are not authors; a year before 1450 or in the future is dropped; page counts outside 1-19,999 are dropped
- [x] Import (`import-open-library.ts`) cleans, merges spellings of one author into one display name (a sound key: "Cujātā" and "Sujatha"; the merges are listed in `D:/bunko-data/reports/cleanup-log-*.md` for checking), merges duplicates (same title and first author; the fuller record wins and takes the other's missing fields), scores each record (`quality` 0-100) and writes a log of what changed; it replaces the earlier open-library and wikidata rows
- [x] More data: Indian languages to 15,000 works each, English readers 8+ (about 50,000), ten world languages (5,000 each, ISBNs kept), Wikidata literary works in Tamil with Tamil-letter titles
- [x] A book a reader adds that the catalogue does not hold joins it (source "reader", unconfirmed, public details only); the answer to POST /works carries `catalogueAdded: true` and the "added" toast says "It was not in Bunko's catalogue yet, so we added it there too. Other readers can now find it."
- [x] Search is local-first and faster: held books answer the search by themselves when the web found them or they are in an Indian language (the catalogues cover those badly); trigram indexes keep the lookup fast; more-read books lead
- [x] Tests: `tests/catalogue-t175.spec.ts` (16: cleaning rules, saving, learning, API flag)
- [ ] Open: a reader-typed book is public to other readers as soon as it is added (marked "please check"); no way yet to correct or remove a catalogue entry; Tamil-letter search does not find romanized titles; author merging is by sound and can join two people with alike names (check the log)

### T-176 — Bulk catalogue from Open Library, with a report
- [x] `scripts/catalogue/harvest-open-library.ts` pulls books from Open Library's search API (public-domain data; its 12.7 GB editions dump downloaded at about 50 KB/s here, so the API is used instead) into JSON lines on D: (`D:/bunko-data/openlibrary/harvest`): every work with a Tamil edition, the 5,000 most-shelved works for each of 12 other languages and the 20,000 most-shelved English works; resumable, one request at a time, identifying User-Agent
- [x] `import-open-library.ts` loads them into `CatalogueBook` (new columns: workKey, languages, titleScript, ratingAvg, ratingsCount, readers, wantToRead, editionCount, tier; `pg_trgm` indexes on the title and author keys); repeatable
- [x] Keys now ignore accents (Open Library writes Tamil as "Kan̲avu mayakkam"; a reader types "kanavu mayakkam")
- [x] `report-catalogue.ts` writes a Markdown report: books by language and popularity tier (popular, well-known, underrated, niche, unrated), Tamil by title script, most popular and underrated Tamil books, top authors, and data checks
- [ ] Open: a search typed in Tamil letters does not find a romanized Open Library title (needs transliteration); imported entries do not yet answer a search by themselves (only web-found ones do); see the report for data quality

### T-175 — Our own catalogue (books found once are kept)
- [x] New table `CatalogueBook` (migration `20261230000000_catalogue_book`, `DATA_MODEL.md` §4.1): every book the web search, Open Library, Inventaire or Wikipedia finds is saved (title, author, ISBN, language, year, pages, publisher, synopsis, cover, source, confirmed, last checked); Google Books and Hardcover results are never stored (their terms)
- [x] Search order: our table first; a book the web search found earlier answers the search by itself (no Tavily, no catalogue call); otherwise the usual search runs and its results are saved; if the outside search finds nothing, books held are shown
- [x] Confirmed = an ISBN resolved to the book in Google's ISBN feed, or an open catalogue holds it; a web result without one is marked `unconfirmed` and the Add dialog and the shelf search show "Found online. Please check the details before adding."; a confirmed entry is never replaced by an unconfirmed one; entries older than 180 days are searched for again
- [x] Tests: `tests/catalogue-t175.spec.ts` (8)
- [ ] Open: the lookup uses a substring match on the title key (no index; fine for thousands of rows, add pg_trgm beyond that); no screen to correct or delete a saved entry; duplicates across spellings of the same title are only merged when title and first author match exactly after normalising; Open Library's bulk data dump is not imported (Tamil coverage thin)

### T-174 — Book search over the open web (Tavily)
- [x] When the catalogues do not hold the book, Tavily searches the web (a title in another script at once, alongside the catalogues; a Latin one after 4 s without a result carrying the typed words), a model (Gemini, then Nemotron) lists the books the pages describe, and code keeps a book only if its title is written in the pages, the model says it matches the search, it has an author, and (same script as the query) the title holds the typed words; an ISBN is kept only when Google's ISBN feed says it is that book. Results carry `externalSource: web`; catalogue results that hold the typed title still win
- [x] Allowance: `WEB_SEARCH_DAILY_CAP` (default 30 a day, UTC) and a one-hour back-off after Tavily answers 429/432-434; without `TAVILY_API_KEY` nothing changes; the search cache key is v19
- [x] Tried live: 13 of 17 lesser-known Tamil novels found by title with the right author (query tested with Tavily alone); நிழல்முற்றம், அஞ்ஞாடி, கூளமாதாரி, மோகமுள், Kumari by Va Keera found; English titles still answered by the catalogues
- [ ] Open: no "found online, please confirm" label in the UI yet; an author-only search ("sujatha") can still return another person of that name; web results carry no synopsis; free plan is 1,000 searches a month

### T-173 — Gemini for the assistant and for book search
- [x] `AI_PROVIDER=gemini` (the default once `GEMINI_API_KEY` is set): the assistant's planner and answers use `gemini-3.1-flash-lite` (`GEMINI_MODEL`; 2.5 Flash is closed to new keys); the NVIDIA Nemotron models stay as the fallback when Gemini is slow, down or out of allowance; without the key nothing changes
- [x] (Replaced by T-174: Google Search grounding needs billing; book search now uses Tavily.)
- [x] "Is it for me?" / "would I like X" / "should I read X": the answer gets the reader's taste (loved, gave up on, reading now) and must give a verdict with reasons and warnings, saying "probably", never claiming certainty
- [ ] Open: Google Search grounding answers 429 on the free tier for every model (needs billing on the project), so book search falls back to the catalogues (and skips Gemini for an hour after a 429) until billing is on; gemini-3.5-flash took 147 s and the 3.5 models reject thinkingBudget; the free tier's prompts are used by Google to improve its products, so billing must be on before other readers use it; Google's free search allowance is unclear (500/day or 5,000/month); the ai-service (summaries, translation, embeddings) still uses NVIDIA; no "found online, please confirm" label in the UI yet; not tried live with a real key

### T-172 — Search audit: language codes, ISBN, authors, Tamil, one search
- [x] Language filter sends Open Library its own codes (ta→tam, hi→hin, ja→jpn, es→spa, fr→fre, de→ger): the Tamil filter no longer removes every Open Library result
- [x] "No match" is no longer reported as "the catalogues are not answering" when any catalogue did answer; the outage message is for when none did
- [x] ISBN: both the 10- and 13-digit forms are asked; Open Library's own edition record (/isbn/) is added; Google Books' older Atom feed is the fallback when the keyed API has nothing or is over quota (it found four Tamil ISBNs on a 429 day); pages, publisher and cover missing from the chosen record are filled from the others; a found ISBN is kept for a day
- [x] One search for both boxes: the top bar and the Add dialog share one hook (same pause, trimming and request; the dialog adds its language choice)
- [x] Author search: a name (one to four words) is looked up as an Open Library author and their works come best-known first (by editions), without interviews, collections or studies; used by both search boxes and by "books of/by X" in the assistant
- [x] Tamil: a title in Tamil script also asks Google Books for Tamil books only; a title typed the way it sounds ("por thozhil pazhagu", "meiyazhagan") that finds nothing is asked again in likely Tamil spellings; Tamil-aware catalogues are asked alongside the main ones
- [ ] Open: Google Books daily quota (owner: raise it in the Google console); Open Library was unreachable from the dev machine during testing, so the author and ISBN paths are covered by stubbed tests, not live ones; Hardcover Tamil coverage unverified; providers still to evaluate are listed in the provider research report

### T-171 — Round 35 findings (overall 6; book page 4, assistant 4)
- [x] Assistant: with several books in one message each book states its own final status in the reply (Project Hail Mary was told "Finished, congratulations" for Dune); the "added … then marked …" merge pairs by book, not by position
- [x] Assistant: "put X as currently reading" is a status for X (it asked "What status for that book?" and changed Piranesi instead); "im reading the hobbit rn, gave piranesi 4 stars, …" adds The Hobbit as Reading
- [x] Details fill searches the title alone first, then title + author (a search with the author returned a 72-page Perigee Trade record for Dune); a book added again from its catalogue entry takes that entry's pages, publisher, year and genres
- [x] "books of/by X": best-known first, no interviews, collections or box sets, one line per title
- [ ] Open: journal shows a time of day on hand-logged sessions; "Pages read" counts 1→45 as 44; quick-view popover shows an available shelf like a membership chip; first catalogue search takes 5-8 s and some results have no cover

### T-170 — Journal day and shelf-search typos (round 34)
- [x] Journal: a session is filed under the day it ended, so 45 minutes logged just after midnight for today is not under "Yesterday"
- [x] Shelf search: two swapped letters in a four-letter word ("duen" for "dune") still match

### T-169 — Round 34 findings (overall 7; assistant 6)
- [x] Assistant: a comma before "dnf circe" / "finished X" / "started X" starts a new command, so "dnf circe" is no longer saved as the previous book's review and Circe is not dropped
- [x] Assistant: a non-Latin title after "tell me about this book:" is a question about that title, not a lookup of the whole sentence
- [x] A book held with no author takes its page count, publisher, genres, synopsis and cover only from entries sharing the author the search ranks first (Dune no longer got a graphic novel's 72 pages); the assistant's best match among equals follows the search order
- [ ] Open: journal groups a same-day entry under "Yesterday"; shelf search is strict on typos; status pills clip on narrow desktop widths; Tamil "போர்த் தொழில் பழகு" not in the catalogues

### T-168 — Shelves on one page, search and assistant fixes from the reader's own chat
- [x] Shelves: every shelf runs down one scrolling page (no "Page 1 of N" arrows, no paging); the "Bookcase finish / Seasonal" menu is gone; the filter box reads "Search your shelves"
- [x] Search: the same words asked twice at once ask the catalogues once; a stray symbol ("\\") or a dangling "by" is not searched; the Add dialog waits 600 ms after typing
- [x] Assistant: "tell me about this book:\n<title>" reads the title after the colon (it answered about the previous book); "more info about X" is a question about X; a book neither the library nor the catalogues know is not described from the model's memory (it invented an author and plot); "books of/by X" lists X's books from the catalogues when none are in the library; a line in another script ("போர்த் தொழில் பழகு") is looked up as a title
- [ ] Open: Tamil titles are poorly covered by the catalogues; the dropped first letter in the Add dialog search ("ell me about this book") is not reproduced

### T-167 — Round 33 findings (overall 7; assistant 4)
- [x] Assistant: "want to read X" / "wanna read X" is a command, split after "and"; stars in brackets "(4 stars)"; a box set or anthology is not picked for a plain title ("Pride and Prejudice")
- [x] Slump: "reading", "read" and "next" are not mood words
- [x] Add dialog: status chips are chosen on press (a dialog that settles mid-click cannot swallow it); a new search starts at the top of the list; results already on the shelves say "In your library"; a shelf made in the dialog is removed if the dialog is closed without adding
- [ ] Open: catalogue and live-model replies take 8-25 s; genre chart shows "No genre" for many books

### T-166 — Search order, import undo after reload
- [x] Search: the author most catalogue entries credit leads among books sharing a title ("el principito": Saint-Exupéry before the Sfar adaptation); surname-first credits ("de Saint-Exupery, Antoine") count as the same person; an unread namesake ("1984" by Mary Shelley) goes last; a book titled exactly what was typed ("Piranesi") leads the painter's catalogues
- [x] Settings: "Undo this import" is offered again after a reload (GET /imports/last) and the "Undone: …" line stays visible
- [x] Browser-checked: Goodreads CSV preview, import (3 books, 1 shelf, ratings), undo
- [ ] Add dialog "lost first click": not reproduced (no content loads above the status chips); watch in the next round

### T-165 — Round 32 findings (overall 7; assistant 5, finding books 6)
- [x] "add X and the Y as want to read" no longer splits the title at "to read"; "dnf'd X lol", "finsihed" and "loved it 5 stars, and im starting Y next" are read as commands
- [x] "rate X 4 stars" for a book not in the library asks ("Have you read it?") instead of adding it as Want to Read
- [x] Study guides and summaries in Spanish, French, German, Portuguese and Italian are filtered from catalogue results unless asked for
- [ ] Open: catalogue search ~8 s when the catalogues are slow; graphic adaptations / duplicate editions can outrank the original; live-model replies 10-35 s

### T-164 — Round 31 assistant findings (overall 7.5; assistant 6, every other area 8 or 9)
- [x] "add X to (my) want to read" / "add X to finished" add the book with that status; "i started X and i started Y" and "i finished X and im reading Y" run both parts
- [x] A slump message ("any ideas?", "nothing grabs me") is a recommendation request; "slump", "ideas" and similar are no longer read as mood words; the "ratings don't point at any of these" line says what is actually true
- [x] "i want to rate X" for a book not in the library adds nothing and says how to add it with a rating
- [x] Chat: a new message or reply always scrolls to the end; a message sent while a reply is coming waits its turn and shows "(sends after this reply)"; "where can i buy X" has an "Open X" link
- [ ] Open: live-model replies take 6-12 s on free-form messages; shelf quick-view does not show the rating; Spanish-title search results mix in study guides

### T-163 — Round 30 black-box findings (overall 7; assistant 5, finding books 6, journal and statistics 7, look and speed 7)
- [x] Assistant: "rate X" / "i want to rate X" with no number asks how many stars instead of saving a made-up 5 (the plan's rating is dropped when none was said); a following bare "4" answers it
- [x] Assistant: "add X as finished" adds the book with that status; "add X and mark it finished, then rate Y" and "add X as finished, and rate Y 4" run every part
- [x] Assistant: an empty Want to Read list says so and points at the author of a book the reader rated highly, instead of promising ideas that never follow
- [x] Search: "lefthand" for "left hand" counts as a match, so a mistyped title no longer ends in "catalogues not answering"
- [x] Settings reader card: 30 minutes reads as 0.5 hours; book page: the review's save row keeps its height, so the page below no longer jumps when typing starts
- [ ] Not changed: pages read for "pages 1 to 40" counts 39 (the position model counts the distance read; changing it would double-count a page when a session resumes where the last ended)
- [ ] Open: author searches list a writer's books in the catalogue's order (not most-read first); Spanish-language searches mix study guides in; the live-model assistant takes 10-15 s on long messages

### T-162 — Round 30 fixes (assistant, imports)
- [x] Assistant: a rating question ("What would you like to rate X?" / "Which would you like, 1 to 5?") stays open for 10 minutes, so a bare "5" still rates that book after another question came in between
- [x] Assistant: "where can I buy X" points at the book page's "Get a copy" links (or says to add the book first); the book-text message has an "Open AI settings" link
- [x] Imports: Goodreads custom shelves become shelves (a book sits on one shelf, so its first custom shelf); `POST /imports/undo` and `GET /imports/last` take back the latest import for 24 hours; "Undo this import" button in Settings, Your data
- [x] Search: Hardcover's reader counts waited for 1.5 s instead of 2.5 s (cache key v11)

### T-161 — "Get a copy" links
- [x] `GET /works/:workId/buy-links`: Bookshop.org and Amazon search links (ISBN when an edition has one); affiliate tags from `AMAZON_ASSOCIATE_TAG`, `AMAZON_STORE_DOMAIN`, `BOOKSHOP_AFFILIATE_ID`; one quiet line on the book page, "affiliate links" shown when tags are set
- [ ] Owner: sign up for Amazon Associates and Bookshop.org's affiliate programme and set the tags in `.env`; check the Bookshop affiliate parameter against their current docs
- [ ] Later: "where can I buy X" in the assistant
