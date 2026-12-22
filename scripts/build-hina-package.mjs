// Builds Bunko as a Hina module package (docs/module-package.md in Hina's repo).
//
//   node scripts/build-hina-package.mjs            stages dist/hina/staging/bunko
//   HINA_REPO=<Hina clone> node scripts/build-hina-package.mjs --pack
//                                                  and zips it into dist/hina/packages/bunko-<version>.hinapkg
//
// Built JavaScript, the migrations, the screens and the production packages the server actually loads, as real
// files. Native modules are taken from this machine, so the package is for the platform it was built on.
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { cp, mkdir, rm, writeFile } from 'node:fs/promises';
import { builtinModules } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const backend = path.join(repo, 'backend');
const frontend = path.join(repo, 'frontend');
const modules = path.join(backend, 'node_modules');
const out = path.join(repo, 'dist', 'hina');
const stage = path.join(out, 'staging', 'bunko');

const node = (args, cwd) => execFileSync(process.execPath, args, { cwd, stdio: 'inherit' });

// 1. Build the server and the screens, from a Prisma client generated for this schema.
await rm(path.join(backend, 'dist-hina'), { recursive: true, force: true });
node([path.join(modules, 'prisma', 'build', 'index.js'), 'generate'], backend);
node([path.join(modules, 'typescript', 'bin', 'tsc'), '-p', 'tsconfig.hina.json'], backend);
node([path.join(frontend, 'node_modules', 'vite', 'bin', 'vite.js'), 'build', '--config', 'vite.hina.config.ts'], frontend);

await rm(stage, { recursive: true, force: true });
await mkdir(stage, { recursive: true });
await cp(path.join(backend, 'dist-hina'), path.join(stage, 'server'), { recursive: true });
await cp(path.join(backend, 'hina', 'migrations'), path.join(stage, 'migrations'), { recursive: true });
await cp(path.join(frontend, 'dist-hina'), path.join(stage, 'web'), { recursive: true });

const manifest = JSON.parse(readFileSync(path.join(repo, 'hina.module.json'), 'utf8'));
manifest.server.entry = 'server/hina/index.js';
manifest.import.entry = 'server/hina/import.js';
manifest.database.migrations = 'migrations';
manifest.web.entry = 'web/plugin.js';
await writeFile(path.join(stage, 'hina.module.json'), `${JSON.stringify(manifest, null, 2)}\n`);

// 2. The packages the built code requires, and theirs, kept where Node expects to find them.
const sources = (dir) =>
  readdirSync(dir, { withFileTypes: true }).flatMap((entry) =>
    entry.isDirectory() ? sources(path.join(dir, entry.name)) : entry.name.endsWith('.js') ? [path.join(dir, entry.name)] : [],
  );
const packageName = (specifier) => specifier.split('/').slice(0, specifier.startsWith('@') ? 2 : 1).join('/');
const roots = new Set();
for (const file of sources(path.join(stage, 'server'))) {
  for (const [, specifier] of readFileSync(file, 'utf8').matchAll(/require\(["']([^."'][^"']*)["']\)/g)) {
    if (!specifier.startsWith('node:') && !builtinModules.includes(specifier)) roots.add(packageName(specifier));
  }
}

/** Where Node would find `name` when asked from `from`. */
function locate(name, from) {
  for (let dir = from; dir.startsWith(backend); dir = path.dirname(dir)) {
    const candidate = path.join(dir, 'node_modules', name);
    if (existsSync(path.join(candidate, 'package.json'))) return candidate;
  }
  return null;
}

const found = new Set();
const visit = (name, from, optional) => {
  const dir = locate(name, from);
  if (!dir) {
    // Optional packages for other platforms are not installed.
    if (optional) return;
    throw new Error(`${name} is required by ${from} but not installed`);
  }
  if (found.has(dir)) return;
  found.add(dir);
  const pkg = JSON.parse(readFileSync(path.join(dir, 'package.json'), 'utf8'));
  for (const dependency of Object.keys(pkg.dependencies ?? {})) visit(dependency, dir, false);
  for (const dependency of Object.keys(pkg.optionalDependencies ?? {})) visit(dependency, dir, true);
};
for (const name of roots) visit(name, backend, false);

for (const dir of found) {
  const nested = path.join(dir, 'node_modules');
  await cp(dir, path.join(stage, path.relative(backend, dir)), {
    recursive: true,
    dereference: true,
    filter: (source) => source !== nested,
  });
}
// The generated Prisma client and its query engine live outside any package's dependency list.
await cp(path.join(modules, '.prisma', 'client'), path.join(stage, 'node_modules', '.prisma', 'client'), {
  recursive: true,
  filter: (source) => !source.endsWith('.tmp') && !/\.tmp\d+$/.test(source),
});
console.log(`staged ${manifest.id} ${manifest.version} with ${found.size} packages in ${stage}`);

// 3. Zip it with Hina's own packer, which also checks the folder is a complete module.
if (process.argv.includes('--pack')) {
  if (!process.env.HINA_REPO) throw new Error('set HINA_REPO to a Hina checkout with its dependencies installed');
  const packages = path.join(out, 'packages');
  await mkdir(packages, { recursive: true });
  node(['--import', 'tsx', 'src/main.ts', 'module', 'pack', stage, packages], path.join(path.resolve(process.env.HINA_REPO), 'apps', 'runtime'));
}
