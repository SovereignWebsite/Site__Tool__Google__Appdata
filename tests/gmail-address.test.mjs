// G27 (cl-1.security.semgrep GM-1, Site__Platform__Semgrep 349deb2): addresses parse one way only.
// Matched angle brackets; a display name with a comma or other specials must be quoted; output is re-quoted.
import { test } from 'node:test';
import assert from 'node:assert/strict';

const SRC = new URL(`../${process.env.API_DIR || 'api-src'}/`, import.meta.url);
const { createSession, createGmail, GMAIL_SCOPES, GMAIL_HOSTS } = await import(new URL('index.mjs', SRC).href);

async function sender() {
  const sent = [];
  const gis = { initTokenClient(cfg) { return { requestAccessToken() { queueMicrotask(() => cfg.callback({ access_token: 'T', expires_in: 3599, scope: cfg.scope })); } }; }, revoke(t, cb) { cb(); } };
  const fetch = async (url, init = {}) => {
    if (new URL(url).hostname === 'openidconnect.googleapis.com') return { ok: true, json: async () => ({ email: 'test.user@example.org', email_verified: true }) };
    sent.push(Buffer.from(JSON.parse(init.body).raw.replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString('utf8'));
    return { ok: true, json: async () => ({ id: 's1', threadId: 't1' }) };
  };
  const s = createSession({ clientId: 'cid', scopes: GMAIL_SCOPES, hosts: GMAIL_HOSTS, domain: 'example.org', env: { gis, fetch } });
  await s.signIn(); await s.grant(['send']);
  const g = createGmail(s);
  return async (to) => { await g.send({ to, subject: 's', text: 't' }); return /^To: (.*)\r$/m.exec(sent.at(-1))[1]; };
}

test('GM-1: unbalanced brackets, an unquoted comma and stray text are refused before any request', async () => {
  const to = await sender();
  for (const bad of ['Name <a@example.org', 'a@example.org>', 'a, b <bob@example.org>', '<a@example.org> extra', 'A <b <c@example.org>>',
    '"Ana" Cruz <a@example.org>', '"An"a" <a@example.org>', '"An\\a" <a@example.org>', 'Ana; Bo <a@example.org>', 'a@b@example.org', '']) {
    await assert.rejects(() => to(bad), /not an email address|line breaks/, JSON.stringify(bad));
  }
});

test('GM-1: accepted forms come out in one unambiguous form', async () => {
  const to = await sender();
  assert.equal(await to('ana@example.org'), 'ana@example.org');
  assert.equal(await to('  Ana Cruz   <ana@example.org> '), 'Ana Cruz <ana@example.org>');
  assert.equal(await to('<ana@example.org>'), 'ana@example.org');
  assert.equal(await to('"Cruz, Ana" <ana@example.org>'), '"Cruz, Ana" <ana@example.org>');
  assert.equal(await to('Ana C. Cruz <ana@example.org>'), '"Ana C. Cruz" <ana@example.org>');
  assert.match(await to('José <jose@example.org>'), /^=\?UTF-8\?B\?[A-Za-z0-9+/=]+\?= <jose@example\.org>$/);
  assert.equal(await to(['a@example.org', '"Cruz, Ana" <ana@example.org>']), 'a@example.org, "Cruz, Ana" <ana@example.org>');
});

test('G28-2: a long address (sender-controlled From or Reply-To in reply()) is refused fast, before the pattern runs', async () => {
  const to = await sender();
  for (const bad of [' '.repeat(32000) + '<a@example.org>', 'A' + ' '.repeat(32000) + 'B <a@example.org>', 'a'.repeat(400) + '@example.org']) {
    const t = performance.now();
    await assert.rejects(() => to(bad), /not an email address|too long/);
    assert.ok(performance.now() - t < 200, `took ${Math.round(performance.now() - t)} ms`);
  }
});
