// G26: the shared Gmail module (gmail.mjs) on the configurable session (G24). node --test tests/*.test.mjs, no network.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const SRC = new URL(`../${process.env.API_DIR || 'api-src'}/`, import.meta.url);
const { createSession, createGmail, GMAIL_SCOPES, GMAIL_HOSTS } = await import(new URL('index.mjs', SRC).href);
const API = 'https://gmail.googleapis.com/gmail/v1/users/me';

// A fake GIS that grants what is asked, and a fake Gmail that records each call.
function fakes() {
  const calls = [];
  const gis = { initTokenClient(cfg) { return { requestAccessToken() { queueMicrotask(() => cfg.callback({ access_token: 'T', expires_in: 3599, scope: cfg.scope })); } }; }, revoke(t, cb) { cb(); } };
  const fetch = async (url, init = {}) => {
    calls.push({ url, method: init.method || 'GET', body: init.body });
    const u = new URL(url);
    if (u.hostname === 'openidconnect.googleapis.com') return { ok: true, json: async () => ({ email: 'test.user@example.org', email_verified: true }) };
    if (u.pathname.endsWith('/labels')) return { ok: true, json: async () => ({ labels: [{ id: 'INBOX', name: 'INBOX' }] }) };
    if (u.pathname.endsWith('/messages') && init.method !== 'POST') return { ok: true, json: async () => ({ messages: [{ id: 'm1', threadId: 't1' }], nextPageToken: 'p2' }) };
    if (/\/messages\/m1$/.test(u.pathname)) return { ok: true, json: async () => ({ id: 'm1', threadId: 't1', labelIds: ['INBOX'], payload: { headers: [
      { name: 'From', value: 'Ana <ana@example.org>' }, { name: 'Subject', value: 'Plan' }, { name: 'Message-ID', value: '<abc@mail.example>' }, { name: 'References', value: '<root@mail.example>' }, { name: 'Date', value: 'Fri, 12 Dec 2026 21:00:00 +0000' }] } }) };
    if (u.pathname.endsWith('/messages/send')) return { ok: true, json: async () => ({ id: 'sent1', threadId: JSON.parse(init.body).threadId || 'new' }) };
    return { ok: false, status: 404, statusText: 'Not Found', json: async () => ({ error: { message: 'no route' } }) };
  };
  return { gis, fetch, calls };
}
async function gmailWith(names) {
  const f = fakes();
  const session = createSession({ clientId: 'cid', scopes: GMAIL_SCOPES, hosts: GMAIL_HOSTS, domain: 'example.org', env: { gis: f.gis, fetch: f.fetch } });
  await session.signIn();
  if (names.length) await session.grant(names);
  return { g: createGmail(session), session, calls: f.calls };
}
const raw = (body) => Buffer.from(JSON.parse(body).raw.replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString('utf8');

test('scopes and hosts: metadata, readonly, send only; the token only to gmail.googleapis.com', () => {
  assert.deepEqual(Object.keys(GMAIL_SCOPES).sort(), ['metadata', 'modify', 'readonly', 'send']);
  for (const s of Object.values(GMAIL_SCOPES)) assert.match(s, /^https:\/\/www\.googleapis\.com\/auth\/gmail\.(metadata|readonly|send|modify)$/);
  assert.deepEqual([...GMAIL_HOSTS], ['gmail.googleapis.com']);
});

test('each call needs its own permission, asked for first; nothing is sent without it', async () => {
  const { g, calls } = await gmailWith([]);
  const before = calls.length;
  await assert.rejects(() => g.labels(), /needs Gmail permission: metadata or readonly/);
  await assert.rejects(() => g.list(), /needs Gmail permission/);
  await assert.rejects(() => g.get('m1', { full: true }), /needs Gmail permission: readonly/);
  await assert.rejects(() => g.send({ to: 'a@example.org', subject: 's', text: 't' }), /needs Gmail permission: send/);
  assert.equal(calls.length, before, 'no Gmail call was made');
});

test('metadata first: labels, list and headers; search needs readonly (Gmail refuses q with metadata)', async () => {
  const { g, calls } = await gmailWith(['metadata']);
  assert.deepEqual((await g.labels()).map((l) => l.id), ['INBOX']);
  const page = await g.list({ labelIds: ['INBOX'], max: 10 });
  assert.deepEqual(page, { messages: [{ id: 'm1', threadId: 't1' }], next: 'p2' });
  const lu = new URL(calls.at(-1).url);
  assert.equal(lu.searchParams.get('maxResults'), '10'); assert.equal(lu.searchParams.get('labelIds'), 'INBOX');
  await assert.rejects(() => g.list({ q: 'from:ana' }), /search needs Gmail permission: readonly/);
  const m = await g.get('m1');
  const gu = new URL(calls.at(-1).url);
  assert.equal(gu.searchParams.get('format'), 'metadata');
  assert.deepEqual(gu.searchParams.getAll('metadataHeaders'), ['From', 'To', 'Cc', 'Subject', 'Date', 'Message-ID', 'References', 'Reply-To']);
  assert.equal(m.headers.subject, 'Plan'); assert.equal(m.headers['message-id'], '<abc@mail.example>');
  await assert.rejects(() => g.get('../../x'), /not a Gmail id/);
  await assert.rejects(() => g.list({ max: 1000 }), /max/);
});

test('full read only with readonly', async () => {
  const { g, calls } = await gmailWith(['readonly']);
  await g.get('m1', { full: true });
  assert.equal(new URL(calls.at(-1).url).searchParams.get('format'), 'full');
  await g.list({ q: 'from:ana' });
  assert.equal(new URL(calls.at(-1).url).searchParams.get('q'), 'from:ana');
});

test('send: a plain-text RFC 2822 message; header injection refused; non-ASCII subject encoded', async () => {
  const { g, calls } = await gmailWith(['send']);
  const r = await g.send({ to: 'Ana <ana@example.org>', cc: ['bo@example.org'], subject: 'Olá, plan', text: 'Line one\nLine two' });
  assert.equal(r.id, 'sent1');
  const c = calls.at(-1);
  assert.equal(c.url, `${API}/messages/send`); assert.equal(c.method, 'POST');
  const m = raw(c.body);
  assert.match(m, /^To: Ana <ana@example\.org>\r\n/m);
  assert.match(m, /^Cc: bo@example\.org\r\n/m);
  assert.match(m, /^Subject: =\?UTF-8\?B\?[A-Za-z0-9+/=]+\?=\r\n/m);
  assert.match(m, /^Content-Type: text\/plain; charset=UTF-8\r\n/m);
  assert.match(m, /^Content-Transfer-Encoding: base64\r\n/m);
  const body = m.split('\r\n\r\n')[1];
  assert.equal(Buffer.from(body.replace(/\r\n/g, ''), 'base64').toString('utf8'), 'Line one\nLine two');
  for (const bad of [{ to: 'a@example.org\r\nBcc: x@evil.test' }, { to: 'a@example.org', subject: 'hi\nBcc: x@evil.test' }, { to: 'not an address' }, { to: 'a@example.org', cc: ['b@example.org\r\nX: y'] }]) {
    await assert.rejects(() => g.send({ subject: 's', text: 't', ...bad }), /not allowed|not an email address/, JSON.stringify(bad));
  }
  await assert.rejects(() => g.send({ to: Array(51).fill('a@example.org'), subject: 's', text: 't' }), /at most 50/);
});

test('reply: same thread, In-Reply-To and References, one "Re:", to the sender', async () => {
  const { g, calls } = await gmailWith(['metadata', 'send']);
  const original = await g.get('m1');
  await g.reply(original, 'Thanks');
  const c = calls.at(-1);
  assert.equal(JSON.parse(c.body).threadId, 't1');
  const m = raw(c.body);
  assert.match(m, /^To: Ana <ana@example\.org>\r\n/m);
  assert.match(m, /^Subject: Re: Plan\r\n/m);
  assert.match(m, /^In-Reply-To: <abc@mail\.example>\r\n/m);
  assert.match(m, /^References: <root@mail\.example> <abc@mail\.example>\r\n/m);
  await g.reply({ ...original, headers: { ...original.headers, subject: 'Re: Plan' } }, 'again');
  assert.match(raw(calls.at(-1).body), /^Subject: Re: Plan\r\n/m);
});

test('no storage, cookies, console or eval in gmail.mjs', () => {
  const src = readFileSync(fileURLToPath(new URL('gmail.mjs', SRC)), 'utf8');
  for (const bad of [/localStorage/, /sessionStorage/, /indexedDB/i, /document\.cookie/, /console\./, /eval\(/]) assert.ok(!bad.test(src), String(bad));
});
