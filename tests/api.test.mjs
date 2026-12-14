// Acceptance tests for the PoC library (cl-1.google.conductor, 11 Dec 2026): node --test tests/*.test.mjs, no network.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { fakeGis, fakeGoogle } from './fake-google.mjs';

const SRC = new URL(`../${process.env.API_DIR || 'api-src'}/`, import.meta.url);
const api = await import(new URL('index.mjs', SRC).href);
const { createSession, SCOPES, newUserKey, openUserKey, columnKey, createAppData, createSheets, generateRecoveryPhrase, GoogleApiError } = api;

const PRF = new Uint8Array(32).map((_, i) => i + 1); // fixed test bytes standing in for a passkey PRF output
const FIVE = ['openid', 'email', 'profile', 'https://www.googleapis.com/auth/drive.appdata', 'https://www.googleapis.com/auth/drive.file'];

async function signedIn(scopes = ['appdata', 'file'], gisOpts) {
  const g = fakeGoogle(), gis = fakeGis(gisOpts);
  const s = createSession({ clientId: 'test-client', env: { gis, fetch: g.fetch } });
  await s.signIn();
  if (scopes.length) await s.grant(scopes);
  return { s, g, gis };
}

// 1. Key pair in WebCrypto; private key not extractable in clear; wrap and unwrap with PRF and with a recovery phrase.
test('1 key pair: private key non-extractable; PRF and phrase round trips', async () => {
  const phrase = generateRecoveryPhrase();
  assert.match(phrase, /^([0-9A-HJKMNP-TV-Z]{4}-){7}[0-9A-HJKMNP-TV-Z]{4}$/);
  const { blob, keys } = await newUserKey([{ kind: 'prf', bytes: PRF }, { kind: 'phrase', phrase }]);
  assert.equal(keys.privateKey.extractable, false);
  await assert.rejects(() => crypto.subtle.exportKey('pkcs8', keys.privateKey));
  await assert.rejects(() => crypto.subtle.exportKey('jwk', keys.privateKey));
  const k1 = await openUserKey(blob, { kind: 'prf', bytes: PRF });
  const k2 = await openUserKey(blob, { kind: 'phrase', phrase: phrase.toLowerCase().replace(/-/g, ' ') });
  assert.equal(k1.privateKey.extractable, false);
  // all three opened keys derive the same column key: encrypt with one, decrypt with the others
  const c0 = await columnKey(keys), c1 = await columnKey(k1), c2 = await columnKey(k2);
  const cell = await api.encryptCell(c0, 'secret', 'notes');
  assert.equal(await api.decryptCell(c1, cell, 'notes'), 'secret');
  assert.equal(await api.decryptCell(c2, cell, 'notes'), 'secret');
  // wrong secrets fail cleanly
  await assert.rejects(() => openUserKey(blob, { kind: 'prf', bytes: new Uint8Array(32) }), GoogleApiError);
  await assert.rejects(() => openUserKey(blob, { kind: 'phrase', phrase: generateRecoveryPhrase() }), /wrong passkey or recovery phrase/);
  await assert.rejects(() => newUserKey([{ kind: 'prf', bytes: new Uint8Array(16) }]), /at least 32 bytes/);
  // a doctored blob cannot set the PBKDF2 cost: too low (cheap guessing) or too high (hangs the page) is refused
  const pe = blob.wrapped.find((e) => e.kind === 'phrase');
  for (const n of [1, 1000, 599999, 2000001, 1e12, '600000', undefined, NaN]) {
    const bad = { ...blob, wrapped: [{ ...pe, iterations: n }] };
    await assert.rejects(() => openUserKey(bad, { kind: 'phrase', phrase }), /PBKDF2 iteration count/, String(n));
  }
  await assert.rejects(() => openUserKey({ ...blob, wrapped: [{ ...pe, kdf: 'PBKDF2-SHA1' }] }, { kind: 'phrase', phrase }), /key derivation not supported/);
  // a cell cannot be moved to another column
  await assert.rejects(() => api.decryptCell(c1, cell, 'other'), /could not be decrypted/);
});

// 2. App data: written with parents ["appDataFolder"], listed with spaces=appDataFolder; public key clear, private key only wrapped.
test('2 app data: key blob stored in appDataFolder, private key only wrapped', async () => {
  const { s, g } = await signedIn(['appdata']);
  const ad = createAppData(s);
  const { blob, keys } = await newUserKey([{ kind: 'prf', bytes: PRF }]);
  await ad.saveKeyBlob(blob);
  const create = g.calls.find((c) => c.method === 'POST' && c.url.includes('/upload/drive/v3/files'));
  assert.ok(create.init.body.includes('"parents":["appDataFolder"]'));
  assert.ok(g.calls.filter((c) => c.method === 'GET' && c.url.includes('/drive/v3/files?')).every((c) => new URL(c.url).searchParams.get('spaces') === 'appDataFolder'));
  const stored = [...g.files.values()][0];
  assert.deepEqual(stored.parents, ['appDataFolder']);
  const saved = JSON.parse(stored.body);
  assert.equal(saved.publicKey.kty, 'EC'); assert.ok(saved.publicKey.x && saved.publicKey.y);
  assert.equal(saved.publicKey.d, undefined, 'no private part in clear');
  assert.ok(!/"d":/.test(stored.body), 'no JWK private member anywhere in the file');
  assert.ok(saved.wrapped[0].wrapped.length > 100);
  // second write replaces, does not duplicate
  await ad.saveKeyBlob({ ...blob, note: 'again' });
  assert.equal(g.files.size, 1);
  // "second browser": a new session reads and unwraps
  const other = createSession({ clientId: 'test-client', env: { gis: fakeGis(), fetch: g.fetch } });
  await other.signIn(); await other.grant(['appdata']);
  const loaded = await createAppData(other).loadKeyBlob();
  const k = await openUserKey(loaded, { kind: 'prf', bytes: PRF });
  const cell = await api.encryptCell(await columnKey(keys), 'x', 'c');
  assert.equal(await api.decryptCell(await columnKey(k), cell, 'c'), 'x');
  // names that could change the Drive query are refused
  await assert.rejects(() => ad.read("x' or name != '"), /file name not allowed/);
});

// 3. Sheets: create, append, read; confidential column encrypted and round-trips; others clear.
test('3 sheets: confidential column encrypted, others clear, RAW input', async () => {
  const { s, g } = await signedIn(['appdata', 'file']);
  const { keys } = await newUserKey([{ kind: 'prf', bytes: PRF }]);
  const sh = createSheets(s, { columnKey: await columnKey(keys) });
  const t = await sh.create('PoC table', [{ name: 'date' }, { name: 'metric' }, { name: 'notes', confidential: true }]);
  await sh.append(t.id, [{ date: '2026-12-11', metric: '42', notes: 'private note' }, { date: '2026-12-12', metric: '=1+1', notes: '' }]);
  const raw = g.sheets.get(t.id).rows;
  assert.deepEqual(raw[0], ['_row', 'date', 'metric', 'enc:notes']);
  assert.match(raw[1][0], /^[0-9a-f-]{36}$/); assert.notEqual(raw[1][0], raw[2][0]);
  assert.equal(raw[1][1], '2026-12-11'); assert.equal(raw[1][2], '42');
  assert.match(raw[1][3], /^enc:v1:/); assert.ok(!raw[1][3].includes('private'));
  assert.ok(g.calls.filter((c) => c.url.includes(':append')).every((c) => new URL(c.url).searchParams.get('valueInputOption') === 'RAW'));
  const rows = await sh.read(t.id);
  assert.deepEqual(rows, [{ date: '2026-12-11', metric: '42', notes: 'private note' }, { date: '2026-12-12', metric: '=1+1', notes: '' }]);
  await assert.rejects(() => sh.append(t.id, [{ nope: 1 }]), /no such column/);
  // an encrypted cell copied to another row fails, rather than reading as that row's value
  const moved = g.sheets.get(t.id).rows; const saved = moved[2][3]; moved[2][3] = moved[1][3];
  await assert.rejects(() => sh.read(t.id), /could not be decrypted/);
  moved[2][3] = saved;
  // the same cell copied into another of the user's sheets fails too
  const t2 = await sh.create('Other', [{ name: 'notes', confidential: true }]);
  await sh.append(t2.id, [{ notes: 'x' }]); g.sheets.get(t2.id).rows[1][1] = moved[1][3];
  await assert.rejects(() => sh.read(t2.id), /could not be decrypted/);
  // without the user key a confidential column cannot be read
  await assert.rejects(() => createSheets(s).read(t.id), /needs the user key/);
});

// 4. Exactly the five scopes; Drive and Sheets scopes only on an explicit grant (incremental).
test('4 scopes: sign-in asks for identity only, grants add Drive, never more than five', async () => {
  const g = fakeGoogle(), gis = fakeGis();
  const s = createSession({ clientId: 'test-client', env: { gis, fetch: g.fetch } });
  await s.signIn();
  assert.deepEqual(gis.log.inits[0].scope.split(' '), ['openid', 'email', 'profile']);
  assert.equal(gis.log.inits[0].include_granted_scopes, false);
  assert.equal(s.has('appdata'), false);
  await assert.rejects(() => createAppData(s).find('a'), /not granted/);
  await s.grant(['appdata']);
  await s.grant(['file']);
  assert.deepEqual(gis.log.inits.at(-1).scope.split(' ').sort(), [...FIVE].sort());
  const all = new Set(gis.log.inits.flatMap((i) => i.scope.split(' ')));
  assert.ok([...all].every((x) => FIVE.includes(x)));
  await assert.rejects(() => s.grant(['https://www.googleapis.com/auth/drive']), /scope not allowed/);
  await assert.rejects(() => s.grant(['https://www.googleapis.com/auth/spreadsheets']), /scope not allowed/);
  // a token wider than asked is refused and not kept
  const wide = createSession({ clientId: 'c', env: { gis: fakeGis({ grant: (a) => [...a, 'https://www.googleapis.com/auth/drive'] }), fetch: g.fetch } });
  await assert.rejects(() => wide.signIn(), /more access than was asked/);
  assert.equal(wide.isSignedIn(), false);
  // no client ID: refused before anything is asked
  await assert.rejects(() => createSession({ env: { gis } }).signIn(), /no client ID configured/);
  // the token goes only to Google's API hosts, over https
  await assert.rejects(() => s.fetch('https://example.com/x'), /never sent/);
  await assert.rejects(() => s.fetch('http://www.googleapis.com/x'), /never sent/);
  // sign-out revokes and forgets
  await s.signOut();
  assert.equal(gis.log.revoked.length, 1); assert.equal(s.isSignedIn(), false);
});

// 5. No browser storage or cookies in the library. One exception since v0.7.0: token.mjs's opt-in remember option
// keeps { email, scopes, expires } (never a token) in localStorage; tests/remember.test.mjs checks what it writes.
test('5 grep: no localStorage, sessionStorage, document.cookie or indexedDB in the library', () => {
  const dir = fileURLToPath(SRC);
  const files = readdirSync(dir).filter((f) => f.endsWith('.mjs'));
  assert.ok(files.length >= 5);
  for (const f of files) {
    let src = readFileSync(dir + f, 'utf8');
    if (f === 'token.mjs') {
      // localStorage: the remember default, the persist: 'device' default (v0.10.0) and one comment; sessionStorage: the
      // persist: 'tab' default and one comment. Nothing else in the library names browser storage.
      assert.equal((src.match(/localStorage/g) || []).length, 3, 'token.mjs names localStorage as the remember and persist device defaults, and in a comment');
      assert.equal((src.match(/sessionStorage/g) || []).length, 2, 'v0.9.0: sessionStorage only as the persist: tab default, and in a comment');
      src = src.replace(/globalThis\.localStorage|globalThis\.sessionStorage|in this tab's sessionStorage|in this browser's localStorage|IndexedDB/g, '');
    }
    if (f === 'tabseal.mjs') { // v0.9.0: the browser's key pair lives in IndexedDB, only here
      assert.equal((src.match(/globalThis\.indexedDB/g) || []).length, 1);
      src = src.replace(/globalThis\.indexedDB|IndexedDB|indexedDbKeys/g, '');
    }
    for (const bad of [/localStorage/, /sessionStorage/, /document\.cookie/, /indexedDB/i]) assert.ok(!bad.test(src), `${f} uses ${bad}`);
  }
});
