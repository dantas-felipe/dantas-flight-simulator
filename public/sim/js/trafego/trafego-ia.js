'use strict';
/* =========================================================================
   TRÁFEGO IA — aviões reais (ADS-B ao vivo) + rotas reais simuladas
   -------------------------------------------------------------------------
   • Ao vivo: airplanes.live / adsb.lol (mesmo formato JSON) em volta do jogador.
   • Simulado: voos comerciais plausíveis entre aeroportos brasileiros, só
     para preencher o céu quando não há tráfego real por perto (ou offline).
   • Tudo é guardado em lat/lon e convertido para o mundo a cada quadro com a
     origem ATUAL (BR.origin), então a troca de região (swapWorld) não afeta.
   Depende de: THREE, scene, heightAt, DFS_P, DFS_API, BR (todos já existem).
   Configuração opcional: window.DFS_TRAFFIC_CONFIG = { ... } ANTES de carregar.
   ========================================================================= */
(() => {
  const CFG = Object.assign({
    live: true,            // tráfego real ao vivo
    sim: true,             // rotas simuladas para completar
    radiusNm: 30,          // raio da consulta (milhas náuticas)
    pollMs: 5000,          // intervalo entre consultas (a API pede ≥ 1 s)
    maxLive: 40,           // máx. de aviões reais acompanhados
    maxRender: 45,         // máx. de aviões desenhados
    drawKm: 38,            // distância máxima para desenhar
    labelKm: 14,           // distância máxima para mostrar o indicativo
    labels: true,
    showGround: false,     // aviões no solo (pátios não batem com o jogo)
    simTarget: 5,          // quantos aviões (reais + simulados) manter à vista
    endpoints: ['https://api.airplanes.live/v2/point', 'https://api.adsb.lol/v2/point'],
  }, window.DFS_TRAFFIC_CONFIG || {});

  const D2R = Math.PI / 180, R2D = 180 / Math.PI, FT = 0.3048, KT = 0.514444, CIRC = 40075016.686;
  const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
  const lerp = (a, b, t) => a + (b - a) * t;
  const n180 = (d) => ((d % 360) + 540) % 360 - 180;
  const now = () => performance.now() / 1000;

  let enabled = true;
  try { enabled = localStorage.getItem('dfs_traffic') !== '0'; } catch (e) { /* sem storage */ }

  /* ---------- projeção (idêntica à de brasil.js: Mercator z12, x=leste, z=sul) ---------- */
  const mx = (lon, z) => (lon + 180) / 360 * 2 ** z * 256;
  const my = (lat, z) => { const s = Math.sin(lat * D2R); return (0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * 2 ** z * 256; };
  const kz = (z, lat) => 2 ** z * 256 / (CIRC * Math.cos(lat * D2R));
  function makeProj(lat0, lon0) {
    const k = kz(12, lat0), cx = mx(lon0, 12), cy = my(lat0, 12), T = 2 ** 12 * 256;
    return {
      key: lat0 + ',' + lon0,
      xz: (la, lo) => [(mx(lo, 12) - cx) / k, (my(la, 12) - cy) / k],
      ll: (x, z) => { const px = cx + x * k, py = cy + z * k; return [Math.atan(Math.sinh(Math.PI * (1 - 2 * py / T))) * R2D, px / T * 360 - 180]; },
    };
  }
  let home = null, homeBusy = false, proj = null;
  async function resolveHome() {   // mesmo cálculo de homeOrigin() em brasil.js (mundo original de Caruaru)
    if (home || homeBusy || !window.BR) return;
    homeBusy = true;
    try {
      const s = (await window.BR.loadAirports()).find((a) => a.code === 'SNRU');
      if (s) home = { lat: s.lat - 66.2 / 111319.5, lon: s.lon + 4125.2 / (111319.5 * Math.cos(s.lat * D2R)) };
    } catch (e) { /* tenta de novo depois */ }
    homeBusy = false;
  }
  function updateProj() {
    const o = (window.BR && window.BR.origin) || home;
    if (!o) { resolveHome(); return null; }
    if (!proj || proj.key !== o.lat + ',' + o.lon) proj = makeProj(o.lat, o.lon);
    return proj;
  }

  /* ---------- geodésia ---------- */
  function distM(la1, lo1, la2, lo2) {
    const p1 = la1 * D2R, p2 = la2 * D2R, a = Math.sin((p2 - p1) / 2) ** 2 + Math.cos(p1) * Math.cos(p2) * Math.sin((lo2 - lo1) * D2R / 2) ** 2;
    return 2 * 6371008.8 * Math.asin(Math.min(1, Math.sqrt(a)));
  }
  function bearing(la1, lo1, la2, lo2) {
    const p1 = la1 * D2R, p2 = la2 * D2R, d = (lo2 - lo1) * D2R;
    return (Math.atan2(Math.sin(d) * Math.cos(p2), Math.cos(p1) * Math.sin(p2) - Math.sin(p1) * Math.cos(p2) * Math.cos(d)) * R2D + 360) % 360;
  }
  function gc(a, b, f) {   // ponto a fração f do grande círculo a→b
    const p1 = a.lat * D2R, l1 = a.lon * D2R, p2 = b.lat * D2R, l2 = b.lon * D2R;
    const d = 2 * Math.asin(Math.sqrt(Math.sin((p2 - p1) / 2) ** 2 + Math.cos(p1) * Math.cos(p2) * Math.sin((l2 - l1) / 2) ** 2));
    if (d < 1e-9) return [a.lat, a.lon];
    const A = Math.sin((1 - f) * d) / Math.sin(d), B = Math.sin(f * d) / Math.sin(d);
    const x = A * Math.cos(p1) * Math.cos(l1) + B * Math.cos(p2) * Math.cos(l2), y = A * Math.cos(p1) * Math.sin(l1) + B * Math.cos(p2) * Math.sin(l2), z = A * Math.sin(p1) + B * Math.sin(p2);
    return [Math.atan2(z, Math.hypot(x, y)) * R2D, Math.atan2(y, x) * R2D];
  }

  /* ---------- tipos de aeronave: [comprimento m, 0 jato | 1 turboélice bimotor | 2 hélice leve] ---------- */
  const TYPES = {
    A318: [31.4, 0], A319: [33.8, 0], A320: [37.6, 0], A20N: [37.6, 0], A321: [44.5, 0], A21N: [44.5, 0], A332: [58.8, 0], A333: [63.7, 0], A339: [63.7, 0], A359: [66.8, 0], A35K: [73.8, 0],
    B731: [28.6, 0], B733: [33.4, 0], B734: [36.4, 0], B735: [31.0, 0], B737: [33.6, 0], B738: [39.5, 0], B739: [42.1, 0], B38M: [39.5, 0], B39M: [42.2, 0], B744: [70.7, 0], B748: [76.3, 0], B752: [47.3, 0], B753: [54.4, 0], B762: [48.5, 0], B763: [54.9, 0], B772: [63.7, 0], B77L: [63.7, 0], B77W: [73.9, 0], B788: [56.7, 0], B789: [62.8, 0], B78X: [68.3, 0],
    E170: [29.9, 0], E75L: [31.7, 0], E75S: [31.7, 0], E190: [36.2, 0], E195: [38.7, 0], E290: [36.2, 0], E295: [41.5, 0], CRJ2: [26.8, 0], CRJ7: [32.5, 0], CRJ9: [36.4, 0], MD11: [61.6, 0], MD82: [45.1, 0], F100: [35.5, 0],
    C25A: [13.0, 0], C25B: [14.4, 0], C56X: [19.4, 0], E55P: [16.8, 0], E50P: [12.8, 0], GLF4: [26.9, 0], GLF5: [29.4, 0], GLEX: [30.3, 0], LJ45: [17.7, 0], FA7X: [26.2, 0],
    AT72: [27.2, 1], AT76: [27.2, 1], AT75: [27.2, 1], AT45: [22.7, 1], DH8A: [22.3, 1], DH8B: [22.3, 1], DH8C: [25.7, 1], DH8D: [32.8, 1], B190: [17.6, 1], BE20: [13.3, 1], B350: [14.2, 1], BE9L: [10.8, 1], SW4: [18.1, 1], E120: [20.0, 1], PC12: [14.4, 1], C208: [11.5, 2],
    C172: [8.3, 2], C182: [8.8, 2], C152: [7.3, 2], C150: [7.3, 2], P28A: [7.3, 2], PA28: [7.3, 2], SR22: [7.9, 2], SR20: [7.9, 2], BE35: [8.0, 2], BE36: [8.4, 2], PA34: [8.7, 2], AA5: [6.7, 2],
  };
  const LIVERY = {   // prefixo do indicativo → cor de acento (empenagem e motores)
    AZU: 0x0a3a9a, GLO: 0xf26b0f, TAM: 0xc8102e, LAN: 0x1b2a6b, LPE: 0x1b2a6b, ARG: 0x3a8fd8, AVA: 0xd62d20, ONE: 0xb81f2d, PTB: 0xf2b400,
    UAL: 0x1a3e7e, AAL: 0xb5b9c0, DAL: 0x0b2d5c, DLH: 0x0c2340, AFR: 0x1c3f94, KLM: 0x00a1de, TAP: 0x0b8a43, UAE: 0xb3141c, QTR: 0x5c0632, IBE: 0xd7141a, ACA: 0xd2232a, CMP: 0x0a4a9c,
  };
  const ACC_DEFAULT = 0x8a99a8;

  /* ---------- aeroportos e rotas (referência aproximada; suficiente para voar no grande círculo) ---------- */
  const AP = {
    SBRF: [-8.126, -34.923, 10], SBGR: [-23.435, -46.473, 750], SBSP: [-23.626, -46.656, 803], SBKP: [-23.007, -47.134, 661], SBGL: [-22.809, -43.250, 9], SBRJ: [-22.910, -43.163, 3],
    SBBR: [-15.871, -47.918, 1066], SBCF: [-19.624, -43.972, 827], SBSV: [-12.911, -38.331, 20], SBFZ: [-3.776, -38.533, 26], SBSG: [-5.911, -35.248, 85], SBJP: [-7.146, -34.949, 65],
    SBMO: [-9.511, -35.792, 118], SBAR: [-10.984, -37.070, 7], SBPL: [-9.362, -40.569, 375], SBKG: [-7.270, -35.896, 500], SBPA: [-29.994, -51.171, 3], SBCT: [-25.533, -49.176, 911],
    SBEG: [-3.039, -60.050, 84], SBBE: [-1.379, -48.476, 16], SBSL: [-2.585, -44.234, 54], SBTE: [-5.060, -42.824, 74], SBCY: [-15.653, -56.117, 190], SBGO: [-16.632, -49.220, 749],
    SBFL: [-27.670, -48.547, 5], SBVT: [-20.258, -40.286, 3], SBPS: [-16.438, -39.081, 50], SBIL: [-14.816, -39.033, 5],
  };
  // [origem, destino, operador, tipos possíveis, prefixo do voo]. Voos plausíveis, não a grade horária real.
  const J_TAM = ['A320', 'A20N', 'A321'], J_GLO = ['B738', 'B38M'], J_AZU = ['E195', 'A20N', 'A320', 'E190'], TP = ['AT72'];
  const ROUTES = [
    ['SBRF', 'SBGR', 'TAM', J_TAM], ['SBRF', 'SBGR', 'GLO', J_GLO], ['SBRF', 'SBKP', 'AZU', J_AZU], ['SBRF', 'SBBR', 'TAM', J_TAM], ['SBRF', 'SBBR', 'GLO', J_GLO], ['SBRF', 'SBGL', 'GLO', J_GLO],
    ['SBRF', 'SBCF', 'AZU', J_AZU], ['SBRF', 'SBSV', 'AZU', J_AZU], ['SBRF', 'SBFZ', 'AZU', J_AZU], ['SBRF', 'SBPL', 'AZU', TP], ['SBRF', 'SBSG', 'AZU', TP], ['SBRF', 'SBVT', 'GLO', J_GLO],
    ['SBSV', 'SBGR', 'TAM', J_TAM], ['SBSV', 'SBBR', 'GLO', J_GLO], ['SBSV', 'SBKP', 'AZU', J_AZU], ['SBSV', 'SBGL', 'GLO', J_GLO], ['SBSV', 'SBFZ', 'AZU', J_AZU],
    ['SBFZ', 'SBGR', 'TAM', J_TAM], ['SBFZ', 'SBBR', 'GLO', J_GLO], ['SBFZ', 'SBKP', 'AZU', J_AZU], ['SBFZ', 'SBSG', 'AZU', TP], ['SBFZ', 'SBSL', 'AZU', TP],
    ['SBMO', 'SBGR', 'GLO', J_GLO], ['SBMO', 'SBKP', 'AZU', J_AZU], ['SBAR', 'SBGR', 'GLO', J_GLO], ['SBJP', 'SBKP', 'AZU', J_AZU], ['SBJP', 'SBGR', 'TAM', J_TAM], ['SBSG', 'SBGR', 'TAM', J_TAM],
    ['SBBR', 'SBGR', 'TAM', J_TAM], ['SBBR', 'SBGL', 'GLO', J_GLO], ['SBBR', 'SBEG', 'GLO', J_GLO], ['SBBR', 'SBBE', 'TAM', J_TAM], ['SBBR', 'SBCF', 'AZU', J_AZU], ['SBBR', 'SBPA', 'GLO', J_GLO],
    ['SBGR', 'SBGL', 'TAM', J_TAM], ['SBSP', 'SBRJ', 'GLO', J_GLO], ['SBGR', 'SBPA', 'TAM', J_TAM], ['SBGR', 'SBCT', 'TAM', J_TAM], ['SBKP', 'SBCF', 'AZU', J_AZU], ['SBGR', 'SBFL', 'GLO', J_GLO],
    ['SBGR', 'SBCY', 'AZU', J_AZU], ['SBGR', 'SBGO', 'TAM', J_TAM], ['SBBE', 'SBFZ', 'AZU', J_AZU], ['SBSL', 'SBBR', 'GLO', J_GLO], ['SBTE', 'SBBR', 'AZU', J_AZU],
    ['SBVT', 'SBGR', 'GLO', J_GLO], ['SBPS', 'SBGR', 'TAM', J_TAM], ['SBIL', 'SBSV', 'AZU', TP],
  ].map(([o, d, al, types]) => {
    const a = { code: o, lat: AP[o][0], lon: AP[o][1], elev: AP[o][2] }, b = { code: d, lat: AP[d][0], lon: AP[d][1], elev: AP[d][2] };
    return { a, b, al, types, L: distM(a.lat, a.lon, b.lat, b.lon) };
  });
  const TMA = 20000;   // o voo simulado "nasce/some" a 20 km do aeroporto (não pousa nem decola nas pistas do jogo)

  /* ---------- modelos ---------- */
  const T3 = () => (typeof THREE !== 'undefined' ? THREE : window.THREE);
  const templ = new Map(), mats = {};
  let glow = null, strobeMat = null, group = null, last = 0, hooked = false;
  function M(c, o) { const T = T3(); return new T.MeshStandardMaterial(Object.assign({ color: c, roughness: 0.55, metalness: 0.1 }, o || {})); }
  function buildModel(accent, kind) {
    const T = T3(), g = new T.Group(), white = (mats.white = mats.white || M(0xeef1f4)), dark = (mats.dark = mats.dark || M(0x2a2e34)), acc = M(accent);
    const add = (geo, mat, x, y, z, rx, ry, rz) => { const m = new T.Mesh(geo, mat); m.position.set(x, y, z); m.rotation.set(rx || 0, ry || 0, rz || 0); g.add(m); return m; };
    // fuselagem (nariz em -Z): cilindro 24 m + nariz elipsoidal + cone de cauda; ~37,7 m no total
    add(new T.CylinderGeometry(1.95, 1.95, 24, 12), white, 0, 0, 0, Math.PI / 2);
    const nose = add(new T.SphereGeometry(1.95, 12, 8), white, 0, 0, -12); nose.scale.set(1, 1, 2.4);
    add(new T.ConeGeometry(1.95, 9, 12), white, 0, 0.35, 16.5, Math.PI / 2 - 0.08);
    const high = kind !== 0, sweep = kind === 0 ? 0.5 : 0.05, span = kind === 2 ? 14 : 17;
    for (const s of [-1, 1]) {
      add(new T.BoxGeometry(span, 0.35, kind === 0 ? 5 : 4.2), white, s * (1.5 + span / 2 * Math.cos(sweep)), high ? 1.0 : -0.9, -1 + span / 2 * Math.sin(sweep), 0, -s * sweep, s * 0.04);
      add(new T.BoxGeometry(6, 0.2, 2.6), white, s * 3.3, 0.7, 18.3, 0, -s * 0.45);
    }
    add(new T.BoxGeometry(0.3, 5.5, 4), acc, 0, 4.1, 17.2, 0.45);
    if (kind === 0) for (const s of [-1, 1]) add(new T.CylinderGeometry(0.95, 0.85, 4, 12), acc, s * 5.4, -1.7, 0.5, Math.PI / 2);
    else {
      const eng = kind === 1 ? [-5.5, 5.5] : [0];
      for (const x of eng) {
        const y = kind === 1 ? 0.8 : 0, z = kind === 1 ? -3 : -15;
        if (kind === 1) add(new T.BoxGeometry(1.1, 1.1, 4.2), acc, x, y, z + 1.2);
        mats.prop = mats.prop || new T.MeshBasicMaterial({ color: 0x20242a, transparent: true, opacity: 0.28, side: T.DoubleSide, depthWrite: false });
        add(new T.CircleGeometry(kind === 1 ? 2.1 : 1.7, 16), mats.prop, x, y, z - 1.0);
      }
    }
    // luzes de navegação e strobo
    mats.red = mats.red || new T.MeshBasicMaterial({ color: 0xff2020 }); mats.green = mats.green || new T.MeshBasicMaterial({ color: 0x20ff40 });
    strobeMat = strobeMat || new T.MeshBasicMaterial({ color: 0xffffff });
    const tipX = 1.5 + span * Math.cos(sweep) + 0.2, tipZ = -1 + span * Math.sin(sweep);
    add(new T.SphereGeometry(0.35, 6, 4), mats.red, -tipX, high ? 1.0 : -0.9, tipZ);
    add(new T.SphereGeometry(0.35, 6, 4), mats.green, tipX, high ? 1.0 : -0.9, tipZ);
    add(new T.SphereGeometry(0.4, 6, 4), strobeMat, 0, 7.2, 19);
    add(new T.SphereGeometry(0.4, 6, 4), strobeMat, 0, -1.95, 2);
    g.scale.setScalar(1);
    return g;
  }
  function getModel(accent, kind) {
    const k = accent + '|' + kind;
    if (!templ.has(k)) templ.set(k, buildModel(accent, kind));
    return templ.get(k).clone();
  }
  function glowTex() {
    if (glow) return glow;
    const T = T3(), cv = document.createElement('canvas'); cv.width = cv.height = 64; const g = cv.getContext('2d');
    const gr = g.createRadialGradient(32, 32, 0, 32, 32, 32); gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.25, 'rgba(255,255,255,0.55)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = gr; g.fillRect(0, 0, 64, 64); glow = new T.CanvasTexture(cv); return glow;
  }
  function makeLabel(text) {
    const T = T3(), cv = document.createElement('canvas'); cv.width = 256; cv.height = 64; const g = cv.getContext('2d');
    g.fillStyle = 'rgba(8,16,28,0.65)'; g.fillRect(0, 0, 256, 64); g.fillStyle = '#9fffb0'; g.font = '700 30px system-ui, Arial, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(text, 128, 33);
    const tex = new T.CanvasTexture(cv), sp = new T.Sprite(new T.SpriteMaterial({ map: tex, transparent: true, depthWrite: false, sizeAttenuation: false, fog: false }));
    sp.scale.set(0.17, 0.0425, 1); sp.renderOrder = 10; return sp;
  }

  /* ---------- aeronaves ---------- */
  const planes = new Map();   // id → plane (ao vivo e simuladas)
  let liveOk = false, liveCount = 0, polling = false, pollT = 0, backoff = 0, epI = 0, simT = 0, simSeq = 0;

  function makePlane(id, kind, cs, type, gsKt, altM) {
    let t = TYPES[type];
    if (!t) t = gsKt > 150 || altM > 5000 ? [35, 0] : [10, 2];
    const accent = LIVERY[(cs || '').slice(0, 3)] || ACC_DEFAULT, T = T3();
    const root = new T.Object3D(), model = getModel(accent, t[1]); model.scale.setScalar(t[0] / 37.7); root.add(model);
    const beacon = new T.Sprite(new T.SpriteMaterial({ map: glowTex(), color: 0xffffff, transparent: true, depthWrite: false, depthTest: true, blending: T.AdditiveBlending, sizeAttenuation: false, fog: false }));
    beacon.scale.set(0.012, 0.012, 1); root.add(beacon);
    group.add(root);
    return { id, kind, cs: cs || id, type: type || '', len: t[0], root, model, beacon, label: null,
      lat: 0, lon: 0, alt: 0, trk: 0, gs: 0, vs: 0, om: 0, t0: 0, tSeen: 0, ground: false,
      ox: 0, oy: 0, oz: 0, wx: NaN, wy: 0, wz: 0, hdg: 0, pit: 0, rol: 0, dist: 1e9, init: false };
  }
  function removePlane(p) { group.remove(p.root); if (p.label) { p.label.material.map.dispose(); p.label.material.dispose(); } p.beacon.material.dispose(); planes.delete(p.id); }

  // posição/atitude "agora" a partir da última amostra (ao vivo) ou direto (simulado)
  function current(p, tn) {
    if (p.kind === 'sim') return [p.lat, p.lon, p.alt, p.trk];
    const dt = clamp(tn - p.t0, 0, 25), trkMid = (p.trk + p.om * R2D * dt / 2) * D2R, d = p.gs * dt;
    const lat = p.lat + d * Math.cos(trkMid) / 111320, lon = p.lon + d * Math.sin(trkMid) / (111320 * Math.cos(lat * D2R));
    return [lat, lon, p.alt + p.vs * dt, p.trk + p.om * R2D * dt];
  }

  function ingest(json, tn) {
    const list = (json && (json.ac || json.aircraft)) || [], P = window.DFS_P, pr = proj;
    if (!P || !pr) return;
    const cand = [];
    for (const a of list) {
      if (a.lat == null || a.lon == null || !a.hex) continue;
      const ground = a.alt_baro === 'ground';
      if (ground && !CFG.showGround) continue;
      if ((a.seen_pos || 0) > 20) continue;
      const [x, z] = pr.xz(a.lat, a.lon);
      cand.push([Math.hypot(x - P.pos.x, z - P.pos.z), a, ground]);
    }
    cand.sort((u, v) => u[0] - v[0]);
    const seen = new Set();
    for (const [, a, ground] of cand.slice(0, CFG.maxLive)) {
      const id = 'L' + a.hex, altFt = a.alt_geom != null ? a.alt_geom : (typeof a.alt_baro === 'number' ? a.alt_baro : 0);
      const gs = (a.gs || 0) * KT, trk = a.track != null ? a.track : (a.true_heading != null ? a.true_heading : null);
      const vs = (a.geom_rate != null ? a.geom_rate : a.baro_rate || 0) * FT / 60, t0 = tn - (a.seen_pos || 0), cs = (a.flight || '').trim() || a.r || a.hex.toUpperCase();
      let p = planes.get(id);
      if (!p) { p = makePlane(id, 'live', cs, a.t, a.gs || 0, altFt * FT); planes.set(id, p); p.trk = trk != null ? trk : 0; p.t0 = t0; }
      // continuidade: o desvio entre o que está na tela e a nova extrapolação decai suavemente em update()
      const old = { t0: p.t0, trk: p.trk };
      p.lat = a.lat; p.lon = a.lon; p.alt = altFt * FT; p.gs = gs; p.vs = vs; p.ground = ground; p.tSeen = tn;
      if (trk != null) {
        p.trk = trk; const ds = t0 - old.t0;
        if (p.init && ds > 0.5) p.om = clamp(0.5 * p.om + 0.5 * (n180(trk - old.trk) * D2R / ds), -0.05, 0.05);
      }
      p.t0 = t0; p.init = true; p.fresh = true; seen.add(id);
    }
    for (const p of [...planes.values()]) if (p.kind === 'live' && !seen.has(p.id) && tn - p.tSeen > 12) removePlane(p);
  }

  async function poll() {
    if (polling || !CFG.live || !enabled) return;
    const P = window.DFS_P, pr = proj; if (!P || !pr) return;
    polling = true;
    const [la, lo] = pr.ll(P.pos.x, P.pos.z), ctl = new AbortController(), to = setTimeout(() => ctl.abort(), 8000);
    try {
      const url = `${CFG.endpoints[epI % CFG.endpoints.length]}/${la.toFixed(3)}/${lo.toFixed(3)}/${CFG.radiusNm}`;
      const r = await fetch(url, { signal: ctl.signal });
      if (r.status === 429) { backoff = 30; throw new Error('429'); }
      if (!r.ok) throw new Error('HTTP ' + r.status);
      ingest(await r.json(), now()); liveOk = true; backoff = 0;
    } catch (e) { liveOk = false; epI++; backoff = Math.max(backoff, 10); }   // tenta o próximo endpoint
    clearTimeout(to); polling = false;
  }

  /* ---------- tráfego simulado em rotas reais ---------- */
  function simAlt(rt, s, cruise) {
    return Math.min(cruise, rt.a.elev + 900 + s * 0.065, rt.b.elev + 700 + (rt.L - s) * 0.055);
  }
  function spawnSim(P, pr) {
    const [pla, plo] = pr.ll(P.pos.x, P.pos.z), opts = [];
    for (const rt of ROUTES) {
      let best = 1e9, bs = 0;
      for (let i = 0; i <= 60; i++) {
        const s = TMA + (rt.L - 2 * TMA) * i / 60, f = s / rt.L, [la, lo] = gc(rt.a, rt.b, f), d = distM(pla, plo, la, lo);
        if (d < best) { best = d; bs = s; }
      }
      if (best < 30000) opts.push([rt, bs]);
    }
    if (!opts.length) return;
    const [rt, sc] = opts[Math.floor(Math.random() * opts.length)], s0 = Math.max(TMA, sc - (20000 + Math.random() * 25000));
    const [la0, lo0] = gc(rt.a, rt.b, s0 / rt.L); if (distM(pla, plo, la0, lo0) < 8000) return;
    const tp = rt.types[Math.floor(Math.random() * rt.types.length)], isTP = (TYPES[tp] || [0, 0])[1] > 0, num = (rt.al === 'AZU' ? 4000 : rt.al === 'GLO' ? 1000 : 3000) + Math.floor(Math.random() * 999);
    const id = 'S' + (++simSeq), p = makePlane(id, 'sim', rt.al + num, tp, 0, 5000);
    const cruise = isTP ? (rt.L > 500000 ? 6700 : 4500) : (rt.L > 1500000 ? 11300 : rt.L > 700000 ? 10700 : rt.L > 350000 ? 9100 : 6700);
    p.rt = rt; p.s = s0; p.cruise = cruise + Math.floor(Math.random() * 3) * 300; p.vc = isTP ? 135 : 225; p.vl = isTP ? 95 : 120; p.init = true;
    planes.set(id, p); stepSim(p, 0);
  }
  function stepSim(p, dt) {
    const rt = p.rt, alt = simAlt(rt, p.s, p.cruise);
    p.gs = lerp(p.vl, p.vc, clamp((alt - 1200) / 7000, 0, 1)); p.s += p.gs * dt;
    const f = p.s / rt.L, [la, lo] = gc(rt.a, rt.b, f), [la2, lo2] = gc(rt.a, rt.b, Math.min(1, f + 2000 / rt.L));
    p.lat = la; p.lon = lo; p.trk = bearing(la, lo, la2, lo2); p.alt = simAlt(rt, p.s, p.cruise);
    p.vs = (simAlt(rt, p.s + p.gs * 2, p.cruise) - p.alt) / 2; p.om = 0;
  }

  /* ---------- quadro ---------- */
  function frame() {
    const tn = now(), dt = clamp(tn - last, 0, 0.1); if (dt <= 0 && last) return; last = tn;
    const A = window.DFS_API, P = window.DFS_P, sc = typeof scene !== 'undefined' ? scene : null;
    if (!sc || !P || !A) return;
    if (!group) { group = new (T3().Group)(); group.name = 'trafego-ia'; }
    if (group.parent !== sc) sc.add(group);
    const pr = updateProj(), on = enabled && A.playing && pr;
    group.visible = !!on; if (!on) return;
    if (strobeMat) strobeMat.color.setHex((tn % 1.3) < 0.09 ? 0xffffff : 0x000000);
    if ((pollT -= dt) <= 0 && CFG.live) { pollT = Math.max(CFG.pollMs / 1000, backoff); poll(); }
    // gerar / limpar tráfego simulado
    let vis = 0;
    for (const p of planes.values()) if (p.kind === 'sim' || (liveOk && p.dist < CFG.drawKm * 1000)) vis++;
    if (CFG.sim && !P.crashed && (simT -= dt) <= 0) { simT = 4; if (vis < CFG.simTarget && planes.size < 80) spawnSim(P, pr); }
    const list = [];
    for (const p of [...planes.values()]) {
      if (p.kind === 'sim') {
        stepSim(p, dt);
        if (p.s > p.rt.L - TMA || (p.dist > 90000 && !isNaN(p.wx))) { removePlane(p); continue; }
      } else if (tn - p.tSeen > 25) { removePlane(p); continue; }
      const [la, lo, alt, trk] = current(p, tn), [x, z] = pr.xz(la, lo);
      let y = p.ground ? (typeof heightAt === 'function' ? heightAt(x, z) + 2 : alt) : alt;
      if (!p.ground && typeof heightAt === 'function') y = Math.max(y, heightAt(x, z) + 4);
      if (isNaN(p.wx)) { p.ox = p.oy = p.oz = 0; }
      else if (p.fresh) { p.ox = p.wx - x; p.oy = p.wy - y; p.oz = p.wz - z; }   // continuidade após nova amostra
      p.fresh = false;
      const dk = Math.exp(-dt / 2.2); p.ox *= dk; p.oy *= dk; p.oz *= dk;
      p.wx = x + p.ox; p.wy = y + p.oy; p.wz = z + p.oz;
      p.dist = Math.hypot(p.wx - P.pos.x, p.wz - P.pos.z);
      // atitude: proa suavizada, arfagem pela razão de subida, inclinação pela razão de curva
      const k = 1 - Math.exp(-dt / 0.7);
      p.hdg = p.init && p.hdgSet ? p.hdg + n180(trk - p.hdg) * k : trk; p.hdgSet = true;
      const pit = clamp(Math.atan2(p.vs, Math.max(p.gs, 30)), -0.21, 0.21), rol = clamp(-Math.atan(p.gs * p.om / 9.81), -0.6, 0.6);
      p.pit += (pit - p.pit) * k; p.rol += (rol - p.rol) * k;
      p.root.rotation.set(p.pit, -p.hdg * D2R, p.rol, 'YXZ');
      p.root.position.set(p.wx, p.wy, p.wz);
      list.push(p);
    }
    list.sort((a, b) => a.dist - b.dist);
    list.forEach((p, i) => {
      const show = i < CFG.maxRender && p.dist < CFG.drawKm * 1000 && (p.kind === 'sim' || (tn - p.tSeen) < 25);
      p.root.visible = show; if (!show) return;
      p.beacon.visible = p.dist > 2500; p.beacon.material.opacity = clamp(1.3 - p.dist / 30000, 0.35, 1);
      if (CFG.labels && p.dist < CFG.labelKm * 1000) {
        if (!p.label) { p.label = makeLabel(p.cs + (p.type ? ' · ' + p.type : '')); p.label.position.set(0, 12 * Math.max(0.5, p.len / 37.7), 0); p.root.add(p.label); }
        p.label.visible = true;
      } else if (p.label) p.label.visible = false;
    });
    liveCount = list.filter((p) => p.kind === 'live').length;
  }

  /* ---------- API pública (útil para o ATC: "tráfego às 10 horas…") ---------- */
  function nearby(radiusM, pos) {
    const P = window.DFS_P, c = pos || (P && P.pos); if (!c) return [];
    const out = [];
    for (const p of planes.values()) {
      if (isNaN(p.wx)) continue;
      const dx = p.wx - c.x, dz = p.wz - c.z, d = Math.hypot(dx, dz); if (d > (radiusM || 20000)) continue;
      out.push({ callsign: p.cs, type: p.type, kind: p.kind, x: p.wx, y: p.wy, z: p.wz, hdg: Math.round(p.hdg), gsKt: Math.round(p.gs / KT), dist: d, brgTrue: (Math.atan2(dx, -dz) * R2D + 360) % 360, dAlt: c.y != null ? p.wy - c.y : null });
    }
    return out.sort((a, b) => a.dist - b.dist);
  }
  window.DFS_TRAFFIC = {
    cfg: CFG, nearby,
    get enabled() { return enabled; },
    setEnabled(v) { enabled = !!v; try { localStorage.setItem('dfs_traffic', enabled ? '1' : '0'); } catch (e) { /* ok */ } if (group) group.visible = enabled; },
    status() { let s = 0, l = 0; for (const p of planes.values()) (p.kind === 'sim' ? s++ : l++); return { enabled, liveOk, live: l, sim: s, rendered: [...planes.values()].filter((p) => p.root.visible).length }; },
  };

  /* ---------- ligação ao loop do jogo ---------- */
  function hook() {
    if (hooked) return true;
    if (typeof window.updateWorldFollow === 'function') {   // roda logo antes de renderer.render(), sem atraso de quadro
      const orig = window.updateWorldFollow;
      window.updateWorldFollow = function () { try { frame(); } catch (e) { console.warn('tráfego IA', e); } return orig.apply(this, arguments); };
      hooked = true; return true;
    }
    return false;
  }
  function boot() {
    if (!hook()) { const loop = () => { requestAnimationFrame(loop); try { frame(); } catch (e) { console.warn('tráfego IA', e); } }; requestAnimationFrame(loop); }
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', () => setTimeout(boot, 0)); else setTimeout(boot, 0);
})();
