/* DFS · Mundo Brasil
   - Banco de aeroportos: OurAirports (dados abertos), filtrado para BR, carregado só quando você abre o painel.
   - Região: ao escolher um aeroporto, monta no navegador um mundo de 39,99 km centrado nele (mesmo formato do world.json:
     relevo Terrarium/AWS z12, imagem Sentinel-2 cloudless/EOX z13) e entrega ao motor atual como se fossem os assets/ de Caruaru.
   - Troca de aeroporto = recarrega a página com ?ap=ICAO (reaproveita todo o init existente).                           */
(function () {
  const OA = 'https://davidmegginson.github.io/ourairports-data/';
  const DEM = (z, x, y) => `https://s3.amazonaws.com/elevation-tiles-prod/terrarium/${z}/${x}/${y}.png`;
  const SAT = (z, x, y) => `https://tiles.maps.eox.at/wmts/1.0.0/s2cloudless-2020_3857/default/g/${z}/${y}/${x}.jpg`;
  const WORLD = 39990, N = 1334, HALF = WORLD / 2, CELL = WORLD / (N - 1), CIRC = 40075016.686, FT = 0.3048, TEX = 2048;
  const mx = (lon, z) => (lon + 180) / 360 * 2 ** z * 256;
  const my = (lat, z) => { const s = Math.sin(lat * Math.PI / 180); return (0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * 2 ** z * 256; };
  const kz = (z, lat) => 2 ** z * 256 / (CIRC * Math.cos(lat * Math.PI / 180));   // pixels de tile por metro
  const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);

  function parseCSV(t) {
    const rows = []; let r = [], f = '', q = false;
    for (let i = 0; i < t.length; i++) {
      const c = t[i];
      if (q) { if (c === '"') { if (t[i + 1] === '"') { f += '"'; i++; } else q = false; } else f += c; }
      else if (c === '"') q = true;
      else if (c === ',') { r.push(f); f = ''; }
      else if (c === '\n') { r.push(f); rows.push(r); r = []; f = ''; }
      else if (c !== '\r') f += c;
    }
    if (f || r.length) { r.push(f); rows.push(r); }
    const h = rows.shift();
    return rows.filter((x) => x.length === h.length).map((x) => Object.fromEntries(h.map((k, i) => [k, x[i]])));
  }

  let DB = null;
  async function loadAirports() {
    if (DB) return DB;
    const [a, r] = await Promise.all([fetch(OA + 'airports.csv').then((x) => x.text()), fetch(OA + 'runways.csv').then((x) => x.text())]);
    const rw = {};
    for (const x of parseCSV(r)) {
      if (x.closed === '1' || !(+x.length_ft > 0)) continue;
      if (!rw[x.airport_ident] || +x.length_ft > +rw[x.airport_ident].length_ft) rw[x.airport_ident] = x;
    }
    DB = [];
    for (const x of parseCSV(a)) {
      if (x.iso_country !== 'BR' || !/^(small|medium|large)_airport$/.test(x.type) || !rw[x.ident]) continue;
      const w = rw[x.ident], la = +w.le_latitude_deg, lo = +w.le_longitude_deg, lb = +w.he_latitude_deg, ob = +w.he_longitude_deg;
      const both = w.le_latitude_deg && w.he_latitude_deg && w.le_longitude_deg && w.he_longitude_deg;
      let hdg = w.le_heading_degT !== '' ? +w.le_heading_degT : both ? (Math.atan2((ob - lo) * Math.cos(la * Math.PI / 180), lb - la) * 180 / Math.PI + 360) % 360 : (parseInt(w.le_ident, 10) || 9) * 10;
      DB.push({
        code: x.ident, name: x.name, city: x.municipality, uf: (x.iso_region || '').slice(3), type: x.type, sched: x.scheduled_service === 'yes',
        lat: both ? (la + lb) / 2 : +x.latitude_deg, lon: both ? (lo + ob) / 2 : +x.longitude_deg, elev: (+x.elevation_ft || 0) * FT,
        len: +w.length_ft * FT, wid: (+w.width_ft || 98) * FT, hdg, numA: w.le_ident, numB: w.he_ident,
      });
    }
    DB.sort((p, q) => (q.sched - p.sched) || (q.len - p.len));
    return DB;
  }

  const yf = () => new Promise((r) => setTimeout(r, 0));   // devolve o quadro ao simulador entre fatias de trabalho
  async function getImg(url) { const r = await fetch(url); if (!r.ok) throw new Error(url + ' (' + r.status + ')'); return createImageBitmap(await r.blob()); }
  async function pool(jobs, size, onStep) {
    let i = 0, done = 0;
    await Promise.all(Array.from({ length: size }, async () => { while (i < jobs.length) { const j = jobs[i++]; await j().catch(() => null); onStep && onStep(++done / jobs.length); } }));
  }

  async function region(code, prog) {
    prog = prog || (() => {});
    prog(0, 'Carregando aeroportos do Brasil…');
    const list = await loadAirports(), c = typeof code === 'string' ? list.find((a) => a.code === code) : { lat: code.lat, lon: code.lon };
    if (!c) throw new Error('Aeroporto ' + code + ' não encontrado na base do Brasil');
    if (typeof code !== 'string') code = null;
    const lat0 = c.lat, lon0 = c.lon, cos0 = Math.cos(lat0 * Math.PI / 180), margin = HALF + 500;

    // ---- relevo (Terrarium z12) → mosaico Float32 ----
    const Z = 12, k = kz(Z, lat0), cx = mx(lon0, Z), cy = my(lat0, Z), half = margin * k;
    const tx0 = Math.floor((cx - half) / 256), tx1 = Math.floor((cx + half) / 256), ty0 = Math.floor((cy - half) / 256), ty1 = Math.floor((cy + half) / 256);
    const mw = (tx1 - tx0 + 1) * 256, mh = (ty1 - ty0 + 1) * 256, mos = new Float32Array(mw * mh), cv = document.createElement('canvas');
    cv.width = cv.height = 256; const g = cv.getContext('2d', { willReadFrequently: true });
    const jobs = [];
    for (let ty = ty0; ty <= ty1; ty++) for (let tx = tx0; tx <= tx1; tx++) jobs.push(async () => {
      const bmp = await getImg(DEM(Z, tx, ty)); g.clearRect(0, 0, 256, 256); g.drawImage(bmp, 0, 0);
      const d = g.getImageData(0, 0, 256, 256).data;
      for (let y = 0; y < 256; y++) for (let x = 0; x < 256; x++) { const o = (y * 256 + x) * 4; mos[((ty - ty0) * 256 + y) * mw + (tx - tx0) * 256 + x] = d[o] * 256 + d[o + 1] + d[o + 2] / 256 - 32768; }
    });
    await pool(jobs, 8, (f) => prog(0.05 + f * 0.35, 'Baixando relevo…'));
    const at = (ix, iy) => mos[clamp(iy, 0, mh - 1) * mw + clamp(ix, 0, mw - 1)];
    const H = new Float32Array(N * N); let lo = 1e9, hi = -1e9;
    for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) { if (!i && !(j & 31)) await yf();
      const px = cx + (-HALF + i * CELL) * k - tx0 * 256 - 0.5, py = cy + (-HALF + j * CELL) * k - ty0 * 256 - 0.5;
      const ix = Math.floor(px), iy = Math.floor(py), fx = px - ix, fy = py - iy;
      const h = Math.max(0, (at(ix, iy) * (1 - fx) + at(ix + 1, iy) * fx) * (1 - fy) + (at(ix, iy + 1) * (1 - fx) + at(ix + 1, iy + 1) * fx) * fy);
      H[j * N + i] = h; if (h < lo) lo = h; if (h > hi) hi = h;
    }
    const h0 = Math.floor(lo), h1 = Math.max(Math.ceil(hi), h0 + 10), span = h1 - h0;

    // ---- imagem de satélite (Sentinel-2 z13) → canvas 2048, norte para cima ----
    const ZS = 13, ks = kz(ZS, lat0), cxs = mx(lon0, ZS), cys = my(lat0, ZS), hs = margin * ks;
    const sx0 = Math.floor((cxs - HALF * ks) / 256), sx1 = Math.floor((cxs + HALF * ks) / 256), sy0 = Math.floor((cys - HALF * ks) / 256), sy1 = Math.floor((cys + HALF * ks) / 256);
    const col = document.createElement('canvas'); col.width = col.height = TEX; const cg = col.getContext('2d', { willReadFrequently: true });
    cg.fillStyle = '#4c5b3a'; cg.fillRect(0, 0, TEX, TEX);
    const sc = TEX / (WORLD * ks) * 1;   // pixels de canvas por pixel de tile
    const sj = [];
    for (let ty = sy0; ty <= sy1; ty++) for (let tx = sx0; tx <= sx1; tx++) sj.push(async () => {
      const bmp = await getImg(SAT(ZS, tx, ty));
      cg.drawImage(bmp, ((tx * 256 - cxs) / ks + HALF) / WORLD * TEX, ((ty * 256 - cys) / ks + HALF) / WORLD * TEX, 256 / ks / WORLD * TEX + 0.6, 256 / ks / WORLD * TEX + 0.6);
    });
    void hs; void sc;
    await pool(sj, 8, (f) => prog(0.4 + f * 0.45, 'Baixando imagem de satélite…'));

    // ---- mata (heurística: verde escuro na imagem) → canal B do relevo ----
    prog(0.88, 'Montando o terreno…');
    const cd = cg.getImageData(0, 0, TEX, TEX).data, F = new Uint8Array(N * N);
    for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) { if (!i && !(j & 31)) await yf();
      const o = ((Math.min(TEX - 1, Math.round(j / (N - 1) * (TEX - 1))) * TEX) + Math.min(TEX - 1, Math.round(i / (N - 1) * (TEX - 1)))) * 4;
      const r = cd[o], gr = cd[o + 1], b = cd[o + 2], lum = (r + gr + b) / 3;
      if (gr > r * 1.04 && gr >= b * 1.12 && lum < 105 && H[j * N + i] > 1) F[j * N + i] = clamp((105 - lum) * 5, 0, 255);
    }
    const enc = document.createElement('canvas'); enc.width = enc.height = N; const eg = enc.getContext('2d'), im = eg.createImageData(N, N);
    for (let i = 0; i < N * N; i++) { const q = Math.round((H[i] - h0) / span * 65535), o = i * 4; im.data[o] = q >> 8; im.data[o + 1] = q & 255; im.data[o + 2] = F[i]; im.data[o + 3] = 255; }
    eg.putImageData(im, 0, 0);
    const wc = document.createElement('canvas'); wc.width = wc.height = 512; const wg = wc.getContext('2d'); wg.fillStyle = '#000'; wg.fillRect(0, 0, 512, 512);
    const blob = (cvs, type, q) => new Promise((res) => cvs.toBlob(res, type, q));
    const [hBlob, wBlob, cBlob] = await Promise.all([blob(enc, 'image/png'), blob(wc, 'image/png'), blob(col, 'image/jpeg', 0.88)]);

    // ---- aeroportos dentro da região ----
    const toXZ = (la, lo2) => [(mx(lo2, Z) - cx) / k, (my(la, Z) - cy) / k];
    const hAt = (x, z) => { const i = clamp(Math.round((x + HALF) / CELL), 0, N - 1), j = clamp(Math.round((z + HALF) / CELL), 0, N - 1); return H[j * N + i]; };
    const airports = [];
    for (const a of list) {
      if (Math.abs(a.lat - lat0) > 0.2 || Math.abs(a.lon - lon0) > 0.2 / cos0) continue;
      const [x, z] = toXZ(a.lat, a.lon); if (Math.abs(x) > HALF - 600 || Math.abs(z) > HALF - 600 || a.len < 250) continue;
      const isC = a.code === code;   // dimensões da pista = as reais (OurAirports → ajustadas à pista do OSM por osmAlign); nada de tamanhos "padrão" por categoria
      airports.push({
        name: a.name, code: a.code, x: +x.toFixed(1), z: +z.toFixed(1), hdg: +a.hdg.toFixed(2), len: Math.round(a.len), wid: Math.round(a.wid), elev: +hAt(x, z).toFixed(1),
        main: isC, real: false, numA: a.numA, numB: a.numB, tw: 0, off: 0, apD: 0, apL: 0,   // taxiways/pátios: só os do OSM (DFS_OSM.attachAll); sem dados, nada é desenhado
      });
    }
    if (window.DFS_OSM && airports.length) {   // traçado real (OpenStreetMap): taxiways, pátios, prédios e vagas; sem dados, só a pista real é desenhada (nada é inventado)
      try { prog(0.98, 'Traçado real dos aeroportos…'); const dLa = HALF / 111320, dLo = dLa / cos0; await window.DFS_OSM.attachAll(airports, toXZ, { s: lat0 - dLa, w: lon0 - dLo, n: lat0 + dLa, e: lon0 + dLo }); if (typeof osmAlign === 'function') osmAlign(airports, hAt); } catch (e) { console.warn('[osm] sem traçado real nesta região:', e && e.message); }
    }
    if (!airports.length) airports.push({ name: 'Sem aeródromo', code: '----', x: HALF - 900, z: HALF - 900, hdg: 0, len: 2, wid: 2, elev: +hAt(HALF - 900, HALF - 900).toFixed(1), main: false, real: false, numA: '', numB: '', tw: 0, off: 0, apD: 0, apL: 0 });   // marcador técnico: o jogo exige ao menos 1 aeródromo; não é desenhado nem selecionável como aeroporto real
    const world = { world: WORLD, n: N, h0, h1, waterN: 512, sea: 0.0, airports, villages: [], lakes: [], rivers: [], origin: { lat: lat0, lon: lon0 } };
    prog(1, 'Região pronta');
    return { code, origin: { lat: lat0, lon: lon0 }, blobs: [new Blob([JSON.stringify(world)], { type: 'application/json' }), hBlob, wBlob, cBlob] };
  }

  // ---- projeção local <-> lat/lon (mesma afim Mercator z12 usada na montagem do mundo) ----
  const proj = (lat0, lon0) => {
    const k = kz(12, lat0), cx = mx(lon0, 12), cy = my(lat0, 12), T = 2 ** 12 * 256;
    return {
      xz: (la, lo) => [(mx(lo, 12) - cx) / k, (my(la, 12) - cy) / k],
      ll: (x, z) => { const px = cx + x * k, py = cy + z * k; return [Math.atan(Math.sinh(Math.PI * (1 - 2 * py / T))) * 180 / Math.PI, px / T * 360 - 180]; },
    };
  };
  const dist = (a, b, c, d) => Math.hypot((d - b) * 111320 * Math.cos((a + c) / 2 * Math.PI / 180), (c - a) * 111320);
  const brg = (a, b, c, d) => (Math.atan2((d - b) * Math.cos((a + c) / 2 * Math.PI / 180), c - a) * 180 / Math.PI + 360) % 360;
  function prefetch(lat0, lon0) {   // esquenta o cache do navegador com os tiles da próxima região
    const margin = HALF + 500, out = [];
    for (const [Z, fn, w] of [[12, DEM, margin], [13, SAT, HALF]]) {
      const k = kz(Z, lat0), cx = mx(lon0, Z), cy = my(lat0, Z), h = w * k;
      for (let ty = Math.floor((cy - h) / 256); ty <= Math.floor((cy + h) / 256); ty++) for (let tx = Math.floor((cx - h) / 256); tx <= Math.floor((cx + h) / 256); tx++) out.push(fn(Z, tx, ty));
    }
    let i = 0, done = 0; const total = out.length;
    return Promise.all(Array.from({ length: 6 }, async () => { while (i < out.length) { try { await (await fetch(out[i++])).arrayBuffer(); } catch (e) { /* segue */ } done++; } })).then(() => done === total);
  }
  let home = null, pre = null, hopping = false;
  async function homeOrigin() {   // centro do mundo original de Caruaru, a partir da posição do SNRU no mundo (x=-4125,z=-66)
    if (BR.origin) return BR.origin;
    if (home) return home;
    const s = (await loadAirports()).find((a) => a.code === 'SNRU'); if (!s) return null;
    return (home = { lat: s.lat - 66.2 / 111319.5, lon: s.lon + 4125.2 / (111319.5 * Math.cos(s.lat * Math.PI / 180)) });
  }
  const PL = (() => { try { return Object.assign({ orig: 'SNRU', dest: '', cruise: '', spd: 0, wps: [], leg: 0, rwO: '', rwD: '' }, JSON.parse(localStorage.getItem('dfs_plan'))); } catch (e) { return { orig: 'SNRU', dest: '', cruise: '', spd: 0, wps: [], leg: 0 }; } })();
  const save = () => { try { localStorage.setItem('dfs_plan', JSON.stringify(PL)); } catch (e) { /* sem armazenamento */ } };
  const route = () => [...PL.wps, PL.dest].filter(Boolean), destCode = () => route()[Math.min(PL.leg, route().length - 1)] || '';
  function destBox() { let d = document.getElementById('brDest'); if (!d) { d = document.createElement('div'); d.id = 'brDest'; d.style.cssText = 'position:fixed;top:10px;left:50%;transform:translateX(-50%);z-index:20;padding:6px 12px;border-radius:9px;background:rgba(10,20,30,.7);color:#fff;font:600 13px system-ui;pointer-events:none;display:none;letter-spacing:.3px'; document.body.appendChild(d); } return d; }
  async function tick() {
    const A = window.DFS_API, P = window.DFS_P; if (!A || !P || !A.playing || hopping) return;
    const o = await homeOrigin(); if (!o || !DB) return;
    const pr = proj(o.lat, o.lon), [la, lo] = pr.ll(P.pos.x, P.pos.z), dc = destCode(), dst = dc && DB.find((a) => a.code === dc), box = destBox();
    if (dst) {
      const d = dist(la, lo, dst.lat, dst.lon); if (d < 3000 && PL.leg < route().length - 1) { PL.leg++; save(); }
      const b = (brg(la, lo, dst.lat, dst.lon) + A.magvar + 360) % 360, gs = Math.hypot(P.vel.x, P.vel.z);
      box.style.display = 'block';
      box.textContent = `🎯 ${route().length > 1 ? PL.leg + 1 + '/' + route().length + ' ' : ''}${dst.code} · ${(d / 1000).toFixed(d < 10000 ? 1 : 0)} km · RUMO ${String(Math.round(b)).padStart(3, '0')}°` + (gs > 15 ? ` · ETE ${Math.round(d / gs / 60)} min` : '') + (route().length && PL.leg === route().length - 1 ? ` · ${rwyTxt(dst, PL.rwD)}` : '') + (d < 2500 ? ' · CHEGOU' : '');
      const pi = PL.leg > 0 ? byCode(route()[PL.leg - 1]) : byCode(PL.orig), [tx, tz] = pr.xz(dst.lat, dst.lon), [fx, fz] = pi ? pr.xz(pi.lat, pi.lon) : [P.pos.x, P.pos.z];
      const lastLeg = route().length > 0 && PL.leg === route().length - 1, cz = window.__brCalc && window.__brCalc();
      window.DFS_NAV = { name: dst.code, x: tx, z: tz, x0: fx, z0: fz, last: lastLeg, rwy: lastLeg ? rwyEnd(dst, PL.rwD).id : '', elev: dst.elev, cruise: cz ? Math.round(cz.alt) : 0 };   // rwy = cabeceira escolhida no plano (ou a de vento de proa); elev em m (OurAirports)   // lido pelo modo NAV/APP do piloto automático
    } else { box.style.display = 'none'; window.DFS_NAV = null; }
    if (P.onGround || P.crashed || A.appActive) return;   // aproximação automática em curso: o mundo não troca
    const r = Math.hypot(P.pos.x, P.pos.z); if (r < 12000) { pre = null; return; }
    if (!pre) {   // a partir de 12 km do centro, monta a próxima região em segundo plano, centrada à frente (rumo do destino ou do voo)
      let sx, sz;
      if (dst) { const [dx, dz] = pr.xz(dst.lat, dst.lon), vx = dx - P.pos.x, vz = dz - P.pos.z, dd = Math.hypot(vx, vz) || 1, sh = Math.min(12000, dd / 2); sx = vx / dd * sh; sz = vz / dd * sh; }
      else { const gs = Math.hypot(P.vel.x, P.vel.z) || 1; sx = P.vel.x / gs * 12000; sz = P.vel.z / gs * 12000; }
      const [nla, nlo] = pr.ll(P.pos.x + sx, P.pos.z + sz), mine = (pre = { c: [nla, nlo], reg: null });
      region({ lat: nla, lon: nlo }, () => {}).then((g) => { mine.reg = g; }).catch(() => { if (pre === mine) pre = null; });
      return;
    }
    if (pre.reg && r > 14500) {   // região pronta: troca o mundo sem sair do voo
      hopping = true; const reg = pre.reg, [ax, az] = proj(pre.c[0], pre.c[1]).xz(la, lo); pre = null;
      try { if (Math.hypot(ax, az) < 17000) await A.swapWorld(reg, ax, az); } catch (e) { console.warn('troca de região', e); }
      hopping = false;
    }
  }
  setInterval(() => { tick().catch(() => {}); }, 1000);
  setTimeout(() => { loadAirports().catch(() => {}); }, 4000);   // base pronta para o destino e para o salto de região

  // ---- plano de voo (tela no estilo EFB) + cartão BRASIL na seleção de aeroportos ----
  const NM = 1852, TILE = (z, x, y) => `https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Dark_Gray_Base/MapServer/tile/${z}/${y}/${x}`;
  const esc = (t) => String(t == null ? '' : t).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const byCode = (c) => DB && DB.find((a) => a.code === c);
  const magv = () => (window.DFS_API ? window.DFS_API.magvar : 22.4);
  function rwyEnds(a) { return [{ id: a.numA, h: a.hdg }, { id: a.numB, h: (a.hdg + 180) % 360 }]; }   // as duas cabeceiras da pista modelada (rumo verdadeiro)
  function rwyEnd(a, pref) {   // cabeceira em uso: a escolhida pelo piloto; senão, a de maior vento de proa segundo o vento do simulador
    const e = rwyEnds(a), w = window.DFS_API && window.DFS_API.wind, c = e.find((x) => x.id && x.id === pref); if (c) return c;
    if (!w) return e[0]; const hw = (x) => Math.cos((w.dir - x.h) * Math.PI / 180); return hw(e[0]) >= hw(e[1]) ? e[0] : e[1];
  }
  const rwyTxt = (a, pref) => { const r = rwyEnd(a, pref); return `RWY ${r.id} · ${String(Math.round((r.h + magv() + 360) % 360)).padStart(3, '0')}°`; };
  function ui() {
    const st = document.createElement('style');
    st.textContent = `.brcard{flex:none;width:clamp(150px,41vw,230px);text-align:left;color:#fff;font:inherit;cursor:pointer;border-radius:14px;border:1px dashed #3fa4ff;background:rgba(63,164,255,.14);padding:12px}
.brcard b{display:block;font-size:20px;letter-spacing:.06em;margin:4px 0}.brcard small{opacity:.8}
#fp{backdrop-filter:blur(8px);position:fixed;inset:max(6px,1vh) max(6px,1vw);z-index:200;display:none;flex-direction:column;background:rgba(14,20,36,.96);color:#e9f2ff;border:1px solid rgba(255,255,255,.12);border-radius:14px;font:clamp(11px,1.5vmin,13px) "Segoe UI",system-ui,sans-serif;overflow:hidden;max-height:calc(100dvh - 12px)}
#fp *{box-sizing:border-box}#fp header{display:flex;align-items:center;gap:8px;padding:8px 12px;border-bottom:1px solid rgba(255,255,255,.1);flex-wrap:wrap}#fp h1{font-size:clamp(14px,3vmin,22px);letter-spacing:.05em;margin:0;flex:1;min-width:110px;font-weight:600}
.fpt{background:rgba(255,255,255,.07);border-radius:9px;padding:4px 9px;min-width:64px}.fpt small{display:block;font-size:9px;letter-spacing:.12em;font-weight:700;color:#6fb4ff}.fpt b{font-size:clamp(12px,2.4vmin,17px);font-weight:600;white-space:nowrap}.fpt input{width:48px;background:none;border:0;color:#fff;font:600 clamp(12px,2.4vmin,17px) "Segoe UI",system-ui,sans-serif}
#fp .x{background:rgba(255,255,255,.07);border:0;color:#fff;width:34px;height:34px;border-radius:50%;font-size:16px;cursor:pointer;flex:none}
#fp .body{display:flex;flex:1;min-height:0}#fp .left{width:min(40%,340px);flex:none;overflow:auto;padding:10px;border-right:1px solid rgba(255,255,255,.1);display:flex;flex-direction:column;gap:8px}
#fp .right{flex:1;min-width:0;position:relative;min-height:0}#fpmap{width:100%;height:100%;display:block;touch-action:none;cursor:grab}
#fp label{font-size:9px;letter-spacing:.12em;font-weight:700;color:#6fb4ff;display:block;margin-bottom:2px}.fpin{width:100%;background:rgba(255,255,255,.07);border:1px solid rgba(255,255,255,.12);border-radius:8px;color:#fff;padding:7px;font:600 clamp(12px,2.4vmin,15px) "Segoe UI",system-ui,sans-serif;text-transform:uppercase}
.fprow{display:flex;gap:6px}.fprow>div{flex:1;min-width:0}#fpres{background:rgba(255,255,255,.07);border-radius:8px;max-height:140px;overflow:auto}#fpres button{display:block;width:100%;text-align:left;background:none;border:0;color:#fff;padding:7px 9px;cursor:pointer}#fpres button:hover{background:rgba(255,255,255,.14)}
.fpl .it{display:flex;align-items:center;gap:6px;padding:5px 2px;border-bottom:1px solid rgba(255,255,255,.08)}.fpl .it b{min-width:42px}.fpl .it span{flex:1;font-size:10px;color:#9fb0c8;min-width:0}.fpl .it i{font-style:normal;color:#ffcf4a;font-size:10px}.fpl .it button{background:none;border:0;color:#9fb0c8;cursor:pointer;font-size:14px}
.fpb{background:linear-gradient(135deg,#1f6bff,#3fa4ff);border:0;color:#fff;border-radius:8px;padding:9px;font:700 12px "Segoe UI",system-ui,sans-serif;letter-spacing:.05em;cursor:pointer}.fpb.g{background:rgba(255,255,255,.12)}#fpW{font-size:11px;color:#9fb0c8;line-height:1.4}#fpW .bad{color:#ff6b5e}
.fpz{position:absolute;left:8px;top:8px;display:flex;flex-direction:column;gap:6px}.fpz button{width:34px;height:34px;border-radius:50%;border:0;background:rgba(255,255,255,.07);color:#fff;font-size:16px;cursor:pointer}
#fpcard{position:absolute;left:8px;right:8px;bottom:8px;background:rgba(14,20,36,.95);border:1px solid rgba(255,255,255,.12);border-radius:10px;padding:8px 10px;display:none;gap:8px;align-items:center;flex-wrap:wrap}#fpcard .t{flex:1;min-width:140px}#fpcard .t b{font-size:clamp(14px,3vmin,18px)}#fpcard .t small{display:block;color:#9fb0c8}
#fpat{position:absolute;right:6px;bottom:2px;font-size:9px;color:#9fb0c8;pointer-events:none}
@media (max-width:700px){#fp .body{flex-direction:column}#fp .left{width:100%;max-height:46%;border-right:0;border-bottom:1px solid rgba(255,255,255,.1)}}
@media (max-height:520px){#fp header{padding:4px 8px}.fpt{padding:2px 7px}#fp .left{padding:6px;gap:5px;width:min(42%,300px)}#fp .x{width:28px;height:28px}}`;
    document.head.appendChild(st);
    const fp = document.createElement('div'); fp.id = 'fp';
    fp.innerHTML = `<header><h1>PLANO DE VOO</h1><div class="fpt"><small>DISTÂNCIA</small><b id="fpD">0 NM</b></div><div class="fpt"><small>VEL. IAS (KT)</small><input id="fpS" type="number" min="40" max="400"></div><div class="fpt"><small>TEMPO (ETE)</small><b id="fpE">--</b></div><div class="fpt"><small>COMBUSTÍVEL</small><b id="fpF2">--</b></div><div class="fpt"><small>TRANSPONDER</small><b id="fpX">1200</b> <button class="x" id="fpXr" style="width:22px;height:22px;font-size:11px">⟳</button></div><button class="x" id="fpC">✕</button></header>
<div class="body"><div class="left"><div class="fprow"><div><label>ORIGEM</label><input class="fpin" id="fpO" maxlength="4"></div><div><label>DESTINO</label><input class="fpin" id="fpT" maxlength="4" placeholder="ICAO"></div><div><label>CRUZEIRO (FT)</label><input class="fpin" id="fpA" type="number" step="500"><small id="fpAh" style="display:block;font-size:9px;line-height:1.25;margin-top:3px;cursor:pointer"></small></div></div><div class="fprow"><div><label>CABECEIRA ORIGEM</label><select class="fpin" id="fpRO"></select></div><div><label>CABECEIRA DESTINO</label><select class="fpin" id="fpRD"></select></div></div>
<div><label>ADICIONAR AEROPORTO À ROTA</label><input class="fpin" id="fpQ" placeholder="Buscar (ex.: SBRF, Recife, PE)" style="text-transform:none"><div id="fpres"></div></div><div class="fpl" id="fpL"></div>
<div id="fpW"></div><button class="fpb" id="fpOk">VOAR</button><button class="fpb g" id="fpLoc">AERÓDROMOS DO MUNDO ATUAL</button></div>
<div class="right"><canvas id="fpmap"></canvas><div class="fpz"><button id="fpP">+</button><button id="fpM">−</button><button id="fpF" title="Ver rota">◻</button></div><div id="fpat">© Esri · OpenStreetMap contributors</div><div id="fpcard"><div class="t"><b id="fcC"></b><small id="fcN"></small></div><button class="fpb g" id="fcO">ORIGEM</button><button class="fpb g" id="fcD">DESTINO</button><button class="fpb" id="fcA">ADICIONAR AO PLANO</button></div></div></div>`;
    document.body.appendChild(fp);
    const $q = (i) => fp.querySelector('#' + i), cv = $q('fpmap'), g = cv.getContext('2d'), imgs = new Map(), V = { lat: -12, lon: -50, z: 4 };
    let pick = null, drag = null;
    const pts = () => [PL.orig, ...PL.wps, PL.dest].filter(Boolean).map(byCode).filter(Boolean);
    const draw = () => {
      const w = (cv.width = cv.clientWidth), h = (cv.height = cv.clientHeight), z = V.z, cx = mx(V.lon, z), cy = my(V.lat, z);
      g.fillStyle = '#10151c'; g.fillRect(0, 0, w, h);
      for (let ty = Math.floor((cy - h / 2) / 256); ty <= Math.floor((cy + h / 2) / 256); ty++) for (let tx = Math.floor((cx - w / 2) / 256); tx <= Math.floor((cx + w / 2) / 256); tx++) {
        if (ty < 0 || ty >= 2 ** z) continue; const u = TILE(z, ((tx % 2 ** z) + 2 ** z) % 2 ** z, ty); let im = imgs.get(u);
        if (!im) { im = new Image(); im.onload = draw; im.src = u; imgs.set(u, im); }
        if (im.complete && im.naturalWidth) g.drawImage(im, tx * 256 - cx + w / 2, ty * 256 - cy + h / 2);
      }
      const P2 = (a) => [mx(a.lon, z) - cx + w / 2, my(a.lat, z) - cy + h / 2];
      if (DB) for (const a of DB) { if (z < 6 && !a.sched) continue; if (z < 8 && a.len < 1100 && !a.sched) continue; const [x, y] = P2(a); if (x < -9 || y < -9 || x > w + 9 || y > h + 9) continue; g.fillStyle = a.sched ? '#d7dee8' : '#6f7d90'; g.beginPath(); g.moveTo(x, y - 5); g.lineTo(x - 4, y + 3); g.lineTo(x + 4, y + 3); g.fill(); if (z >= 7 && (a.sched || z >= 9)) { g.font = '10px system-ui'; g.fillText(a.code, x + 6, y + 3); } }
      const r = pts(); if (r.length > 1) { g.strokeStyle = '#ffcf4a'; g.lineWidth = 3; g.beginPath(); r.forEach((a, i) => { const [x, y] = P2(a); i ? g.lineTo(x, y) : g.moveTo(x, y); }); g.stroke(); }
      for (const a of r) { const [x, y] = P2(a); g.fillStyle = '#ffcf4a'; g.beginPath(); g.arc(x, y, 6, 0, 7); g.fill(); g.fillStyle = '#e9f2ff'; g.font = '700 12px "Segoe UI",system-ui,sans-serif'; g.fillText(a.code, x + 9, y - 7); }
      if (pick) { const [x, y] = P2(pick); g.strokeStyle = '#3fa4ff'; g.lineWidth = 2; g.beginPath(); g.arc(x, y, 10, 0, 7); g.stroke(); }
    };
    const legs = () => { const r = pts(); return r.slice(1).map((a, i) => ({ d: dist(r[i].lat, r[i].lon, a.lat, a.lon) / NM, b: brg(r[i].lat, r[i].lon, a.lat, a.lon) })); };
    const CRZ = { c172: { ias: 100, roc: 650, vcl: 75, alt: 5500 }, pa46: { ias: 180, roc: 1200, vcl: 120, alt: 15500 } };   // valores de projeto do simulador (IAS de cruzeiro, razão e velocidade de subida)
    // Nível de cruzeiro automático: regra semicircular (rumo magnético da perna mais longa 000–179° → milhar ÍMPAR; 180–359° → PAR;
    // VFR soma 500 ft), limitado ao teto prático da aeronave, acima do terreno (+1500 ft) e compatível com a distância (subida + descida ≤ 55% da rota).
    const LEVELS = { c172: { max: 12000, ifr: false }, pa46: { max: 25000, ifr: true } };
    const autoLevel = (A, r, L, tot) => {
      if (!A || r.length < 2 || !L.length) return null;
      const lim = LEVELS[A.id] || LEVELS.c172, z = CRZ[A.id] || CRZ.c172; let k = 0; L.forEach((l, i) => { if (l.d > L[k].d) k = i; });
      const tm = Math.round((L[k].b + magv() + 360) % 360), odd = tm < 180, minAlt = Math.max(...r.map((a) => a.elev)) * 3.281 + 1500;
      const kc = z.vcl / (60 * z.roc), kd = 0.9 * (PL.spd || z.ias) * 1.1 / (60 * 500), want = Math.min(lim.max, 0.55 * tot / (kc + kd)), off = lim.ifr ? 0 : 500;
      let low = null, pick = null, top = null;
      for (let th = 1; th <= 60; th++) { if ((th % 2 === 1) !== odd) continue; const a = th * 1000 + off; if (a > lim.max) break; top = a; if (a < minAlt) continue; if (low === null) low = a; if (a <= want) pick = a; }
      return { alt: pick ?? low ?? top ?? z.alt, odd, tm, off, max: lim.max, rule: `${odd ? 'ÍMPAR' : 'PAR'}${lim.ifr ? '' : ' + 500'} · rumo mag. ${String(tm).padStart(3, '0')}°` };
    };
    const calc = () => {
      const r = pts(), A = window.DFS_API && window.DFS_API.acData(); if (r.length < 2 || !A) return null;
      const z = CRZ[A.id] || CRZ.c172, L = legs(), tot = L.reduce((q, l) => q + l.d, 0), au = autoLevel(A, r, L, tot), alt = +PL.cruise || (au && au.alt) || z.alt, ias = PL.spd || z.ias, tas = ias * (1 + 0.02 * alt / 1000);
      const ff = (pf) => (A.burn0 + A.burn1 * pf) * A.mf * 3600;   // kg/h, mesmo modelo de consumo do simulador
      let tc = Math.max(0, alt - r[0].elev * 3.281) / z.roc, td = Math.max(0, alt - r[r.length - 1].elev * 3.281) / 500;   // minutos
      let dc = z.vcl * tc / 60, dd = 0.9 * tas * td / 60; if (dc + dd > tot) { const k = tot / (dc + dd); tc *= k; td *= k; dc *= k; dd *= k; }
      const tcr = Math.max(0, tot - dc - dd) / tas * 60, ete = tc + tcr + td;
      const trip = 10 / 60 * ff(0.1) + tc / 60 * ff(1) + tcr / 60 * ff(0.6) + td / 60 * ff(0.2), res = 0.5 * ff(0.6);
      return { tot, ete, alt, tas, trip, res, total: trip + res, mf: A.mf, kgl: A.kgl, name: A.name, ias, au };
    };
    const fillRw = (id, a, pref) => { const el = $q(id); el.innerHTML = '<option value="">AUTO · ' + (a ? esc(rwyTxt(a)) : '--') + '</option>' + (a ? rwyEnds(a).map((x) => `<option value="${esc(x.id)}"${x.id === pref ? ' selected' : ''}>RWY ${esc(x.id)} · ${String(Math.round((x.h + magv() + 360) % 360)).padStart(3, '0')}°</option>`).join('') : ''); };
    window.__brCalc = () => calc();
    const hintA = (c) => {
      const h = $q('fpAh'), au = c && c.au; if (!h) return;
      if (!au) { h.textContent = ''; return; }
      const man = +PL.cruise, okParity = !man || (((man - au.off) % 1000 === 0) && (Math.floor((man - au.off) / 1000) % 2 === 1) === au.odd), okMax = !man || man <= au.max;
      h.style.color = okParity && okMax ? '#8fd18f' : '#ff8a80';
      h.textContent = !man ? `AUTO · ${au.alt} ft · ${au.rule}` : !okMax ? `Acima do teto da aeronave (${au.max} ft) · toque para AUTO ${au.alt}` : !okParity ? `Fora da regra semicircular (${au.rule}) · toque para AUTO ${au.alt}` : `Manual · toque para AUTO ${au.alt}`;
    };
    const list = () => {
      const r = pts(), L = legs(), c = calc(); hintA(c); fillRw('fpRO', byCode(PL.orig), PL.rwO); fillRw('fpRD', byCode(PL.dest), PL.rwD);
      $q('fpD').textContent = c ? `${Math.round(c.tot)} NM · ${Math.round(c.tot * 1.852)} km` : '0 NM'; $q('fpS').value = PL.spd || (c && c.ias) || ''; $q('fpS').placeholder = c ? c.ias : '';
      $q('fpE').textContent = c ? Math.floor(c.ete / 60) + 'h' + String(Math.round(c.ete % 60)).padStart(2, '0') : '--';
      $q('fpF2').textContent = c ? `${Math.ceil(c.total)} kg · ${Math.ceil(c.total / c.kgl)} L` : '--';
      $q('fpW').innerHTML = c ? `${esc(c.name)} · cruzeiro ${Math.round(c.alt)} ft · TAS ${Math.round(c.tas)} kt<br>Viagem ${Math.ceil(c.trip)} kg + reserva 30 min ${Math.ceil(c.res)} kg · tanque ${c.mf} kg` + (c.total > c.mf ? `<br><span class="bad">Excede o tanque em ${Math.ceil(c.total - c.mf)} kg: inclua um pouso intermediário para reabastecer.</span>` : '') + '<br>Sem vento; subida, descida e taxi estimados.' : 'Defina origem e destino para calcular distância, tempo e combustível da aeronave escolhida.';
      const rwOf = (a, i) => (i === 0 ? ` · ${rwyTxt(a, PL.rwO)}` : i === r.length - 1 && a.code === PL.dest ? ` · ${rwyTxt(a, PL.rwD)}` : '');
      $q('fpL').innerHTML = r.map((a, i) => `<div class="it"><b>${esc(a.code)}</b><span>${esc(a.name)}${rwOf(a, i)}${i ? ` · ${Math.round((L[i - 1].b + magv() + 360) % 360)}° / ${Math.round(L[i - 1].d)} NM` : ''}</span>${i === 0 ? '<i>ORIGEM</i>' : a.code === PL.dest && i === r.length - 1 ? '<i>DESTINO</i>' : `<button data-rm="${i - 1}">✕</button>`}</div>`).join('');
    };
    const sync = () => { $q('fpO').value = PL.orig; $q('fpT').value = PL.dest; $q('fpA').value = PL.cruise; { const c0 = calc(); $q('fpA').placeholder = c0 ? 'AUTO ' + Math.round(c0.alt) : 'AUTO'; } $q('fpS').value = PL.spd; list(); draw(); };
    const fit = () => { const r = pts(); if (!r.length) return; const la = r.map((a) => a.lat), lo = r.map((a) => a.lon); V.lat = (Math.min(...la) + Math.max(...la)) / 2; V.lon = (Math.min(...lo) + Math.max(...lo)) / 2; const span = Math.max(Math.max(...lo) - Math.min(...lo), (Math.max(...la) - Math.min(...la)) * 1.4, 0.05); V.z = clamp(Math.floor(Math.log2(Math.min(cv.clientWidth, cv.clientHeight) * 0.8 / 256 * 360 / span)), 3, 11); };
    const card = () => { $q('fpcard').style.display = pick ? 'flex' : 'none'; if (pick) { $q('fcC').textContent = pick.code; const l = pts().slice(-1)[0]; $q('fcN').textContent = `${pick.name} · ${pick.city || ''} ${pick.uf} · pista ${Math.round(pick.len)} m` + (l ? ` · ${Math.round(dist(l.lat, l.lon, pick.lat, pick.lon) / NM)} NM do último ponto` : ''); } };
    const addWp = (a) => { if (!a) return; PL.wps.push(a.code); PL.leg = 0; save(); fit(); sync(); };
    const open = async () => {
      fp.style.display = 'flex'; if (!DB) { try { await loadAirports(); } catch (e) { $q('fpL').textContent = 'Não foi possível baixar a base: ' + e.message; return; } }
      sync(); fit(); draw(); card();
    };
    document.addEventListener('click', (e) => { if (e.target.closest('#brOpen')) open(); });
    $q('fpC').onclick = () => { fp.style.display = 'none'; };
    addEventListener('keydown', (e) => { if (e.key === 'Escape' && fp.style.display === 'flex') fp.style.display = 'none'; });
    $q('fpXr').onclick = () => { $q('fpX').textContent = [0, 0, 0, 0].map(() => Math.floor(Math.random() * 8)).join(''); };
    $q('fpRO').onchange = (e) => { PL.rwO = e.target.value; save(); list(); }; $q('fpRD').onchange = (e) => { PL.rwD = e.target.value; save(); list(); };
    $q('fpS').onchange = (e) => { PL.spd = +e.target.value || 0; save(); list(); };
    $q('fpA').onchange = (e) => { PL.cruise = e.target.value; save(); list(); };
    $q('fpAh').onclick = () => { PL.cruise = ''; $q('fpA').value = ''; save(); sync(); };
    for (const [id, key] of [['fpO', 'orig'], ['fpT', 'dest']]) $q(id).onchange = (e) => { const c = e.target.value.trim().toUpperCase(); if (!c) { if (key === 'dest') { PL.dest = ''; PL.leg = 0; save(); sync(); } return; } if (byCode(c)) { PL[key] = c; PL[key === 'orig' ? 'rwO' : 'rwD'] = ''; PL.leg = 0; save(); fit(); sync(); draw(); } else { e.target.style.borderColor = '#d33'; setTimeout(() => { e.target.style.borderColor = ''; sync(); }, 900); } };
    $q('fpQ').oninput = (e) => { const q = e.target.value.trim().toLowerCase(), box = $q('fpres'); if (!q) { box.innerHTML = ''; return; } box.innerHTML = DB.filter((a) => (a.code + ' ' + a.name + ' ' + (a.city || '') + ' ' + a.uf).toLowerCase().includes(q)).slice(0, 8).map((a) => `<button data-c="${esc(a.code)}"><b>${esc(a.code)}</b> ${esc(a.name)} <small style="color:#8a97a8">${esc(a.city)} · ${esc(a.uf)}</small></button>`).join(''); };
    $q('fpres').onclick = (e) => { const b = e.target.closest('button[data-c]'); if (b) { pick = byCode(b.dataset.c); V.lat = pick.lat; V.lon = pick.lon; V.z = Math.max(V.z, 8); $q('fpQ').value = ''; $q('fpres').innerHTML = ''; card(); draw(); } };
    $q('fpL').onclick = (e) => { const b = e.target.closest('button[data-rm]'); if (b) { PL.wps.splice(+b.dataset.rm, 1); PL.leg = 0; save(); sync(); } };
    $q('fcA').onclick = () => { addWp(pick); };
    $q('fcO').onclick = () => { if (pick) { PL.orig = pick.code; PL.rwO = ''; save(); sync(); } };
    $q('fcD').onclick = () => { if (pick) { PL.dest = pick.code; PL.rwD = ''; PL.leg = 0; save(); sync(); } };
    $q('fpP').onclick = () => { V.z = Math.min(11, V.z + 1); draw(); }; $q('fpM').onclick = () => { V.z = Math.max(3, V.z - 1); draw(); }; $q('fpF').onclick = () => { fit(); draw(); };
    cv.onwheel = (e) => { e.preventDefault(); V.z = clamp(V.z + (e.deltaY < 0 ? 1 : -1), 3, 11); draw(); };
    cv.onpointerdown = (e) => { cv.setPointerCapture(e.pointerId); drag = { x: e.clientX, y: e.clientY, mv: 0 }; };
    cv.onpointermove = (e) => { if (!drag) return; const k = 256 * 2 ** V.z, dx = e.clientX - drag.x, dy = e.clientY - drag.y; drag.mv += Math.abs(dx) + Math.abs(dy); drag.x = e.clientX; drag.y = e.clientY; const cx = mx(V.lon, V.z) - dx, cy = my(V.lat, V.z) - dy; V.lon = cx / k * 360 - 180; V.lat = Math.atan(Math.sinh(Math.PI * (1 - 2 * cy / k))) * 180 / Math.PI; draw(); };
    cv.onpointerup = (e) => {
      const d = drag; drag = null; if (!d || d.mv > 6 || !DB) return;
      const r = cv.getBoundingClientRect(), z = V.z, px = e.clientX - r.left - r.width / 2 + mx(V.lon, z), py = e.clientY - r.top - r.height / 2 + my(V.lat, z); let best = null, bd = 18;
      for (const a of DB) { if (z < 6 && !a.sched) continue; const q = Math.hypot(mx(a.lon, z) - px, my(a.lat, z) - py); if (q < bd) { bd = q; best = a; } }
      pick = best; card(); draw();
    };
    addEventListener('resize', () => { if (fp.style.display === 'flex') draw(); });
    $q('fpOk').onclick = async () => {
      const A = window.DFS_API, c = calc(); if (!A || !PL.orig || !byCode(PL.orig)) return;
      PL.leg = 0; save(); fp.style.display = 'none'; const fuel = c ? Math.min(c.total, c.mf) : 0;
      if (A.hasAirport(PL.orig)) { A.startFlight(PL.orig, fuel); return; }
      const btn = $q('fpOk'); fp.style.display = 'flex'; btn.disabled = true;   // carrega o terreno da origem aqui mesmo, sem recarregar a página
      try {
        const reg = PL.orig === 'SNRU' ? await A.homeRegion() : await region(PL.orig, (f, t) => { btn.textContent = `${t || 'CARREGANDO'} ${Math.round(f * 100)}%`; });
        await A.swapWorld(reg); fp.style.display = 'none'; A.startFlight(PL.orig, fuel);
      } catch (e) { console.error(e); btn.textContent = 'ERRO: ' + e.message; await new Promise((r) => setTimeout(r, 2500)); }
      btn.disabled = false; btn.textContent = 'VOAR';
    };
    $q('fpLoc').onclick = () => { fp.style.display = 'none'; if (window.DFS_API) window.DFS_API.showAirportStep(); };
  }
  const go = (c) => { location.search = c === 'SNRU' ? '' : '?ap=' + c; };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', ui); else ui();

  const BR = (window.BR = { loadAirports, region, origin: null, openPlan: () => { const b = document.getElementById('brOpen') || document.createElement('button'); b.id = 'brOpen'; if (!b.isConnected) document.body.appendChild(b); b.style.display = 'none'; b.click(); } });
})();
