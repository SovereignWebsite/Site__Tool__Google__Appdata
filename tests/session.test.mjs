// G24: a configurable session (createSession({ clientId, scopes, hosts, domain })), so other Google tools (Gmail,
// Calendar) use the shared sign-in instead of site copies. node --test tests/*.test.mjs, no network.
import { test } from 'node:test';
import assert from 'node:assert/strict';

const SRC = new URL(`../${process.env.API_DIR || 'api-src'}/`, import.meta.url);
const { createSession, SCOPES, TOKEN_HOSTS } = await import(new URL('index.mjs', SRC).href);

const GMAIL = { metadata: 'https://www.googleapis.com/auth/gmail.metadata', send: 'https://www.googleapis.com/auth/gmail.send' };
const ID = ['openid', 'email', 'profile'];
const USERINFO = 'https://openidconnect.googleapis.com/v1/userinfo';

// A fake GIS and fetch. who: the account userinfo reports for each token in turn.
function fake({ grant = (asked) => asked, error = null, who = [{ email: 'test.user@example.org', email_verified: true, hd: 'example.org' }] } = {}) {
  const log = { inits: [], revoked: [], calls: [] };
  let n = 0;
  const gis = {
    initTokenClient(cfg) {
      log.inits.push(cfg);
      return { requestAccessToken() { queueMicrotask(() => (error ? cfg.callback({ error }) : cfg.callback({ access_token: `tok-${++n}`, expires_in: 3599, scope: grant(cfg.scope.split(' ')).join(' ') }))); } };
    },
    revoke(t, cb) { log.revoked.push(t); cb(); },
  };
  const fetch = async (url, init = {}) => {
    const auth = new Headers(init.headers).get('Authorization');
    log.calls.push({ url, auth });
    if (url === USERINFO) { const i = Number(auth.split('-')[1]) - 1; const me = who[Math.min(i, who.length - 1)]; return { ok: true, json: async () => me }; }
    return { ok: true, json: async () => ({ ok: true }) };
  };
  return { gis, fetch, log };
}
const gmail = (f, extra = {}) => createSession({ clientId: 'cid', scopes: GMAIL, hosts: ['gmail.googleapis.com'], domain: 'example.org', env: { gis: f.gis, fetch: f.fetch }, ...extra });

test('defaults are v0.1 behaviour: the five scopes and the two Google API hosts', async () => {
  const f = fake({ who: [{}] });
  const s = createSession({ clientId: 'cid', env: { gis: f.gis, fetch: f.fetch } });
  await s.signIn();
  assert.deepEqual(f.log.inits[0].scope.split(' '), ID);
  assert.equal(f.log.inits[0].hd, undefined, 'no domain hint without a domain');
  assert.equal(f.log.calls.length, 0, 'no userinfo call without a domain');
  await s.grant(['appdata', 'file']);
  assert.ok(s.has('appdata') && s.has('file'));
  assert.deepEqual([...TOKEN_HOSTS], ['www.googleapis.com', 'sheets.googleapis.com']);
  assert.ok(SCOPES.appdata && SCOPES.file);
});

test('configured scopes and hosts: incremental, nothing beyond the list, token only to the configured hosts', async () => {
  const f = fake();
  const s = gmail(f);
  const me = await s.signIn();
  assert.equal(me.email, 'test.user@example.org');
  assert.equal(f.log.inits[0].include_granted_scopes, false);
  assert.equal(f.log.inits[0].hd, 'example.org');
  assert.deepEqual(f.log.inits[0].scope.split(' '), ID);
  await s.grant(['metadata']);
  assert.deepEqual(f.log.inits[1].scope.split(' '), [...ID, GMAIL.metadata]);
  assert.ok(s.has('metadata') && !s.has('send'));
  await assert.rejects(() => s.grant(['https://mail.google.com/']), /scope not allowed/);
  await assert.rejects(() => s.grant(['appdata']), /scope not allowed/, 'the default scopes are not on a configured list');
  await assert.rejects(() => s.fetch('https://www.googleapis.com/drive/v3/files'), /never sent/);
  await s.fetch('https://gmail.googleapis.com/gmail/v1/users/me/labels');
  assert.ok(f.log.calls.at(-1).url.startsWith('https://gmail.googleapis.com/'));
});

test('domain: the account is checked before the token is held; look-alikes, unverified and wrong hd are refused and revoked', async () => {
  for (const bad of [
    { email: 'x@example.org.evil.test', email_verified: true },
    { email: 'x@gmail.com', email_verified: true },
    { email: 'x@example.org' },
    { email: 'x@example.org', email_verified: false },
    { email: 'x@example.org', email_verified: true, hd: 'other.test' },
  ]) {
    const f = fake({ who: [bad] });
    const s = gmail(f);
    await assert.rejects(() => s.signIn(), /works only with example\.org accounts/, JSON.stringify(bad));
    assert.equal(s.isSignedIn(), false);
    assert.deepEqual(f.log.revoked, ['tok-1']);
  }
  // a later grant from another account leaves the good session untouched
  const f = fake({ who: [{ email: 'a@example.org', email_verified: true }, { email: 'b@gmail.com', email_verified: true }] });
  const s = gmail(f);
  await s.signIn();
  await assert.rejects(() => s.grant(['metadata']), /works only with example\.org accounts/);
  assert.equal(s.email(), 'a@example.org');
  assert.ok(s.isSignedIn() && !s.has('metadata'));
  assert.deepEqual(f.log.revoked, ['tok-2']);
});

test('a refused token is revoked; when it was for the same account, the held session ends too', async () => {
  const f = fake({ grant: (a) => [...a, 'https://mail.google.com/'] });
  const s = gmail(f);
  await assert.rejects(() => s.signIn(), /more access than was asked/);
  assert.deepEqual(f.log.revoked, ['tok-1']);
  let wide = false;
  const g = fake({ grant: (a) => (wide ? [...a, 'https://mail.google.com/'] : a) });
  const t = gmail(g);
  await t.signIn();
  wide = true;
  await assert.rejects(() => t.grant(['metadata']), /more access than was asked/);
  assert.deepEqual(g.log.revoked, ['tok-2']);
  assert.equal(t.isSignedIn(), false, "revoking removes the app's grant for that account, so the held token is dropped too");
});

test('plain messages: a cancelled consent is not a domain refusal', async () => {
  await assert.rejects(() => gmail(fake({ error: 'access_denied' })).signIn(), /cancelled, or Google refused it/);
  await assert.rejects(() => gmail(fake({ error: 'org_internal' })).signIn(), /works only with example\.org accounts/);
  await assert.rejects(() => gmail(fake({ error: 'admin_policy_enforced' })).signIn(), /works only with example\.org accounts/);
});

test('configuration is checked: scope URLs only, hosts as plain names, a domain as a plain name', () => {
  assert.throws(() => createSession({ clientId: 'c', scopes: { bad: 'not a scope' } }), /scope/);
  assert.throws(() => createSession({ clientId: 'c', hosts: ['https://x.example'] }), /host/);
  assert.throws(() => createSession({ clientId: 'c', hosts: ['*.googleapis.com'] }), /host/);
  assert.throws(() => createSession({ clientId: 'c', domain: '@example.org' }), /domain/);
});

// v0.5.0, for External clients (any Google account; Dinis 2026-12-12 23:32Z): check the account without a domain.
const anyAccount = (f) => createSession({ clientId: 'cid', scopes: GMAIL, hosts: ['gmail.googleapis.com'], account: 'verified', env: { gis: f.gis, fetch: f.fetch } });

test('account "verified": any verified Google account, checked before the token is held; no hd hint', async () => {
  const f = fake({ who: [{ email: 'Someone@Gmail.com', email_verified: true }] });
  const s = anyAccount(f);
  assert.deepEqual(await s.signIn(), { scopes: ID, email: 'someone@gmail.com' });
  assert.equal(f.log.inits[0].hd, undefined);
  assert.equal(f.log.calls[0].url, USERINFO);
  assert.equal(s.email(), 'someone@gmail.com');
  for (const who of [{ email: 'x@gmail.com', email_verified: false }, { email: 'x@gmail.com' }, { email_verified: true }, { email: 'not-an-address', email_verified: true }]) {
    const g = fake({ who: [who] });
    const t = anyAccount(g);
    await assert.rejects(t.signIn(), /could not be verified|not let in/i, JSON.stringify(who));
    assert.equal(t.isSignedIn(), false);
    assert.deepEqual(g.log.revoked, ['tok-1']);
  }
});

test('a later grant from another account is refused and its token revoked; the held session stays (domain or verified)', async () => {
  for (const make of [anyAccount, (f) => gmail(f)]) {
    const f = fake({ who: [{ email: 'one@example.org', email_verified: true }, { email: 'two@example.org', email_verified: true }] });
    const s = make(f);
    await s.signIn();
    await assert.rejects(s.grant(['send']), /signed in as one@example\.org/);
    assert.deepEqual(f.log.revoked, ['tok-2']);
    assert.equal(s.isSignedIn(), true); assert.equal(s.email(), 'one@example.org'); assert.equal(s.has('send'), false);
    await s.signOut();
    const g = fake({ who: [{ email: 'two@example.org', email_verified: true }] });
    const t = make(g);
    await t.signIn();
    assert.equal(t.email(), 'two@example.org', 'after sign-out another account may sign in');
  }
});

test('account must be "verified" or left out', () => {
  assert.throws(() => createSession({ clientId: 'cid', account: 'any' }), /account/);
});
