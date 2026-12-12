#!/usr/bin/env node
// api-release.mjs: cut and check the API releases. Node 22, no dependencies.
//   node tools/api-release.mjs cut     copy api-src/ (+ api-src/notes/) to site/api/vX/vX.Y/vX.Y.Z/ for index.mjs's VERSION,
//                                      write manifest.json, refresh site/api/latest/ and site/api/versions.json;
//                                      refuses a version folder that already exists.
//   node tools/api-release.mjs check   recompute every manifest (fails if a published byte moved), check latest/ is
//                                      the newest version byte for byte, and that api-src/ differs from it only after a VERSION bump.
// Rule: a published version folder is never changed (Storyboards API ABP-SB-001; start prompt of cl-1.google.dev).
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync, readdirSync, mkdirSync, existsSync, statSync, rmSync, cpSync } from 'node:fs';
import { join, relative } from 'node:path';

const ROOT = new URL('..', import.meta.url).pathname;
const SRC = join(ROOT, 'api-src'), API = join(ROOT, 'site/api'), LATEST = join(API, 'latest');
const walk = (d) => readdirSync(d).flatMap((f) => (statSync(join(d, f)).isDirectory() ? walk(join(d, f)) : [join(d, f)]));
const version = (dir) => /export const VERSION = '(v\d+\.\d+\.\d+)'/.exec(readFileSync(join(dir, 'index.mjs'), 'utf8'))?.[1];
const parts = (v) => v.slice(1).split('.').map(Number);
const folder = (v) => { const [a, b] = parts(v); return join(API, `v${a}`, `v${a}.${b}`, v); };
const cmp = (x, y) => { const a = parts(x), b = parts(y); return a[0] - b[0] || a[1] - b[1] || a[2] - b[2]; };
const files = (d) => walk(d).filter((f) => !f.endsWith('manifest.json')).map((f) => relative(d, f)).sort();
function manifest(dir, v) {
  return { version: v, files: files(dir).map((p) => { const b = readFileSync(join(dir, p)); return { path: p, size: b.length, sha256: createHash('sha256').update(b).digest('hex'), integrity: 'sha384-' + createHash('sha384').update(b).digest('base64') }; }) };
}
const released = () => (existsSync(API) ? walk(API).filter((f) => /\/v\d+\/v\d+\.\d+\/v\d+\.\d+\.\d+\/manifest\.json$/.test(f)).map((f) => JSON.parse(readFileSync(f, 'utf8')).version).sort(cmp) : []);
const sameTree = (a, b) => { const fa = files(a), fb = files(b); return fa.length === fb.length && fa.every((p, i) => p === fb[i] && readFileSync(join(a, p)).equals(readFileSync(join(b, p)))); };

function refreshLatest(newest) {
  rmSync(LATEST, { recursive: true, force: true });
  cpSync(folder(newest), LATEST, { recursive: true });
  rmSync(join(LATEST, 'manifest.json'), { force: true });
  const list = released().reverse().map((v) => ({ version: v, path: `/api/${relative(API, folder(v))}/`, manifest: `/api/${relative(API, folder(v))}/manifest.json` }));
  writeFileSync(join(API, 'versions.json'), JSON.stringify({ latest: newest, latest_path: '/api/latest/', versions: list }, null, 1) + '\n');
}

const cmd = process.argv[2];
if (cmd === 'cut') {
  const v = version(SRC); if (!v) { console.error('no VERSION in api-src/index.mjs'); process.exit(1); }
  const out = folder(v);
  if (existsSync(out)) { console.error(`refused: ${relative(ROOT, out)} exists; a published version is never changed. Bump VERSION.`); process.exit(1); }
  if (!existsSync(join(SRC, 'notes/release.md')) || !existsSync(join(SRC, 'notes/security.md'))) { console.error('api-src/notes/release.md and security.md are required'); process.exit(1); }
  mkdirSync(out, { recursive: true });
  cpSync(SRC, out, { recursive: true });
  writeFileSync(join(out, 'manifest.json'), JSON.stringify(manifest(out, v), null, 1) + '\n');
  refreshLatest(released().at(-1));
  console.log(`cut ${v} at ${relative(ROOT, out)}`);
} else if (cmd === 'check') {
  const bad = []; const vs = released();
  for (const v of vs) {
    const dir = folder(v), now = manifest(dir, v);
    // The whole manifest file, byte for byte, so nothing can be added to it or hide in it (same class as semgrep CH-1 on Chat).
    if (readFileSync(join(dir, 'manifest.json'), 'utf8') !== JSON.stringify(now, null, 1) + '\n') bad.push(`${v}: manifest.json differs from the one recomputed (a published file moved, or the manifest holds anything else)`);
    if (version(dir) !== v) bad.push(`${v}: its index.mjs VERSION is ${version(dir)}`);
  }
  if (vs.length) {
    const newest = vs.at(-1);
    const l = join(ROOT, 'tmp-latest-check'); rmSync(l, { recursive: true, force: true }); cpSync(folder(newest), l, { recursive: true }); rmSync(join(l, 'manifest.json'));
    if (!existsSync(LATEST) || !sameTree(l, LATEST)) bad.push(`latest/ is not ${newest} byte for byte`);
    rmSync(l, { recursive: true, force: true });
    const src = version(SRC);
    if (src === newest) { const s = join(ROOT, 'tmp-src-check'); rmSync(s, { recursive: true, force: true }); cpSync(folder(newest), s, { recursive: true }); rmSync(join(s, 'manifest.json')); if (!sameTree(SRC, s)) bad.push(`api-src/ differs from ${newest} without a VERSION bump`); rmSync(s, { recursive: true, force: true }); }
    else if (cmp(src, newest) < 0) bad.push(`api-src VERSION ${src} is older than released ${newest}`);
  }
  if (bad.length) { console.error('api-release check failed:\n' + bad.join('\n')); process.exit(1); }
  console.log(`api-release check: ${vs.length} version(s) unchanged; latest/ matches ${vs.at(-1) ?? 'none'}`);
} else { console.error('usage: node tools/api-release.mjs cut|check'); process.exit(2); }
