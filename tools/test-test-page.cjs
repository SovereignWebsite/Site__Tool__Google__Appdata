// Runs site/test/test.js against a fake Google and DOM: step 5 must delete only files the page created in this run
// (never anything found by listing: the folder may hold another app's data). Run: node tools/test-test-page.cjs
const fs = require('fs'); const src = fs.readFileSync(require('path').join(__dirname, '../site/test/test.js'), 'utf8');
const store = [{ id: 'other-app-key', name: 'user-key.json' }, { id: 'old-run', name: 'probe-1.json' }]; const deleted = []; let n = 0;
const handlers = {}; const lines = [];
global.document = { getElementById: (id) => id === 'out' ? { textContent: 'Ready.', appendChild: (l) => lines.push(l.textContent) } : { addEventListener: (_, f) => { handlers[id] = f; } }, createElement: () => ({}) };
global.window = { APPDATA_TEST: { clientA: 'a', clientB: 'b', clientC: 'c' } };
let requested = 0;
global.google = { accounts: { oauth2: { hasGrantedAllScopes: () => true, revoke() {}, initTokenClient: (c) => ({ requestAccessToken() { requested++; c.callback({ access_token: 'T', expires_in: 3599, scope: 'https://www.googleapis.com/auth/drive.appdata' }); } }) } } };
global.fetch = async (url, o = {}) => { const ok = (j) => ({ status: 200, ok: true, json: async () => j });
  if (o.method === 'POST') { const f = { id: 'new' + (++n), name: 'probe.json' }; store.push(f); return ok(f); }
  if (o.method === 'DELETE') { const id = decodeURIComponent(url.split('/files/')[1]); deleted.push(id); return { status: 204, ok: true }; }
  if (url.includes('/files?')) return ok({ files: store }); return ok({}); };
window.google = global.google;
if (/<script[^>]+accounts\.google\.com/.test(fs.readFileSync(require('path').join(__dirname, '../site/test/index.html'), 'utf8'))) { console.error('index.html loads Google sign-in before any user action'); process.exit(1); }
eval(src);
(async () => {
  handlers.x(); await new Promise((r) => setTimeout(r, 10));
  if (deleted.length) throw new Error('deleted without creating: ' + deleted);
  handlers.a(); if (requested !== 1) throw new Error('Safari: the token request did not run inside the tap'); await new Promise((r) => setTimeout(r, 10));
  handlers.x(); await new Promise((r) => setTimeout(r, 10));
  if (JSON.stringify(deleted) !== '["new1"]') throw new Error('deleted ' + JSON.stringify(deleted));
  handlers.x(); await new Promise((r) => setTimeout(r, 10));
  if (deleted.length !== 1) throw new Error('deleted twice');
  console.log('cleanup deletes only this run\'s files: ok'); })().catch((e) => { console.error(e.message); process.exit(1); });
