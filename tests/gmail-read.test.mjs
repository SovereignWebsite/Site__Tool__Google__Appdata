// G17 v0.4.0: reading mail for the Gmail pages. messageText() and thread(). node --test tests/*.test.mjs, no network.
import { test } from 'node:test';
import assert from 'node:assert/strict';

const SRC = new URL(`../${process.env.API_DIR || 'api-src'}/`, import.meta.url);
const { createSession, createGmail, messageText, GMAIL_SCOPES, GMAIL_HOSTS } = await import(new URL('index.mjs', SRC).href);
const b64url = (s, enc = 'utf8') => Buffer.from(s, enc).toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const part = (mimeType, data, extra = {}) => ({ mimeType, headers: [{ name: 'Content-Type', value: `${mimeType}; charset=UTF-8` }], body: { size: data.length, data: b64url(data) }, ...extra });

test('messageText: prefers text/plain inside multipart/alternative; lists attachments without fetching them', () => {
  const m = { id: 'm1', payload: { mimeType: 'multipart/mixed', parts: [
    { mimeType: 'multipart/alternative', parts: [part('text/plain', 'Olá Ana,\r\nsee you.'), part('text/html', '<p>Olá <b>Ana</b></p>')] },
    { mimeType: 'application/pdf', filename: 'plan.pdf', body: { size: 1234, attachmentId: 'ANGjdJ_abc' } },
  ] } };
  const t = messageText(m);
  assert.equal(t.text, 'Olá Ana,\nsee you.');
  assert.equal(t.source, 'plain');
  assert.deepEqual(t.attachments, [{ filename: 'plan.pdf', mimeType: 'application/pdf', size: 1234, attachmentId: 'ANGjdJ_abc' }]);
});

test('messageText: HTML only becomes text; tags, scripts and styles never come through, entities decoded', () => {
  const html = '<html><head><style>p{color:red}</style><script>alert(1)</script></head><body><script>alert(2)</script><style>b{x:y}</style><p>Hi &amp; welcome</p><br><div>Line&nbsp;2 &lt;tag&gt; &#233;&#x41;</div><img src="https://tracker.example/p.gif"></body></html>';
  const t = messageText({ payload: part('text/html', html) });
  assert.equal(t.source, 'html');
  assert.equal(t.text, 'Hi & welcome\n\nLine 2 <tag> éA');
  assert.ok(!/alert|color:red|x:y|tracker/.test(t.text));
});

test('messageText: charset from Content-Type (ISO-8859-1), single part, empty and odd input', () => {
  const latin = { mimeType: 'text/plain', headers: [{ name: 'Content-Type', value: 'text/plain; charset="ISO-8859-1"' }], body: { data: b64url(Buffer.from([0x4f, 0x6c, 0xe1])) } };
  assert.equal(messageText({ payload: latin }).text, 'Olá');
  const unknown = { ...latin, headers: [{ name: 'Content-Type', value: 'text/plain; charset=x-made-up' }], body: { data: b64url('plain utf8') } };
  assert.equal(messageText({ payload: unknown }).text, 'plain utf8');
  assert.deepEqual(messageText({ payload: { mimeType: 'multipart/mixed', parts: [] } }), { text: '', source: 'none', attachments: [] });
  assert.deepEqual(messageText({}), { text: '', source: 'none', attachments: [] });
  assert.throws(() => messageText(null), /a message from get/);
});

test('messageText: a body Gmail did not inline (attachmentId only) is not fetched; nesting is bounded', () => {
  const big = { mimeType: 'text/plain', body: { size: 9e6, attachmentId: 'big1' } };
  assert.deepEqual(messageText({ payload: big }), { text: '', source: 'none', attachments: [] });
  let deep = part('text/plain', 'too deep');
  for (let i = 0; i < 40; i++) deep = { mimeType: 'multipart/mixed', parts: [deep] };
  assert.equal(messageText({ payload: deep }).text, '', 'parts below the depth limit are ignored');
});

function fakes() {
  const calls = [];
  const gis = { initTokenClient(cfg) { return { requestAccessToken() { queueMicrotask(() => cfg.callback({ access_token: 'T', expires_in: 3599, scope: cfg.scope })); } }; }, revoke(t, cb) { cb(); } };
  const fetch = async (url, init = {}) => {
    calls.push({ url, method: init.method || 'GET' });
    const u = new URL(url);
    if (u.hostname === 'openidconnect.googleapis.com') return { ok: true, json: async () => ({ email: 'test.user@example.org', email_verified: true }) };
    if (/\/threads\/t1$/.test(u.pathname)) return { ok: true, json: async () => ({ id: 't1', messages: [
      { id: 'm1', threadId: 't1', labelIds: ['INBOX'], snippet: 'a', payload: { headers: [{ name: 'Subject', value: 'Plan' }], ...(u.searchParams.get('format') === 'full' ? part('text/plain', 'first') : {}) } },
      { id: 'm2', threadId: 't1', labelIds: [], snippet: 'b', payload: { headers: [{ name: 'Subject', value: 'Re: Plan' }] } },
    ] }) };
    return { ok: false, status: 404, statusText: 'Not Found', json: async () => ({ error: { message: 'no route' } }) };
  };
  return { gis, fetch, calls };
}
async function gmailWith(names) {
  const f = fakes();
  const s = createSession({ clientId: 'cid', scopes: GMAIL_SCOPES, hosts: GMAIL_HOSTS, domain: 'example.org', env: { gis: f.gis, fetch: f.fetch } });
  await s.signIn(); if (names.length) await s.grant(names);
  return { g: createGmail(s), calls: f.calls };
}

test('thread: metadata by default (same headers as get), full only with readonly; permission checked first', async () => {
  const none = await gmailWith([]);
  const n = none.calls.length;
  await assert.rejects(() => none.g.thread('t1'), /needs Gmail permission: metadata or readonly/);
  assert.equal(none.calls.length, n);
  const { g, calls } = await gmailWith(['metadata']);
  const t = await g.thread('t1');
  const u = new URL(calls.at(-1).url);
  assert.equal(u.pathname, '/gmail/v1/users/me/threads/t1');
  assert.equal(u.searchParams.get('format'), 'metadata');
  assert.deepEqual(u.searchParams.getAll('metadataHeaders'), ['From', 'To', 'Cc', 'Subject', 'Date', 'Message-ID', 'References', 'Reply-To']);
  assert.deepEqual(t.messages.map((m) => [m.id, m.headers.subject]), [['m1', 'Plan'], ['m2', 'Re: Plan']]);
  assert.ok(!('payload' in t.messages[0]));
  await assert.rejects(() => g.thread('t1', { full: true }), /needs Gmail permission: readonly/);
  await assert.rejects(() => g.thread('../x'), /not a Gmail id/);
  const r = await gmailWith(['readonly']);
  const full = await r.g.thread('t1', { full: true });
  assert.equal(new URL(r.calls.at(-1).url).searchParams.get('format'), 'full');
  assert.equal(messageText(full.messages[0]).text, 'first');
});

// G28-1 and G28-2 (cl-1.security.semgrep, Site__Platform__Semgrep e527aa8): hostile mail stays linear.
// The bound catches quadratic time (8 s on 313 KB before the fix, minutes on these 2 MB inputs), not speed.
const fast = (fn, ms = 1500) => { const t = performance.now(); const r = fn(); const took = performance.now() - t; assert.ok(took < ms, `took ${Math.round(took)} ms`); return r; };
test('G28-1: unclosed <script, <style, <head, <title, comments and tags in HTML mail are handled in linear time', () => {
  const html = (s) => ({ payload: part('text/html', s) });
  for (const s of ['<script'.repeat(300000), '<style'.repeat(300000), '<head '.repeat(300000), '<title'.repeat(300000), '<!--'.repeat(500000),
    '<br'.repeat(600000), '<'.repeat(2000000), '<a href="'.repeat(200000), 'x<script>' + 'a'.repeat(1500000)]) {
    const t = fast(() => messageText(html(s)));
    assert.ok(!/script|style|<!--/.test(t.text.slice(0, 1000)), s.slice(0, 12));
  }
  // an unclosed block drops the rest, never shows it; text before it stays
  assert.equal(messageText(html('<p>kept</p><script>alert(1)')).text, 'kept');
  assert.equal(messageText(html('<p>kept</p><!-- hidden')).text, 'kept');
  assert.equal(messageText(html('a < b and c > d')).text, 'a < b and c > d', 'a < that starts no tag is text, as in HTML');
});
