// Rewrites the auto-update files after the installer was signed (ADR-0032).
// Signing changes the installer's bytes, so the SHA-512 and size in the channel file
// (preprod.yml / latest.yml) and the .blockmap made by electron-builder no longer match it, and
// electron-updater would reject the download. This writes them again from the signed file, the
// same way electron-builder 26.18.1 makes them for an NSIS installer (block map regions for the
// stored app.asar).
//   node scripts/update-files.mjs <preprod|prod> [--app-dir <win-unpacked>]
// Run from apps/desktop after the signed installer replaced the unsigned one in release-<mode>/.
import { createHash } from 'node:crypto';
import { createReadStream, existsSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

export const CHANNELS = {
  preprod: { dir: 'release-preprod', yml: 'preprod.yml' },
  prod: { dir: 'release-prod', yml: 'latest.yml' },
};

/** The installer file named by the channel file (`path:` line). */
export function installerName(ymlText) {
  const name = /^path:\s*(\S+)\s*$/m.exec(ymlText)?.[1];
  if (!name) throw new Error('the channel file has no path: line');
  return name.replace(/^['"]|['"]$/g, '');
}

/**
 * Sets the SHA-512 and size of `url` in the channel file text, and the top-level `sha512` when
 * `path` is that file. Only the lines electron-builder writes are changed; the rest is kept.
 */
export function rewriteChannelFile(ymlText, { url, sha512, size }) {
  const eol = ymlText.includes('\r\n') ? '\r\n' : '\n';
  const lines = ymlText.split(/\r?\n/);
  let inEntry = false;
  let found = false;
  const out = lines.map((line) => {
    const entry = /^(\s*)-\s+url:\s*(\S+)\s*$/.exec(line);
    if (entry) {
      inEntry = entry[2].replace(/^['"]|['"]$/g, '') === url;
      if (inEntry) found = true;
      return line;
    }
    if (/^\S/.test(line)) inEntry = false; // a top-level key ends the files list
    if (inEntry) {
      if (/^\s+sha512:/.test(line)) return line.replace(/sha512:.*$/, `sha512: ${sha512}`);
      if (/^\s+size:/.test(line)) return line.replace(/size:.*$/, `size: ${size}`);
      return line;
    }
    if (/^sha512:/.test(line) && installerName(ymlText) === url) return `sha512: ${sha512}`;
    return line;
  });
  if (!found) throw new Error(`the channel file lists no file ${url}`);
  return out.join(eol);
}

/** SHA-512 of a file, base64 (the format electron-updater checks). */
export function sha512Of(file) {
  return new Promise((resolve, reject) => {
    const hash = createHash('sha512');
    createReadStream(file)
      .on('data', (chunk) => hash.update(chunk))
      .on('error', reject)
      .on('end', () => resolve(hash.digest('base64')));
  });
}

/** electron-builder's own block map code (its version is pinned exactly in package.json). */
function blockMapTools(desktopRoot) {
  const fromDesktop = createRequire(join(desktopRoot, 'package.json'));
  const fromBuilder = createRequire(fromDesktop.resolve('electron-builder/package.json'));
  const differential = fromBuilder('app-builder-lib/out/targets/differentialUpdateInfoBuilder.js');
  const { buildBlockMap } = fromBuilder('app-builder-lib/out/targets/blockmap/blockmap.js');
  return { differential, buildBlockMap };
}

/** Writes `<installer>.blockmap` again and returns the installer's sha512 and size. */
export async function rebuildBlockMap(desktopRoot, installer, appDir) {
  const { differential, buildBlockMap } = blockMapTools(desktopRoot);
  const asar = appDir ? join(appDir, 'resources', 'app.asar') : null;
  const regions =
    asar && existsSync(asar) ? await differential.locateStoredMemberRegions(installer, [asar]) : [];
  const info = await buildBlockMap(
    installer,
    'gzip',
    `${installer}.blockmap`,
    differential.toBlockMapOptions(regions),
  );
  return { sha512: info.sha512, size: info.size };
}

async function main() {
  const mode = process.argv[2];
  const channel = CHANNELS[mode];
  if (!channel) throw new Error('mode must be preprod or prod');
  const at = process.argv.indexOf('--app-dir');
  const appDir = at > 0 ? process.argv[at + 1] : undefined;
  const root = join(dirname(fileURLToPath(import.meta.url)), '..');
  const dir = join(root, channel.dir);
  const ymlPath = join(dir, channel.yml);
  const ymlText = readFileSync(ymlPath, 'utf8');
  const name = installerName(ymlText);
  const installer = join(dir, name);

  const info = await rebuildBlockMap(root, installer, appDir);
  const sha512 = await sha512Of(installer);
  const size = statSync(installer).size;
  if (info.sha512 !== sha512 || info.size !== size) {
    throw new Error('the block map and the file hash disagree; build again');
  }
  writeFileSync(ymlPath, rewriteChannelFile(ymlText, { url: name, sha512, size }));
  console.log(
    `${channel.yml} and ${name}.blockmap now match the signed installer (${size} bytes).`,
  );
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((error) => {
    console.error(`update-files: ${error instanceof Error ? error.message : String(error)}`);
    process.exit(1);
  });
}
