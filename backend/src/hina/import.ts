// Brings an existing standalone Bunko library into Hina (`hina module import bunko`). It reads the standalone
// database without changing it and writes one account's rows into the Bunko schema, as the module's own role.
import { Client, types } from 'pg';

export interface ImportRequest {
  /** The standalone database, as a postgresql:// address. */
  source: string;
  /** The email of the account to bring over; needed when the library has more than one. */
  account?: string;
  targetUrl: string;
  userId: string;
  workspaceId: string;
  dryRun: boolean;
  onProgress?: (progress: { table: string; rows: number }) => void;
}

export interface ImportResult {
  ok: boolean;
  message: string;
  tables?: { name: string; rows: number }[];
}

type Row = Record<string, unknown>;

// Timestamps are carried across exactly as written, with no time zone conversion on the way.
const TIMESTAMP_WITHOUT_ZONE = 1114;

/** Each table of one person's library, in an order that keeps every reference valid, and how to pick its rows. */
const OWN_TABLES: ReadonlyArray<readonly [string, string]> = [
  ['UserWork', '"userId" = $1'],
  ['DigitalFile', 'id IN (SELECT "digitalFileId" FROM "Copy" WHERE "userId" = $1)'],
  ['Copy', '"userId" = $1'],
  ['UploadedImage', '"userId" = $1'],
  ['ReadingPosition', 'id IN (SELECT "canonicalPositionId" FROM "ReadingJourney" WHERE "userId" = $1)'],
  ['ReadingJourney', '"userId" = $1'],
  ['ReadingSession', '"userId" = $1'],
  ['Annotation', '"userId" = $1'],
  ['Note', '"userId" = $1'],
  ['Review', '"userId" = $1'],
  ['Shelf', '"userId" = $1'],
  ['ShelfWork', '"shelfId" IN (SELECT id FROM "Shelf" WHERE "userId" = $1)'],
  ['ShelfArrangement', '"userId" = $1'],
  ['Soundtrack', '"userId" = $1'],
  ['SoundtrackMapping', '"userId" = $1'],
  ['UserPreference', '"userId" = $1'],
  ['Bookmark', '"userId" = $1'],
  ['ChapterTranslation', '"userId" = $1'],
];

const MY_WORKS = `
  SELECT "workId" FROM "UserWork" WHERE "userId" = $1
  UNION SELECT "workId" FROM "ReadingJourney" WHERE "userId" = $1
  UNION SELECT "workId" FROM "Note" WHERE "userId" = $1
  UNION SELECT "workId" FROM "Review" WHERE "userId" = $1
  UNION SELECT e."workId" FROM "Copy" c JOIN "Edition" e ON e.id = c."editionId" WHERE c."userId" = $1`;

const MY_EDITIONS = `id IN (
  SELECT "editionId" FROM "Copy" WHERE "userId" = $1
  UNION SELECT "editionId" FROM "ChapterTranslation" WHERE "userId" = $1)`;

/** A picture kept by the standalone app, as the address the module serves it at. Other addresses are left alone. */
function pictureAddress(url: string, ownKeys: ReadonlySet<string>): { address: string; key: string | null } {
  const at = url.indexOf('/covers/');
  const key = at < 0 ? null : url.slice(at + 1).split('?')[0]!;
  if (!key || !(ownKeys.has(key) || key.startsWith('covers/generated/'))) return { address: url, key: null };
  return { address: `/m/bunko/media/public/${key}`, key };
}

export async function importData(request: ImportRequest): Promise<ImportResult> {
  if (!/^postgres(ql)?:\/\//.test(request.source)) {
    return { ok: false, message: 'Give the standalone Bunko database as a postgresql:// address.' };
  }
  types.setTypeParser(TIMESTAMP_WITHOUT_ZONE, (value) => value);

  const sourceUrl = new URL(request.source);
  const sourceSchema = sourceUrl.searchParams.get('schema');
  sourceUrl.searchParams.delete('schema');
  const source = new Client({ connectionString: sourceUrl.toString() });
  const target = new Client({ connectionString: request.targetUrl });

  try {
    await source.connect();
    await target.connect();
    if (sourceSchema) await source.query("SELECT set_config('search_path', $1, false)", [sourceSchema]);
    // One unchanging view of the source, which cannot be written to.
    await source.query('BEGIN TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY');

    const accounts = (
      await source.query<{ id: string; email: string; displayName: string }>('SELECT id, email, "displayName" FROM "User" ORDER BY "createdAt"')
    ).rows;
    const wanted = request.account?.trim().toLowerCase();
    const account = wanted ? accounts.find((row) => row.email.toLowerCase() === wanted) : accounts.length === 1 ? accounts[0] : undefined;
    if (!account) {
      const why = wanted
        ? `No account "${wanted}" in that library.`
        : accounts.length === 0
          ? 'That library has no accounts.'
          : `That library has ${accounts.length} accounts; say which with --account <email>.`;
      return { ok: false, message: why };
    }

    await target.query('BEGIN');
    for (const table of ['UserWork', 'Shelf', 'Note', 'ReadingSession', 'UploadedImage', 'DigitalFile']) {
      if ((await target.query(`SELECT 1 FROM "${table}" LIMIT 1`)).rowCount) {
        await target.query('ROLLBACK');
        return { ok: false, message: 'This Hina account already has books in Bunko; a library is only imported into an empty one.' };
      }
    }

    const counts: { name: string; rows: number }[] = [];
    const columnsOf = async (db: Client, table: string) =>
      (
        await db.query<{ column_name: string; data_type: string }>(
          'SELECT column_name, data_type FROM information_schema.columns WHERE table_schema = current_schema() AND table_name = $1',
          [table],
        )
      ).rows;
    const select = async (table: string, where: string, values: unknown[] = [account.id]) =>
      (await source.query<Row>(`SELECT * FROM "${table}" WHERE ${where}`, values)).rows;
    /** Inserts the columns both sides have, and returns how many rows were new. */
    const insert = async (table: string, rows: Row[], conflict = '') => {
      const columns = await columnsOf(target, table);
      let added = 0;
      for (const row of rows) {
        const used = columns.filter((column) => column.column_name in row || column.column_name === 'workspace_id');
        const values = used.map((column) => {
          if (column.column_name === 'workspace_id') return request.workspaceId;
          const value = row[column.column_name];
          return value !== null && column.data_type.startsWith('json') ? JSON.stringify(value) : value;
        });
        const names = used.map((column) => `"${column.column_name}"`).join(', ');
        const marks = used.map((_, index) => `$${index + 1}`).join(', ');
        added += (await target.query(`INSERT INTO "${table}" (${names}) VALUES (${marks}) ${conflict}`, values)).rowCount ?? 0;
      }
      counts.push({ name: table, rows: added });
      request.onProgress?.({ table, rows: added });
    };

    // The shared catalogue first. A catalogue book Hina already knows keeps Hina's row.
    const works = await select('Work', `id IN (${MY_WORKS})`);
    const workIds = new Map<string, string>();
    const newWorks: Row[] = [];
    for (const work of works) {
      const known = work.externalSource
        ? (await target.query<{ id: string }>('SELECT id FROM "Work" WHERE "externalSource" = $1 AND "externalId" = $2', [work.externalSource, work.externalId])).rows[0]
        : undefined;
      workIds.set(work.id as string, known?.id ?? (work.id as string));
      if (!known) newWorks.push(work);
    }
    const seriesIds = newWorks.map((work) => work.seriesId).filter(Boolean);
    await insert('Series', await select('Series', 'id = ANY($1)', [seriesIds]), 'ON CONFLICT (id) DO NOTHING');
    await insert('Work', newWorks, 'ON CONFLICT (id) DO NOTHING');
    const links = await select('WorkAuthor', '"workId" = ANY($1)', [newWorks.map((work) => work.id)]);
    await insert('Author', await select('Author', 'id = ANY($1)', [links.map((link) => link.authorId)]), 'ON CONFLICT (id) DO NOTHING');
    await insert('WorkAuthor', links, 'ON CONFLICT DO NOTHING');

    const images = await select('UploadedImage', '"userId" = $1');
    const ownKeys = new Set(images.map((image) => image.storageKey as string));
    const pictures = new Set<string>();
    const mine = (row: Row): Row => {
      const next: Row = { ...row };
      if ('userId' in next) next.userId = request.userId;
      if (typeof next.workId === 'string') next.workId = workIds.get(next.workId) ?? next.workId;
      if (Array.isArray(next.workIds)) next.workIds = (next.workIds as string[]).map((id) => workIds.get(id) ?? id);
      if (next.targetType === 'WORK' && typeof next.targetKey === 'string') next.targetKey = workIds.get(next.targetKey) ?? next.targetKey;
      for (const column of ['coverImageUrl', 'spineImageUrl', 'backImageUrl', 'publicUrl']) {
        const url = next[column];
        if (typeof url !== 'string') continue;
        const { address, key } = pictureAddress(url, ownKeys);
        next[column] = address;
        if (key) pictures.add(key);
      }
      return next;
    };

    // Catalogue rows just added may point at a stored picture (generated spine art).
    for (const work of newWorks) {
      const moved = mine({ coverImageUrl: work.coverImageUrl, spineImageUrl: work.spineImageUrl });
      await target.query('UPDATE "Work" SET "coverImageUrl" = $2, "spineImageUrl" = $3 WHERE id = $1', [work.id, moved.coverImageUrl, moved.spineImageUrl]);
    }

    // Bunko's own name for the person comes along; signing in stays Hina's.
    await target.query(
      `INSERT INTO "User" (id, workspace_id, "displayName", "updatedAt") VALUES ($1, $2, $3, now())
       ON CONFLICT (workspace_id, id) DO UPDATE SET "displayName" = EXCLUDED."displayName"`,
      [request.userId, request.workspaceId, account.displayName],
    );
    counts.push({ name: 'User', rows: 1 });

    const files: string[] = [];
    for (const [table, where] of OWN_TABLES) {
      // Editions come before the copies and translations that point at them.
      if (table === 'Copy') await insert('Edition', (await select('Edition', MY_EDITIONS)).map(mine));
      const rows = await select(table, where);
      if (table === 'DigitalFile') files.push(...rows.map((row) => row.storageKey as string));
      await insert(table, rows.map(mine));
    }

    await target.query(request.dryRun ? 'ROLLBACK' : 'COMMIT');

    const toCopy = files.length + pictures.size + images.filter((image) => !pictures.has(image.storageKey as string)).length;
    const books = counts.find((count) => count.name === 'UserWork')!.rows;
    const note = toCopy
      ? ` ${toCopy} stored file(s) and picture(s) are not moved by this: export them with export-files (see docs/hina-module.md) and copy them into Hina's files folder.`
      : '';
    return {
      ok: true,
      message: `${request.dryRun ? 'Would import' : 'Imported'} ${books} book(s).${note}`,
      tables: counts,
    };
  } catch (err) {
    await target.query('ROLLBACK').catch(() => undefined);
    return { ok: false, message: `The import stopped and nothing was written: ${(err as Error).message}` };
  } finally {
    await source.end().catch(() => undefined);
    await target.end().catch(() => undefined);
  }
}
