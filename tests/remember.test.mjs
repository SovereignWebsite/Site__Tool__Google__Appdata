// v0.7.0: createSession({ remember: { days } }) remembers the account and the granted permissions on this browser, so
// after a reload Google's pop-up can close by itself (login_hint, no account chooser, no consent). The token itself is
// never stored. node --test tests/*.test.mjs, no network.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const SRC = new URL(`../${process.env.API_DIR || 'api-src'}/`, import.meta.url);
const { createSession, GoogleApiError } = await import(new URL('index.mjs', SRC).href);

const GMAIL = { metadata: 'https://www.googleapis.com/auth/gmail.metadata', readonly: 'https://www.googleapis.com/auth/gmail.readonly' };
const ID = ['openid', 'email', 'profile'];
const USERINFO = 'https://openidconnect.googleapis.com/v1/userinfo';
const DAY = 24 * 60 * 60 * 1000;
const KEY = 'g17.remember.v1.cid';

function memoryStorage(initial = {}) {
  const m = new Map(Object.entries(initial));
  return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k), map: m };
}
// A fake GIS and fetch; who: the account each new token belongs to, in turn.
function fake({ who = ['ana@example.org'], error = null, grant = (asked) => asked, verified = true } = {}) {
  const log = { inits: [], revoked: [] };
  let n = 0;
  const gis = {
    initTokenClient(cfg) {
      log.inits.push(cfg);
      return { requestAccessToken() { queueMicrotask(() => (error ? cfg.callback({ error }) : cfg.callback({ access_token: `tok-${++n}`, expires_in: 3599, scope: grant(cfg.scope.split(' ')).join(' ') }))); } };
    },
    revoke(t, cb) { log.revoked.push(t); cb(); },
  };
  const fetch = async (url, init = {}) => {
    const i = Number(new Headers(init.headers).get('Authorization').split('-')[1]) - 1;
    if (url === USERINFO) return { ok: true, json: async () => ({ email: who[Math.min(i, who.length - 1)], email_verified: verified }) };
    return { ok: true, json: async () => ({}) };
  };
  return { gis, fetch, log };
}
let clock = Date.UTC(2026, 11, 13, 1, 30);
const make = (f, storage, extra = {}) => createSession({ clientId: 'cid', scopes: GMAIL, hosts: ['gmail.googleapis.com'], account: 'verified', remember: { days: 7 }, env: { gis: f.gis, fetch: f.fetch, storage, now: () => clock }, ...extra });

test('off by default: nothing is stored and no login_hint is sent', async () => {
  const f = fake(), storage = memoryStorage();
  const s = createSession({ clientId: 'cid', scopes: GMAIL, hosts: ['gmail.googleapis.com'], account: 'verified', env: { gis: f.gis, fetch: f.fetch, storage, now: () => clock } });
  await s.signIn(); await s.grant(['metadata']);
  assert.equal(storage.map.size, 0);
  assert.equal(f.log.inits.some((c) => 'login_hint' in c), false);
  assert.equal(s.remembered(), null);
});

test('remembers the account and granted scopes, never the token; a reload asks for them together with login_hint', async () => {
  const storage = memoryStorage();
  const first = fake();
  const s = make(first, storage);
  await s.signIn();
  await s.grant(['metadata']);
  const saved = JSON.parse(storage.getItem(KEY));
  assert.deepEqual(Object.keys(saved).sort(), ['email', 'expires', 'scopes']);
  assert.equal(saved.email, 'ana@example.org');
  assert.deepEqual([...saved.scopes].sort(), [...ID, GMAIL.metadata].sort());
  assert.equal(saved.expires, clock + 7 * DAY);
  assert.equal(JSON.stringify([...storage.map.values()]).includes('tok-'), false, 'no token in storage');
  // A reload: a new session on the same storage.
  const again = fake();
  const r = make(again, storage);
  assert.deepEqual(r.remembered(), { email: 'ana@example.org', scopes: saved.scopes, expires: saved.expires });
  const me = await r.signIn();
  assert.equal(me.email, 'ana@example.org');
  assert.equal(again.log.inits[0].login_hint, 'ana@example.org');
  assert.deepEqual(again.log.inits[0].scope.split(' ').sort(), [...ID, GMAIL.metadata].sort(), 'remembered scopes asked together');
  assert.ok(r.has('metadata'));
  assert.equal(again.log.inits[0].include_granted_scopes, false);
  assert.equal(again.log.inits[0].prompt, undefined, 'Google decides; no forced consent');
});

test('each check still runs: a wider or narrower grant is refused, revoked and forgets', async () => {
  for (const grant of [(a) => [...a, GMAIL.readonly], (a) => a.filter((x) => x !== GMAIL.metadata)]) {
    const storage = memoryStorage({ [KEY]: JSON.stringify({ email: 'ana@example.org', scopes: [...ID, GMAIL.metadata], expires: clock + DAY }) });
    const f = fake({ grant });
    await assert.rejects(make(f, storage).signIn(), GoogleApiError);
    assert.equal(storage.getItem(KEY), null);
    assert.equal(f.log.revoked.length, 1);
  }
});

test('another account at a remembered sign-in is refused and revoked, and the memory is cleared', async () => {
  const storage = memoryStorage({ [KEY]: JSON.stringify({ email: 'ana@example.org', scopes: [...ID, GMAIL.metadata], expires: clock + DAY }) });
  const f = fake({ who: ['bo@example.org'] });
  const s = make(f, storage);
  await assert.rejects(s.signIn(), (e) => e.status === 403 && /remembered/.test(e.message));
  assert.deepEqual(f.log.revoked, ['tok-1']);
  assert.equal(s.isSignedIn(), false);
  assert.equal(storage.getItem(KEY), null);
  // The next sign-in asks for identity only: the other person's permissions are never asked for on their behalf.
  await s.signIn();
  assert.deepEqual(f.log.inits[1].scope.split(' '), ID);
  assert.equal('login_hint' in f.log.inits[1], false);
});

test('an account that fails the check forgets too', async () => {
  const storage = memoryStorage({ [KEY]: JSON.stringify({ email: 'ana@example.org', scopes: ID, expires: clock + DAY }) });
  const f = fake({ verified: false });
  await assert.rejects(make(f, storage).signIn(), (e) => e.status === 403);
  assert.equal(storage.getItem(KEY), null);
  assert.deepEqual(f.log.revoked, ['tok-1']);
});

test('a refused or cancelled sign-in forgets', async () => {
  const storage = memoryStorage({ [KEY]: JSON.stringify({ email: 'ana@example.org', scopes: ID, expires: clock + DAY }) });
  await assert.rejects(make(fake({ error: 'access_denied' }), storage).signIn());
  assert.equal(storage.getItem(KEY), null);
});

test('expiry: renewed at each sign-in or grant, forgotten after the days pass, capped at 7 days', async () => {
  const storage = memoryStorage();
  const s = make(fake(), storage);
  await s.signIn();
  clock += 3 * DAY;
  await s.grant(['metadata']);
  assert.equal(JSON.parse(storage.getItem(KEY)).expires, clock + 7 * DAY, 'renewed');
  clock += 7 * DAY + 1;
  const later = fake();
  const r = make(later, storage);
  assert.equal(r.remembered(), null);
  assert.equal(storage.getItem(KEY), null, 'an expired memory is removed when read');
  await r.signIn();
  assert.deepEqual(later.log.inits[0].scope.split(' '), ID);
  // A stored expiry beyond the configured days is not believed.
  storage.setItem(KEY, JSON.stringify({ email: 'ana@example.org', scopes: ID, expires: clock + 30 * DAY }));
  assert.equal(make(fake(), storage).remembered(), null);
  for (const days of [0, 8, 1.5, '7', null]) assert.throws(() => make(fake(), storage, { remember: { days } }), GoogleApiError);
});

test('a doctored memory is ignored and removed: bad email, unknown scope, wrong shape, extra keys, not JSON', async () => {
  for (const value of [
    JSON.stringify({ email: 'not an email', scopes: ID, expires: clock + DAY }),
    JSON.stringify({ email: 'ana@example.org', scopes: [...ID, 'https://mail.google.com/'], expires: clock + DAY }),
    JSON.stringify({ email: 'ana@example.org', scopes: 'openid', expires: clock + DAY }),
    JSON.stringify({ email: 'ana@example.org', scopes: ID, expires: clock + DAY, token: 'x' }),
    JSON.stringify({ email: 'ana@example.org', scopes: ID, expires: 'soon' }),
    '{not json',
  ]) {
    const storage = memoryStorage({ [KEY]: value });
    const f = fake();
    const s = make(f, storage);
    assert.equal(s.remembered(), null);
    assert.equal(storage.getItem(KEY), null);
    await s.signIn();
    assert.equal('login_hint' in f.log.inits[0], false);
  }
});

test('signOut and forget() clear the memory; storage errors never break sign-in', async () => {
  const storage = memoryStorage();
  const s = make(fake(), storage);
  await s.signIn();
  assert.ok(storage.getItem(KEY));
  await s.signOut();
  assert.equal(storage.getItem(KEY), null);
  await s.signIn();
  s.forget();
  assert.equal(storage.getItem(KEY), null);
  assert.ok(s.isSignedIn(), 'forget() leaves the current page session alone');
  const broken = { getItem() { throw Error('denied'); }, setItem() { throw Error('denied'); }, removeItem() { throw Error('denied'); } };
  const b = make(fake(), broken);
  assert.equal(b.remembered(), null);
  await b.signIn();
  assert.ok(b.isSignedIn());
  await b.signOut();
});

test('remember needs a checked account (domain or verified), and keys per client ID', async () => {
  assert.throws(() => createSession({ clientId: 'cid', remember: { days: 7 }, env: { storage: memoryStorage() } }), /domain or account/);
  const storage = memoryStorage();
  await make(fake(), storage).signIn();
  const other = createSession({ clientId: 'other', scopes: GMAIL, hosts: ['gmail.googleapis.com'], account: 'verified', remember: { days: 7 }, env: { ...fake(), storage, now: () => clock } });
  assert.equal(other.remembered(), null);
});

test('the token is written only to the tab store, and only by saveTab (persist: tab, v0.9.0)', () => {
  const src = readFileSync(new URL('token.mjs', SRC), 'utf8');
  const writes = [...src.matchAll(/setItem\(([^)]*)\)/g)].map((m) => m[1]);
  assert.equal(writes.length, 2);
  assert.match(writes[0], /^KEY, JSON\.stringify\(\{ email, scopes, expires \}$/);
  assert.equal(writes[1], 'TAB_KEY, sealed', 'only the sealed value goes to the tab');
  assert.match(src, /const sealed = await sealer\(\)\.seal\(\{ token: t\.value/);
  assert.equal(/indexedDB|document\.cookie/.test(src), false);
});
