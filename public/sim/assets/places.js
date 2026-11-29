/* DFS · Cidades e nomes — OpenStreetMap (Overpass API). Cache local por 14 dias.
   DFSP.load(sul, oeste, norte, leste) → Promise<[{ name, type, pop, lat, lon }]> (vazio se offline). */
(function () {
  'use strict';
  const EP = ['https://overpass-api.de/api/interpreter', 'https://overpass.kumi.systems/api/interpreter'], TTL = 14 * 864e5;
  const POP = { city: 150000, town: 25000, suburb: 8000, village: 3000, hamlet: 400 };
  async function query(q) {
    for (const ep of EP) {
      const ac = new AbortController(), to = setTimeout(() => ac.abort(), 20000);
      try { const r = await fetch(ep + '?data=' + encodeURIComponent(q), { signal: ac.signal }); if (r.ok) return await r.json(); } catch (e) { /* tenta o próximo */ } finally { clearTimeout(to); }
    }
    return null;
  }
  async function load(s, w, n, e) {
    const key = 'dfs_pl_' + [s, w, n, e].map((v) => v.toFixed(2)).join('_');
    try { const c = JSON.parse(localStorage.getItem(key) || 'null'); if (c && Date.now() - c.t < TTL) return c.v; } catch (x) { /* sem cache */ }
    const j = await query(`[out:json][timeout:25];node["place"~"^(city|town|village|suburb|hamlet)$"]["name"](${s.toFixed(4)},${w.toFixed(4)},${n.toFixed(4)},${e.toFixed(4)});out body 600;`);
    if (!j || !j.elements) return [];
    const v = j.elements.filter((x) => x.tags && x.tags.name).map((x) => ({ name: x.tags.name, type: x.tags.place, pop: +x.tags.population || POP[x.tags.place] || 1000, lat: x.lat, lon: x.lon }));
    try { localStorage.setItem(key, JSON.stringify({ t: Date.now(), v })); } catch (x) { /* cheio */ }
    return v;
  }
  window.DFSP = { load };
})();
