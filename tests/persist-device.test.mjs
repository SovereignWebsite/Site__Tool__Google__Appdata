// v0.10.0: createSession({ persist: 'device' }) keeps the token, sealed exactly as persist: 'tab' does, in this
// browser's localStorage, so closing and reopening the browser within the token's hour need not open Google's window.
// Dinis, 14 Dec 2026 ~01:43Z (cl-1.health.template's session, read at source): "Keep it in local storage, I think."
// Opt-in, only with a checked account; never past the token's own expiry; signOut() clears it.
import { test } from 'node:test';
import assert from 'node:assert/strict';

const SRC = new URL(`../${process.env.API_DIR || 'api-src'}/`, import.meta.url);
const { createSession } = await import(new URL('index.mjs', SRC).href);
const { createTabSeal } = await import(new URL('tabseal.mjs', SRC).href);
const USERINFO = 'https://openidconnect.googleapis.com/v1/userinfo';
const DEVICE_KEY = 'g17.device.v1.cid';
const TAB_KEY = 'g17.tab.v1.cid';

function memoryStorage(initial = {}) {
  const m = new Map(Object.entries(initial));
  return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k), map: m };
}
function fake({ who = () => 'ana@example.org' } = {}) {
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
    return { ok: true, status: 200, json: async () => ({}) };
  };
  return { gis, fetch, log };
}
let clock = Date.UTC(2026, 11, 14, 2, 0);
const keyStore = () => { const m = new Map(); return { get: async (n) => m.get(n), put: async (n, p) => { m.set(n, p); }, map: m }; };
const make = (f, { device, tab = memoryStorage(), keys, persist = 'device' }) => createSession({
  clientId: 'cid', account: 'verified', persist,
  env: { gis: f.gis, fetch: f.fetch, deviceStorage: device, tabStorage: tab, tabKeys: keys, now: () => clock },
});

test('persist accepts "device"; other values and an unchecked account are still refused', () => {
  assert.throws(() => createSession({ clientId: 'cid', persist: 'device' }), /needs domain or account/);
  assert.throws(() => createSession({ clientId: 'cid', account: 'verified', persist: 'local' }), /persist must be "tab" or "device"/);
  assert.doesNotThrow(() => createSession({ clientId: 'cid', account: 'verified', persist: 'device', env: { deviceStorage: memoryStorage(), tabKeys: keyStore() } }));
});

test('a sign-in is kept sealed in device storage (not the tab) and a new browser session resumes it with no pop-up', async () => {
  const f = fake(), device = memoryStorage(), tab = memoryStorage(), keys = keyStore();
  const s1 = make(f, { device, tab, keys });
  await s1.signIn(); await s1.grant(['appdata']);
  await new Promise((r) => setTimeout(r, 0));
  assert.ok(device.map.has(DEVICE_KEY), 'kept on the device');
  assert.equal(tab.map.size, 0, 'nothing in the tab');
  const raw = device.map.get(DEVICE_KEY);
  assert.match(raw, /^s1\./, 'sealed');
  assert.equal(raw.includes('tok-'), false, 'no token in clear');
  assert.equal(raw.includes('ana@'), false, 'no email in clear');
  const inits = f.log.inits.length, checks = f.log.userinfo;
  const s2 = make(f, { device, tab: memoryStorage(), keys }); // the browser was closed and opened again: a new tab
  assert.deepEqual((await s2.resume()).email, 'ana@example.org');
  assert.equal(f.log.inits.length, inits, 'no pop-up');
  assert.equal(f.log.userinfo, checks + 1, 'the account was checked again');
  assert.equal(s2.has('appdata'), true);
});

test('a device entry is sealed under its own name: it cannot be read as a tab entry, nor a tab entry as a device one', async () => {
  const keys = keyStore(), f = fake();
  const value = { token: 'tok-9-abcdefgh', scopes: ['openid', 'email', 'profile'], expires: clock + 30 * 60000, email: 'ana@example.org' };
  const asTab = await createTabSeal({ name: TAB_KEY, keys }).seal(value);
  const device = memoryStorage({ [DEVICE_KEY]: asTab });
  assert.equal(await make(f, { device, keys }).resume(), null, 'a tab-sealed value moved into device storage is refused');
  assert.equal(device.map.has(DEVICE_KEY), false, 'and removed');
  const asDevice = await createTabSeal({ name: DEVICE_KEY, keys }).seal(value);
  const tab = memoryStorage({ [TAB_KEY]: asDevice });
  assert.equal(await make(f, { device: memoryStorage(), tab, keys, persist: 'tab' }).resume(), null, 'and the other way round');
});

test('never past the token\'s own expiry: an entry with under a minute left, or claiming more than an hour, is refused and removed', async () => {
  const keys = keyStore(), f = fake();
  for (const expires of [clock + 30000, clock + 2 * 3600 * 1000]) {
    const raw = await createTabSeal({ name: DEVICE_KEY, keys }).seal({ token: 'tok-9-abcdefgh', scopes: ['openid'], expires, email: 'ana@example.org' });
    const device = memoryStorage({ [DEVICE_KEY]: raw });
    assert.equal(await make(f, { device, keys }).resume(), null);
    assert.equal(device.map.has(DEVICE_KEY), false);
  }
  // A kept sign-in that was fine when kept is refused once its hour has passed.
  const device = memoryStorage();
  const s1 = make(f, { device, keys });
  await s1.signIn(); await new Promise((r) => setTimeout(r, 0));
  assert.ok(device.map.has(DEVICE_KEY));
  const later = clock; clock += 3600 * 1000;
  try { assert.equal(await make(f, { device, keys }).resume(), null); } finally { clock = later; }
  assert.equal(device.map.has(DEVICE_KEY), false);
});

test('signOut() clears the device entry and revokes; another account on the kept token is refused and cleared', async () => {
  const keys = keyStore(), device = memoryStorage();
  const f = fake();
  const s1 = make(f, { device, keys });
  await s1.signIn(); await new Promise((r) => setTimeout(r, 0));
  await s1.signOut();
  assert.equal(device.map.has(DEVICE_KEY), false);
  assert.equal(f.log.revoked.length, 1);
  const s2 = make(f, { device, keys });
  await s2.signIn(); await new Promise((r) => setTimeout(r, 0));
  const g = fake({ who: () => 'bob@example.org' });
  assert.equal(await make(g, { device, keys }).resume(), null, 'the token now answers for someone else');
  assert.equal(device.map.has(DEVICE_KEY), false);
});

test('persist: "tab" is unchanged: it still writes only the tab, never device storage', async () => {
  const f = fake(), device = memoryStorage(), tab = memoryStorage(), keys = keyStore();
  const s = make(f, { device, tab, keys, persist: 'tab' });
  await s.signIn(); await new Promise((r) => setTimeout(r, 0));
  assert.ok(tab.map.has(TAB_KEY));
  assert.equal(device.map.size, 0);
});
