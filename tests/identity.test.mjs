// identity.test.mjs: G17 v0.6.0 identity.mjs, the ID-token sign-in (google.accounts.id, auto_select, FedCM).
// No network: Google's keys are made here, its certs endpoint and google.accounts.id are stand-ins.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createIdentity, GOOGLE_CERTS_URL, ID_ISSUERS, GoogleApiError } from '../api-src/index.mjs';

const CLIENT = '1234-abc.apps.googleusercontent.com';
const NOW = Date.UTC(2026, 11, 13, 1, 0, 0);
const b64u = (bytes) => Buffer.from(bytes).toString('base64url');
const enc = (o) => b64u(Buffer.from(JSON.stringify(o)));

async function rsaKey(kid) {
  const pair = await crypto.subtle.generateKey({ name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' }, true, ['sign', 'verify']);
  const jwk = await crypto.subtle.exportKey('jwk', pair.publicKey);
  return { kid, privateKey: pair.privateKey, jwk: { kty: 'RSA', alg: 'RS256', use: 'sig', kid, n: jwk.n, e: jwk.e } };
}
async function sign(key, payload, header = {}) {
  const h = enc({ alg: 'RS256', typ: 'JWT', kid: key.kid, ...header });
  const p = enc(payload);
  const sig = await crypto.subtle.sign('RSASSA-PKCS1-v1_5', key.privateKey, Buffer.from(`${h}.${p}`));
  return `${h}.${p}.${b64u(new Uint8Array(sig))}`;
}
const claims = (nonce, extra = {}) => ({
  iss: 'https://accounts.google.com', aud: CLIENT, azp: CLIENT, sub: '1100000000000000001', email: 'ana@example.org', email_verified: true,
  name: 'Ana Example', picture: 'https://lh3.googleusercontent.com/a/photo', iat: NOW / 1000 - 10, exp: NOW / 1000 + 3600, nonce, ...extra,
});

// A stand-in for google.accounts.id. answer(config) returns the credential to send to the callback, or a moment
// ({ skipped } / { dismissed: reason }) to send to prompt's listener, or 'silence' (nothing at all).
function fakeId(answer) {
  const calls = { initialize: [], prompt: 0, cancel: 0, disableAutoSelect: 0 };
  const id = {
    initialize(config) { calls.initialize.push(config); this.config = config; },
    async prompt(listener) {
      calls.prompt++;
      const a = await answer(this.config);
      if (a === 'silence') return;
      if (typeof a === 'string') return this.config.callback({ credential: a, select_by: 'auto' });
      if (a.skipped) return listener?.({ isSkippedMoment: () => true, isDismissedMoment: () => false, getSkippedReason: () => 'auto_cancel' });
      if (a.dismissed) return listener?.({ isSkippedMoment: () => false, isDismissedMoment: () => true, getDismissedReason: () => a.dismissed });
    },
    cancel() { calls.cancel++; },
    disableAutoSelect() { calls.disableAutoSelect++; },
  };
  return { id, calls };
}
function certs(keys, log = []) {
  return async (url, init) => {
    log.push({ url, init });
    if (url !== GOOGLE_CERTS_URL) throw new Error('unexpected fetch ' + url);
    return new Response(JSON.stringify({ keys: keys.map((k) => k.jwk) }), { status: 200, headers: { 'content-type': 'application/json' } });
  };
}
async function setup({ answer, keys, fetchLog, now = NOW, ...opts }) {
  const key = keys?.[0] ?? await rsaKey('k1');
  const { id, calls } = fakeId(answer ?? ((config) => sign(key, claims(config.nonce))));
  const identity = createIdentity({ clientId: CLIENT, ...opts, env: { id, fetch: certs(keys ?? [key], fetchLog), now: () => now } });
  return { identity, calls, key };
}

test('auto sign-in: a valid ID token gives who is signed in, from memory, with no access token', async () => {
  const log = [];
  const { identity, calls } = await setup({ fetchLog: log });
  const me = await identity.autoSignIn();
  assert.deepEqual(me, { sub: '1100000000000000001', email: 'ana@example.org', emailVerified: true, name: 'Ana Example', picture: 'https://lh3.googleusercontent.com/a/photo', hd: '' });
  assert.deepEqual(identity.current(), me);
  const cfg = calls.initialize[0];
  assert.equal(cfg.client_id, CLIENT);
  assert.equal(cfg.auto_select, true);
  assert.equal('use_fedcm_for_prompt' in cfg, false, 'deprecated and ignored by GIS');
  assert.match(cfg.nonce, /^[A-Za-z0-9_-]{43}$/, 'a 256-bit nonce, base64url');
  assert.equal(log.length, 1);
  assert.equal(log[0].init.credentials, 'omit');
  assert.equal(log[0].init.referrerPolicy, 'no-referrer');
  assert.equal(JSON.stringify(me).includes('eyJ'), false, 'the raw ID token is not returned');
});

test('a fresh nonce per attempt, and a token carrying another nonce is never believed (v0.8.0: ignored, AD6-1)', async () => {
  const key = await rsaKey('k1');
  let first;
  const { identity, calls } = await setup({ keys: [key], timeoutMs: 50, answer: (config) => { first ??= config.nonce; return sign(key, claims(first)); } });
  await identity.autoSignIn();
  await assert.rejects(identity.autoSignIn(), (e) => e instanceof GoogleApiError && e.status === 401 && /no automatic sign-in/.test(e.message));
  assert.notEqual(calls.initialize[0].nonce, calls.initialize[1].nonce);
  assert.equal(identity.current(), null, 'a refused token leaves nobody signed in');
});

for (const [name, change, pattern] of [
  ['another audience', { aud: 'other.apps.googleusercontent.com' }, /audience/],
  ['another azp', { azp: 'other.apps.googleusercontent.com' }, /audience/],
  ['another issuer', { iss: 'https://evil.example' }, /issuer/],
  ['expired', { exp: NOW / 1000 - 120 }, /expired/],
  ['issued in the future', { iat: NOW / 1000 + 600 }, /future/],
  ['no subject', { sub: '' }, /subject/],
  ['unverified email', { email_verified: false }, /verified/],
]) {
  test(`refused: ${name}`, async () => {
    const key = await rsaKey('k1');
    const { identity } = await setup({ keys: [key], answer: (config) => sign(key, claims(config.nonce, change)) });
    await assert.rejects(identity.autoSignIn(), (e) => e instanceof GoogleApiError && e.status === 401 && pattern.test(e.message));
    assert.equal(identity.current(), null);
  });
}

test('both issuer spellings Google documents are accepted', async () => {
  assert.deepEqual([...ID_ISSUERS].sort(), ['accounts.google.com', 'https://accounts.google.com']);
  const key = await rsaKey('k1');
  const { identity } = await setup({ keys: [key], answer: (config) => sign(key, claims(config.nonce, { iss: 'accounts.google.com' })) });
  assert.equal((await identity.autoSignIn()).email, 'ana@example.org');
});

test('signature: a changed payload, another key, alg none or HS256 are refused', async () => {
  const key = await rsaKey('k1'), other = await rsaKey('k1');
  const tamper = async (config) => { const [h, , s] = (await sign(key, claims(config.nonce))).split('.'); return `${h}.${enc(claims(config.nonce, { email: 'bo@example.org' }))}.${s}`; };
  for (const answer of [
    tamper,
    (config) => sign(other, claims(config.nonce)),
  ]) {
    const { identity } = await setup({ keys: [key], answer });
    await assert.rejects(identity.autoSignIn(), (e) => e instanceof GoogleApiError && e.status === 401 && /bad signature/.test(e.message));
    assert.equal(identity.current(), null);
  }
  // alg is checked before any key is used: a signature made with the RSA key but labelled HS256 or none is refused.
  for (const alg of ['none', 'HS256', 'RS512']) {
    const log = [];
    const { identity } = await setup({ keys: [key], fetchLog: log, answer: async (config) => { const [, p, s] = (await sign(key, claims(config.nonce))).split('.'); return `${enc({ alg, kid: 'k1' })}.${p}.${s}`; } });
    await assert.rejects(identity.autoSignIn(), (e) => e.status === 401 && /not an RS256 token/.test(e.message));
    assert.equal(log.length, 0);
  }
});

test('malformed tokens are refused before any key is fetched', async () => {
  const key = await rsaKey('k1');
  for (const bad of ['', 'a.b', 'a.b.c.d', 'x'.repeat(9000), '!!!.@@@.###', `${enc({ alg: 'RS256' })}.${enc(claims('n'))}.AAAA`]) {
    const log = [];
    const { identity } = await setup({ keys: [key], fetchLog: log, answer: () => bad });
    await assert.rejects(identity.autoSignIn(), GoogleApiError);
    assert.equal(log.length, 0, `no fetch for ${bad.slice(0, 20)}`);
  }
});

test('key rotation: an unknown kid fetches the keys once more, then fails', async () => {
  const old = await rsaKey('old'), fresh = await rsaKey('new');
  const log = [];
  let served = [old];
  const { id } = fakeId(async (config) => sign(fresh, claims(config.nonce)));
  const fetch = async (url, init) => { log.push(url); const keys = served; served = [old, fresh]; return new Response(JSON.stringify({ keys: keys.map((k) => k.jwk) })); };
  const identity = createIdentity({ clientId: CLIENT, env: { id, fetch, now: () => NOW } });
  assert.equal((await identity.autoSignIn()).email, 'ana@example.org');
  assert.equal(log.length, 2);
  const { id: id2 } = fakeId(async (config) => sign(await rsaKey('gone'), claims(config.nonce)));
  const fetch2 = async () => new Response(JSON.stringify({ keys: [old.jwk] }));
  const identity2 = createIdentity({ clientId: CLIENT, env: { id: id2, fetch: fetch2, now: () => NOW } });
  await assert.rejects(identity2.autoSignIn(), /signing key/);
});

test('certs: a bad answer or a key that is not RSA for signing is refused', async () => {
  const key = await rsaKey('k1');
  for (const body of [{ keys: [{ ...key.jwk, kty: 'EC' }] }, { keys: [{ ...key.jwk, use: 'enc' }] }, { keys: [{ ...key.jwk, alg: 'RS512' }] }, { nokeys: 1 }]) {
    const { id } = fakeId((config) => sign(key, claims(config.nonce)));
    const identity = createIdentity({ clientId: CLIENT, env: { id, fetch: async () => new Response(JSON.stringify(body)), now: () => NOW } });
    await assert.rejects(identity.autoSignIn(), GoogleApiError);
  }
  const { id } = fakeId((config) => sign(key, claims(config.nonce)));
  const identity = createIdentity({ clientId: CLIENT, env: { id, fetch: async () => new Response('down', { status: 503 }), now: () => NOW } });
  await assert.rejects(identity.autoSignIn(), (e) => e.status === 503);
});

test('domain: only that Workspace domain is let in (hd and email)', async () => {
  const key = await rsaKey('k1');
  const ok = await setup({ keys: [key], domain: 'example.org', answer: (c) => sign(key, claims(c.nonce, { hd: 'example.org' })) });
  assert.equal((await ok.identity.autoSignIn()).hd, 'example.org');
  assert.equal(ok.calls.initialize[0].hd, 'example.org');
  for (const change of [{ hd: 'other.org' }, { hd: undefined }, { email: 'ana@other.org', hd: 'example.org' }]) {
    const bad = await setup({ keys: [key], domain: 'example.org', answer: (c) => sign(key, claims(c.nonce, change)) });
    await assert.rejects(bad.identity.autoSignIn(), (e) => e.status === 403);
    assert.equal(bad.identity.current(), null);
  }
  assert.throws(() => createIdentity({ clientId: CLIENT, domain: 'not a domain', env: {} }), GoogleApiError);
});

test('no silent sign-in possible: skipped, dismissed or silent prompt rejects, cancels and holds nobody', async () => {
  for (const answer of [() => ({ skipped: true }), () => ({ dismissed: 'cancel_called' }), () => 'silence']) {
    const { identity, calls } = await setup({ answer, timeoutMs: 50 });
    await assert.rejects(identity.autoSignIn(), (e) => e instanceof GoogleApiError && e.status === 401 && /no automatic sign-in/.test(e.message));
    assert.equal(calls.cancel, 1);
    assert.equal(identity.current(), null);
  }
});

test('a credential after a time-out is ignored', async () => {
  const key = await rsaKey('k1');
  let late;
  const { identity } = await setup({ keys: [key], timeoutMs: 20, answer: (c) => { late = () => sign(key, claims(c.nonce)).then((t) => c.callback({ credential: t })); return 'silence'; } });
  await assert.rejects(identity.autoSignIn(), /no automatic sign-in/);
  await late();
  await new Promise((r) => setTimeout(r, 20));
  assert.equal(identity.current(), null);
});

test('one attempt at a time', async () => {
  const { identity } = await setup({ answer: () => 'silence', timeoutMs: 30 });
  const first = identity.autoSignIn();
  await assert.rejects(identity.autoSignIn(), /already/);
  await assert.rejects(first);
});

test('signOut forgets the person and stops automatic sign-in at the next visit', async () => {
  const { identity, calls } = await setup({});
  await identity.autoSignIn();
  identity.signOut();
  assert.equal(identity.current(), null);
  assert.equal(calls.disableAutoSelect, 1);
});

test('configuration: client ID required, GIS id API required, no scopes involved', async () => {
  await assert.rejects(createIdentity({ env: { id: fakeId(() => 'silence').id } }).autoSignIn(), (e) => e.status === 0 && /client ID/.test(e.message));
  await assert.rejects(createIdentity({ clientId: CLIENT, env: { fetch: async () => {} } }).autoSignIn(), /not loaded/);
  const src = readFileSync(new URL('../api-src/identity.mjs', import.meta.url), 'utf8');
  assert.equal(/localStorage|sessionStorage|indexedDB|document\.cookie|console\./.test(src), false, 'nothing kept in storage or logs');
  assert.equal(/scope/i.test(src.replace(/\/\/.*$/gm, '')), false, 'no OAuth scope in the identity module');
});

test('a throw from google.accounts.id rejects at once and leaves no timer to cancel later', async () => {
  for (const where of ['initialize', 'prompt']) {
    const { id, calls } = fakeId(() => 'silence');
    const original = id[where];
    id[where] = function (...a) { if (where === 'prompt') original.apply(this, a); throw new Error('GIS failed'); };
    if (where === 'initialize') id.initialize = function () { throw new Error('GIS failed'); };
    const identity = createIdentity({ clientId: CLIENT, timeoutMs: 30, env: { id, fetch: async () => {}, now: () => NOW } });
    await assert.rejects(identity.autoSignIn(), /GIS failed/);
    await new Promise((r) => setTimeout(r, 60));
    assert.equal(calls.cancel, 0, `no late cancel after a throw in ${where}`);
    await assert.rejects(identity.autoSignIn(), /GIS failed/, 'not stuck as busy');
  }
});

test('AD6-1: a credential from a timed-out attempt arriving during the next one is ignored; the next one gets its own', async () => {
  const key = await rsaKey('k1');
  const nonces = [];
  const { id } = fakeId(() => 'silence');
  id.prompt = async function () { nonces.push(this.config.nonce); };
  const identity = createIdentity({ clientId: CLIENT, timeoutMs: 30, env: { id, fetch: certs([key]), now: () => NOW } });
  await assert.rejects(identity.autoSignIn(), /no automatic sign-in/);
  const second = identity.autoSignIn();
  await new Promise((r) => setTimeout(r, 0));
  id.config.callback({ credential: await sign(key, claims(nonces[0])) }); // the first attempt's late credential
  id.config.callback({ credential: await sign(key, claims(nonces[1])) }); // this attempt's own
  assert.equal((await second).email, 'ana@example.org');
});

test('AD6-2: a signature of impossible base64url length is refused as malformed, before any key is used', async () => {
  const key = await rsaKey('k1');
  const log = [];
  const { identity } = await setup({ keys: [key], fetchLog: log, answer: async (config) => {
    const t = await sign(key, claims(config.nonce));
    return t.slice(0, t.lastIndexOf('.') + 1) + 'A'; // one base64url character: no whole byte
  } });
  await assert.rejects(identity.autoSignIn(), (e) => e instanceof GoogleApiError && e.status === 401 && /ID token refused: malformed/.test(e.message));
  assert.equal(log.length, 0, 'Google\'s keys were not fetched');
});
