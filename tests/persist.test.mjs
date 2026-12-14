// v0.9.0: createSession({ persist: 'tab' }) keeps the token in this tab's sessionStorage, so a reload need not open
// Google's window. Opt-in, only with a checked account; resume() checks the kept entry and the account again.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const SRC = new URL(`../${process.env.API_DIR || 'api-src'}/`, import.meta.url);
const { createSession, GoogleApiError, VERSION } = await import(new URL('index.mjs', SRC).href);
const { createTabSeal } = await import(new URL('tabseal.mjs', SRC).href);
const USERINFO = 'https://openidconnect.googleapis.com/v1/userinfo';
const KEY = 'g17.tab.v1.cid';
const APPDATA = 'https://www.googleapis.com/auth/drive.appdata';

function memoryStorage(initial = {}) {
  const m = new Map(Object.entries(initial));
  return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k), map: m };
}
// who(token) -> the account behind a token; status(url, token) -> HTTP status for API calls.
function fake({ who = () => 'ana@example.org', status = () => 200 } = {}) {
  const log = { inits: [], revoked: [], userinfo: 0 };
  let n = 0;
  const gis = {
    initTokenClient(cfg) {
      log.inits.push(cfg);
      return { requestAccessToken() { queueMicrotask(() => cfg.callback({ access_token: `tok-${++n}-abcdefgh`, expires_in: 3599, scope: cfg.scope })); } };
    },
    revoke(t, cb) { log.revoked.push(t); cb(); },
  };
  const fetch = async (url, init = {}) => {
    const t = new Headers(init.headers).get('Authorization').slice(7);
    if (url === USERINFO) { log.userinfo++; const e = who(t); return e ? { ok: true, status: 200, json: async () => ({ email: e, email_verified: true }) } : { ok: false, status: 401, json: async () => ({}) }; }
    const s = status(url, t);
    return { ok: s < 300, status: s, json: async () => ({}) };
  };
  return { gis, fetch, log };
}
let clock = Date.UTC(2026, 11, 13, 23, 0);
// This browser's key store (IndexedDB in a page), in memory here: one per "browser".
const keyStore = () => { const m = new Map(); return { get: async (n) => m.get(n), put: async (n, p) => { m.set(n, p); }, map: m }; };
let browserKeys = keyStore();
const make = (f, tabStorage, extra = {}, keys = browserKeys) => createSession({ clientId: 'cid', account: 'verified', persist: 'tab', env: { gis: f.gis, fetch: f.fetch, tabStorage, tabKeys: keys, now: () => clock }, ...extra });
const opened = (tab, keys = browserKeys) => createTabSeal({ name: KEY, keys }).open(tab.map.get(KEY));
const sealed = (value, keys = browserKeys) => createTabSeal({ name: KEY, keys }).seal(value);

test('version is v0.10.0', () => assert.equal(VERSION, 'v0.10.0'));

test('persist is opt-in, only "tab", and only with a checked account', () => {
  assert.throws(() => createSession({ clientId: 'cid', persist: 'tab' }), /needs domain or account/);
  assert.throws(() => createSession({ clientId: 'cid', account: 'verified', persist: 'local' }), /persist must be "tab" or "device"/);
  const tab = memoryStorage();
  const s = createSession({ clientId: 'cid', account: 'verified', env: { gis: fake().gis, fetch: fake().fetch, tabStorage: tab } });
  return s.signIn().then(() => assert.equal(tab.map.size, 0, 'without persist nothing is kept'));
});

test('a grant keeps { token, scopes, expires, email } in the tab; a reload resumes with no pop-up after the account checks again', async () => {
  const f = fake(), tab = memoryStorage();
  const s1 = make(f, tab);
  await s1.signIn(); await s1.grant(['appdata']);
  assert.match(tab.map.get(KEY), /^s1\./, 'sealed');
  assert.equal(tab.map.get(KEY).includes('tok-'), false, 'no token in clear');
  assert.equal(tab.map.get(KEY).includes('ana@'), false, 'no email in clear');
  const kept = await opened(tab);
  assert.deepEqual(Object.keys(kept).sort(), ['email', 'expires', 'scopes', 'token']);
  assert.equal(kept.email, 'ana@example.org');
  assert.ok(kept.scopes.includes(APPDATA));
  const inits = f.log.inits.length, checks = f.log.userinfo;
  const s2 = make(f, tab); // the page reloaded
  assert.equal(s2.isSignedIn(), false, 'nothing is used before resume()');
  assert.deepEqual(await s2.resume(), { scopes: kept.scopes, email: 'ana@example.org' });
  assert.equal(f.log.inits.length, inits, 'no pop-up');
  assert.equal(f.log.userinfo, checks + 1, 'the account was checked again');
  assert.equal(s2.has('appdata'), true);
  assert.equal((await s2.fetch('https://www.googleapis.com/drive/v3/files')).status, 200);
});

test('nothing is written to localStorage, and the token is never in the remember entry', async () => {
  const local = memoryStorage(), tab = memoryStorage(), f = fake();
  const s = createSession({ clientId: 'cid', account: 'verified', persist: 'tab', remember: { days: 1 }, env: { gis: f.gis, fetch: f.fetch, tabStorage: tab, tabKeys: browserKeys, storage: local, now: () => clock } });
  await s.signIn();
  for (const v of local.map.values()) assert.equal(v.includes('tok-'), false);
  assert.match(readFileSync(new URL('token.mjs', SRC), 'utf8'), /env\.tabStorage \?\? globalThis\.sessionStorage/);
});

test('resume() refuses and clears: expired or under a minute left, too long a life, unknown scope, bad shape, other account', async () => {
  const good = { token: 'tok-9-abcdefgh', scopes: ['openid', 'email', 'profile'], expires: clock + 30 * 60000, email: 'ana@example.org' };
  for (const [name, entry, who] of [
    ['expired', { ...good, expires: clock - 1 }],
    ['under a minute left', { ...good, expires: clock + 30000 }],
    ['over an hour', { ...good, expires: clock + 2 * 3600 * 1000 }],
    ['scope not on the list', { ...good, scopes: ['https://www.googleapis.com/auth/gmail.readonly'] }],
    ['extra field', { ...good, refresh: 'x' }],
    ['not sealed', JSON.stringify(good)],
    ['another account now', good, () => 'eve@example.org'],
    ['token no longer accepted', good, () => ''],
  ]) {
    const tab = memoryStorage({ [KEY]: typeof entry === 'string' ? entry : await sealed(entry) });
    const s = make(fake({ who: who ?? (() => 'ana@example.org') }), tab);
    assert.equal(await s.resume(), null, name);
    assert.equal(s.isSignedIn(), false, name);
    assert.equal(tab.map.has(KEY), false, `${name}: cleared`);
  }
});

test('a 401 from Google drops the token from memory and the tab; signOut clears the tab and revokes', async () => {
  let dead = false;
  const f = fake({ status: () => (dead ? 401 : 200) }), tab = memoryStorage();
  const s = make(f, tab);
  await s.signIn();
  dead = true;
  assert.equal((await s.fetch('https://www.googleapis.com/drive/v3/files')).status, 401);
  assert.equal(s.isSignedIn(), false);
  assert.equal(tab.map.has(KEY), false);
  dead = false;
  await s.signIn();
  assert.equal(tab.map.has(KEY), true);
  await s.signOut();
  assert.equal(tab.map.has(KEY), false);
  assert.equal(f.log.revoked.length, 1);
});

test('a refused grant (narrower than asked) clears the tab; storage that throws is survived', async () => {
  const tab = memoryStorage(), f = fake();
  const s = make(f, tab);
  await s.signIn();
  f.gis.initTokenClient = (cfg) => ({ requestAccessToken() { queueMicrotask(() => cfg.callback({ access_token: 'tok-x-abcdefgh', expires_in: 3599, scope: 'openid' })); } });
  await assert.rejects(s.grant(['appdata']), GoogleApiError);
  assert.equal(tab.map.has(KEY), false);
  const broken = { getItem() { throw new Error('denied'); }, setItem() { throw new Error('denied'); }, removeItem() { throw new Error('denied'); } };
  const s2 = make(fake(), broken);
  await s2.signIn();
  assert.equal(await make(fake(), broken).resume(), null);
});

test('the key pair is made in this browser, kept there, private key non-extractable; another browser cannot open the tab entry', async () => {
  const f = fake(), tab = memoryStorage(), keys = keyStore();
  const s = make(f, tab, {}, keys);
  await s.signIn();
  const pair = keys.map.get(KEY);
  assert.equal(pair.privateKey.extractable, false);
  assert.equal(pair.privateKey.algorithm.name, 'ECDH');
  assert.notEqual(await make(f, tab, {}, keys).resume(), null, 'same browser: resumes');
  await make(f, tab, {}, keys).signIn(); // re-seal for the next check
  assert.equal(await make(f, tab, {}, keyStore()).resume(), null, 'other key pair: refused');
  assert.equal(tab.map.has(KEY), false, 'and cleared');
});

test('a sealed entry is bound to its client ID (associated data)', async () => {
  const keys = keyStore();
  const other = createTabSeal({ name: 'g17.tab.v1.other', keys });
  const text = await other.seal({ token: 'tok-9-abcdefgh', scopes: ['openid'], expires: clock + 30 * 60000, email: 'ana@example.org' });
  const tab = memoryStorage({ [KEY]: text });
  assert.equal(await make(fake(), tab, {}, keys).resume(), null);
});
