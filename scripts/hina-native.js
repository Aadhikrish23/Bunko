// Native files in the Hina package: which platform to build for, which packages that takes and where they come
// from, and a check that nothing built for another platform got in. Used by build-hina-package.mjs; downloads nothing.
const { existsSync, readFileSync } = require('node:fs');
const { open, readdir, readFile, writeFile } = require('node:fs/promises');
const path = require('node:path');

const PLATFORMS = {
  'win32-x64': { packages: /-win32-x64(-msvc)?$/, engine: 'query_engine-windows.dll.node', prismaTarget: 'windows' },
  'linux-x64': {
    packages: /-linux-x64(-gnu)?$/,
    engine: 'libquery_engine-debian-openssl-3.0.x.so.node',
    prismaTarget: 'debian-openssl-3.0.x',
  },
};

/** A dependency that exists once per platform, told by its name. */
const PLATFORM_PACKAGE = /-(win32|linux|linuxmusl|darwin|freebsd|android|openharmony|webcontainers)(-|$)|wasm32/;

/** Reads --platform and --native-dir. `explicit` is false when the package is for this machine by default. */
function parseOptions(argv, host = `${process.platform}-${process.arch}`) {
  const value = (name) => {
    const at = argv.findIndex((arg) => arg === name || arg.startsWith(`${name}=`));
    if (at === -1) return undefined;
    const given = argv[at] === name ? argv[at + 1] : argv[at].slice(name.length + 1);
    if (!given || given.startsWith('--')) throw new Error(`${name} needs a value`);
    return given;
  };
  const platform = value('--platform');
  const target = platform ?? host;
  if (!Object.hasOwn(PLATFORMS, target)) {
    throw new Error(`--platform must be ${Object.keys(PLATFORMS).join(' or ')}, not ${target}`);
  }
  const nativeDir = value('--native-dir');
  return {
    platform: target,
    host,
    explicit: platform !== undefined,
    nativeDir: nativeDir === undefined ? undefined : path.resolve(nativeDir),
  };
}

/** The platform a file header is for ('other' when it is neither of ours), or null when it is not native. */
async function headerPlatform(file) {
  const handle = await open(file, 'r');
  try {
    const read = async (position, length) => {
      const buffer = Buffer.alloc(length);
      const { bytesRead } = await handle.read(buffer, 0, length, position);
      return buffer.subarray(0, bytesRead);
    };
    const head = await read(0, 64);
    const magic = head.subarray(0, 4).toString('hex');
    if (magic === '7f454c46') {
      // 64-bit, little-endian, x86-64
      const x64 = head.length >= 20 && head[4] === 2 && head[5] === 1;
      return x64 && head.readUInt16LE(18) === 0x3e ? 'linux-x64' : 'other';
    }
    if (head.subarray(0, 2).toString('latin1') === 'MZ') {
      if (head.length < 64) return 'other';
      const pe = await read(head.readUInt32LE(0x3c), 6);
      const isPe = pe.length === 6 && pe.subarray(0, 4).toString('latin1') === 'PE\0\0';
      return isPe && pe.readUInt16LE(4) === 0x8664 ? 'win32-x64' : 'other';
    }
    // Mach-O, thin or universal
    return ['feedface', 'feedfacf', 'cefaedfe', 'cffaedfe', 'cafebabe'].includes(magic) ? 'other' : null;
  } finally {
    await handle.close();
  }
}

const NATIVE_NAME = /\.(node|dll|exe|dylib|so)(\.\d+)*$/i;

async function files(dir) {
  const entries = await readdir(dir, { withFileTypes: true, recursive: true });
  return entries.filter((entry) => !entry.isDirectory()).map((entry) => path.join(entry.parentPath, entry.name));
}

/** Native files under `dir`, told by header or by name. */
async function nativeFiles(dir) {
  const found = [];
  for (const file of await files(dir)) {
    const platform = await headerPlatform(file);
    if (platform !== null || NATIVE_NAME.test(file)) found.push({ file, platform: platform ?? 'other' });
  }
  return found;
}

async function assertOnlyPlatform(stage, platform) {
  const foreign = (await nativeFiles(stage)).filter((native) => native.platform !== platform);
  if (foreign.length === 0) return;
  const list = foreign.map((native) => `  ${path.relative(stage, native.file)}`).join('\n');
  throw new Error(`the stage holds native files that are not for ${platform}:\n${list}`);
}

/** Where Node looks for `name` from the folder `from`, nearest first, going no higher than `root`. */
function lookups(name, from, root) {
  const found = [];
  for (let dir = from; dir.startsWith(root); dir = path.dirname(dir)) {
    if (path.basename(dir) !== 'node_modules') found.push(path.join(dir, 'node_modules', name));
    if (dir === root) break;
  }
  return found;
}

const manifestOf = (dir) =>
  existsSync(path.join(dir, 'package.json')) ? JSON.parse(readFileSync(path.join(dir, 'package.json'), 'utf8')) : null;

/**
 * The packages `roots` need at run time on `platform`, as a map from the folder each has under `backend`
 * (its place in the package) to the folder its files are copied from.
 */
async function collectPackages({ roots, backend, platform, nativeDir }) {
  const modules = path.join(backend, 'node_modules');
  const found = new Map();
  const missing = [];

  const add = async (place, source) => {
    if (found.has(place)) return;
    found.set(place, source);
    const pkg = manifestOf(source);
    for (const dependency of Object.keys(pkg.dependencies ?? {})) await visit(dependency, place);
    for (const [dependency, version] of Object.entries(pkg.optionalDependencies ?? {})) {
      if (PLATFORM_PACKAGE.test(dependency)) await visitNative(dependency, version, place);
      else await visit(dependency, place, true);
    }
  };

  const visit = async (name, from, optional = false) => {
    const dir = lookups(name, from, backend).find((candidate) => manifestOf(candidate));
    if (dir) return add(dir, dir);
    if (!optional) throw new Error(`${name} is required by ${from} but not installed`);
  };

  // A platform package must be there, at the exact version, with a binary for the platform.
  const visitNative = async (name, version, from) => {
    if (!PLATFORMS[platform].packages.test(name)) return;
    const places = lookups(name, from, backend);
    const candidates = places.map((place) => ({ place, source: place }));
    if (nativeDir) {
      for (const place of places) candidates.push({ place, source: path.join(nativeDir, path.relative(modules, place)) });
    }
    for (const { place, source } of candidates) {
      const pkg = manifestOf(source);
      if (pkg?.name !== name || pkg.version !== version) continue;
      if ((await nativeFiles(source)).some((native) => native.platform === platform)) return add(place, source);
    }
    // Beside the package that asks for it, which is where this exact version belongs.
    const beside = from.slice(0, from.lastIndexOf(`node_modules${path.sep}`) + 'node_modules'.length);
    const where = path.relative(modules, path.join(beside, name)).split(path.sep).join('/');
    const line = `  ${name}@${version} in <native-dir>/${where}`;
    if (!missing.includes(line)) missing.push(line);
  };

  for (const name of roots) await visit(name, backend);
  if (missing.length > 0) {
    throw new Error(
      `missing ${platform} packages; install them, or unpack them into --native-dir:\n${missing.join('\n')}`,
    );
  }
  return found;
}

/**
 * The Prisma query engine for `platform`. It is in no npm tarball (@prisma/engines downloads it when installed),
 * so it is looked for where `prisma generate` puts it, in node_modules or the supplied folder.
 */
async function findPrismaEngine({ modules, platform, nativeDir }) {
  const { engine, prismaTarget } = PLATFORMS[platform];
  for (const root of [modules, nativeDir].filter(Boolean)) {
    const file = path.join(root, '.prisma', 'client', engine);
    if (existsSync(file) && (await headerPlatform(file)) === platform) return file;
  }
  const version = manifestOf(path.join(modules, '@prisma', 'client'))?.version;
  const hash = manifestOf(path.join(modules, '@prisma', 'engines-version'))?.prisma?.enginesVersion;
  throw new Error(
    `missing the Prisma query engine of @prisma/engines@${version} for ${prismaTarget}: ` +
      `put it at <native-dir>/.prisma/client/${engine}. The npm tarball does not contain it: take it from a ` +
      `Debian x64 install of this version` +
      (hash ? `, or unpack https://binaries.prisma.sh/all_commits/${hash}/${prismaTarget}/libquery_engine.so.node.gz` : ''),
  );
}

/** False for a Prisma engine file that is not the one `platform` loads. */
function keepGenerated(file, platform) {
  const name = path.basename(file);
  return !(name.includes('query_engine') && name.endsWith('.node')) || name === PLATFORMS[platform].engine;
}

/** Gives staged .sql files the LF line ends git stores, whatever the checkout converted them to. */
async function sqlToLf(dir) {
  for (const file of await files(dir)) {
    if (!file.endsWith('.sql')) continue;
    const text = await readFile(file, 'latin1');
    if (text.includes('\r\n')) await writeFile(file, text.replaceAll('\r\n', '\n'), 'latin1');
  }
}

module.exports = { parseOptions, assertOnlyPlatform, collectPackages, findPrismaEngine, keepGenerated, sqlToLf };
