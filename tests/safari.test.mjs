// safari.test.mjs: G17 v0.8.0 (AD8-1 to AD8-3). Safari opens Google's window only when requestAccessToken runs in the
// tap itself, so signIn() and grant() must reach it with nothing awaited; errors carry a reason a page can branch on.
import { test } from 'node:test';
import assert from 'node:assert/strict';

const SRC = new URL(`../${process.env.API_DIR || 'api-src'}/`, import.meta.url);
const { createSession, loadGis, GIS_URL, GoogleApiError, VERSION } = await import(new URL('index.mjs', SRC).href);

// A stand-in for google.accounts.oauth2 that records whether requestAccessToken ran, and answers as told.
function gis({ errorType = null, error = null } = {}) {
  const log = { requested: 0 };
  return {
    log,
    initTokenClient(cfg) {
      return {
        requestAccessToken() {
          log.requested++;
          queueMicrotask(() => {
            if (errorType) return cfg.error_callback({ type: errorType });
            if (error) return cfg.callback({ error });
            cfg.callback({ access_token: 'tok', expires_in: 3599, scope: cfg.scope });
          });
        },
      };
    },
    revoke(t, cb) { cb(); },
  };
}
const fetchNone = async () => { throw new Error('no network in this test'); };

test('version is v0.8.0 or later', () => assert.match(VERSION, /^v0\.(8|9|10|11)\.\d+$/));

test('AD8-3: signIn() and grant() reach requestAccessToken before returning, with nothing awaited', async () => {
  const g = gis();
  const s = createSession({ clientId: 'cid', env: { gis: g, fetch: fetchNone } });
  const p = s.signIn();
  assert.equal(g.log.requested, 1, 'signIn asked Google synchronously, inside the tap');
  await p;
  const q = s.grant(['appdata']);
  assert.equal(g.log.requested, 2, 'grant asked Google synchronously, inside the tap');
  await q;
});

test('AD8-3: with remember on, signIn() still asks synchronously', async () => {
  const g = gis();
  const store = new Map();
  const storage = { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, v), removeItem: (k) => store.delete(k) };
  const s = createSession({ clientId: 'cid', account: 'verified', remember: { days: 1 }, env: { gis: g, fetch: fetchNone, storage } });
  s.signIn().catch(() => {}); // the account check fails (no network); only the synchronous request matters here
  assert.equal(g.log.requested, 1);
});

for (const [type, reason] of [['popup_failed_to_open', 'popup_blocked'], ['popup_closed', 'popup_closed'], ['unknown', 'unknown'], ['something_new', 'unknown']]) {
  test(`AD8-1: GIS error ${type} gives reason ${reason}`, async () => {
    const s = createSession({ clientId: 'cid', env: { gis: gis({ errorType: type }), fetch: fetchNone } });
    await assert.rejects(s.signIn(), (e) => e instanceof GoogleApiError && e.reason === reason && e.status === 401 && e.message.includes(type));
  });
}

test('AD8-1: GIS not loaded gives reason gis_missing; access_denied gives cancelled; other refusals refused', async () => {
  const none = createSession({ clientId: 'cid', env: { fetch: fetchNone } });
  const saved = globalThis.google; delete globalThis.google;
  try { await assert.rejects(none.signIn(), (e) => e.reason === 'gis_missing' && /not loaded/.test(e.message)); } finally { if (saved) globalThis.google = saved; }
  await assert.rejects(createSession({ clientId: 'cid', env: { gis: gis({ error: 'access_denied' }), fetch: fetchNone } }).signIn(), (e) => e.reason === 'cancelled');
  await assert.rejects(createSession({ clientId: 'cid', env: { gis: gis({ error: 'invalid_client' }), fetch: fetchNone } }).signIn(), (e) => e.reason === 'refused');
  await assert.rejects(createSession({ clientId: 'cid', domain: 'example.org', env: { gis: gis({ error: 'access_denied', }), fetch: fetchNone } }).signIn(), (e) => e.reason === 'cancelled');
});

// A minimal document: records the script tags appended to head; querySelector finds a tag by its exact src.
function doc(present = []) {
  const added = [];
  return {
    added,
    createElement(tag) { const el = { tag, removed: false, remove() { this.removed = true; } }; return el; },
    head: { append(el) { added.push(el); } },
    querySelector(sel) { return [...present, ...added].find((el) => !el.removed && sel === `script[src="${el.src}"]`) ?? null; },
  };
}
// A script tag the page wrote itself, with its own handlers: events go to listeners, never through onload.
function pageTag(src) {
  const on = { load: [], error: [] };
  return {
    tag: 'script', src, removed: false, remove() { this.removed = true; }, onload: 'page', onerror: 'page',
    addEventListener(type, fn) { on[type].push(fn); },
    removeEventListener(type, fn) { on[type] = on[type].filter((f) => f !== fn); },
    fire(type) { for (const fn of [...on[type]]) fn(); },
    listeners: () => on.load.length + on.error.length,
  };
}

test('AD8-2: loadGis adds one script tag for Google\'s client, resolves when GIS is on the page, and can retry after a failure', async () => {
  const saved = globalThis.google; delete globalThis.google;
  try {
    const d = doc();
    const a = loadGis({ document: d });
    const b = loadGis({ document: d });
    assert.equal(a, b, 'one load at a time');
    assert.equal(d.added.length, 1);
    assert.equal(d.added[0].src, GIS_URL);
    assert.equal(GIS_URL, 'https://accounts.google.com/gsi/client');
    d.added[0].onerror();
    await assert.rejects(a, (e) => e.reason === 'gis_missing');
    assert.equal(d.added[0].removed, true, 'the failed tag is removed');
    const c = loadGis({ document: d });
    assert.equal(d.added.length, 2, 'a failed load can be tried again');
    globalThis.google = { accounts: { oauth2: {} } };
    d.added[1].onload();
    assert.equal(await c, globalThis.google.accounts);
    assert.equal(await loadGis({ document: d }), globalThis.google.accounts, 'already loaded: no new tag');
    assert.equal(d.added.length, 2);
  } finally { if (saved) globalThis.google = saved; else delete globalThis.google; }
});

test('AD8-2: a script that loads without GIS, or never answers, is a gis_missing failure', async () => {
  const saved = globalThis.google; delete globalThis.google;
  try {
    const d = doc();
    const a = loadGis({ document: d });
    d.added[0].onload();
    await assert.rejects(a, (e) => e.reason === 'gis_missing');
    const t = loadGis({ document: d, timeoutMs: 5 });
    await assert.rejects(t, (e) => e.reason === 'gis_missing');
  } finally { if (saved) globalThis.google = saved; }
});

test('v0.11.0: a GIS script tag already on the page (or only google.accounts.id loaded) gets no second tag; loadGis waits on that tag', async () => {
  const saved = globalThis.google;
  try {
    globalThis.google = { accounts: { id: {} } };                 // only the identity half on the page so far
    const tag = pageTag(GIS_URL), d = doc([tag]);
    const a = loadGis({ document: d });
    assert.equal(d.added.length, 0, 'no second script tag');
    assert.equal(tag.onload, 'page', 'the page\'s own handlers are left alone');
    globalThis.google.accounts.oauth2 = {};
    tag.fire('load');
    assert.equal(await a, globalThis.google.accounts);
    assert.equal(tag.listeners(), 0, 'its listeners are removed once settled');
    delete globalThis.google;
    const tag2 = pageTag(GIS_URL), d2 = doc([tag2]);
    const b = loadGis({ document: d2 });
    tag2.fire('error');
    await assert.rejects(b, (e) => e.reason === 'gis_missing');
    assert.equal(tag2.removed, false, 'a tag the page wrote is never removed');
    assert.equal(d2.added.length, 0);
    const c = loadGis({ document: d2, timeoutMs: 5 });            // a tag that never answers: the time limit still holds
    await assert.rejects(c, (e) => e.reason === 'gis_missing');
    const other = pageTag('https://example.org/other.js'), d3 = doc([other]);
    loadGis({ document: d3, timeoutMs: 5 }).catch(() => {});
    assert.equal(d3.added.length, 1, 'another script does not count');
    await new Promise((r) => setTimeout(r, 10));
  } finally { if (saved) globalThis.google = saved; else delete globalThis.google; }
});
