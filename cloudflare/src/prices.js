/* Gratis prijscontrole: leest de prijs van de opgeslagen productpagina (gestructureerde gegevens).
   Alleen euro-prijzen, en alleen als duidelijk is welke prijs bij het onderdeel hoort. */
import { info } from './core.gen.js';
const MAX_PARTS = 20;   // gratis plan: maximaal 50 externe verzoeken per keer
const num = v => { const n = Number(String(v ?? '').trim().replace(',', '.')); return Number.isFinite(n) && n > 0 && n < 5000 ? Math.round(n * 100) / 100 : null; };
const digits = s => String(s || '').replace(/\D/g, '').replace(/^0+/, '');
export const usableUrl = u => /^https:\/\//i.test(u || '') && !/\/(zoeken|search)\b|[?&](q|query|search)=|\/print\/|\.(pdf|docx?|xlsx?|csv)(\?|#|$)/i.test(u);

function collect(node, out, ids) {
  if (Array.isArray(node)) return node.forEach(n => collect(n, out, ids));
  if (!node || typeof node !== 'object') return;
  const own = [...ids, node.gtin13, node.gtin, node.gtin12, node.gtin14, node.ean, node.sku, node.mpn].map(digits).filter(Boolean);
  const type = [node['@type']].flat();
  if (type.includes('Offer')) {
    const spec = [node.priceSpecification].flat()[0] || {};
    const price = num(node.price ?? spec.price), cur = node.priceCurrency ?? spec.priceCurrency;
    if (price && cur === 'EUR') out.push({ price, ids: own });
  }
  // alleen het product zelf en zijn varianten, geen aanbevolen producten
  const keys = type.some(t => t === 'Product' || t === 'ProductGroup') ? ['offers', 'hasVariant']
    : type.includes('AggregateOffer') ? ['offers'] : type.includes('Offer') ? [] : ['@graph', 'mainEntity'];
  for (const k of keys) collect(node[k], out, type.includes('Product') || type.includes('Offer') ? own : ids);
}

export function findPrice(html, sku) {
  const offers = [];
  for (const m of html.matchAll(/<script[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi)) {
    try { collect(JSON.parse(m[1].trim()), offers, []); } catch (e) { /* ongeldig blok overslaan */ }
  }
  const want = digits(sku);
  const match = want.length >= 8 ? offers.filter(o => o.ids.includes(want)) : [];
  const prices = [...new Set((match.length ? match : offers).map(o => o.price))];
  if (prices.length === 1) return prices[0];
  if (prices.length > 1) return null;                       // meerdere varianten: niet gokken
  const meta = p => html.match(new RegExp(`<meta[^>]+(?:property|itemprop)=["']${p}["'][^>]+content=["']([^"']+)["']`, 'i'))?.[1];
  return meta('product:price:currency') === 'EUR' ? num(meta('product:price:amount')) : null;
}

// Alleen onderdelen die bijna aan vervanging toe zijn (nog 500 km of minder). Lukt Strava niet, dan slaan we de controle over.
const DUE_KM = 500;
export async function checkPrices(env, getGear) {
  let kmById = null;
  try { kmById = new Map((await getGear(env)).map(g => [g.gear_id.id, { km: g.total_distance / 1e3, wet: g.wet }])); } catch (e) {}
  const dueNow = p => !!kmById && p.interval > 0 && kmById.has(String(p.bike)) && info(p, kmById.get(String(p.bike)), 0).left <= DUE_KM;
  const { results } = await env.DB.prepare('SELECT id, data FROM docs').all();
  const parts = results.filter(r => !r.id.startsWith('_')).map(r => ({ id: r.id, ...JSON.parse(r.data) }))
    .filter(p => usableUrl(p.shop) && dueNow(p)).slice(0, MAX_PARTS);
  const today = new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Amsterdam' });
  const report = { at: Date.now(), strava: !!kmById, checked: parts.length, changed: [], failed: [] };
  for (const p of parts) {
    try {
      const r = await fetch(p.shop, { headers: { 'user-agent': 'Fietsonderhoud prijscontrole (persoonlijk gebruik)', accept: 'text/html', 'accept-language': 'nl-NL' }, signal: AbortSignal.timeout(10000) });
      const price = r.ok ? findPrice(await r.text(), p.sku) : null;
      const odd = price && +p.price > 0 && (price < p.price * 0.4 || price > p.price * 2.5);
      if (!price || odd) { report.failed.push(p.name + (r.ok ? '' : ` (${r.status})`)); continue; }
      if (price === +p.price) continue;
      await env.DB.prepare("UPDATE docs SET data=json_set(data,'$.price',?,'$.pdate',?) WHERE id=?").bind(price, today, p.id).run();
      report.changed.push({ name: p.name, from: +p.price || null, to: price });
    } catch (e) { report.failed.push(p.name); }
  }
  await env.DB.prepare('INSERT OR REPLACE INTO kv (k,v,at) VALUES (?,?,?)').bind('prices', JSON.stringify(report), report.at).run();
  return report;
}
