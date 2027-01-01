# Bunko as a Hina module

Bunko runs two ways from one codebase. Standalone keeps its own login, PostgreSQL, Redis and S3 storage. On Hina it
is a module: Hina signs people in, and supplies the database, jobs and files. Services are shared and reach the
outside only through `backend/src/platform`; `backend/src/standalone` and `backend/src/hina` fill it in.

## Schema

- Every table holding a person's data has `workspace_id`. Uniques and indexes are per workspace.
- Shared catalogue tables, declared in `hina.module.json`: `Author`, `Series`, `Work`, `WorkAuthor`, `CatalogueBook`.
- `Edition` belongs to a workspace, so two people holding one book each have their own.
- Standalone: the workspace id is the user's own id, so there is still one bookcase per account. The migration
  `20261222180000_workspace_id` backfills existing rows and is safe to run twice.
- On Hina the tables come from `backend/hina/migrations/001_init.sql`. There is no `AiEmbedding` and no login data.
- A Prisma client extension (`platform/scoped-prisma.ts`) filters and stamps the workspace; on Hina row-level
  security enforces it again. Prisma 5 with a driver adapter loses async context, so `hina/db.ts` keeps one client
  per workspace, each setting `app.workspace_id` on the connections it takes from Hina's pool.

## Jobs and files

- OCR backfill runs as the `ocr` job and the idle-session sweep as the `idle-sessions` schedule, both on `ctx.jobs`.
- Files and pictures go through `ctx.files`. It has no signed addresses, so Bunko serves its own: short-lived random
  tokens for uploads and book files, and public random names for covers, as standalone does.
- Covers hosted by outside catalogues are fetched through `/m/bunko/media/remote` (fixed host list, 5 MB cap),
  because Hina's content policy does not let its pages load them directly.
- Pending uploads and cached searches are held in memory and are lost when Hina restarts.

## Tools

| Tool | Kind |
| --- | --- |
| `bunko.search_books`, `bunko.recent_activity`, `bunko.suggest_next` | read |
| `bunko.add_to_shelf`, `bunko.set_progress`, `bunko.add_note`, `bunko.set_rating` | confirm, undoable |
| `bunko.remove_book` | secure |

The read tools give `cover` for a book whose stored cover is an https address (not for the reader's own photos, which Bunko
serves itself), and `search_books` gives `pages`, the total. Both are absent when unknown.

`set_progress` logs a session of no minutes on the printed copy (or a PDF copy); if there is neither it notes a
printed one. Undo removes what it added.

`overview()` gives a headline, the books on the go, three quick actions and one short remark.

## Screens

Bunko's own React screens, built by `frontend/vite.hina.config.ts` into a plugin with styles scoped to
`#bunko-root`. In the desktop companion the app opens alone in its own window. In a plain browser Hina's shell
keeps its bar around every module.

On Hina: you are signed in with Hina; editing the name changes Bunko's name only; "Sign out" leaves Bunko only;
there is no password change or reset, only a note pointing to Hina.

## Undo

An undo is refused (409 `changed_since`) when it would overwrite something newer: a later page, status, shelf,
rating, review or note edit, or an added book that has been used since. Newest steps undo first.


## Standalone only

Login, registration and password screens; the Assistant; AI features and translation; soundtracks; offline
downloads; data export settings; generated spine art; semantic search (`AiEmbedding`, `ai-service`).

## Build and install

```bash
HINA_REPO=<a Hina checkout> node scripts/build-hina-package.mjs --pack   # dist/hina/packages/bunko-<v>.hinapkg
hina module install <file>
```

The package carries native libraries for the machine it was built on (tested: Windows x64).

## Moving a standalone library into Hina

1. Stop Hina, then run `hina module import bunko --source postgresql://… --user <hina email> [--account <email>]`.
   It does a dry run first and asks before writing. It only reads the source, and refuses an account that already
   has books in Bunko.
2. Stored files and pictures are not moved by the importer. In the standalone `backend`, run
   `npm run export:files -- <account email> <folder>`, then copy the contents of that folder into
   `<Hina data folder>/files/bunko/`.
