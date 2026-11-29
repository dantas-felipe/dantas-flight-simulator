'use strict';
/* =========================================================================
   OSM → AERÓDROMOS: pistas, taxiways, pátios, prédios e vagas reais
   -------------------------------------------------------------------------
   Usado em duas etapas (ver os 4 patches em LEIA-ME-osm.md):
   1) brasil.js · region(): DFS_OSM.attachAll(airports, toXZ, bbox) baixa do
      Overpass tudo o que for aeroway da região, converte para x/z do mundo
      e guarda em airport.osm (vai junto no world.json da região).
   2) aerodromos.js · buildAirport(): DFS_OSM.build(ap, grp, L) desenha.
   Só mexe em aeroportos com real:false (Caruaru, real:true, não é tocado).
   Depende de (globais do jogo): THREE, localUV, addCollider, lightsMat.
   ========================================================================= */
(() => {
  const CFG = Object.assign({
    endpoints: ['https://overpass-api.de/api/interpreter', 'https://overpass.kumi.systems/api/interpreter', 'https://overpass.private.coffee/api/interpreter'],
    timeoutMs: 15000,        // por tentativa
    deadlineMs: 20000,       // prazo total do download (não segura o salto de região)
    minRadius: 2200,        // raio mínimo (m) em volta do aeroporto para aceitar elementos OSM
    minBuilding: 40,        // área mínima (m²) de prédio
    maxBuildings: 600,
    cell: 4,                // resolução (m) da máscara de pavimento
    cacheDays: 30,
    maxPad: 1800,           // o aplainamento do terreno nunca passa disso (m) além da pista
  }, window.DFS_OSM_CONFIG || {});
  const r1 = (v) => Math.round(v * 10) / 10;

  /* ---------- Overpass + cache (IndexedDB) ---------- */
  const query = (b) => `[out:json][timeout:60][bbox:${b.s.toFixed(5)},${b.w.toFixed(5)},${b.n.toFixed(5)},${b.e.toFixed(5)}];
(
  way["aeroway"~"^(runway|taxiway|taxilane|apron|terminal|hangar|parking_position|gate)$"];
  rel["aeroway"="apron"];
  node["aeroway"~"^(parking_position|gate)$"];
)->.f;
nwr["aeroway"="aerodrome"]->.ad;
.ad map_to_area ->.aa;
way["building"](area.aa)->.b;
(.f;.b;);
out geom;`;
  const idb = () => new Promise((res, rej) => { const r = indexedDB.open('dfs_osm', 1); r.onupgradeneeded = () => r.result.createObjectStore('q'); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
  async function idbGet(k) { try { const db = await idb(); return await new Promise((res) => { const q = db.transaction('q').objectStore('q').get(k); q.onsuccess = () => res(q.result || null); q.onerror = () => res(null); }); } catch (e) { return null; } }
  async function idbPut(k, v) { try { const db = await idb(); db.transaction('q', 'readwrite').objectStore('q').put(v, k); } catch (e) { /* sem cache */ } }
  async function overpass(q) {
    let err = null; const t0 = Date.now();
    for (const url of CFG.endpoints) {
      const left = Math.min(CFG.timeoutMs, CFG.deadlineMs - (Date.now() - t0)); if (left < 2000) break;
      const ctl = new AbortController(), to = setTimeout(() => ctl.abort(), left);
      try {
        const r = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: 'data=' + encodeURIComponent(q), signal: ctl.signal });
        if (!r.ok) throw new Error('HTTP ' + r.status);
        const j = await r.json(); if (j.remark && /error|timed out/i.test(j.remark) && !(j.elements || []).length) throw new Error(j.remark);
        clearTimeout(to); return j;
      } catch (e) { err = e; clearTimeout(to); }
    }
    throw err || new Error('Overpass indisponível');
  }

  /* ---------- OSM JSON → elementos em x/z do mundo ---------- */
  const flat = (P) => { const o = []; for (const q of P) o.push(r1(q[0]), r1(q[1])); return o; };
  const heightOf = (t, aw) => {
    const h = parseFloat(t.height); if (h > 0) return Math.min(h, 80);
    const l = parseFloat(t['building:levels']); if (l > 0) return Math.min(l * 3.4, 80);
    return aw === 'hangar' || t.building === 'hangar' ? 11 : aw === 'terminal' ? 12 : 6;
  };
  const widthOf = (t, aw) => { const w = parseFloat(t.width); return w > 0 && w < 200 ? w : aw === 'runway' ? 30 : aw === 'taxilane' ? 12 : 18; };
  const areaOf = (p) => { let s = 0; const n = p.length / 2; for (let i = 0; i < n; i++) { const j = (i + 1) % n; s += p[2 * i] * p[2 * j + 1] - p[2 * j] * p[2 * i + 1]; } return Math.abs(s) / 2; };
  function parse(json, toXZ) {
    const out = { rw: [], tw: [], ap: [], bl: [], st: [] };
    for (const e of (json && json.elements) || []) {
      const t = e.tags || {}, aw = t.aeroway;
      if (e.type === 'node') {
        if (aw === 'parking_position' || aw === 'gate') { const [x, z] = toXZ(e.lat, e.lon); out.st.push({ x: r1(x), z: r1(z), ref: t.ref || '', hd: t.direction != null && !isNaN(+t.direction) ? +t.direction : null }); }
        continue;
      }
      const gs = e.type === 'way' ? (e.geometry ? [e.geometry] : []) : (e.members || []).filter((m) => m.role === 'outer' && m.geometry).map((m) => m.geometry);
      for (const g of gs) {
        if (g.length < 2) continue;
        const P = g.map((q) => toXZ(q.lat, q.lon)), last = P[P.length - 1], closed = P.length > 3 && Math.hypot(P[0][0] - last[0], P[0][1] - last[1]) < 0.5, ring = closed ? P.slice(0, -1) : P;
        if (aw === 'runway' || aw === 'taxiway' || aw === 'taxilane') { if (closed && t.area === 'yes') continue; out[aw === 'runway' ? 'rw' : 'tw'].push({ w: widthOf(t, aw), ref: t.ref || '', p: flat(P) }); }
        else if (aw === 'apron' && closed) out.ap.push({ p: flat(ring) });
        else if (aw === 'parking_position' || aw === 'gate') { const c = ring.reduce((a, q) => [a[0] + q[0] / ring.length, a[1] + q[1] / ring.length], [0, 0]); out.st.push({ x: r1(c[0]), z: r1(c[1]), ref: t.ref || '', hd: null }); }
        else if ((t.building || aw === 'terminal' || aw === 'hangar') && closed) { const p = flat(ring); if (areaOf(p) >= CFG.minBuilding) out.bl.push({ h: heightOf(t, aw), t: aw === 'terminal' ? 1 : aw === 'hangar' || t.building === 'hangar' ? 2 : 0, p }); }
      }
    }
    return out;
  }
  const mid = (p) => { let x0 = 1e18, x1 = -1e18, z0 = 1e18, z1 = -1e18; for (let i = 0; i < p.length; i += 2) { x0 = Math.min(x0, p[i]); x1 = Math.max(x1, p[i]); z0 = Math.min(z0, p[i + 1]); z1 = Math.max(z1, p[i + 1]); } return [(x0 + x1) / 2, (z0 + z1) / 2]; };
  function assign(airports, f) {
    const real = airports.filter((a) => a.len > 2 && !a.real);
    const near = (x, z) => { let b = null, bd = 1e18; for (const a of real) { const d = Math.hypot(x - a.x, z - a.z); if (d < bd && d < Math.max(CFG.minRadius, a.len * 0.9 + 600)) { bd = d; b = a; } } return b; };
    const own = new Map(); const get = (a) => { if (!own.has(a)) own.set(a, { rw: [], tw: [], ap: [], bl: [], st: [] }); return own.get(a); };
    for (const k of ['rw', 'tw', 'ap', 'bl']) for (const it of f[k]) { const [x, z] = mid(it.p), a = near(x, z); if (a) get(a)[k].push(it); }
    for (const s of f.st) { const a = near(s.x, s.z); if (a) get(a).st.push(s); }
    for (const [a, o] of own) { o.bl.sort((p, q) => areaOf(q.p) - areaOf(p.p)); o.bl.length = Math.min(o.bl.length, CFG.maxBuildings); a.osm = o; }
    return own.size;
  }
  // chamado por brasil.js · region(), depois de montar a lista de aeroportos da região
  async function attachAll(airports, toXZ, bb) {
    const key = [bb.s, bb.w, bb.n, bb.e].map((v) => v.toFixed(3)).join(',');
    let rec = await idbGet(key), json = rec && Date.now() - rec.t < CFG.cacheDays * 864e5 ? rec.j : null;
    if (!json) { json = await overpass(query(bb)); idbPut(key, { t: Date.now(), j: json }); }
    return assign(airports, parse(json, toXZ));
  }

  /* ---------- desenho ---------- */
  const T3 = () => THREE;
  const newBuf = () => ({ pos: [], idx: [] });
  const toMesh = (B, mat, shadow) => {
    if (!B.idx.length) return null; const T = T3(), g = new T.BufferGeometry();
    g.setAttribute('position', new T.Float32BufferAttribute(B.pos, 3)); g.setIndex(B.idx); g.computeVertexNormals();
    const m = new T.Mesh(g, mat); m.receiveShadow = true; m.castShadow = !!shadow; return m;
  };
  function ribbonInto(B, P, w, y, L) {   // P = [u,v,u,v,...]
    const n = P.length / 2; if (n < 2) return; const base = B.pos.length / 3;
    for (let i = 0; i < n; i++) {
      const a = Math.max(0, i - 1), b = Math.min(n - 1, i + 1); let du = P[2 * b] - P[2 * a], dv = P[2 * b + 1] - P[2 * a + 1]; const l = Math.hypot(du, dv) || 1; du /= l; dv /= l;
      let s = 1;
      if (i > 0 && i < n - 1) { const d1u = P[2 * i] - P[2 * i - 2], d1v = P[2 * i + 1] - P[2 * i - 1], d2u = P[2 * i + 2] - P[2 * i], d2v = P[2 * i + 3] - P[2 * i + 1], c = (d1u * d2u + d1v * d2v) / ((Math.hypot(d1u, d1v) || 1) * (Math.hypot(d2u, d2v) || 1)); s = 1 / Math.max(0.65, Math.sqrt(Math.max(0, (1 + c) / 2))); }
      const q = P[2 * i], r = P[2 * i + 1], h = w / 2 * s, p1 = L(q - dv * h, r + du * h, y), p2 = L(q + dv * h, r - du * h, y);
      B.pos.push(p1.x, p1.y, p1.z, p2.x, p2.y, p2.z);
      if (i < n - 1) { const k = base + i * 2; B.idx.push(k, k + 1, k + 2, k + 1, k + 3, k + 2); }
    }
  }
  function polyInto(B, P, y, L) {
    const n = P.length / 2, T = T3(), pts = []; for (let i = 0; i < n; i++) pts.push(new T.Vector2(P[2 * i], P[2 * i + 1]));
    const tri = T.ShapeUtils.triangulateShape(pts, []), base = B.pos.length / 3;
    for (let i = 0; i < n; i++) { const w = L(P[2 * i], P[2 * i + 1], y); B.pos.push(w.x, w.y, w.z); }
    for (const t of tri) B.idx.push(base + t[0], base + t[1], base + t[2]);
  }
  function along(P, step, fn) {   // percorre a polilinha chamando fn(u, v, du, dv) a cada `step` metros
    let carry = 0;
    for (let i = 0; i < P.length / 2 - 1; i++) {
      const u0 = P[2 * i], v0 = P[2 * i + 1], du = P[2 * i + 2] - u0, dv = P[2 * i + 3] - v0, len = Math.hypot(du, dv); if (len < 1e-6) continue;
      let d = carry; while (d < len) { fn(u0 + du * d / len, v0 + dv * d / len, du / len, dv / len); d += step; } carry = d - len;
    }
  }
  function wallsInto(B, P, h, L) {
    const n = P.length / 2;
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n, a = L(P[2 * i], P[2 * i + 1], 0), b = L(P[2 * j], P[2 * j + 1], 0), c = L(P[2 * j], P[2 * j + 1], h), d = L(P[2 * i], P[2 * i + 1], h), k = B.pos.length / 3;
      B.pos.push(a.x, a.y, a.z, b.x, b.y, b.z, c.x, c.y, c.z, d.x, d.y, d.z); B.idx.push(k, k + 1, k + 2, k, k + 2, k + 3);
    }
  }
  const bounds = (P, b) => { for (let i = 0; i < P.length; i += 2) { b[0] = Math.min(b[0], P[i]); b[1] = Math.max(b[1], P[i]); b[2] = Math.min(b[2], P[i + 1]); b[3] = Math.max(b[3], P[i + 1]); } return b; };

  // máscara de pavimento (u,v) para pavedAt(): 1 = asfalto/concreto
  function rasterize(ap, lines, polys, b, cell) {
    const u0 = b[0], v0 = b[2], nx = Math.ceil((b[1] - b[0]) / cell) + 1, ny = Math.ceil((b[3] - b[2]) / cell) + 1;
    if (nx * ny > 6e6) return null;
    const d = new Uint8Array(nx * ny);
    for (const { P, w } of lines) for (let i = 0; i < P.length / 2 - 1; i++) {
      const ax = P[2 * i], ay = P[2 * i + 1], bx = P[2 * i + 2], by = P[2 * i + 3], hw = w / 2 + cell * 0.4, vx = bx - ax, vy = by - ay, L2 = vx * vx + vy * vy || 1;
      const i0 = Math.max(0, Math.floor((Math.min(ax, bx) - hw - u0) / cell)), i1 = Math.min(nx - 1, Math.ceil((Math.max(ax, bx) + hw - u0) / cell));
      const j0 = Math.max(0, Math.floor((Math.min(ay, by) - hw - v0) / cell)), j1 = Math.min(ny - 1, Math.ceil((Math.max(ay, by) + hw - v0) / cell));
      for (let j = j0; j <= j1; j++) for (let k = i0; k <= i1; k++) {
        const px = u0 + (k + 0.5) * cell, py = v0 + (j + 0.5) * cell, t = Math.max(0, Math.min(1, ((px - ax) * vx + (py - ay) * vy) / L2));
        if (Math.hypot(px - ax - vx * t, py - ay - vy * t) <= hw) d[j * nx + k] = 1;
      }
    }
    for (const P of polys) {   // preenchimento por linhas (scanline) ao longo de u
      const n = P.length / 2; let ymin = 1e18, ymax = -1e18; for (let i = 0; i < n; i++) { ymin = Math.min(ymin, P[2 * i + 1]); ymax = Math.max(ymax, P[2 * i + 1]); }
      for (let j = Math.max(0, Math.floor((ymin - v0) / cell)); j <= Math.min(ny - 1, Math.ceil((ymax - v0) / cell)); j++) {
        const y = v0 + (j + 0.5) * cell, xs = [];
        for (let i = 0; i < n; i++) { const k = (i + 1) % n, ya = P[2 * i + 1], yb = P[2 * k + 1]; if ((ya <= y && yb > y) || (yb <= y && ya > y)) xs.push(P[2 * i] + (y - ya) / (yb - ya) * (P[2 * k] - P[2 * i])); }
        xs.sort((p, q) => p - q);
        for (let s = 0; s + 1 < xs.length; s += 2) for (let k = Math.max(0, Math.ceil((xs[s] - u0) / cell - 0.5)); k <= Math.min(nx - 1, Math.floor((xs[s + 1] - u0) / cell - 0.5)); k++) d[j * nx + k] = 1;
      }
    }
    return { u0, v0, nx, ny, cell, d };
  }
  const has = (ap) => !!(ap && ap.osm && (ap.osm.tw.length || ap.osm.ap.length));

  function build(ap, grp, L) {
    if (!has(ap)) return false;
    const T = T3(), o = ap.osm, uvOf = (p) => { const r = []; for (let i = 0; i < p.length; i += 2) { const q = localUV(ap, p[i], p[i + 1]); r.push(q[0], q[1]); } return r; };
    const mAsph = new T.MeshStandardMaterial({ color: 0x4a4c50, roughness: 0.95, side: T.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4 });
    const mRw = new T.MeshStandardMaterial({ color: 0x3c3f43, roughness: 0.93, side: T.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4 });
    const mApr = new T.MeshStandardMaterial({ color: 0x9a9c9c, roughness: 0.95, side: T.DoubleSide, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -2 });
    const mYel = new T.MeshStandardMaterial({ color: 0xe8c94a, roughness: 0.9, side: T.DoubleSide, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -6 });
    const mWht = new T.MeshStandardMaterial({ color: 0xecebe4, roughness: 0.9, side: T.DoubleSide, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -6 });
    const mWall = new T.MeshStandardMaterial({ color: 0xdcd8d0, roughness: 0.85, side: T.DoubleSide }), mRoof = new T.MeshStandardMaterial({ color: 0x8d9196, roughness: 0.8, side: T.DoubleSide });
    const bApr = newBuf(), bTw = newBuf(), bRw = newBuf(), bYel = newBuf(), bWht = newBuf(), bWall = newBuf(), bRoof = newBuf();
    const lp = [], lc = [], lines = [], polys = [], pb = [-ap.len / 2 - 40, ap.len / 2 + 40, -ap.wid / 2 - 30, ap.wid / 2 + 30], blue = [0.2, 0.4, 1], wht = [1, 0.9, 0.65];
    const lamp = (u, v, c) => { const w = L(u, v, 0.35); lp.push(w.x, w.y, w.z); lc.push(c[0], c[1], c[2]); };
    let big = { a: 0, c: null };
    for (const a of o.ap) {
      const P = uvOf(a.p); if (P.length < 6) continue; polyInto(bApr, P, 0.04, L); polys.push(P); bounds(P, pb);
      const A = areaOf(P); if (A > big.a) big = { a: A, c: mid(P) };
    }
    for (const t of o.tw) {
      const P = uvOf(t.p); ribbonInto(bTw, P, t.w, 0.045, L); ribbonInto(bYel, P, 0.25, 0.062, L); lines.push({ P, w: t.w }); bounds(P, pb);
      along(P, 30, (u, v, du, dv) => { const h = t.w / 2 + 0.6; lamp(u - dv * h, v + du * h, blue); lamp(u + dv * h, v - du * h, blue); });
    }
    for (const r of o.rw) {   // pistas secundárias (a principal já é a do jogo)
      const P = uvOf(r.p); if (P.length < 4) continue;
      let onMain = true; for (let i = 0; i < P.length; i += 2) if (!(Math.abs(P[i + 1]) < ap.wid / 2 + 10 && Math.abs(P[i]) < ap.len / 2 + 60)) { onMain = false; break; }
      if (onMain) continue;   // é a pista principal do jogo (já desenhada com textura e numeração)
      ribbonInto(bRw, P, r.w, 0.05, L); lines.push({ P, w: r.w }); bounds(P, pb);
      along(P, 50, (u, v, du, dv) => { const q = [u - du * 15, v - dv * 15, u + du * 15, v + dv * 15]; ribbonInto(bWht, q, 0.9, 0.066, L); });
      along(P, 60, (u, v, du, dv) => { const h = r.w / 2 + 1; lamp(u - dv * h, v + du * h, wht); lamp(u + dv * h, v - du * h, wht); });
    }
    for (const bl of o.bl) {
      const P = uvOf(bl.p); wallsInto(bWall, P, bl.h, L); polyInto(bRoof, P, bl.h, L); bounds(P, pb);
      const bb = bounds(P, [1e18, -1e18, 1e18, -1e18]), hu = (bb[1] - bb[0]) / 2, hv = (bb[3] - bb[2]) / 2, cv = (bb[2] + bb[3]) / 2;
      if (hu * hv * 4 > 300 && bl.h > 4 && Math.abs(cv) - hv > ap.wid / 2 + 12 && typeof addCollider === 'function') addCollider(ap, bl.t === 1 ? 'o terminal' : bl.t === 2 ? 'um hangar' : 'um prédio do aeroporto', (bb[0] + bb[1]) / 2, cv, hu, hv, bl.h);
    }
    for (const [b, m, sh] of [[bApr, mApr], [bTw, mAsph], [bRw, mRw], [bYel, mYel], [bWht, mWht], [bWall, mWall, true], [bRoof, mRoof, true]]) { const mesh = toMesh(b, m, sh); if (mesh) grp.add(mesh); }
    if (lp.length) { const g = new T.BufferGeometry(); g.setAttribute('position', new T.Float32BufferAttribute(lp, 3)); g.setAttribute('color', new T.Float32BufferAttribute(lc, 3)); grp.add(new T.Points(g, lightsMat)); }
    // terreno plano sob tudo (padFlat usa ap.pad) e limites da área do aeródromo
    const cl = (v, a, b) => Math.max(a, Math.min(b, v)), M = 25;
    ap.pad = { u0: cl(pb[0] - M, -ap.len / 2 - CFG.maxPad, 0), u1: cl(pb[1] + M, 0, ap.len / 2 + CFG.maxPad), v0: cl(pb[2] - M, -CFG.maxPad, 0), v1: cl(pb[3] + M, 0, CFG.maxPad) };
    ap.vExt = Math.max(ap.vExt || 0, ap.pad.v1);
    const g = rasterize(ap, lines, polys, [ap.pad.u0, ap.pad.u1, ap.pad.v0, ap.pad.v1], CFG.cell);
    ap.osmPave = g;
    // o caminhão de abastecimento (criado pelo gerador genérico) vai para a primeira vaga / maior pátio
    if (ap.truck && ap.truck.g) {
      let sp = null; const st = o.st[0];
      if (st) { const q = localUV(ap, st.x, st.z); sp = [q[0], q[1] + 12]; } else if (big.c) sp = [big.c[0], big.c[1]];
      if (sp) { ap.truck.u = sp[0]; ap.truck.v = sp[1]; ap.truck.home = [sp[0], sp[1]]; ap.truck.g.position.copy(L(sp[0], sp[1], 0)); }
      grp.add(ap.truck.g);
    }
    ap.osmStands = o.st.map((s) => { const q = localUV(ap, s.x, s.z); return { u: q[0], v: q[1], x: s.x, z: s.z, ref: s.ref, hd: s.hd }; });
    return true;
  }
  function pavedAt(x, z) {   // true se (x,z) cai em pavimento OSM de algum aeroporto
    const list = typeof airports !== 'undefined' ? airports : [];
    for (const ap of list) {
      const g = ap.osmPave; if (!g) continue; const q = localUV(ap, x, z), i = Math.floor((q[0] - g.u0) / g.cell), j = Math.floor((q[1] - g.v0) / g.cell);
      if (i >= 0 && j >= 0 && i < g.nx && j < g.ny && g.d[j * g.nx + i]) return true;
    }
    return false;
  }
  // Vaga real para o ponto de partida: a vaga mais próxima do centro do maior pátio; proa = tag direction ou rumo à taxiway mais próxima
  function spawnFor(ap) {
    const o = ap && ap.osm; if (!o) return null;
    let big = null, ba = 0; for (const a of o.ap) { const A = areaOf(a.p); if (A > ba) { ba = A; big = mid(a.p); } }
    let st = null;
    if (o.st.length) { const c = big || [ap.x, ap.z]; let bd = 1e18; for (const q of o.st) { const d = Math.hypot(q.x - c[0], q.z - c[1]); if (d < bd) { bd = d; st = q; } } }
    const px = st ? st.x : big ? big[0] : null, pz = st ? st.z : big ? big[1] : null; if (px == null) return null;
    let hdg = st && st.hd != null ? st.hd : null;
    if (hdg == null) {
      let bd = 1e18, bx = 0, bz = 0;
      for (const t of o.tw) for (let i = 0; i + 3 < t.p.length; i += 2) {
        const ax = t.p[i], az = t.p[i + 1], vx = t.p[i + 2] - ax, vz = t.p[i + 3] - az, k = Math.max(0, Math.min(1, ((px - ax) * vx + (pz - az) * vz) / (vx * vx + vz * vz || 1))), qx = ax + vx * k, qz = az + vz * k, d = Math.hypot(px - qx, pz - qz);
        if (d < bd) { bd = d; bx = qx; bz = qz; }
      }
      hdg = bd < 1e18 ? (Math.atan2(bx - px, -(bz - pz)) * 180 / Math.PI + 360) % 360 : ap.hdg;
    }
    return { x: px, z: pz, hdg: Math.round(hdg), stand: st ? st.ref : '' };
  }
  function report() {
    const list = typeof airports !== 'undefined' ? airports : [];
    return list.map((a) => ({ code: a.code, osm: !!a.osm, tw: a.osm ? a.osm.tw.length : 0, apron: a.osm ? a.osm.ap.length : 0, bld: a.osm ? a.osm.bl.length : 0, stands: a.osm ? a.osm.st.length : 0, pad: a.pad || null }));
  }
  window.DFS_OSM = { cfg: CFG, attachAll, has, build, pavedAt, report, stands: (ap) => (ap && ap.osmStands) || [], spawnFor, _t: { parse, assign, rasterize, areaOf, query } };
})();
