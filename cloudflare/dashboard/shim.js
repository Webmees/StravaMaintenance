/* Vervangt de dashboard-omgeving van Claude (dash en window.claude) door de eigen Worker.
   De gegevensbeschrijvingen komen uit datasets/*.json (build.py zet ze in DATASETS). */
(() => {
const SEP = '\u0000';
const loaders = {}, calcs = {}, drawFns = {}, listeners = [], st = {}, cache = {};
const retried = {};
let started = false, timer = 0, needLogin = false;

const login = () => {
  if (needLogin) return; needLogin = true;
  const box = document.getElementById('dash-msg'); if (!box) return;
  const a = document.createElement('a'); a.href = '/auth/login?next=/dashboard/'; a.textContent = 'Verbind met Strava';
  const p = document.createElement('p'); p.append('Log eerst in om je gegevens te zien. ', a);
  box.replaceChildren(p); box.hidden = false;
};
const req = async (path, opt) => {
  const r = await fetch(path, opt);
  if (r.status === 401) { login(); throw Object.assign(new Error('niet ingelogd'), { code: 'needs_reauth' }); }
  if (!r.ok) throw new Error('fout ' + r.status);
  return r.json();
};
const post = (path, body) => req(path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body || {}) });
const call = (tool, args) => post('/api/strava/' + tool, args);

/* ---- gegevens ---- */
const set = (id, s) => { st[id] = s; changed(); };
async function loadDataset(id) {
  const d = DATASETS[id]; if (!d) return;
  try {
    if (d.source.kind === 'store') {
      set(id, { status: 'ok', data: await req('/api/dash/' + d.source.path.split('/').filter(Boolean).slice(-2)[0]) });
    } else {
      const args = d.source.args || {};
      let answer = await call(d.source.tool, args);
      // vermogensrecords worden per rit uitgerekend: vraag door tot alles klaar is (of Strava om rust vraagt)
      for (let i = 0; answer && answer.pending > 0 && i < 40; i++) {
        const before = answer.pending; answer = await call(d.source.tool, args);
        if (answer.pending >= before) break;
      }
      const l = loaders[id];
      if (!l) throw new Error('geen loader voor ' + id);
      const out = await l.fn({ answer, args, call });
      set(id, { status: 'ok', data: out.rows || [], truncated: !!out.truncated });
    }
  } catch (e) {
    console.error(id, e); set(id, { status: 'error', data: [], message: e.message });
    if (e.code === 'needs_reauth') return;
    const box = document.getElementById('dash-msg');            // laat zien wat er mis ging en probeer het zo nog eens
    if (box && !needLogin) {
      const p = document.createElement('p'); p.dataset.fout = id;
      p.textContent = 'Kon "' + (DATASETS[id].title || id) + '" niet laden (' + e.message + '). Nieuwe poging over 30 seconden.';
      box.querySelector('[data-fout="' + id + '"]')?.remove(); box.append(p); box.hidden = false;
    }
    if (!retried[id]) { retried[id] = 1; setTimeout(async () => { await loadDataset(id); const b2 = document.getElementById('dash-msg'); if (st[id].status === 'ok') { b2?.querySelector('[data-fout="' + id + '"]')?.remove(); if (b2 && !b2.children.length) b2.hidden = true; } }, 30000); }
  }
}
function evalCalcs() {
  let moved = true, guard = 0;
  while (moved && guard++ < 30) {
    moved = false;
    for (const [id, c] of Object.entries(calcs)) {
      const ins = (c.inputs || []).map(i => st[i] || { status: 'loading' });
      let next;
      if (ins.some(i => i.status === 'error')) next = { status: 'error', data: [] };
      else if (ins.some(i => i.status !== 'ok')) next = { status: 'loading', data: [] };
      else {
        const key = ins.map(i => i.data);
        const prev = cache[id];
        if (prev && prev.length === key.length && prev.every((x, n) => x === key[n])) continue;
        try { next = { status: 'ok', data: c.fn(...key) || [] }; cache[id] = key; }
        catch (e) { console.error(id, e); next = { status: 'error', data: [], message: e.message }; }
      }
      const cur = st[id];
      if (!cur || cur.status !== next.status || cur.data !== next.data) { st[id] = next; moved = true; }
    }
  }
}
function drawAll() { Object.keys(drawFns).forEach(redraw); }
function redraw(name) {
  const fn = drawFns[name]; if (!fn) return;
  document.querySelectorAll('[data-draw="' + name + '"]').forEach(el => {
    const src = el.getAttribute('data-source');
    if (src) el.classList.toggle('dash-skeleton', !!st[src] && st[src].status === 'loading');
    try { fn(el); } catch (e) { console.error('draw ' + name, e); }
  });
}
function changed() {
  clearTimeout(timer);
  timer = setTimeout(() => { evalCalcs(); drawAll(); listeners.forEach(cb => { try { cb(); } catch (e) { console.error(e); } }); }, 40);
}
function start() {
  if (started) return; started = true;
  Object.keys(DATASETS).forEach(id => { st[id] = { status: 'loading', data: [] }; });
  Object.keys(DATASETS).forEach(loadDataset);
  Object.keys(calcs).forEach(id => { st[id] = { status: 'loading', data: [] }; });
  changed();
  let w = innerWidth;
  addEventListener('resize', () => { if (innerWidth !== w) { w = innerWidth; changed(); } });
}
document.addEventListener('DOMContentLoaded', start);

window.dash = {
  colors: ['#4f7fb8', '#e08a3c', '#3aa17e', '#9a6bd1', '#d95d7a', '#7d8a97'],
  loader(id, def) { loaders[id] = def; },
  calc(id, def) { calcs[id] = def; if (started) { st[id] = { status: 'loading', data: [] }; changed(); } },
  draw(name, fn) { if (typeof fn === 'function') drawFns[name] = fn; if (started) redraw(name); },
  data(id) { return st[id] || { status: 'loading', data: [] }; },
  onData(cb) { listeners.push(cb); },
};

/* ---- eigen opslag (VO2max en notities) ---- */
const target = path => {
  const m = /^data\/users\/[^/]+\/(herstel\/dagen|notities\/items)\/([A-Za-z0-9_-]{1,64})$/.exec(path);
  if (!m) throw new Error('onbekend pad');
  return { coll: m[1].split('/')[0], id: m[2] };
};
const refreshStore = coll => {
  const id = Object.keys(DATASETS).find(k => DATASETS[k].source.kind === 'store' && DATASETS[k].source.path.includes('/' + coll + '/'));
  return id ? loadDataset(id) : Promise.resolve();
};
const db = { doc: path => {
  const { coll, id } = target(path), url = '/api/dash/' + coll + '/' + id;
  return {
    set: async data => { await req(url, { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify(data) }); await refreshStore(coll); },
    delete: async () => { await req(url, { method: 'DELETE' }); await refreshStore(coll); },
  };
} };
window.claude = { use: async name => name === 'db' ? db : name === 'user' ? { id: async () => 'me' } : null };
})();
