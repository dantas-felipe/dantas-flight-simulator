'use strict';
/* =========================================================================
   LIGAÇÃO DO TRAÇADO REAL (OpenStreetMap) COM O JOGO
   osm-aeroportos.js (DFS_OSM) baixa e desenha taxiways, pátios, prédios e vagas reais.
   Este arquivo junta as pontas, e só age em aeroportos que têm dados (DFS_OSM.has(ap)):
   - osmAlign():       põe a pista do jogo exatamente sobre a pista real (posição, rumo e comprimento).
   - addOsmDetails():  substitui o pátio/taxiway genéricos (chamado por addAirportDetails).
   - osmSpawn():       vaga real onde o avião nasce (usado por respawn).
   - osmOnApron():     o avião está em pavimento real fora da pista? (usado pelo abastecimento).
   Caruaru (real:true) e aeroportos sem dados continuam com o gerador original.
   Deve carregar ANTES de osm-aeroportos.js (define DFS_OSM_CONFIG).
   ========================================================================= */
window.DFS_OSM_CONFIG = Object.assign({
  endpoints: ['https://overpass-api.de/api/interpreter', 'https://maps.mail.ru/osm/tools/overpass/api/interpreter', 'https://overpass.kumi.systems/api/interpreter', 'https://overpass.private.coffee/api/interpreter'],
  timeoutMs: 14000, deadlineMs: 32000,   // a consulta completa pode levar ~10–30 s na 1ª visita (depois fica 30 dias em cache)
}, window.DFS_OSM_CONFIG || {});

const osmHas = (ap) => !!(window.DFS_OSM && ap && DFS_OSM.has(ap));

// Ajusta cada aeroporto à pista real mais parecida (chamado por brasil.js · region(), depois de DFS_OSM.attachAll)
function osmAlign(list, hAt) {
  for (const a of list) {
    const o = a.osm; if (!o || !o.rw || !o.rw.length) continue;
    let best = null;
    for (const r of o.rw) {
      const p = r.p, n = p.length; if (n < 4) continue;
      const dx = p[n - 2] - p[0], dz = p[n - 1] - p[1], L = Math.hypot(dx, dz); if (L < a.len * 0.6 || L > a.len * 1.5) continue;
      const mx = (p[0] + p[n - 2]) / 2, mz = (p[1] + p[n - 1]) / 2, d = Math.hypot(mx - a.x, mz - a.z); if (d > Math.max(500, a.len * 0.35)) continue;
      let h = Math.atan2(dx, -dz) * 180 / Math.PI, df = ((h - a.hdg) % 360 + 540) % 360 - 180;
      if (Math.abs(df) > 90) { h += 180; df = ((h - a.hdg) % 360 + 540) % 360 - 180; }
      if (Math.abs(df) > 15) continue;
      const score = d + Math.abs(df) * 40; if (!best || score < best.score) best = { score, mx, mz, h: (h % 360 + 360) % 360, L, w: r.w };
    }
    if (!best) continue;
    a.x = +best.mx.toFixed(1); a.z = +best.mz.toFixed(1); a.hdg = +best.h.toFixed(2); a.len = Math.round(best.L);
    if (best.w > a.wid && best.w <= 80) a.wid = Math.round(best.w);
    if (typeof hAt === 'function') { const e = hAt(a.x, a.z); if (Number.isFinite(e)) a.elev = +e.toFixed(1); }
  }
}

function osmSpawn(ap) { try { return osmHas(ap) ? DFS_OSM.spawnFor(ap) : null; } catch (e) { return null; } }
function osmOnApron(ap, x, z) { try { return osmHas(ap) && DFS_OSM.pavedAt(x, z) && !runwayAt(x, z); } catch (e) { return false; } }

function addOsmDetails(ap, grp, L) {
  // caminhão de abastecimento (o desenho OSM o leva para a primeira vaga / maior pátio)
  const truck = makeFuelTruck(), tu = 0, tv = ap.wid / 2 + 25;
  truck.position.copy(L(tu, tv, 0)); grp.add(truck);
  ap.L = L; ap.truck = { g: truck, u: tu, v: tv, th: 0, home: [tu, tv], hth: 0, beacon: truck.userData.beacon, path: null, fin: null };
  DFS_OSM.build(ap, grp, L);
  // retângulo do maior pátio real: é o "pátio" da pontuação (1º pavimento registrado do aeroporto)
  let big = null, ba = 0; const polys = [];
  for (const a of ap.osm.ap) {
    const P = []; let u0 = 1e18, u1 = -1e18, v0 = 1e18, v1 = -1e18, s = 0;
    for (let i = 0; i < a.p.length; i += 2) { const q = localUV(ap, a.p[i], a.p[i + 1]); P.push(q[0], q[1]); u0 = Math.min(u0, q[0]); u1 = Math.max(u1, q[0]); v0 = Math.min(v0, q[1]); v1 = Math.max(v1, q[1]); }
    for (let i = 0, n = P.length / 2; i < n; i++) { const j = (i + 1) % n; s += P[2 * i] * P[2 * j + 1] - P[2 * j] * P[2 * i + 1]; }
    polys.push(P); if (Math.abs(s) > ba) { ba = Math.abs(s); big = { ap, u: (u0 + u1) / 2, v: (v0 + v1) / 2, hu: (u1 - u0) / 2, hv: (v1 - v0) / 2 }; }
  }
  if (!big) { const sp = osmSpawn(ap); if (sp) { const q = localUV(ap, sp.x, sp.z); big = { ap, u: q[0], v: q[1], hu: 40, hv: 40 }; } }
  if (big) { paved.push(big); ap.osmApron = big; }
  if (window.DFS_REAL && DFS_REAL.addOsm) DFS_REAL.addOsm(ap, grp, L);
  if (window.DFS_PATIO && DFS_PATIO.addSpots) {   // luz noturna: pontos em grade dentro dos pátios reais
    const inside = (P, u, v) => { let c = false; for (let i = 0, n = P.length / 2, j = n - 1; i < n; j = i++) { const ui = P[2 * i], vi = P[2 * i + 1], uj = P[2 * j], vj = P[2 * j + 1]; if ((vi > v) !== (vj > v) && u < (uj - ui) * (v - vi) / (vj - vi) + ui) c = !c; } return c; };
    const pts = [], STEP = 60;
    for (const P of polys) {
      let u0 = 1e18, u1 = -1e18, v0 = 1e18, v1 = -1e18, got = 0, su = 0, sv = 0;
      for (let i = 0; i < P.length; i += 2) { u0 = Math.min(u0, P[i]); u1 = Math.max(u1, P[i]); v0 = Math.min(v0, P[i + 1]); v1 = Math.max(v1, P[i + 1]); su += P[i]; sv += P[i + 1]; }
      for (let u = u0 + STEP / 2; u < u1 && pts.length < 60; u += STEP) for (let v = v0 + STEP / 2; v < v1 && pts.length < 60; v += STEP) if (inside(P, u, v)) { pts.push([u, v]); got++; }
      if (!got && pts.length < 60) pts.push([su / (P.length / 2), sv / (P.length / 2)]);
    }
    if (pts.length) DFS_PATIO.addSpots(ap, grp, L, pts, 46);
  }
}
