/* Plaatsnaam bij een rit via OpenStreetMap (Nominatim). Verstuurd wordt alleen een afgeronde startplek (ca. 1 km).
   Regels van Nominatim: hooguit 1 verzoek per seconde, herkenbare User-Agent, antwoorden bewaren, bronvermelding. */
const API = 'https://nominatim.openstreetmap.org/reverse';
const MAX_CALLS = 10;          // per keer; de rest volgt bij een volgende keer
let busy = false;

export const placeName = j => {
  const a = j?.address || {};
  const name = a.city || a.town || a.village || a.municipality || '';
  return name && a.country_code !== 'nl' && a.country ? `${name}, ${a.country}` : name;
};

export async function knownPlaces(env) {
  await env.DB.prepare('CREATE TABLE IF NOT EXISTS places (spot TEXT PRIMARY KEY, name TEXT NOT NULL)').run();
  return new Map((await env.DB.prepare('SELECT spot, name FROM places').all()).results.map(r => [r.spot, r.name]));
}

export async function findPlaces(env, spots, known, wait = 1100) {
  const todo = [...new Set(spots.filter(s => s && !known.has(s)))].slice(0, MAX_CALLS);
  if (busy || !todo.length) return;
  busy = true;
  try {
    for (const [i, spot] of todo.entries()) {
      if (i) await new Promise(r => setTimeout(r, wait));
      const [lat, lon] = spot.split(',');
      const q = new URLSearchParams({ lat, lon, format: 'jsonv2', zoom: '10', 'accept-language': 'nl' });
      const res = await fetch(`${env.PLACE_BASE || API}?${q}`, {
        headers: { 'user-agent': 'Fietsonderhoud (https://github.com/Webmees/StravaMaintenance)' }, signal: AbortSignal.timeout(5000) });
      if (!res.ok) break;        // bijvoorbeeld te veel verzoeken: later opnieuw
      await env.DB.prepare('INSERT OR REPLACE INTO places (spot,name) VALUES (?,?)').bind(spot, placeName(await res.json())).run();
    }
  } catch (e) { console.error(e); } finally { busy = false; }
}
