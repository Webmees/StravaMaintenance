/* Bon scannen met Workers AI: de foto en de vraag gaan naar het model, er wordt niets bewaard. */
const MODEL = '@cf/meta/llama-4-scout-17b-16e-instruct';

/* eerste JSON-object uit het antwoord van het model */
export function parseBill(out) {
  if (out && typeof out === 'object') return out;
  const s = String(out || ''), a = s.indexOf('{'), b = s.lastIndexOf('}');
  if (a < 0 || b <= a) return null;
  try { return JSON.parse(s.slice(a, b + 1)); } catch (e) { return null; }
}

export async function readBill(env, { prompt, image }) {
  if (!env.AI) return { status: 503, error: 'geen_ai' };
  if (typeof prompt !== 'string' || prompt.length > 20000 || typeof image !== 'string' ||
      !image.startsWith('data:image/jpeg;base64,') || image.length > 4e6) return { status: 400, error: 'invoer' };
  try {
    const r = await env.AI.run(MODEL, { max_tokens: 2000, temperature: 0,
      messages: [{ role: 'user', content: [{ type: 'text', text: prompt }, { type: 'image_url', image_url: { url: image } }] }] });
    const data = parseBill(r?.response ?? r?.choices?.[0]?.message?.content);
    return data ? { data } : { status: 502, error: 'antwoord' };
  } catch (e) {
    console.error(e);
    return /neuron|4006|quota|daily/i.test(String(e)) ? { status: 429, error: 'limiet' } : { status: 502, error: 'model' };
  }
}
