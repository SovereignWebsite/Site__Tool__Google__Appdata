// v0.11.0 (HC72-1): a drop removes the kept sign-in only while it is still the exact entry this session last read or
// wrote. A resume the page gave up on (a time limit), whose account check fails after the person signed in again, must
// not remove the newer entry or the key pair that seals it. resume({ signal }): once aborted, it resolves null and
// removes nothing.
import { test } from 'node:test';
import assert from 'node:assert/strict';

const SRC = new URL(`../${process.env.API_DIR || 'api-src'}/`, import.meta.url);
const { createSession } = await import(new URL('index.mjs', SRC).href);
const USERINFO = 'https://openidconnect.googleapis.com/v1/userinfo';
const KEYS = { tab: 'g17.tab.v1.cid', device: 'g17.device.v1.cid' };

function memoryStorage(initial = {}) {
  const m = new Map(Object.entries(initial));
  return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k), map: m };
}
// A fake Google whose account check can be held open: hold(token) returns a gate; gate.answer(email or '') settles it.
function fake() {
  const log = { inits: [], revoked: [], userinfo: 0 };
  const gates = new Map();
  let n = 0;
  const gis = {
    initTokenClient(cfg) {
      log.inits.push(cfg);
      return { requestAccessToken() { queueMicrotask(() => cfg.callback({ access_token: `tok-${++n}-abcdefgh`, expires_in: 3599, scope: cfg.scope })); } };
    },
    revoke(t, cb) { log.revoked.push(t); cb(); },
  };
  const reply = (e) => (e ? { ok: true, status: 200, json: async () => ({ email: e, email_verified: true }) } : { ok: false, status: 401, json: async () => ({}) });
  const fetch = async (url, init = {}) => {
    const t = new Headers(init.headers).get('Authorization').slice(7);
    if (url !== USERINFO) return { ok: true, status: 200, json: async () => ({}) };
    log.userinfo++;
    const g = gates.get(t);
    if (g) { gates.delete(t); g.reached(); return reply(await g.answered); } // one check per gate
    return reply('ana@example.org');
  };
  function hold(t) {
    const g = {};
    g.answered = new Promise((ok) => { g.answer = ok; });
    g.seen = new Promise((ok) => { g.reached = ok; });
    gates.set(t, g);
    return g;
  }
  return { gis, fetch, log, hold };
}
const clock = Date.UTC(2026, 12 - 1, 14, 9, 0);
const keyStore = () => { const m = new Map(); return { get: async (n) => m.get(n), put: async (n, p) => { m.set(n, p); }, map: m }; };
const make = (f, persist, store, keys) => createSession({
  clientId: 'cid', account: 'verified', persist,
  env: { gis: f.gis, fetch: f.fetch, now: () => clock, tabKeys: keys, ...(persist === 'device' ? { deviceStorage: store } : { tabStorage: store }) },
});
const tick = () => new Promise((r) => setTimeout(r, 0));

for (const persist of ['tab', 'device']) {
  const KEY = KEYS[persist];

  test(`${persist}: an abandoned resume that fails after a newer sign-in (another session) leaves the newer entry and its key pair`, async () => {
    const f = fake(), store = memoryStorage(), keys = keyStore();
    await make(f, persist, store, keys).signIn(); // tok-1, kept
    const old = store.map.get(KEY);
    const gate = f.hold('tok-1-abcdefgh');
    const abandoned = make(f, persist, store, keys);
    const late = abandoned.resume();
    await gate.seen;                                       // the account check is under way; the page stops waiting
    const fresh = make(f, persist, store, keys);
    await fresh.signIn();                                  // the person signs in again: tok-2, a newer entry
    const newer = store.map.get(KEY);
    assert.notEqual(newer, old);
    const pair = keys.map.get(KEY);
    gate.answer('');                                       // the old token fails its check, late
    assert.equal(await late, null);
    await abandoned.signOut();                             // a drive-store-style caller ends the abandoned session too
    assert.equal(store.map.get(KEY), newer, 'the newer entry survives');
    assert.equal(keys.map.get(KEY), pair, 'its key pair survives');
    const next = make(f, persist, store, keys);            // and it still opens: a reload resumes the newer sign-in
    assert.deepEqual(await next.resume(), { scopes: ['openid', 'email', 'profile'], email: 'ana@example.org' });
    assert.equal(fresh.isSignedIn(), true);
  });

  test(`${persist}: an abandoned resume that fails after a sign-in on the same session leaves that sign-in and its entry`, async () => {
    const f = fake(), store = memoryStorage(), keys = keyStore();
    await make(f, persist, store, keys).signIn();
    const gate = f.hold('tok-1-abcdefgh');
    const s = make(f, persist, store, keys);
    const late = s.resume();
    await gate.seen;
    await s.signIn();                                      // the page showed Sign in and the person tapped it
    const newer = store.map.get(KEY);
    gate.answer('');
    assert.equal(await late, null, 'the old resume fails, as before');
    assert.equal(store.map.get(KEY), newer);
    assert.equal(s.isSignedIn(), true);
  });

  test(`${persist}: a normal failed resume still removes the entry`, async () => {
    const f = fake(), store = memoryStorage(), keys = keyStore();
    await make(f, persist, store, keys).signIn();
    const gate = f.hold('tok-1-abcdefgh');
    const s = make(f, persist, store, keys);
    const r = s.resume();
    await gate.seen;
    gate.answer('');                                       // Google no longer accepts the kept token
    assert.equal(await r, null);
    assert.equal(store.map.has(KEY), false, 'removed, as before');
    assert.ok(keys.map.has(KEY), 'the key pair is never removed by a drop');
  });

  test(`${persist}: signOut and an end-session after a failed resume still remove the session's own entry`, async () => {
    const f = fake(), store = memoryStorage(), keys = keyStore();
    const a = make(f, persist, store, keys);
    await a.signIn();
    assert.ok(store.map.has(KEY));
    await a.signOut();                                     // its own sign-in
    assert.equal(store.map.has(KEY), false);
    await make(f, persist, store, keys).signIn();
    const b = make(f, persist, store, keys);
    assert.notEqual(await b.resume(), null);
    await b.signOut();                                     // an entry it resumed
    assert.equal(store.map.has(KEY), false);
    await make(f, persist, store, keys).signIn();
    const c = make(f, persist, store, keys);
    const gate = f.hold('tok-3-abcdefgh');
    const r = c.resume();
    await gate.seen;
    await c.signOut();                                     // ended while its resume is still checking
    assert.equal(store.map.has(KEY), false, 'the entry it read is removed');
    gate.answer('ana@example.org');
    assert.equal(await r, null, 'and the resume does not sign the ended session back in');
    assert.equal(c.isSignedIn(), false);
  });

  test(`${persist}: resume({ signal }): once aborted it resolves null at once and removes nothing`, async () => {
    const f = fake(), store = memoryStorage(), keys = keyStore();
    await make(f, persist, store, keys).signIn();
    const entry = store.map.get(KEY);
    const done = new AbortController(); done.abort();
    const checks = f.log.userinfo;
    assert.equal(await make(f, persist, store, keys).resume({ signal: done.signal }), null, 'already aborted');
    assert.equal(f.log.userinfo, checks, 'no request');
    for (const answer of ['', 'ana@example.org', 'eve@example.org']) {
      const gate = f.hold('tok-1-abcdefgh');
      const ac = new AbortController();
      const s = make(f, persist, store, keys);
      const r = s.resume({ signal: ac.signal });
      await gate.seen;
      ac.abort();
      assert.equal(await r, null, 'resolves null while the check is still open');
      gate.answer(answer); await tick(); await tick();
      assert.equal(store.map.get(KEY), entry, `${answer || 'failed check'}: nothing removed`);
      assert.equal(s.isSignedIn(), false, 'nothing taken back');
    }
    const s = make(f, persist, store, keys);
    assert.notEqual(await s.resume({ signal: new AbortController().signal }), null, 'a signal that never aborts changes nothing');
  });
}

// v0.11.0: a person who signs out where they are signed in leaves nothing kept in this browser, even an entry another
// tab wrote after this one read its own (End session on a shared computer). Only a session without a token is limited
// to its own entry (review HC72-1).
for (const persist of ['tab', 'device']) {
  const KEY = KEYS[persist];
  test(`${persist}: signOut while signed in removes the kept entry even if another session wrote a newer one`, async () => {
    const f = fake(), store = memoryStorage(), keys = keyStore();
    await make(f, persist, store, keys).signIn();          // tok-1 kept
    const b = make(f, persist, store, keys);
    assert.notEqual(await b.resume(), null);               // this tab resumed it and holds a token
    await make(f, persist, store, keys).signIn();          // another tab signs in: a newer entry
    assert.ok(store.map.has(KEY));
    await b.signOut();                                     // the person signs out here
    assert.equal(store.map.has(KEY), false, 'nothing is kept after a sign-out by a signed-in session');
  });
}

// v0.11.0 (cl-1.google.tools' review note): End session run before resume() at load, on a session that never resumed
// or signed in, still clears what this browser keeps (a shared computer).
for (const persist of ['tab', 'device']) {
  const KEY = KEYS[persist];
  test(`${persist}: signOut on a fresh session that never resumed removes the kept entry`, async () => {
    const f = fake(), store = memoryStorage(), keys = keyStore();
    await make(f, persist, store, keys).signIn();
    assert.ok(store.map.has(KEY));
    await make(f, persist, store, keys).signOut();
    assert.equal(store.map.has(KEY), false);
  });
}
