// G17 v0.5.0: gmail.modify (labels, read state, archive, trash, drafts), Cc and reply-all, for the Gmail pages.
// Dinis 2026-12-12 23:32Z (Site__Agent__GCP c26baba): Gmail scopes as the Email cell, metadata, readonly, send, modify.
import { test } from 'node:test';
import assert from 'node:assert/strict';

const SRC = new URL(`../${process.env.API_DIR || 'api-src'}/`, import.meta.url);
const { createSession, createGmail, messageText, GMAIL_SCOPES, GMAIL_HOSTS } = await import(new URL('index.mjs', SRC).href);
const API = 'https://gmail.googleapis.com/gmail/v1/users/me';
const ME = 'test.user@example.org';
const b64url = (s) => Buffer.from(s, 'utf8').toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

function fakes(headers = {}) {
  const calls = [];
  const gis = { initTokenClient(cfg) { return { requestAccessToken() { queueMicrotask(() => cfg.callback({ access_token: 'T', expires_in: 3599, scope: cfg.scope })); } }; }, revoke(t, cb) { cb(); } };
  const ok = (j) => ({ ok: true, json: async () => j });
  const fetch = async (url, init = {}) => {
    const u = new URL(url);
    if (u.hostname === 'openidconnect.googleapis.com') return ok({ email: ME, email_verified: true });
    calls.push({ url, method: init.method || 'GET', body: init.body && JSON.parse(init.body) });
    const p = u.pathname.replace('/gmail/v1/users/me', '');
    if (p === '/messages/m1') return ok({ id: 'm1', threadId: 't1', labelIds: ['INBOX'], payload: { headers: Object.entries({ From: 'Ana <ana@example.org>', Subject: 'Plan', 'Message-ID': '<abc@mail.example>', ...headers }).map(([name, value]) => ({ name, value })) } });
    if (p === '/drafts' && init.method !== 'POST') return ok({ drafts: [{ id: 'd1', message: { id: 'm9', threadId: 't9' } }], nextPageToken: 'n2' });
    if (p === '/drafts/d1' && !init.method) return ok({ id: 'd1', message: { id: 'm9', threadId: 't9', labelIds: ['DRAFT'], payload: { mimeType: 'text/plain', headers: [{ name: 'To', value: 'bo@example.org' }], body: { data: b64url('draft text') } } } });
    if (p === '/labels' && init.method === 'POST') return ok({ id: 'Label_7', name: JSON.parse(init.body).name });
    return ok({ id: 'r1', threadId: 't1', message: { id: 'm2', threadId: 't1' } });
  };
  return { gis, fetch, calls };
}
async function gmailWith(names, headers) {
  const f = fakes(headers);
  const s = createSession({ clientId: 'cid', scopes: GMAIL_SCOPES, hosts: GMAIL_HOSTS, domain: 'example.org', env: { gis: f.gis, fetch: f.fetch } });
  await s.signIn();
  if (names.length) await s.grant(names);
  return { g: createGmail(s), calls: f.calls };
}
const raw = (body) => Buffer.from(body.raw.replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString('utf8');
const header = (m, name) => new RegExp(`^${name}: (.*)\\r$`, 'm').exec(m)?.[1];

test('modify is one more named scope, gmail.modify', () => {
  assert.equal(GMAIL_SCOPES.modify, 'https://www.googleapis.com/auth/gmail.modify');
  assert.deepEqual(Object.keys(GMAIL_SCOPES).sort(), ['metadata', 'modify', 'readonly', 'send']);
});

test('every change needs modify, checked before any request', async () => {
  const { g, calls } = await gmailWith(['readonly', 'send']);
  for (const call of [() => g.modifyLabels('m1', { add: ['STARRED'] }), () => g.modifyThread('t1', { remove: ['INBOX'] }), () => g.trash('m1'), () => g.untrash('m1'),
    () => g.createLabel('Clients'), () => g.createDraft({ to: 'bo@example.org', subject: 's', text: 't' }), () => g.updateDraft('d1', { to: 'bo@example.org', subject: 's', text: 't' }),
    () => g.listDrafts(), () => g.getDraft('d1'), () => g.sendDraft('d1')]) {
    await assert.rejects(call, /needs Gmail permission: modify/);
  }
  assert.equal(calls.length, 0);
});

test('a held modify also covers reading and sending, since Google lets that token do both', async () => {
  const { g, calls } = await gmailWith(['modify']);
  await g.get('m1', { full: true });
  await g.list({ q: 'from:ana' });
  await g.labels();
  await g.send({ to: 'bo@example.org', subject: 's', text: 't' });
  assert.deepEqual(calls.map((c) => c.method), ['GET', 'GET', 'GET', 'POST']);
});

test('labels on a message or a thread: read state, star, archive; ids checked; nothing empty or oversized', async () => {
  const { g, calls } = await gmailWith(['modify']);
  await g.modifyLabels('m1', { add: ['STARRED'], remove: ['UNREAD', 'INBOX'] });
  assert.deepEqual(calls.at(-1), { url: `${API}/messages/m1/modify`, method: 'POST', body: { addLabelIds: ['STARRED'], removeLabelIds: ['UNREAD', 'INBOX'] } });
  await g.modifyThread('t1', { add: ['Label_7'] });
  assert.deepEqual(calls.at(-1), { url: `${API}/threads/t1/modify`, method: 'POST', body: { addLabelIds: ['Label_7'], removeLabelIds: [] } });
  const n = calls.length;
  await assert.rejects(() => g.modifyLabels('m1', {}), /add or remove at least one label/);
  await assert.rejects(() => g.modifyLabels('m1', { add: ['../x'] }), /not a Gmail id/);
  await assert.rejects(() => g.modifyLabels('../m', { add: ['STARRED'] }), /not a Gmail id/);
  await assert.rejects(() => g.modifyLabels('m1', { add: Array(101).fill('STARRED') }), /at most 100 labels/);
  assert.equal(calls.length, n);
});

test('trash and untrash only (no permanent delete); a label is created by a plain name', async () => {
  const { g, calls } = await gmailWith(['modify']);
  await g.trash('m1');
  assert.equal(calls.at(-1).url, `${API}/messages/m1/trash`);
  await g.untrash('m1');
  assert.equal(calls.at(-1).url, `${API}/messages/m1/untrash`);
  assert.equal(typeof g.delete, 'undefined');
  assert.deepEqual(await g.createLabel('Clients/2026'), { id: 'Label_7', name: 'Clients/2026' });
  assert.deepEqual(calls.at(-1).body, { name: 'Clients/2026', labelListVisibility: 'labelShow', messageListVisibility: 'show' });
  for (const bad of ['', ' ', 'a\nb', 'x'.repeat(226)]) await assert.rejects(() => g.createLabel(bad), /label name/, JSON.stringify(bad));
});

test('drafts: plain text with the same address and header rules as send; list, get, update, send', async () => {
  const { g, calls } = await gmailWith(['modify']);
  await g.createDraft({ to: 'Bo <bo@example.org>', cc: ['"Cruz, Cy" <cy@example.org>'], subject: 'Plan', text: 'Hello' });
  let c = calls.at(-1);
  assert.equal(c.url, `${API}/drafts`); assert.equal(c.method, 'POST');
  assert.equal(header(raw(c.body.message), 'To'), 'Bo <bo@example.org>');
  assert.equal(header(raw(c.body.message), 'Cc'), '"Cruz, Cy" <cy@example.org>');
  await g.updateDraft('d1', { to: 'bo@example.org', subject: 'Plan 2', text: 'Hello again' });
  c = calls.at(-1);
  assert.equal(c.url, `${API}/drafts/d1`); assert.equal(c.method, 'PUT'); assert.equal(c.body.id, 'd1');
  assert.equal(header(raw(c.body.message), 'Subject'), 'Plan 2');
  assert.deepEqual(await g.listDrafts({ max: 5 }), { drafts: [{ id: 'd1', messageId: 'm9', threadId: 't9' }], next: 'n2' });
  assert.equal(new URL(calls.at(-1).url).searchParams.get('maxResults'), '5');
  const d = await g.getDraft('d1');
  assert.equal(d.id, 'd1'); assert.equal(d.message.headers.to, 'bo@example.org');
  assert.equal(messageText(d.message).text, 'draft text');
  await g.sendDraft('d1');
  assert.deepEqual(calls.at(-1), { url: `${API}/drafts/send`, method: 'POST', body: { id: 'd1' } });
  const n = calls.length;
  await assert.rejects(() => g.createDraft({ to: 'a@example.org\r\nBcc: x@evil.test', subject: 's', text: 't' }), /not allowed|not an email address/);
  await assert.rejects(() => g.createDraft({ to: 'a@example.org', subject: 'hi\nBcc: x@evil.test', text: 't' }), /not allowed/);
  await assert.rejects(() => g.listDrafts({ max: 0 }), /max/);
  assert.equal(calls.length, n);
});

test('reply with Cc, and reply-all: sender plus original To and Cc, without me, once each', async () => {
  const { g, calls } = await gmailWith(['metadata', 'send'], { To: `${ME}, Bo <bo@example.org>`, Cc: `"Cruz, Cy" <cy@example.org>, ${ME.toUpperCase()}, bo@example.org` });
  const original = await g.get('m1');
  await g.reply(original, 'Thanks', { cc: ['dee@example.org'] });
  let m = raw(calls.at(-1).body);
  assert.equal(header(m, 'To'), 'Ana <ana@example.org>');
  assert.equal(header(m, 'Cc'), 'dee@example.org');
  await g.replyAll(original, 'Thanks all');
  m = raw(calls.at(-1).body);
  assert.equal(calls.at(-1).body.threadId, 't1');
  assert.equal(header(m, 'To'), 'Ana <ana@example.org>');
  assert.equal(header(m, 'Cc'), 'Bo <bo@example.org>, "Cruz, Cy" <cy@example.org>');
  assert.equal(header(m, 'In-Reply-To'), '<abc@mail.example>');
});

test('reply-all refuses an odd or oversized recipient list, fast, before any request', async () => {
  const many = Array.from({ length: 60 }, (_, i) => `p${i}@example.org`).join(', ');
  for (const [hdrs, msg] of [[{ Cc: many }, /at most 50/], [{ Cc: 'ok@example.org, not an address' }, /not an email address/], [{ Cc: 'a,'.repeat(200000) }, /too long/]]) {
    const { g, calls } = await gmailWith(['metadata', 'send'], hdrs);
    const original = await g.get('m1');
    const n = calls.length, t = performance.now();
    await assert.rejects(() => g.replyAll(original, 'x'), msg);
    assert.ok(performance.now() - t < 300, `took ${Math.round(performance.now() - t)} ms`);
    assert.equal(calls.length, n);
  }
});

test('G28-3: a character whose lowercase form is longer (U+0130) does not shift where HTML text is cut', () => {
  const html = 'İİİ<p>kept</p><script>hidden</script>after';
  const part = { mimeType: 'text/html', body: { data: b64url(html) } };
  assert.equal(messageText({ payload: part }).text, 'İİİ\nkept\nafter');
});
