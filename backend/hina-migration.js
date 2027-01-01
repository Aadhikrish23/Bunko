// Writes hina/migrations/<name>.sql for a fresh Hina install from prisma/schema.prisma. Hina owns the schema,
// its roles and row-level security; this only describes Bunko's tables. Run it again only for a new migration:
// an applied migration is never edited.
const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');

function hinaSql() {
  const sql = execFileSync(
    process.execPath,
    [require.resolve('prisma/build/index.js'), 'migrate', 'diff', '--from-empty', '--to-schema-datamodel', 'prisma/schema.prisma', '--script'],
    { cwd: __dirname, encoding: 'utf8' },
  ).replace(/\r\n/g, '\n');
  return (
    sql
      .split(/\n(?=-- )/)
      // No semantic search on Hina (it needs the pgvector extension and Bunko's own AI service).
      .filter((block) => !/CREATE EXTENSION|CREATE SCHEMA|"AiEmbedding"|"AiSourceType"/.test(block))
      // A person is the same id in every workspace they belong to, so their profile is not a foreign-key target.
      .filter((block) => !/REFERENCES "User"\(|"User_email_key"/.test(block))
      .join('\n')
      .replace(/CONSTRAINT "User_pkey" PRIMARY KEY \("id"\)/, 'CONSTRAINT "User_pkey" PRIMARY KEY ("workspace_id","id")')
      .trim() + '\n'
  );
}

module.exports = { hinaSql };

if (require.main === module) {
  const name = process.argv[2];
  if (!name) throw new Error('usage: node hina-migration.js <name>, for example 001_init');
  const file = path.join(__dirname, 'hina/migrations', `${name}.sql`);
  if (fs.existsSync(file)) throw new Error(`${file} exists; applied migrations are never rewritten`);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, hinaSql());
}
