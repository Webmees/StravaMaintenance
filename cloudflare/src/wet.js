/* Nattekilometerteller: per rit bepalen of het regende, met gratis weergegevens van Open-Meteo.
   Verstuurd worden alleen een afgeronde plek (ca. 10 km) en datums. Bewaard wordt alleen: rit-id en nat of droog. */
const API = 'https://historical-forecast-api.open-meteo.com/v1/forecast';
const MAX_CALLS = 20;        // gratis Cloudflare-plan: maximaal 50 externe verzoeken per keer
const WET_MM = 0.5;          // neerslag vanaf 2 uur voor de start tot het einde van de rit
const H = 36e5;
const day = ms => new Date(ms).toISOString().slice(0, 10);

/* starttijden zijn lokale tijd; de weergegevens ook (timezone=auto), dus beide als UTC rekenen */
export function isWet(hourly, startMs, endMs) {
  let mm = 0, seen = false;
  for (let i = 0; i < hourly.time.length; i++) {
    const t = Date.parse(hourly.time[i] + ':00Z');     // waarde = neerslag in het uur voor t
    if (t > startMs - 2 * H && t < endMs + H && hourly.precipitation[i] != null) { mm += hourly.precipitation[i]; seen = true; }
  }
  return seen ? mm >= WET_MM : null;
}

/* rit = [id, naam, start, meters, fiets, lat, lon, seconden, binnen] */
const outdoor = a => !a[8] && a[5] != null && a[6] != null;

async function update(env, rides) {
  await env.DB.prepare('CREATE TABLE IF NOT EXISTS wet (id TEXT PRIMARY KEY, wet INTEGER NOT NULL)').run();
  const known = new Map((await env.DB.prepare('SELECT id, wet FROM wet').all()).results.map(r => [r.id, r.wet]));
  const groups = new Map();                            // per plek en maand een verzoek
  for (const a of rides) {                             // nieuwste eerst
    if (!outdoor(a) || known.has(a[0])) continue;
    const start = Date.parse(a[2] + 'Z'), end = start + (a[7] || 0) * 1000;
    if (end > Date.now()) continue;
    const k = `${a[5]},${a[6]},${a[2].slice(0, 7)}`;
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k).push({ id: a[0], lat: a[5], lon: a[6], start, end });
  }
  const found = [];
  await Promise.all([...groups.values()].slice(0, MAX_CALLS).map(async g => {
    try {
      const q = new URLSearchParams({ latitude: g[0].lat, longitude: g[0].lon, hourly: 'precipitation', timezone: 'auto',
        start_date: day(Math.min(...g.map(r => r.start)) - 24 * H), end_date: day(Math.max(...g.map(r => r.end)) + H) });
      const res = await fetch(`${env.WEATHER_BASE || API}?${q}`, { signal: AbortSignal.timeout(8000) });
      if (!res.ok) return;
      const { hourly } = await res.json();
      for (const r of g) { const w = isWet(hourly, r.start, r.end); if (w !== null) found.push([r.id, w ? 1 : 0]); }
    } catch (e) { console.error(e); }
  }));
  if (found.length) await env.DB.batch(found.map(([id, w]) => env.DB.prepare('INSERT OR REPLACE INTO wet (id,wet) VALUES (?,?)').bind(id, w)));
  found.forEach(([id, w]) => known.set(id, w));
  return known;
}

/* geeft elke fiets een lijst [km, nat, jaar] (nieuwste eerst) en het aantal nog te controleren ritten */
export async function withWet(env, bikes, rides) {
  try {
    const known = await update(env, rides);
    return bikes.map(b => {
      const mine = rides.filter(a => a[4] === b.gear_id.id);
      return { ...b, wet: mine.map(a => [a[3] / 1000, known.get(a[0]) || 0, +a[2].slice(0, 4)]),
        wet_pending: mine.filter(a => outdoor(a) && !known.has(a[0])).length };
    });
  } catch (e) { console.error(e); return bikes; }
}
