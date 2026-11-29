/* DFS · Tiles online — imagem de satélite em vários níveis de detalhe (estilo "clipmap") sobre o terreno.
   - Janelas quadradas centradas no avião, cada uma com um zoom de tiles (z14 ≈ 9 m/px, z16 ≈ 2,4 m/px, z17 ≈ 1,2 m/px).
   - Os tiles são desenhados num canvas já no referencial do mundo (norte da quadrícula UTM para cima), com a transformação
     afim exata entre o mundo e o Web Mercator; o shader do terreno mistura as janelas sobre a textura base.
   - Mundo de Caruaru: georreferência UTM 25S (world.utm). Mundos do brasil.js: afim Mercator (world.origin).
   - Falhou a rede / CORS / tile ausente: continua mostrando a textura base, sem erro.
   Desligar: ?tiles=off · trocar provedor: DFST.cfg.url = (z, x, y) => '...' · efeito imediato após DFST.reset(). */
(function () {
  'use strict';
  const CIRC = 40075016.686, RAD = Math.PI / 180;
  const cfg = {
    url: (z, x, y) => `https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/${z}/${y}/${x}`,
    attribution: 'Imagens © Esri, Maxar, Earthstar Geographics',
    // Z = zoom dos tiles · N = lado do canvas (px) · agl = altura máxima (m acima do solo) para a janela ficar ativa
    levels: {
      low:  [{ Z: 15, N: 1024, agl: 2500 }],
      med:  [{ Z: 14, N: 2048, agl: 1e9 }, { Z: 16, N: 1024, agl: 3000 }],
      high: [{ Z: 14, N: 2048, agl: 1e9 }, { Z: 16, N: 2048, agl: 4500 }, { Z: 17, N: 2048, agl: 1600 }],
    },
    concurrency: 8, cacheTiles: 300, tone: [1, 1, 1], placeholderBytes: 1300,
  };
  const SLOTS = 3, NAP = 8;
  const mx = (lon, z) => (lon + 180) / 360 * 2 ** z * 256;
  const my = (lat, z) => { const s = Math.sin(lat * RAD); return (0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * 2 ** z * 256; };

  // ---- UTM inverso (WGS84, série de Krüger) ----
  const F = 1 / 298.257223563, K0 = 0.9996, A_ = 6378137, NN = F / (2 - F), AA = A_ / (1 + NN) * (1 + NN * NN / 4 + NN ** 4 / 64), E2 = F * (2 - F);
  const BE = [NN / 2 - 2 * NN ** 2 / 3 + 37 * NN ** 3 / 96, NN ** 2 / 48 + NN ** 3 / 15, 17 * NN ** 3 / 480];
  function utmInv(E, N, zone, south) {
    const e = Math.sqrt(E2), xi = (N - (south ? 1e7 : 0)) / (K0 * AA), eta = (E - 5e5) / (K0 * AA);
    let x = xi, y = eta;
    for (let j = 1; j <= 3; j++) { x -= BE[j - 1] * Math.sin(2 * j * xi) * Math.cosh(2 * j * eta); y -= BE[j - 1] * Math.cos(2 * j * xi) * Math.sinh(2 * j * eta); }
    const chi = Math.asin(Math.sin(x) / Math.cosh(y)); let phi = chi;
    for (let i = 0; i < 6; i++) phi = Math.asin(Math.tanh(Math.atanh(Math.sin(chi)) + e * Math.atanh(e * Math.sin(phi))));
    return [phi / RAD, (-183 + 6 * zone) + Math.atan2(Math.sinh(y), Math.cos(x)) / RAD];
  }
  const AL = [NN / 2 - 2 * NN ** 2 / 3 + 5 * NN ** 3 / 16, 13 * NN ** 2 / 48 - 3 * NN ** 3 / 5, 61 * NN ** 3 / 240];
  function utmFwd(lat, lon, zone, south) {
    const e = Math.sqrt(E2), phi = lat * RAD, lam = (lon - (-183 + 6 * zone)) * RAD;
    const t = Math.sinh(Math.atanh(Math.sin(phi)) - e * Math.atanh(e * Math.sin(phi)));
    const xi = Math.atan2(t, Math.cos(lam)), eta = Math.atanh(Math.sin(lam) / Math.sqrt(1 + t * t));
    let x = xi, y = eta;
    for (let j = 1; j <= 3; j++) { x += AL[j - 1] * Math.sin(2 * j * xi) * Math.cosh(2 * j * eta); y += AL[j - 1] * Math.cos(2 * j * xi) * Math.sinh(2 * j * eta); }
    return [5e5 + K0 * AA * y, K0 * AA * x + (south ? 1e7 : 0)];
  }
  // [lat, lon] → mundo (x leste, z sul)
  function makeInv(W) {
    if (W.utm) { const u = W.utm; return (la, lo) => { const [E, N] = utmFwd(la, lo, u.zone, !!u.south); return [E - u.cx, -(N - u.cy)]; }; }
    if (W.origin) {
      const la0 = W.origin.lat, lo0 = W.origin.lon, k = 2 ** 12 * 256 / (CIRC * Math.cos(la0 * RAD)), cx = mx(lo0, 12), cy = my(la0, 12);
      return (la, lo) => [(mx(lo, 12) - cx) / k, (my(la, 12) - cy) / k];
    }
    return null;
  }
  // mundo (x leste, z sul) → [lat, lon]
  function makeGeo(W) {
    if (W.utm) { const u = W.utm; return (x, z) => utmInv(u.cx + x, u.cy - z, u.zone, !!u.south); }
    if (W.origin) {
      const la = W.origin.lat, lo = W.origin.lon, T = 2 ** 12 * 256, k = T / (CIRC * Math.cos(la * RAD)), cx = mx(lo, 12), cy = my(la, 12);
      return (x, z) => { const py = cy + z * k; return [Math.atan(Math.sinh(Math.PI * (1 - 2 * py / T))) / RAD, (cx + x * k) / T * 360 - 180]; };
    }
    return null;
  }

  const S = { off: false, THREE: null, W: null, geo: null, renderer: null, mat: null, uni: null, layers: [], q: 'high', aniso: 4, toast: null,
    cache: new Map(), inflight: new Map(), fails: 0, offlineUntil: 0, warned: false, last: 0, apT: 0, apGeo: [], dummy: null, attr: null };
  if (/[?&]tiles=off/.test(location.search)) S.off = true;

  // ---- download de tiles (LRU de bitmaps + deduplicação) ----
  function getTile(Z, x, y) {
    const n = 2 ** Z; if (y < 0 || y >= n) return Promise.resolve(null);
    x = ((x % n) + n) % n;
    const key = Z + '/' + x + '/' + y, c = S.cache.get(key);
    if (c) { S.cache.delete(key); S.cache.set(key, c); return Promise.resolve(c); }
    if (S.inflight.has(key)) return S.inflight.get(key);
    const p = fetch(cfg.url(Z, x, y), { mode: 'cors' }).then(async (r) => {
      if (!r.ok) throw new Error(r.status);
      const b = await r.blob();
      if (Z >= 16 && b.size < cfg.placeholderBytes) return null;   // tile "sem dados" do provedor
      const bmp = await createImageBitmap(b); S.fails = 0; return bmp;
    }).catch(() => { S.fails++; if (S.fails >= 14 && !S.offlineUntil) { S.offlineUntil = performance.now() + 45000; } return null; })
      .then((bmp) => {
        S.inflight.delete(key);
        if (bmp) { S.cache.set(key, bmp); while (S.cache.size > cfg.cacheTiles) { const k = S.cache.keys().next().value; const o = S.cache.get(k); S.cache.delete(k); o.close && o.close(); } }
        return bmp;
      });
    S.inflight.set(key, p); return p;
  }

  // ---- janelas ----
  function makeLayer(spec, slot, lat) {
    const mpp = CIRC * Math.cos(lat * RAD) / (2 ** spec.Z * 256);
    return { ...spec, slot, S: spec.N * mpp, tex: null, canvas: null, cx: 0, cz: 0, ready: false, fade: 0, gen: 0, building: false, dirty: false, dirtyT: 0, active: false };
  }
  function disposeLayer(L) { L.gen++; if (L.tex) L.tex.dispose(); const u = S.uni; if (u) { u['uO' + L.slot].value = 0; u['uT' + L.slot].value = S.dummy; } }

  function startBuild(L, cx, cz) {
    const geo = S.geo; if (!geo || L.building) return;
    L.building = true; const id = ++L.gen, Z = L.Z, N = L.N, sz = L.S, sc = N / sz;
    const p0 = geo(cx, cz), p1 = geo(cx + 200, cz), p2 = geo(cx, cz + 200);
    const g0x = mx(p0[1], Z), g0y = my(p0[0], Z);
    const j00 = (mx(p1[1], Z) - g0x) / 200, j10 = (my(p1[0], Z) - g0y) / 200, j01 = (mx(p2[1], Z) - g0x) / 200, j11 = (my(p2[0], Z) - g0y) / 200;
    const det = j00 * j11 - j01 * j10, i00 = j11 / det, i01 = -j01 / det, i10 = -j10 / det, i11 = j00 / det;
    let gx0 = 1e18, gx1 = -1e18, gy0 = 1e18, gy1 = -1e18;
    for (const sx of [-1, 1]) for (const sy of [-1, 1]) {
      const dx = sx * sz / 2, dz = sy * sz / 2, gx = g0x + j00 * dx + j01 * dz, gy = g0y + j10 * dx + j11 * dz;
      gx0 = Math.min(gx0, gx); gx1 = Math.max(gx1, gx); gy0 = Math.min(gy0, gy); gy1 = Math.max(gy1, gy);
    }
    const cv = document.createElement('canvas'); cv.width = cv.height = N;
    const g = cv.getContext('2d'); g.imageSmoothingEnabled = true; g.imageSmoothingQuality = 'high';
    const jobs = [];
    for (let ty = Math.floor(gy0 / 256); ty <= Math.floor(gy1 / 256); ty++) for (let tx = Math.floor(gx0 / 256); tx <= Math.floor(gx1 / 256); tx++)
      jobs.push({ tx, ty, d: Math.hypot(tx * 256 + 128 - g0x, ty * 256 + 128 - g0y) });
    jobs.sort((a, b) => a.d - b.d);
    let done = 0, next = 0, swapped = false; const total = jobs.length;
    const swap = () => {
      if (swapped || L.gen !== id) return; swapped = true;
      L.canvas = cv; L.cx = cx; L.cz = cz; L.ready = true;
      if (!L.tex) {
        const T = S.THREE, t = new T.CanvasTexture(cv);
        t.colorSpace = T.SRGBColorSpace; t.flipY = false; t.generateMipmaps = true; t.minFilter = T.LinearMipmapLinearFilter; t.magFilter = T.LinearFilter;
        t.wrapS = t.wrapT = T.ClampToEdgeWrapping; t.anisotropy = S.aniso; L.tex = t;
      } else { L.tex.image = cv; }
      L.tex.needsUpdate = true;
      const u = S.uni; u['uT' + L.slot].value = L.tex; u['uR' + L.slot].value.set(cx, cz, 1 / sz);
      L.building = false;
    };
    const draw = (j, bmp) => {
      const e = sc * (i00 * (j.tx * 256 - g0x) + i01 * (j.ty * 256 - g0y)) + N / 2, f = sc * (i10 * (j.tx * 256 - g0x) + i11 * (j.ty * 256 - g0y)) + N / 2;
      g.setTransform(sc * i00, sc * i10, sc * i01, sc * i11, e, f); g.drawImage(bmp, -0.5, -0.5, 257, 257);
    };
    const worker = async () => {
      while (next < total && L.gen === id) {
        const j = jobs[next++], bmp = await getTile(Z, j.tx, j.ty);
        if (L.gen !== id) return;
        if (bmp) { draw(j, bmp); if (swapped) { L.dirty = true; } }
        done++;
        if (!swapped && done >= total * 0.85) swap();
      }
    };
    Promise.all(Array.from({ length: cfg.concurrency }, worker)).then(() => {
      if (L.gen !== id) return;
      if (!swapped) { if (done > 0 && S.fails < 14) swap(); else { L.building = false; L.retryAt = performance.now() + 20000; } }
      else L.dirty = true;
    }).catch(() => { if (L.gen === id) L.building = false; });
  }

  // ---- shader ----
  function glsl() {
    let u = 'uniform vec4 uApA[' + NAP + ']; uniform vec4 uApB[' + NAP + ']; uniform vec3 uTone;\n';
    for (let i = 0; i < SLOTS; i++) u += `uniform sampler2D uT${i}; uniform vec3 uR${i}; uniform float uO${i};\n`;
    u += `float dfstAp(vec2 p){ float m = 1.0; for (int i = 0; i < ${NAP}; i++) { vec4 A = uApA[i], B = uApB[i]; if (B.x <= 0.0) continue;
  vec2 d = p - A.xy; float uu = dot(d, A.zw), vv = dot(d, vec2(-A.w, A.z));
  float eu = max(0.0, abs(uu) - B.x), ev = max(0.0, vv > 0.0 ? vv - B.z : -vv - B.y);
  m = min(m, smoothstep(8.0, 70.0, length(vec2(eu, ev)))); } return m; }\n`;
    let b = 'float dfM = dfstAp(vWPos.xz);\n';
    for (let i = 0; i < SLOTS; i++) b += `{ vec2 q = (vWPos.xz - uR${i}.xy) * uR${i}.z; float w = (1.0 - smoothstep(0.34, 0.5, max(abs(q.x), abs(q.y)))) * uO${i} * dfM;
  if (w > 0.001) { vec4 t = texture2D(uT${i}, q + 0.5); diffuseColor.rgb = mix(diffuseColor.rgb, t.rgb * uTone, w * t.a); } }\n`;
    return { head: u, body: b };
  }
  function patch(sh) {   // chamado no onBeforeCompile do material do terreno
    if (S.off || !S.uni) return;
    for (const k in S.uni) sh.uniforms[k] = S.uni[k];
    const c = glsl();
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\n' + c.head).replace('/*DFST_OVERLAY*/', c.body);
  }

  function setupLayers() {
    for (const L of S.layers) disposeLayer(L);
    S.layers = [];
    const geo = S.geo; if (!geo || S.off) return;
    const lat = geo(0, 0)[0];
    (cfg.levels[S.q] || cfg.levels.high).slice(0, SLOTS).forEach((sp, i) => S.layers.push(makeLayer(sp, i, lat)));
  }
  function updateAirports(cam) {
    const aps = S.apList ? S.apList() : [], arr = aps.map((a) => ({ a, d: Math.hypot(a.x - cam.x, a.z - cam.z) })).sort((p, q) => p.d - q.d).slice(0, NAP);
    const A = S.uni.uApA.value, B = S.uni.uApB.value;
    for (let i = 0; i < NAP; i++) {
      const a = arr[i] && arr[i].a;
      if (!a) { B[i].set(0, 0, 0, 0); continue; }
      A[i].set(a.x, a.z, a.fx, a.fz); B[i].set(a.len / 2 + 40, a.wid / 2 + 30, a.vExt, 0);
    }
  }

  // ---- API ----
  function init(ctx) {   // ctx: { THREE, renderer, W, aniso, quality, toast, airports: () => [...] }
    S.W = ctx.W; S.geo = makeGeo(S.W); S.inv = makeInv(S.W);
    if (S.off) return;
    const T = ctx.THREE; S.THREE = T; S.renderer = ctx.renderer; S.W = ctx.W; S.aniso = Math.min(ctx.aniso || 4, 8); S.q = ctx.quality || 'high'; S.toast = ctx.toast; S.apList = ctx.airports;
    S.dummy = new T.DataTexture(new Uint8Array([0, 0, 0, 0]), 1, 1, T.RGBAFormat); S.dummy.needsUpdate = true;
    S.uni = { uApA: { value: Array.from({ length: NAP }, () => new T.Vector4()) }, uApB: { value: Array.from({ length: NAP }, () => new T.Vector4()) }, uTone: { value: new T.Vector3(...cfg.tone) } };
    for (let i = 0; i < SLOTS; i++) { S.uni['uT' + i] = { value: S.dummy }; S.uni['uR' + i] = { value: new T.Vector3(0, 0, 1) }; S.uni['uO' + i] = { value: 0 }; }
    S.geo = makeGeo(S.W); setupLayers();
    if (!S.attr) { const d = document.createElement('div'); d.style.cssText = 'position:fixed;right:6px;bottom:2px;z-index:5;font:9px system-ui,sans-serif;color:#fff;opacity:.55;text-shadow:0 0 3px #000;pointer-events:none'; d.textContent = cfg.attribution; document.body.appendChild(d); S.attr = d; }
  }
  function reset() {   // mundo trocado (salto de região / volta a Caruaru)
    S.geo = makeGeo(S.W); S.inv = makeInv(S.W);
    if (S.off || !S.uni) return;
    S.cache.forEach((b) => b.close && b.close()); S.cache.clear(); S.inflight.clear(); S.fails = 0; S.offlineUntil = 0; setupLayers();
  }
  function setQuality(q) { if (q === S.q) return; S.q = q; if (S.uni) setupLayers(); }
  function update(cam, vel, agl) {
    if (S.off || !S.uni || !S.geo) return;
    const now = performance.now(), dt = Math.min(0.1, (now - (S.last || now)) / 1000); S.last = now;
    if (S.offlineUntil && now > S.offlineUntil) { S.offlineUntil = 0; S.fails = 0; }
    if ((S.apT -= dt) <= 0) { S.apT = 1; updateAirports(cam); }
    const off = !!S.offlineUntil, sp = Math.hypot(vel.x, vel.z);
    for (const L of S.layers) {
      const want = agl < L.agl * (L.active ? 1.15 : 1);
      L.active = want;
      if (want && !off && !L.building && (!L.retryAt || now > L.retryAt)) {
        const lim = 0.17 * L.S;
        if (!L.ready || Math.abs(cam.x - L.cx) > lim || Math.abs(cam.z - L.cz) > lim) {   // novo centro um pouco à frente do voo
          const ah = sp > 5 ? 0.12 * L.S / sp : 0;
          startBuild(L, cam.x + vel.x * ah, cam.z + vel.z * ah);
        }
      }
      const tgt = want && L.ready ? 1 : 0; L.fade += (tgt - L.fade) * Math.min(1, dt * 2.5);
      S.uni['uO' + L.slot].value = L.fade < 0.002 ? 0 : L.fade;
      if (L.dirty && L.tex && now - L.dirtyT > 400) { L.dirty = false; L.dirtyT = now; L.tex.needsUpdate = true; }
    }
    if (off && !S.warned && S.toast) { S.warned = true; S.toast('Imagens de satélite online indisponíveis · usando textura local', 5); }
  }
  function prime(cam, timeoutMs) {   // espera a primeira janela ficar pronta (ou o tempo esgotar)
    return new Promise((res) => {
      if (S.off || !S.uni) return res();
      const t0 = performance.now(), tick = () => {
        update(cam, { x: 0, z: 0 }, 0);
        const ok = S.layers.length && S.layers.every((L) => L.ready);
        if (ok || S.offlineUntil || performance.now() - t0 > timeoutMs) return res();
        setTimeout(tick, 100);
      };
      tick();
    });
  }
  window.DFST = { latlon: (x, z) => (S.geo ? S.geo(x, z) : null), toXZ: (la, lo) => (S.inv ? S.inv(la, lo) : null), cfg, init, patch, reset, update, prime, setQuality, get enabled() { return !S.off; } };
})();
