// fake-google.mjs: an in-memory stand-in for GIS, the Drive app data folder and Sheets, for tests with no network.
export function fakeGis({ grant = (asked) => asked, error = null } = {}) {
  const log = { inits: [], revoked: [] };
  let n = 0;
  return {
    log,
    initTokenClient(cfg) {
      log.inits.push(cfg);
      return {
        requestAccessToken() {
          queueMicrotask(() => {
            if (error) return cfg.callback({ error });
            cfg.callback({ access_token: `tok-${++n}`, expires_in: 3599, scope: grant(cfg.scope.split(' ')).join(' ') });
          });
        },
      };
    },
    revoke(t, cb) { log.revoked.push(t); cb(); },
  };
}

const json = (status, body) => ({ ok: status >= 200 && status < 300, status, statusText: String(status), json: async () => body });

export function fakeGoogle() {
  const files = new Map(); // id -> { name, parents, body }
  const sheets = new Map(); // id -> { title, rows: [] }
  const calls = [];
  let id = 0;
  async function fetch(url, init = {}) {
    const u = new URL(url), m = (init.method || 'GET').toUpperCase();
    const auth = new Headers(init.headers || {}).get('Authorization');
    calls.push({ url: u.href, method: m, auth, init });
    if (!auth?.startsWith('Bearer ')) return json(401, { error: { message: 'no token' } });
    // Drive
    if (u.hostname === 'www.googleapis.com' && u.pathname === '/drive/v3/files' && m === 'GET') {
      if (u.searchParams.get('spaces') !== 'appDataFolder') return json(400, { error: { message: 'only appDataFolder in this fake' } });
      const name = /name = '([^']+)'/.exec(u.searchParams.get('q') || '')?.[1];
      return json(200, { files: [...files].filter(([, f]) => f.parents.includes('appDataFolder') && f.name === name).map(([fid, f]) => ({ id: fid, name: f.name })) });
    }
    if (u.hostname === 'www.googleapis.com' && u.pathname.startsWith('/drive/v3/files/') && m === 'GET') {
      const f = files.get(decodeURIComponent(u.pathname.split('/').pop()));
      return f ? json(200, JSON.parse(f.body)) : json(404, { error: { message: 'not found' } });
    }
    if (u.hostname === 'www.googleapis.com' && u.pathname.startsWith('/drive/v3/files/') && m === 'DELETE') {
      files.delete(decodeURIComponent(u.pathname.split('/').pop())); return json(204, {});
    }
    if (u.hostname === 'www.googleapis.com' && u.pathname === '/upload/drive/v3/files' && m === 'POST') {
      const ct = new Headers(init.headers).get('Content-Type'); const b = /boundary=(.+)$/.exec(ct)[1];
      const parts = init.body.split(`--${b}`).slice(1, 3).map((p) => p.split('\r\n\r\n').slice(1).join('\r\n\r\n').replace(/\r\n$/, ''));
      const meta = JSON.parse(parts[0]); const fid = `f${++id}`;
      files.set(fid, { name: meta.name, parents: meta.parents || [], body: parts[1] });
      return json(200, { id: fid, name: meta.name });
    }
    if (u.hostname === 'www.googleapis.com' && u.pathname.startsWith('/upload/drive/v3/files/') && m === 'PATCH') {
      const fid = decodeURIComponent(u.pathname.split('/').pop()); const f = files.get(fid);
      if (!f) return json(404, { error: { message: 'not found' } });
      f.body = init.body; return json(200, { id: fid, name: f.name });
    }
    // Sheets
    if (u.hostname === 'sheets.googleapis.com' && u.pathname === '/v4/spreadsheets' && m === 'POST') {
      const body = JSON.parse(init.body); const sid = `s${++id}`;
      sheets.set(sid, { title: body.properties.title, rows: [] });
      return json(200, { spreadsheetId: sid, spreadsheetUrl: `https://docs.google.com/spreadsheets/d/${sid}` });
    }
    const sm = /^\/v4\/spreadsheets\/([^/]+)\/values\/(.+)$/.exec(u.pathname);
    if (u.hostname === 'sheets.googleapis.com' && sm) {
      const s = sheets.get(decodeURIComponent(sm[1])); if (!s) return json(404, { error: { message: 'no sheet' } });
      const range = decodeURIComponent(sm[2]);
      if (m === 'POST' && range.endsWith(':append')) {
        if (u.searchParams.get('valueInputOption') !== 'RAW') return json(400, { error: { message: 'tests expect RAW' } });
        s.rows.push(...JSON.parse(init.body).values); return json(200, {});
      }
      if (m === 'GET') return json(200, { values: range.endsWith('!1:1') ? s.rows.slice(0, 1) : s.rows });
    }
    return json(404, { error: { message: `fake has no route for ${m} ${u.href}` } });
  }
  return { fetch, files, sheets, calls };
}
