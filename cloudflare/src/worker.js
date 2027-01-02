/* Fietsonderhoud op Cloudflare: Strava-login, Strava-gegevens en opslag in D1.
   Secrets: STRAVA_CLIENT_ID en STRAVA_CLIENT_SECRET. Optioneel: STRAVA_ATHLETE_ID (enige toegestane gebruiker). */
import { info, dueDate } from './core.gen.js';
import { checkPrices } from './prices.js';
import { withWet } from './wet.js';
import { readBill } from './scan.js';
import { knownPlaces, findPlaces } from './place.js';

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
    'CREATE TABLE IF NOT EXISTS dash_power (id TEXT PRIMARY KEY, sport TEXT, year INTEGER, p60 REAL, p300 REAL, p1200 REAL, p3600 REAL)',
    'CREATE TABLE IF NOT EXISTS dash_rain (id TEXT PRIMARY KEY, rain INTEGER)',
    'CREATE TABLE IF NOT EXISTS dash_docs (coll TEXT NOT NULL, id TEXT NOT NULL, data TEXT NOT NULL, PRIMARY KEY (coll, id))',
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
  const hit = await kvGet(env, 'activities3', FRESH_MS);
  if (hit) return hit;
  const access = await accessToken(env);
  const all = [];
  for (let page = 1; page <= MAX_PAGES; page++) {
    const list = await strava(env, access, `/athlete/activities?per_page=200&page=${page}`);
    for (const a of list) if (a.gear_id?.startsWith('b'))
      all.push([String(a.id), a.name, a.start_date_local.replace('Z', ''), a.distance, bare(a.gear_id),
        ...(a.start_latlng?.length ? a.start_latlng.map(x => Math.round(x * 10) / 10) : [null, null]),
        a.elapsed_time || a.moving_time || 0, !!a.trainer || a.sport_type === 'VirtualRide',
        a.start_latlng?.length ? a.start_latlng.map(x => x.toFixed(2)).join(',') : null]);   // plek voor de plaatsnaam, zie place.js
    if (list.length < 200) break;
  }
  all.sort((x, y) => y[2].localeCompare(x[2]));
  await kvPut(env, 'activities3', all);
  return all;
}
const wetGear = async env => withWet(env, await gear(env), await activities(env));
async function search(env, args, ctx) {
  const first = Math.min(+args.first || 50, 100), offset = +args.offset || 0;
  const list = (await activities(env)).filter(a =>
    (!args.bike_id || a[4] === bare(args.bike_id)) && (!args.start_date_min || a[2] >= args.start_date_min));
  /* natte ritten zoals de nattekilometerteller ze al heeft bepaald (zie wet.js) */
  const wet = new Set((await env.DB.prepare('SELECT id FROM wet WHERE wet=1').all().catch(() => ({ results: [] }))).results.map(r => r.id));
  const page = list.slice(offset, offset + first);
  /* alleen de ritten-tabel (50 per keer) zoekt plaatsnamen op, op de achtergrond */
  const places = await knownPlaces(env).catch(() => new Map());
  if (first === 50) ctx?.waitUntil(findPlaces(env, page.map(a => a[9]), places));
  return {
    places_source: 'osm',
    activities: page.map(a => ({ id: a[0], name: a[1], start_local: a[2], summary: { distance: a[3] },
      location_summary: places.get(a[9]) || undefined,
      weather: wet.has(String(a[0])) ? { condition: 'Rain' } : undefined })),
    has_next_page: offset + first < list.length,
    next_offset: offset + first,
  };
}

/* ---- dashboard: ritten, profiel en eigen opslag ---- */
const SINCE = '2025-01-01';               // het dashboard kijkt vanaf 1 januari 2025
let memActs = null;
async function dashActs(env) {
  if (memActs && Date.now() - memActs.at < FRESH_MS) return memActs.v;
  let v = await kvGet(env, 'dash_acts3', FRESH_MS);
  if (!v) {
    const access = await accessToken(env);
    const after = Math.floor(Date.parse(SINCE + 'T00:00:00Z') / 1000) - 86400;
    v = [];
    for (let page = 1; page <= MAX_PAGES; page++) {
      const list = await strava(env, access, `/athlete/activities?per_page=200&page=${page}&after=${after}`);
      for (const a of list) v.push({
        id: String(a.id), name: a.name, sport: a.sport_type || a.type, gear: a.gear_id ? bare(a.gear_id) : null, ll: a.start_latlng?.length ? a.start_latlng : null, start: String(a.start_date_local).replace('Z', ''),
        km: (a.distance || 0) / 1000, hm: a.total_elevation_gain || 0, s: a.moving_time || 0, effort: a.suffer_score ?? null,
        watts: a.average_watts ?? null, device: !!a.device_watts, hr: a.average_heartrate ?? null, hasHr: !!a.has_heartrate,
      });
      if (list.length < 200) break;
    }
    v.sort((x, y) => y.start.localeCompare(x.start));
    await kvPut(env, 'dash_acts3', v);
  }
  memActs = { at: Date.now(), v };
  return v;
}
/* beste gemiddeld vermogen over 1, 5, 20 en 60 minuten, zelf uitgerekend uit de vermogensdata per rit */
const POWER_WINDOWS = [[60, 'p60', 'GreatestPower1min'], [300, 'p300', 'GreatestPower5min'], [1200, 'p1200', 'GreatestPower20min'], [3600, 'p3600', 'GreatestPower1hr']];
const POWER_BATCH = 20;                   // ritten per verzoek, houdt het aantal Strava-verzoeken laag
function bestMeans(time, watts) {
  const n = Math.min(time[time.length - 1] + 1, 6 * 3600), p = new Float64Array(n + 1);
  const w = new Float64Array(n); let j = 0;
  for (let t = 0; t < n; t++) { while (j + 1 < time.length && time[j + 1] <= t) j++; w[t] = time[j] <= t && t - time[j] < 30 ? watts[j] || 0 : 0; }
  for (let t = 0; t < n; t++) p[t + 1] = p[t] + w[t];
  const out = {};
  for (const [len, col] of POWER_WINDOWS) {
    let best = null;
    for (let t = len; t <= n; t++) { const m = (p[t] - p[t - len]) / len; if (best === null || m > best) best = m; }
    out[col] = best === null ? null : Math.round(best);
  }
  return out;
}
async function bestEfforts(env) {
  const names = new Map((await gear(env)).map(g => [g.gear_id.id, g.name]));
  const rides = (await dashActs(env)).filter(a => (a.sport === 'Ride' || a.sport === 'GravelRide') && a.device);
  const byId = new Map(rides.map(a => [a.id, a]));
  const done = new Set((await env.DB.prepare('SELECT id FROM dash_power').all()).results.map(r => r.id));
  const todo = rides.filter(a => !done.has(a.id));
  if (todo.length) {
    const access = await accessToken(env);
    for (const a of todo.slice(0, POWER_BATCH)) {
      let m = { p60: null, p300: null, p1200: null, p3600: null };
      try {
        const st = await strava(env, access, `/activities/${a.id}/streams?keys=time,watts&key_by_type=true`);
        if (st.time?.data?.length && st.watts?.data?.length) m = bestMeans(st.time.data, st.watts.data);
      } catch (e) { if (e.status === 429 || e.status === 401) break; }   // limiet bereikt: een volgende keer verder
      await env.DB.prepare('INSERT OR REPLACE INTO dash_power (id,sport,year,p60,p300,p1200,p3600) VALUES (?,?,?,?,?,?,?)')
        .bind(a.id, a.sport, +a.start.slice(0, 4), m.p60, m.p300, m.p1200, m.p3600).run();
      done.add(a.id);
    }
  }
  const ids = new Set(rides.map(a => a.id));
  const { results } = await env.DB.prepare('SELECT * FROM dash_power').all();
  const best = new Map();
  for (const r of results) if (ids.has(r.id)) for (const [, col, type] of POWER_WINDOWS) {
    const fiets = names.get(byId.get(r.id).gear);
    if (r[col] == null || !fiets) continue;
    const k = `${fiets}|${r.year}|${type}`;
    if (!best.has(k) || r[col] > best.get(k).value) best.set(k, { sport: r.sport, gear: fiets, best_effort_type: type, year: r.year, value: r[col] });
  }
  return { efforts: [...best.values()], pending: rides.filter(a => !done.has(a.id)).length };
}
/* regen tijdens een rit: uurlijkse neerslag van Open-Meteo op de startplek, over de duur van de rit */
async function rainFor(env, a) {
  const hit = await env.DB.prepare('SELECT rain FROM dash_rain WHERE id=?').bind(a.id).first();
  if (hit) return !!hit.rain;
  if (!a.ll || !/Ride$/.test(a.sport)) return false;
  const base = env.WEATHER_BASE || 'https://api.open-meteo.com';
  const day = a.start.slice(0, 10);
  const r = await fetch(`${base}/v1/forecast?latitude=${a.ll[0]}&longitude=${a.ll[1]}&hourly=precipitation&timezone=auto&start_date=${day}&end_date=${day}`)
    .catch(() => null);
  const d = r && r.ok ? await r.json().catch(() => null) : null;
  if (!d?.hourly?.time) {                       // archief kan een paar dagen achterlopen: dan geen oordeel opslaan
    const old = Date.now() - Date.parse(a.start) > 7 * 86400e3;
    if (old) await env.DB.prepare('INSERT OR REPLACE INTO dash_rain (id,rain) VALUES (?,0)').bind(a.id).run();
    return false;
  }
  const from = Date.parse(a.start.slice(0, 13) + ':00:00Z'), to = Date.parse(a.start) + (a.s || 0) * 1000;
  let mm = 0;
  d.hourly.time.forEach((t, i) => { const h = Date.parse(t + ':00Z'); if (h >= from && h <= to) mm += d.hourly.precipitation[i] || 0; });
  const rain = mm >= 0.3;
  await env.DB.prepare('INSERT OR REPLACE INTO dash_rain (id,rain) VALUES (?,?)').bind(a.id, rain ? 1 : 0).run();
  return rain;
}
async function listActivities(env, args) {
  const first = Math.min(Math.max(+args.first || 100, 1), 200), offset = Math.max(+args.after || 0, 0);
  const from = args.range_start ? String(args.range_start) : '';
  const all = (await dashActs(env)).filter(a => !from || a.start >= from);
  const next = offset + first;
  const rain = new Map();
  if (offset === 0) for (const a of all.slice(0, 15)) rain.set(a.id, await rainFor(env, a));   // alleen de nieuwste ritten (de tabel 'Laatste fietsritten')
  return {
    activities: all.slice(offset, next).map(a => ({ id: a.id, name: a.name, sport_type: a.sport, start_local: a.start,
      summary: { distance: a.km, elevation_gain: a.hm, moving_time: a.s, relative_effort: a.effort },
      weather: rain.get(a.id) ? { condition: 'Rain' } : undefined })),
    has_next_page: next < all.length,
    end_cursor: String(next),
  };
}
async function performance(env, args) {
  const a = (await dashActs(env)).find(x => x.id === String(args.activity_id));
  if (!a) throw new HttpError(404, 'onbekende_rit');
  return { has_device_watts: a.device, average_watts: a.watts, has_heartrate: a.hasHr, average_heartrate: a.hr };
}
async function athlete(env) {
  const hit = await kvGet(env, 'athlete', FRESH_MS);
  if (hit) return hit;
  const a = await strava(env, await accessToken(env), '/athlete');
  const v = { weight: a.weight ?? null, ftp: a.ftp ?? null };
  await kvPut(env, 'athlete', v);
  return v;
}

/* ---- agenda-abonnement (.ics) ---- */
const esc = s => String(s).replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n');
const ymd = d => d.toLocaleDateString('sv-SE', { timeZone: 'Europe/Amsterdam' }).replace(/-/g, '');
const nl = n => Math.round(n).toLocaleString('nl-NL');
/* regels van meer dan 75 bytes moeten worden afgebroken */
function fold(line) {
  const enc = new TextEncoder();
  let out = '', len = 0;
  for (const c of line) {
    const n = enc.encode(c).length;
    if (len + n > 74) { out += '\r\n '; len = 1; }
    out += c; len += n;
  }
  return out;
}
async function feed(env) {
  await env.DB.prepare("DELETE FROM kv WHERE k IN ('gear','activities3','dash_acts3','athlete') AND at < ?").bind(Date.now() - MAX_MS).run();
  const rides = await activities(env), bikes = await withWet(env, await gear(env), rides);
  const { results } = await env.DB.prepare('SELECT id, data FROM docs').all();
  const docs = results.map(r => ({ id: r.id, ...JSON.parse(r.data) }));
  const hidden = docs.find(d => d.id === '_prefs')?.hidden ?? ['17547752'];
  const since = new Date(Date.now() - 90 * 864e5).toISOString().slice(0, 19);
  const stamp = new Date().toISOString().replace(/[-:]/g, '').slice(0, 15) + 'Z';
  const L = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Fietsonderhoud//NL', 'CALSCALE:GREGORIAN', 'X-WR-CALNAME:Fietsonderhoud', 'REFRESH-INTERVAL;VALUE=DURATION:PT12H'];
  for (const g of bikes) {
    const id = g.gear_id.id;
    if (g.retired || hidden.includes(id)) continue;
    const b = { id, name: g.name, km: g.total_distance / 1000, wet: g.wet };
    const rate = rides.filter(a => a[4] === id && a[2] >= since).reduce((m, a) => m + a[3], 0) / 1000 / (90 / 7);
    for (const p of docs.filter(d => !d.id.startsWith('_') && d.bike === id)) {
      const i = info(p, b, rate), due = dueDate(i);
      if (!due) continue;
      const why = [
        i.kmOn ? `Km-interval: ${nl(p.interval)} km (nog ${nl(Math.max(0, i.left))} km)` : '',
        i.due ? `Tijdsinterval: ${p.months} maanden (uiterlijk ${i.due.toLocaleDateString('nl-NL', { day: 'numeric', month: 'long', year: 'numeric' })})` : '',
        'Geschatte datum op basis van je ritten van de laatste 90 dagen.',
      ].filter(Boolean);
      L.push('BEGIN:VEVENT', `UID:${p.id}@fietsonderhoud`, `DTSTAMP:${stamp}`, `DTSTART;VALUE=DATE:${ymd(due)}`, `DTEND;VALUE=DATE:${ymd(new Date(+due + 864e5))}`,
        `SUMMARY:${esc(`Onderhoud ${b.name}: ${p.name}`)}`, `DESCRIPTION:${esc(why.join('\n'))}`, 'TRANSP:TRANSPARENT', 'END:VEVENT');
    }
  }
  L.push('END:VCALENDAR');
  return new Response(L.map(fold).join('\r\n') + '\r\n', { headers: { 'content-type': 'text/calendar; charset=utf-8', 'cache-control': 'no-store' } });
}

/* ---- routes ---- */
const safeNext = n => (typeof n === 'string' && /^\/[A-Za-z0-9_\/.-]{0,100}$/.test(n) && !n.startsWith('//') ? n : '/');

async function auth(req, env, url) {
  if (url.pathname === '/auth/login') {
    const state = crypto.randomUUID();
    const next = safeNext(url.searchParams.get('next'));
    const q = new URLSearchParams({ client_id: env.STRAVA_CLIENT_ID, redirect_uri: url.origin + '/auth/callback', response_type: 'code', scope: 'read,profile:read_all,activity:read_all', state });
    return new Response(null, { status: 302, headers: (() => { const h = new Headers({ location: `${api(env)}/oauth/authorize?${q}` }); h.append('set-cookie', setCookie('fo_state', state, 600)); h.append('set-cookie', setCookie('fo_next', next, 600)); return h; })() });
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
    const headers = new Headers({ location: safeNext(cookieOf(req, 'fo_next')) });
    headers.append('set-cookie', setCookie(COOKIE, `${id}.${exp}.${await sign(env, `${id}.${exp}`)}`, SESSION_S));
    headers.append('set-cookie', setCookie('fo_state', '', 0));
    headers.append('set-cookie', setCookie('fo_next', '', 0));
    return new Response(null, { status: 302, headers });
  }
  return new Response('Niet gevonden', { status: 404 });
}

const DOC_ID = /^[A-Za-z0-9_-]{1,64}$/;
async function apiRoute(req, env, url, ctx) {
  const id = await session(req, env);
  if (!id) return json({ error: 'niet_ingelogd' }, 401);
  if (req.method !== 'GET' && req.headers.get('origin') !== url.origin) return json({ error: 'herkomst' }, 403);
  const [, , what, key, key2] = url.pathname.split('/');

  if (what === 'me') return json({ id });
  if (what === 'prices') {                   // GET: laatste uitslag, POST: nu controleren (max 1x per 10 minuten)
    if (req.method === 'POST') return json(await kvGet(env, 'prices', 10 * 60 * 1000) || await checkPrices(env, wetGear));
    return json(await kvGet(env, 'prices') || {});
  }
  if (what === 'feed') {                     // GET geeft de geheime link, POST maakt een nieuwe
    let secret = await kvGet(env, 'feed');
    if (!secret || req.method === 'POST') {
      secret = [...crypto.getRandomValues(new Uint8Array(24))].map(b => b.toString(16).padStart(2, '0')).join('');
      await kvPut(env, 'feed', secret);
    }
    return json({ url: `${url.origin}/cal/${secret}.ics` });
  }
  if (what === 'strava' && req.method === 'POST') {
    await env.DB.prepare("DELETE FROM kv WHERE k IN ('gear','activities3','dash_acts3','athlete') AND at < ?").bind(Date.now() - MAX_MS).run();
    if (key === 'get_gear') return json({ gear: await wetGear(env) });
    if (key === 'search_activities') return json(await search(env, await req.json(), ctx));
    if (key === 'list_activities') return json(await listActivities(env, await req.json()));
    if (key === 'get_activity_performance') return json(await performance(env, await req.json()));
    if (key === 'get_athlete_profile') return json({ weight: (await athlete(env)).weight });
    if (key === 'get_athlete_zones') return json({ ftp: (await athlete(env)).ftp });
    if (key === 'get_athlete_best_efforts') return json(await bestEfforts(env));
  }
  if (what === 'dash') {                     // VO2max en notities van het dashboard
    if (!/^(herstel|notities)$/.test(key || '')) return json({ error: 'verzameling' }, 400);
    if (!key2 && req.method === 'GET') {
      const { results } = await env.DB.prepare('SELECT data FROM dash_docs WHERE coll=?').bind(key).all();
      return json(results.map(r => JSON.parse(r.data)));
    }
    if (!DOC_ID.test(key2 || '')) return json({ error: 'id' }, 400);
    if (req.method === 'DELETE') { await env.DB.prepare('DELETE FROM dash_docs WHERE coll=? AND id=?').bind(key, key2).run(); return json({}); }
    if (req.method === 'PUT') {
      const text = await req.text(), body = JSON.parse(text || 'null');
      if (text.length > 4000 || !body || typeof body !== 'object' || Array.isArray(body)) return json({ error: 'ongeldig' }, 400);
      await env.DB.prepare('INSERT OR REPLACE INTO dash_docs (coll,id,data) VALUES (?,?,?)').bind(key, key2, text).run();
      return json({});
    }
    return json({ error: 'niet_gevonden' }, 404);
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
  if (what === 'scan' && req.method === 'POST') {
    const r = await readBill(env, await req.json().catch(() => ({})));
    return json(r.data ? r.data : { error: r.error }, r.status || 200);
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
  async scheduled(event, env, ctx) {
    ctx.waitUntil(init(env.DB).then(() => checkPrices(env, wetGear)));
  },
  async fetch(req, env, ctx) {
    const url = new URL(req.url);
    if (!env.STRAVA_CLIENT_ID || !env.STRAVA_CLIENT_SECRET)
      return new Response('Vul STRAVA_CLIENT_ID en STRAVA_CLIENT_SECRET in bij Settings > Variables and Secrets.', { status: 503, headers: { 'content-type': 'text/plain; charset=utf-8' } });
    try {
      await init(env.DB);
      if (url.pathname.startsWith('/cal/')) {
        const secret = await kvGet(env, 'feed');
        return secret && url.pathname === `/cal/${secret}.ics` ? await feed(env) : new Response('Niet gevonden', { status: 404 });
      }
      return url.pathname.startsWith('/auth/') ? await auth(req, env, url) : await apiRoute(req, env, url, ctx);
    } catch (e) {
      if (!e.status) console.error(e);
      return json({ error: e.status ? e.message : 'serverfout' }, e.status || 500);
    }
  },
};
