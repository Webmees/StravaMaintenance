/* Fietsonderhoud op Cloudflare: Strava-login, Strava-gegevens en opslag in D1.
   Secrets: STRAVA_CLIENT_ID en STRAVA_CLIENT_SECRET. Optioneel: STRAVA_ATHLETE_ID (enige toegestane gebruiker). */
const COOKIE = 'fo_sessie';
const SESSION_S = 60 * 60 * 24 * 30;
const FRESH_MS = 30 * 60 * 1000;          // ritten opnieuw ophalen na 30 minuten
const MAX_MS = 7 * 24 * 60 * 60 * 1000;   // Strava: niets langer dan 7 dagen bewaren
const MAX_PAGES = 30;                     // 30 x 200 ritten

const json = (data, status = 200, headers = {}) =>
  new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store', ...headers } });
class HttpError extends Error { constructor(status, msg) { super(msg); this.status = status; } }
const api = env => env.STRAVA_BASE || 'https://www.strava.com';

let ready = false;
async function init(db) {
  if (ready) return;
  await db.batch([
    'CREATE TABLE IF NOT EXISTS kv (k TEXT PRIMARY KEY, v TEXT NOT NULL, at INTEGER NOT NULL)',
    'CREATE TABLE IF NOT EXISTS docs (id TEXT PRIMARY KEY, data TEXT NOT NULL)',
    'CREATE TABLE IF NOT EXISTS photos (id TEXT PRIMARY KEY, type TEXT NOT NULL, body BLOB NOT NULL)',
  ].map(s => db.prepare(s)));
  ready = true;
}
async function kvGet(env, k, maxAge) {
  const r = await env.DB.prepare('SELECT v, at FROM kv WHERE k=?').bind(k).first();
  return r && (!maxAge || Date.now() - r.at < maxAge) ? JSON.parse(r.v) : null;
}
const kvPut = (env, k, v) =>
  env.DB.prepare('INSERT OR REPLACE INTO kv (k,v,at) VALUES (?,?,?)').bind(k, JSON.stringify(v), Date.now()).run();

/* ---- sessie ---- */
async function sign(env, text) {
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey('raw', enc.encode(env.STRAVA_CLIENT_SECRET), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const mac = await crypto.subtle.sign('HMAC', key, enc.encode(text));
  return [...new Uint8Array(mac)].map(b => b.toString(16).padStart(2, '0')).join('');
}
const cookieOf = (req, name) => (req.headers.get('cookie') || '').split(/;\s*/).find(c => c.startsWith(name + '='))?.slice(name.length + 1);
const setCookie = (name, value, maxAge) => `${name}=${value}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${maxAge}`;
async function session(req, env) {
  const [id, exp, mac] = (cookieOf(req, COOKIE) || '').split('.');
  if (!mac || +exp < Date.now() || mac !== await sign(env, `${id}.${exp}`)) return null;
  const owner = env.STRAVA_ATHLETE_ID || await kvGet(env, 'owner');
  return String(owner) === id ? id : null;
}

/* ---- Strava ---- */
async function token(env, params) {
  const r = await fetch(api(env) + '/oauth/token', {
    method: 'POST',
    body: new URLSearchParams({ client_id: env.STRAVA_CLIENT_ID, client_secret: env.STRAVA_CLIENT_SECRET, ...params }),
  });
  if (!r.ok) throw new HttpError(401, 'strava_token');
  return r.json();
}
const keep = t => ({ access: t.access_token, refresh: t.refresh_token, exp: t.expires_at });
async function accessToken(env) {
  let t = await kvGet(env, 'token');
  if (!t) throw new HttpError(401, 'niet_gekoppeld');
  if (t.exp * 1000 < Date.now() + 60000) {
    t = keep(await token(env, { grant_type: 'refresh_token', refresh_token: t.refresh }));
    await kvPut(env, 'token', t);
  }
  return t.access;
}
async function strava(env, access, path) {
  const r = await fetch(api(env) + '/api/v3' + path, { headers: { authorization: 'Bearer ' + access } });
  if (!r.ok) throw new HttpError(r.status === 401 ? 401 : r.status === 429 ? 429 : 502, 'strava_' + r.status);
  return r.json();
}
const bare = id => String(id || '').replace(/^b/, '');   // de app kent fietsen zonder 'b'
const FRAMES = { 1: 'MTB', 2: 'Cross', 3: 'Road', 4: 'TT', 5: 'Gravel' };

async function gear(env) {
  const hit = await kvGet(env, 'gear', FRESH_MS);
  if (hit) return hit;
  const access = await accessToken(env);
  const athlete = await strava(env, access, '/athlete');
  const out = [];
  for (const b of athlete.bikes || []) {
    const d = await strava(env, access, '/gear/' + b.id);
    out.push({ gear_id: { id: bare(b.id), gear_type: 'Bike' }, name: b.name, retired: !!(d.retired ?? b.retired), total_distance: d.distance ?? b.distance, frame_type: FRAMES[d.frame_type] });
  }
  await kvPut(env, 'gear', out);
  return out;
}
async function activities(env) {
  const hit = await kvGet(env, 'activities', FRESH_MS);
  if (hit) return hit;
  const access = await accessToken(env);
  const all = [];
  for (let page = 1; page <= MAX_PAGES; page++) {
    const list = await strava(env, access, `/athlete/activities?per_page=200&page=${page}`);
    for (const a of list) if (a.gear_id?.startsWith('b'))
      all.push([String(a.id), a.name, a.start_date_local.replace('Z', ''), a.distance, bare(a.gear_id)]);
    if (list.length < 200) break;
  }
  all.sort((x, y) => y[2].localeCompare(x[2]));
  await kvPut(env, 'activities', all);
  return all;
}
async function search(env, args) {
  const first = Math.min(+args.first || 50, 100), offset = +args.offset || 0;
  const list = (await activities(env)).filter(a =>
    (!args.bike_id || a[4] === bare(args.bike_id)) && (!args.start_date_min || a[2] >= args.start_date_min));
  return {
    activities: list.slice(offset, offset + first).map(a => ({ id: a[0], name: a[1], start_local: a[2], summary: { distance: a[3] } })),
    has_next_page: offset + first < list.length,
    next_offset: offset + first,
  };
}

/* ---- routes ---- */
async function auth(req, env, url) {
  if (url.pathname === '/auth/login') {
    const state = crypto.randomUUID();
    const q = new URLSearchParams({ client_id: env.STRAVA_CLIENT_ID, redirect_uri: url.origin + '/auth/callback', response_type: 'code', scope: 'read,profile:read_all,activity:read_all', state });
    return new Response(null, { status: 302, headers: { location: `${api(env)}/oauth/authorize?${q}`, 'set-cookie': setCookie('fo_state', state, 600) } });
  }
  if (url.pathname === '/auth/callback') {
    const code = url.searchParams.get('code'), state = url.searchParams.get('state');
    if (!code || !state || state !== cookieOf(req, 'fo_state')) return new Response('Inloggen mislukt. Probeer het opnieuw.', { status: 400 });
    const scope = url.searchParams.get('scope') || '';
    if (!scope.includes('activity:read_all') || !scope.includes('profile:read_all'))
      return new Response('Geef bij Strava toestemming voor alle gevraagde onderdelen.', { status: 400 });
    const t = await token(env, { grant_type: 'authorization_code', code });
    const id = String(t.athlete.id);
    let owner = env.STRAVA_ATHLETE_ID || await kvGet(env, 'owner');
    if (!owner) { await kvPut(env, 'owner', id); owner = id; }   // de eerste die inlogt is de eigenaar
    if (String(owner) !== id) return new Response('Deze app is van iemand anders.', { status: 403 });
    await kvPut(env, 'token', keep(t));
    const exp = Date.now() + SESSION_S * 1000;
    const headers = new Headers({ location: '/' });
    headers.append('set-cookie', setCookie(COOKIE, `${id}.${exp}.${await sign(env, `${id}.${exp}`)}`, SESSION_S));
    headers.append('set-cookie', setCookie('fo_state', '', 0));
    return new Response(null, { status: 302, headers });
  }
  return new Response('Niet gevonden', { status: 404 });
}

const DOC_ID = /^[A-Za-z0-9_-]{1,64}$/;
async function apiRoute(req, env, url) {
  const id = await session(req, env);
  if (!id) return json({ error: 'niet_ingelogd' }, 401);
  if (req.method !== 'GET' && req.headers.get('origin') !== url.origin) return json({ error: 'herkomst' }, 403);
  const [, , what, key] = url.pathname.split('/');

  if (what === 'me') return json({ id });
  if (what === 'strava' && req.method === 'POST') {
    await env.DB.prepare("DELETE FROM kv WHERE k IN ('gear','activities') AND at < ?").bind(Date.now() - MAX_MS).run();
    if (key === 'get_gear') return json({ gear: await gear(env) });
    if (key === 'search_activities') return json(await search(env, await req.json()));
  }
  if (what === 'docs') {
    if (!key && req.method === 'GET') {
      const { results } = await env.DB.prepare('SELECT id, data FROM docs').all();
      return json(results.map(r => ({ id: r.id, data: JSON.parse(r.data) })));
    }
    if (!DOC_ID.test(key || '')) return json({ error: 'id' }, 400);
    const row = await env.DB.prepare('SELECT data FROM docs WHERE id=?').bind(key).first();
    if (req.method === 'GET') return json({ data: row ? JSON.parse(row.data) : null });
    if (req.method === 'DELETE') { await env.DB.prepare('DELETE FROM docs WHERE id=?').bind(key).run(); return json({}); }
    if (req.method === 'PUT' || req.method === 'PATCH') {
      if (req.method === 'PATCH' && !row) return json({ error: 'bestaat_niet' }, 404);
      const body = await req.json();
      const data = req.method === 'PATCH' ? { ...JSON.parse(row.data), ...body } : body;
      await env.DB.prepare('INSERT OR REPLACE INTO docs (id,data) VALUES (?,?)').bind(key, JSON.stringify(data)).run();
      return json({});
    }
  }
  if (what === 'import' && req.method === 'POST') {
    const body = await req.json();
    const entries = Array.isArray(body) ? body.map(d => [d.id, d.data]) : Object.entries(body);
    const stmts = [];
    for (const [docId, data] of entries) {
      if (!DOC_ID.test(docId || '') || !data || typeof data !== 'object') return json({ error: 'ongeldig document' }, 400);
      if (docId === '_cal' || docId === '_lease') continue;   // agenda-koppeling bestaat hier niet
      const clean = { ...data };
      delete clean.cal;
      if (docId === '_prefs') delete clean.photos;            // foto-adressen uit Claude werken hier niet
      stmts.push(env.DB.prepare('INSERT OR REPLACE INTO docs (id,data) VALUES (?,?)').bind(docId, JSON.stringify(clean)));
    }
    if (stmts.length) await env.DB.batch(stmts);
    return json({ count: stmts.length });
  }
  if (what === 'photos') {
    if (req.method === 'POST') {
      const body = await req.arrayBuffer(), type = req.headers.get('content-type');
      if (type !== 'image/jpeg' || body.byteLength > 1900000) return json({ error: 'foto' }, 400);
      const pid = crypto.randomUUID();
      await env.DB.prepare('INSERT INTO photos (id,type,body) VALUES (?,?,?)').bind(pid, type, body).run();
      return json({ url: '/api/photos/' + pid });
    }
    const p = await env.DB.prepare('SELECT type, body FROM photos WHERE id=?').bind(key || '').first();
    if (p) return new Response(new Uint8Array(p.body), { headers: { 'content-type': p.type, 'cache-control': 'private, max-age=31536000' } });
  }
  return json({ error: 'niet_gevonden' }, 404);
}

export default {
  async fetch(req, env) {
    const url = new URL(req.url);
    if (!env.STRAVA_CLIENT_ID || !env.STRAVA_CLIENT_SECRET)
      return new Response('Vul STRAVA_CLIENT_ID en STRAVA_CLIENT_SECRET in bij Settings > Variables and Secrets.', { status: 503, headers: { 'content-type': 'text/plain; charset=utf-8' } });
    try {
      await init(env.DB);
      return url.pathname.startsWith('/auth/') ? await auth(req, env, url) : await apiRoute(req, env, url);
    } catch (e) {
      if (!e.status) console.error(e);
      return json({ error: e.status ? e.message : 'serverfout' }, e.status || 500);
    }
  },
};
