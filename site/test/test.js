// cl-1.gcp gen 1, 11 Dec 2026. Google Identity Services token model (browser only), scope drive.appdata.
// Each client gets its own token; nothing is stored outside this page's memory.
(function () {
  'use strict';
  var SCOPE = 'https://www.googleapis.com/auth/drive.appdata';
  var API = 'https://www.googleapis.com/drive/v3';
  var UPLOAD = 'https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,name,size';
  var tokens = {};
  var probeName = null;
  // Ids of the files this page created in this run, from Google's own create receipts. Step 5 deletes these and
  // nothing else: never anything found by listing (the folder may hold another app's data, such as a user key).
  var created = [];
  var out = document.getElementById('out');
  function log(s, cls) {
    var line = document.createElement('div');
    line.textContent = new Date().toISOString().slice(11, 19) + 'Z  ' + s;
    if (cls) line.className = cls;
    if (out.textContent === 'Ready.') out.textContent = '';
    out.appendChild(line);
  }
  function clientId(k) {
    var id = (window.APPDATA_TEST || {})['client' + k];
    if (!id) throw new Error('client ' + k + ' is not set in config.js');
    return id;
  }
  // Safari (cell brief AgileCell__Platform__Google cf41f50): Google's script loads when this page opens, because this
  // page's purpose is Google sign-in (an exception to the site's rule, on this page only); each step asks Google for its
  // token in the tap itself, with nothing awaited first, so Safari lets the window open. A blocked window offers
  // "Continue with Google", which repeats the step from its own tap.
  var gisReady = null;
  function gis() {
    if (window.google && google.accounts && google.accounts.oauth2) return Promise.resolve();
    if (!gisReady) gisReady = new Promise(function (ok, fail) {
      var s = document.createElement('script'); s.src = 'https://accounts.google.com/gsi/client'; s.async = true;
      s.onload = function () { ok(); }; s.onerror = function () { gisReady = null; s.remove(); fail(new Error('Google sign-in did not load')); };
      document.head.appendChild(s);
    });
    return gisReady;
  }
  if (clientsSet()) gis().catch(function () { log('Google sign-in did not load: check the connection and reload the page', 'fail'); });
  function clientsSet() { var c = window.APPDATA_TEST || {}; return !!(c.clientA || c.clientB || c.clientC); }
  var lastStep = null;
  function token(k) {
    if (tokens[k] && tokens[k].exp > Date.now() + 60000) return Promise.resolve(tokens[k].value); // a token is reused only within its hour
    delete tokens[k];
    if (!(window.google && google.accounts && google.accounts.oauth2)) { gis().catch(function () {}); return Promise.reject(new Error('Google sign-in has not loaded yet: wait a moment and press the step again')); }
    return (function () { return new Promise(function (ok, fail) {
      var tc = google.accounts.oauth2.initTokenClient({
        client_id: clientId(k), scope: SCOPE, include_granted_scopes: false,
        callback: function (r) {
          if (r.error) return fail(new Error(r.error));
          if (!google.accounts.oauth2.hasGrantedAllScopes(r, SCOPE)) return fail(new Error('drive.appdata not granted'));
          var extra = String(r.scope || '').split(/\s+/).filter(function (s) { return s && s !== SCOPE; });
          if (extra.length) { google.accounts.oauth2.revoke(r.access_token, function () {}); return fail(new Error('refused: the token has more access than drive.appdata: ' + extra.join(' '))); }
          tokens[k] = { value: r.access_token, exp: Date.now() + (Number(r.expires_in) || 3600) * 1000 }; ok(r.access_token);
        },
        error_callback: function (e) {
          if (e && e.type === 'popup_failed_to_open') { document.getElementById('continue').hidden = false; return fail(new Error('Safari stopped Google\'s window: press Continue with Google')); }
          fail(new Error((e && e.type) || 'popup closed'));
        }
      });
      tc.requestAccessToken({ prompt: '' });
    }); })();
  }
  function call(k, url, opts) {
    return token(k).then(function (t) {
      opts = opts || {}; opts.headers = Object.assign({ Authorization: 'Bearer ' + t }, opts.headers || {});
      return fetch(url, opts).then(function (r) {
        if (r.status === 204) return {};
        return r.json().then(function (j) { if (!r.ok) throw new Error(r.status + ' ' + (j.error && j.error.message)); return j; });
      });
    });
  }
  function upload(k, name, body) {
    var b = 'appdata-test-' + Math.random().toString(36).slice(2);
    var meta = JSON.stringify({ name: name, parents: ['appDataFolder'] });
    var payload = '--' + b + '\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n' + meta +
      '\r\n--' + b + '\r\nContent-Type: application/octet-stream\r\n\r\n' + body + '\r\n--' + b + '--';
    return call(k, UPLOAD, { method: 'POST', headers: { 'Content-Type': 'multipart/related; boundary=' + b }, body: payload })
      .then(function (f) { if (f && f.id) created.push({ client: k, id: f.id, name: f.name }); return f; });
  }
  function list(k) {
    return call(k, API + '/files?spaces=appDataFolder&fields=files(id,name,size,createdTime)&pageSize=100').then(function (j) { return j.files || []; });
  }
  function quota(k) {
    return call(k, API + '/about?fields=storageQuota').then(function (j) { return j.storageQuota; });
  }
  function run(btn, fn) {
    document.getElementById(btn).addEventListener('click', function () {
      lastStep = fn; document.getElementById('continue').hidden = true;
      fn().catch(function (e) { log('error: ' + e.message, 'fail'); });
    });
  }
  document.getElementById('continue').addEventListener('click', function () {
    document.getElementById('continue').hidden = true;
    if (lastStep) lastStep().catch(function (e) { log('error: ' + e.message, 'fail'); });
  });
  run('a', function () {
    probeName = 'probe-' + Date.now() + '.json';
    return upload('A', probeName, JSON.stringify({ test: 'appdata', at: new Date().toISOString() })).then(function (f) {
      log('client A wrote ' + f.name + ' (id ' + f.id + ')');
      return list('A');
    }).then(function (fs) { log('client A sees ' + fs.length + ' file(s): ' + fs.map(function (f) { return f.name; }).join(', ')); });
  });
  function look(k, label) {
    return list(k).then(function (fs) {
      var names = fs.map(function (f) { return f.name; });
      log('client ' + k + ' sees ' + fs.length + ' file(s): ' + (names.join(', ') || 'none'));
      if (probeName) {
        var seen = names.indexOf(probeName) >= 0;
        log(label + ': ' + (seen ? 'SHARED (client ' + k + ' can read client A\'s probe)' : 'SEPARATE (client ' + k + ' cannot see client A\'s probe)'), seen ? 'fail' : 'pass');
      } else log('run step 1 first in this page so there is a probe to look for');
    });
  }
  run('b', function () { return look('B', 'same project'); });
  run('c', function () { return look('C', 'other project'); });
  run('q', function () {
    var before;
    return quota('A').then(function (q) {
      before = q; log('before: usage ' + q.usage + ', usageInDrive ' + q.usageInDrive);
      return upload('A', 'quota-' + Date.now() + '.bin', 'x'.repeat(1024 * 1024));
    }).then(function () { return new Promise(function (r) { setTimeout(r, 5000); }); })
      .then(function () { return quota('A'); }).then(function (q) {
        var d = Number(q.usage) - Number(before.usage);
        log('after: usage ' + q.usage + ', usageInDrive ' + q.usageInDrive + ' (change ' + d + ' bytes)');
        log(d >= 1024 * 1024 ? 'COUNTS against the user\'s storage' : 'no change seen yet (Google may update usage later: run again in a minute)');
      });
  });
  run('x', function () {
    var mine = created.slice();
    if (!mine.length) { log('nothing to delete: this page has created no file in this run (files from earlier runs, or from any other app, are left alone)'); return Promise.resolve(); }
    var gone = 0;
    // Ask for each client's token now, inside the tap (Safari), before the deletes run one after another.
    var ready = Promise.all(mine.map(function (f) { return f.client; }).filter(function (c, i, a) { return a.indexOf(c) === i; }).map(function (c) { return token(c); }));
    return mine.reduce(function (p, f) {
      return p.then(function () { return call(f.client, API + '/files/' + encodeURIComponent(f.id), { method: 'DELETE' }); })
        .then(function () { gone++; created = created.filter(function (c) { return c.id !== f.id; }); log('deleted ' + f.name + ' (id ' + f.id + '), created by this page with client ' + f.client); });
    }, ready).then(function () { log('deleted ' + gone + ' file(s), all created by this page in this run; nothing else was touched'); });
  });
})();
