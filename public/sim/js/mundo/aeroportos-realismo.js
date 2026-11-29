'use strict';
/* =========================================================================
   REALISMO DOS AEROPORTOS (somente acréscimos; nada do gerador original é alterado)
   - Luzes: sistema de aproximação nas duas cabeceiras e eixo de pista (pistas ≥ 1.500 m).
     Usam o mesmo material das luzes existentes (lightsMat), então acendem/apagam com a noite sozinhas.
   - Cerca ao redor da área, farol rotativo (branco/verde, com laço de animação próprio), áreas de parada com divisas
     amarelas antes das cabeceiras e borracha na zona de toque.
   - Pátio: vagas pintadas, aviões leves estacionados e veículos de apoio (com colisão).
     A vaga central (onde o jogador nasce) e a via de serviço do caminhão ficam sempre livres.
   Chamado por aeroportos.js · addAirportDetails(). Qualquer erro aqui é ignorado para não afetar o aeroporto.
   Depende de (globais do jogo): THREE, lightsMat, addCollider, heightAt, mulberry32.
   ========================================================================= */
(function () {
  const CFG = { livreCentro: 26, passoVaga: 22, maxAvioes: 8, chance: 0.6 };
  const PINTURAS = [[0xf2f2ee, 0xc0392b], [0xf4f1e6, 0x1f4e8c], [0xeeeeea, 0x2e7d4f], [0xf0ede4, 0xd08a1e], [0xe9ecef, 0x34383d]];
  let G = null, M = null;

  function shared() {
    if (G) return;
    const T = THREE, cyl = (a, b, l, s = 10) => new T.CylinderGeometry(a, b, l, s).rotateX(Math.PI / 2);
    G = {
      cabin: new T.BoxGeometry(1.15, 1.2, 2.5), glass: new T.BoxGeometry(1.19, 0.5, 1.7), nose: cyl(0.42, 0.56, 1.3), tail: cyl(0.56, 0.15, 3.5),
      wing: new T.BoxGeometry(10.6, 0.14, 1.5), stab: new T.BoxGeometry(3.4, 0.08, 0.9), fin: new T.BoxGeometry(0.08, 1.4, 1.0), band: new T.BoxGeometry(0.1, 0.35, 1.0),
      strut: new T.BoxGeometry(0.07, 0.95, 0.12), wheel: new T.CylinderGeometry(0.2, 0.2, 0.14, 10).rotateZ(Math.PI / 2), prop: new T.BoxGeometry(1.8, 0.12, 0.05),
      body: new T.BoxGeometry(1.8, 0.7, 4.4), cab: new T.BoxGeometry(1.7, 0.75, 1.6), tyre: new T.CylinderGeometry(0.33, 0.33, 0.24, 10).rotateZ(Math.PI / 2),
      cart: new T.BoxGeometry(1.3, 0.9, 2.2), bar: new T.BoxGeometry(0.9, 0.14, 0.3),
    };
    const S = (c, r = 0.6, m = 0) => new T.MeshStandardMaterial({ color: c, roughness: r, metalness: m });
    M = {
      dark: S(0x15171a, 0.9), glass: S(0x1c2b3a, 0.15, 0.4), metal: S(0x8b9096, 0.5, 0.4), paint: PINTURAS.map(([a, b]) => [S(a, 0.45, 0.1), S(b, 0.5, 0.1)]),
      pickup: S(0xe9c21a, 0.55), cart: S(0x3f6fb5, 0.6), amber: new T.MeshBasicMaterial({ color: 0xffa51e, toneMapped: false }),
      yellow: new T.MeshStandardMaterial({ color: 0xe8c94a, roughness: 0.9, side: T.DoubleSide, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -6 }),
    };
  }
  const put = (g, geo, mat, x, y, z) => { const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); m.castShadow = true; m.receiveShadow = true; g.add(m); return m; };

  function lightPlane(k) {   // monomotor de asa alta, nariz em -z, ~7,5 m de comprimento e 10,6 m de envergadura
    const g = new THREE.Group(), [w, c] = M.paint[k % M.paint.length];
    put(g, G.cabin, w, 0, 1.3, -0.7); put(g, G.glass, M.glass, 0, 1.62, -0.85); put(g, G.nose, w, 0, 1.15, -2.55); put(g, G.tail, w, 0, 1.3, 2.3);
    put(g, G.wing, w, 0, 1.97, -0.75); put(g, G.stab, w, 0, 1.35, 3.75); put(g, G.fin, c, 0, 2.0, 3.6); put(g, G.prop, M.dark, 0, 1.15, -3.24);
    for (const s of [-1, 1]) { put(g, G.band, c, s * 0.58, 1.05, -0.7).scale.set(1, 1, 2.4); put(g, G.strut, M.metal, s * 0.95, 0.62, -0.5).rotation.z = s * 0.5; put(g, G.wheel, M.dark, s * 1.2, 0.2, -0.5); }
    put(g, G.strut, M.metal, 0, 0.55, -2.4); put(g, G.wheel, M.dark, 0, 0.2, -2.4);
    return g;
  }
  function pickup() {
    const g = new THREE.Group();
    put(g, G.body, M.pickup, 0, 0.8, 0); put(g, G.cab, M.pickup, 0, 1.5, -0.7); put(g, G.glass, M.glass, 0, 1.55, -0.7).scale.set(1.45, 1, 0.98); put(g, G.bar, M.amber, 0, 1.95, -0.7);
    for (const sx of [-1, 1]) for (const z of [-1.4, 1.4]) put(g, G.tyre, M.dark, sx * 0.85, 0.33, z);
    return g;
  }
  function cart() {
    const g = new THREE.Group(); put(g, G.cart, M.cart, 0, 0.75, 0);
    for (const sx of [-1, 1]) for (const z of [-0.7, 0.7]) put(g, G.wheel, M.dark, sx * 0.62, 0.2, z);
    return g;
  }

  // faixa pintada no chão entre dois pontos (u,v), com a face para cima
  function stripe(pos, idx, L, a, b, w) {
    let du = b[0] - a[0], dv = b[1] - a[1]; const l = Math.hypot(du, dv) || 1; du /= l; dv /= l;
    const k = pos.length / 3, h = w / 2, P = [[a[0] - dv * h, a[1] + du * h], [a[0] + dv * h, a[1] - du * h], [b[0] + dv * h, b[1] - du * h], [b[0] - dv * h, b[1] + du * h]].map((q) => L(q[0], q[1], 0.072));
    for (const p of P) pos.push(p.x, p.y, p.z);
    const up = (P[1].z - P[0].z) * (P[2].x - P[0].x) - (P[1].x - P[0].x) * (P[2].z - P[0].z) > 0;
    if (up) idx.push(k, k + 1, k + 2, k, k + 2, k + 3); else idx.push(k, k + 2, k + 1, k, k + 3, k + 2);
  }

  function runwayLights(ap, grp, L) {
    const lp = [], lc = [], len = ap.len, big = len >= 1500, white = [1, 0.95, 0.8], red = [1, 0.22, 0.12];
    const lamp = (u, v, c, y) => { const w = L(u, v, y); lp.push(w.x, w.y, w.z); lc.push(c[0], c[1], c[2]); };
    const rel = (u, v) => {   // altura do terreno em relação à cota do aeródromo (as luzes ficam em mastros nivelados)
      try { const h = heightAt(ap.x + ap.fx * u + ap.rx * v, ap.z + ap.fz * u + ap.rz * v) - ap.elev; return Number.isFinite(h) ? Math.max(0, h) : 0; } catch (e) { return 0; }
    };
    for (const s of [-1, 1]) {
      const far = big ? 420 : 150;
      for (let d = 30; d <= far; d += 30) {
        const u = s * (len / 2 + d), y = rel(u, 0) + 1.4;
        if (big) for (const v of [-1.5, 0, 1.5]) lamp(u, v, white, y); else lamp(u, 0, white, y);
        if (big && d === 300) for (let v = -15; v <= 15; v += 3) if (Math.abs(v) > 2) lamp(u, v, white, y);
        if (big && d <= 90) for (const v of [-9, -7.5, -6, 6, 7.5, 9]) lamp(u, v, red, y);
      }
    }
    if (big) for (let u = -len / 2 + 30; u <= len / 2 - 30; u += 30) lamp(u, 0, Math.abs(u) > len / 2 - 300 ? red : white, 0.12);
    if (!lp.length) return;
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(lp, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(lc, 3));
    grp.add(new THREE.Points(g, lightsMat));
  }

  function apron(ap, grp, L, apronU, apronD, apronL) {
    shared();
    const front = ap.wid / 2 + ap.off + 0.5, back = front + apronD, vLane = front + 6.5, vPlane = back - 14, r = mulberry32((Math.abs(Math.round(ap.x * 13 + ap.z * 7)) | 0) + 11);
    const pos = [], idx = [], slots = [];
    for (const s of [-1, 1]) for (let d = CFG.livreCentro; d <= apronL / 2 - 12; d += CFG.passoVaga) slots.push(apronU + s * d);
    let n = 0;
    for (const u of slots) {
      if (vPlane - 5 > vLane + 2) { stripe(pos, idx, L, [u, vLane], [u, vPlane - 4.2], 0.22); stripe(pos, idx, L, [u - 2.2, vPlane - 4.2], [u + 2.2, vPlane - 4.2], 0.35); }
      if (n >= CFG.maxAvioes || r() > CFG.chance) continue;
      const p = lightPlane((r() * PINTURAS.length) | 0); p.position.copy(L(u, vPlane, 0)); p.rotation.y = Math.PI / 2 + (r() - 0.5) * 0.12; grp.add(p);
      addCollider(ap, 'um avião estacionado', u, vPlane, 5.4, 3.9, 2.8); n++;
    }
    if (pos.length) {
      const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx); g.computeVertexNormals();
      const m = new THREE.Mesh(g, M.yellow); m.receiveShadow = true; grp.add(m);
    }
    // veículos de apoio nas pontas do pátio, fora das vagas e da via de serviço
    const vV = back - 9.5, uA = apronU - apronL / 2 + 5, uB = apronU + apronL / 2 - 5;
    const pk = pickup(); pk.position.copy(L(uA, vV, 0)); pk.rotation.y = Math.PI / 2; grp.add(pk); addCollider(ap, 'um veículo de apoio', uA, vV, 1.2, 2.4, 2.1);
    if (apronL >= 120) { const c = cart(); c.position.copy(L(uB, vV, 0)); c.rotation.y = 0.2; grp.add(c); addCollider(ap, 'um carrinho de apoio', uB, vV, 1.3, 0.9, 1.3); }
  }

  /* ---------- cerca patrimonial (tela + mourões), sem colisão ---------- */
  let fenceMat = null, postMat = null;
  function fenceMaterial() {
    if (fenceMat) return fenceMat;
    const c = document.createElement('canvas'); c.width = c.height = 64; const g = c.getContext('2d');
    g.strokeStyle = 'rgba(150,156,160,1)'; g.lineWidth = 1.6;
    for (let k = -64; k <= 128; k += 8) { g.beginPath(); g.moveTo(k, 0); g.lineTo(k + 64, 64); g.stroke(); g.beginPath(); g.moveTo(k, 64); g.lineTo(k + 64, 0); g.stroke(); }
    g.fillStyle = 'rgba(120,126,130,1)'; g.fillRect(0, 0, 64, 4); g.fillRect(0, 60, 64, 4);
    const t = new THREE.CanvasTexture(c); t.wrapS = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace;
    fenceMat = new THREE.MeshStandardMaterial({ map: t, alphaTest: 0.35, side: THREE.DoubleSide, roughness: 0.8 });
    postMat = new THREE.MeshStandardMaterial({ color: 0x7c8286, roughness: 0.7 });
    return fenceMat;
  }
  function fence(ap, grp, L) {
    const pd = ap.pad, H = 2.3, u0 = pd ? pd.u0 + 4 : -ap.len / 2 - 82, u1 = pd ? pd.u1 - 4 : ap.len / 2 + 82, v0 = pd ? pd.v0 + 4 : -(ap.wid / 2 + 62), v1 = pd ? pd.v1 - 4 : (ap.vExt || ap.wid / 2 + 150) - 6;   // pd: área do traçado real (OSM)
    const C = [[u0, v0], [u1, v0], [u1, v1], [u0, v1]], pos = [], uv = [], idx = [], posts = [];
    for (let i = 0; i < 4; i++) {
      const a = C[i], b = C[(i + 1) % 4], len = Math.hypot(b[0] - a[0], b[1] - a[1]), k = pos.length / 3;
      for (const [q, y, tu, tv] of [[a, 0, 0, 0], [b, 0, len / 1.6, 0], [b, H, len / 1.6, 1], [a, H, 0, 1]]) { const w = L(q[0], q[1], y); pos.push(w.x, w.y, w.z); uv.push(tu, tv); }
      idx.push(k, k + 1, k + 2, k, k + 2, k + 3);
      const n = Math.max(1, Math.round(len / 16)); for (let j = 0; j < n; j++) posts.push([a[0] + (b[0] - a[0]) * j / n, a[1] + (b[1] - a[1]) * j / n]);
    }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx); g.computeVertexNormals();
    grp.add(new THREE.Mesh(g, fenceMaterial()));
    const pm = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.05, 0.05, H + 0.2, 5).translate(0, (H + 0.2) / 2, 0), postMat, posts.length), m4 = new THREE.Matrix4();
    posts.forEach((q, i) => { const w = L(q[0], q[1], 0); pm.setMatrixAt(i, m4.makeTranslation(w.x, w.y, w.z)); });
    pm.computeBoundingSphere(); grp.add(pm);
  }

  /* ---------- farol rotativo do aeródromo: lampejos alternados branco/verde ---------- */
  let bW = null, bG = null, bLoop = false;
  function beaconTick() {
    const t = performance.now() / 1000 % 2.4, n = typeof night !== 'undefined' ? night : 0, k = 0.45 + 0.55 * n, f = (x) => { const d = Math.abs(t - x); return d < 0.22 ? 1 - d / 0.22 : 0; };
    bW.opacity = k * f(0.3); bG.opacity = k * f(1.5); bW.size = bG.size = 7 + 4 * n;
    requestAnimationFrame(beaconTick);
  }
  function beacon(ap, grp, L, apronU, apronD, apronL) {
    if (!bW) {
      const mk = (c) => new THREE.PointsMaterial({ color: c, size: 8, sizeAttenuation: false, transparent: true, opacity: 0, depthWrite: false, toneMapped: false });
      bW = mk(0xffffff); bG = mk(0x35ff6a);
    }
    const u = apronU - apronL / 2 - 14, v = ap.wid / 2 + ap.off + 0.5 + apronD + 8, Hm = 13;
    const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.26, Hm, 6).translate(0, Hm / 2, 0), postMat || (fenceMaterial(), postMat)); mast.position.copy(L(u, v, 0)); mast.castShadow = true; grp.add(mast);
    const head = new THREE.Mesh(new THREE.CylinderGeometry(0.45, 0.45, 0.5, 10), M.dark); head.position.copy(L(u, v, Hm + 0.25)); grp.add(head);
    const g = new THREE.BufferGeometry(), w = L(u, v, Hm + 0.7); g.setAttribute('position', new THREE.Float32BufferAttribute([w.x, w.y, w.z], 3));
    grp.add(new THREE.Points(g, bW), new THREE.Points(g, bG));
    addCollider(ap, 'o farol do aeródromo', u, v, 0.6, 0.6, Hm + 1);
    if (!bLoop) { bLoop = true; requestAnimationFrame(beaconTick); }
  }

  /* ---------- pista: áreas de giro/parada com divisas amarelas e borracha na zona de toque ---------- */
  let padTex = null, rubTex = null;
  function runwayMarks(ap, grp, L) {
    const T = THREE, wid = ap.wid, len = ap.len;
    if (!padTex) {
      const c = document.createElement('canvas'); c.width = 256; c.height = 256; const g = c.getContext('2d');
      g.fillStyle = '#35383c'; g.fillRect(0, 0, 256, 256);
      const r = mulberry32(77); for (let i = 0; i < 2500; i++) { const v = (40 + r() * 30) | 0; g.fillStyle = `rgba(${v},${v},${v + 3},0.5)`; g.fillRect(r() * 256, r() * 256, 2, 2); }
      g.strokeStyle = '#d9b93c'; g.lineWidth = 9; g.lineJoin = 'miter';
      for (let k = 0; k < 4; k++) { const y = 250 - k * 62; g.beginPath(); g.moveTo(8, y - 70); g.lineTo(128, y); g.lineTo(248, y - 70); g.stroke(); }   // divisas apontando para a cabeceira
      padTex = new T.CanvasTexture(c); padTex.colorSpace = T.SRGBColorSpace;
      const c2 = document.createElement('canvas'); c2.width = 64; c2.height = 512; const g2 = c2.getContext('2d'), r2 = mulberry32(31);
      for (let i = 0; i < 260; i++) {
        const side = r2() < 0.5 ? -1 : 1, x = 32 + side * (7 + r2() * 9) + (r2() - 0.5) * 5, y0 = 256 + (r2() + r2() + r2() - 1.5) * 300, l = 20 + r2() * 110;
        const gr = g2.createLinearGradient(0, y0, 0, y0 + l); gr.addColorStop(0, 'rgba(8,8,10,0)'); gr.addColorStop(0.3, `rgba(8,8,10,${0.10 + r2() * 0.16})`); gr.addColorStop(1, 'rgba(8,8,10,0)');
        g2.fillStyle = gr; g2.fillRect(x, y0, 1.2 + r2() * 1.6, l);
      }
      rubTex = new T.CanvasTexture(c2); rubTex.colorSpace = T.SRGBColorSpace;
    }
    const padL = Math.min(50, Math.max(25, len * 0.03));
    const mPad = new T.MeshStandardMaterial({ map: padTex, roughness: 0.95, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4 });
    const mRub = new T.MeshBasicMaterial({ map: rubTex, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -6, polygonOffsetUnits: -12 });
    const tz = Math.min(420, len * 0.28);
    for (const s of [-1, 1]) {
      const pad = new T.Mesh(new T.PlaneGeometry(wid, padL).rotateX(-Math.PI / 2), mPad); pad.position.copy(L(s * (len / 2 + padL / 2 + 0.3), 0, 0.05)); if (s < 0) pad.rotation.y = Math.PI; pad.receiveShadow = true; grp.add(pad);
      const rub = new T.Mesh(new T.PlaneGeometry(wid * 0.62, tz).rotateX(-Math.PI / 2), mRub); rub.position.copy(L(s * (len / 2 - 110 - tz / 2), 0, 0.085)); rub.renderOrder = 2; grp.add(rub);
    }
  }

  function add(ap, grp, L, apronU, apronD, apronL) {
    try { runwayLights(ap, grp, L); } catch (e) { console.warn('[realismo] luzes de pista:', e); }
    try { apron(ap, grp, L, apronU, apronD, apronL); } catch (e) { console.warn('[realismo] pátio:', e); }
    try { fence(ap, grp, L); } catch (e) { console.warn('[realismo] cerca:', e); }
    try { beacon(ap, grp, L, apronU, apronD, apronL); } catch (e) { console.warn('[realismo] farol:', e); }
    try { runwayMarks(ap, grp, L); } catch (e) { console.warn('[realismo] marcas de pista:', e); }
  }
  // aeroportos com traçado real (OSM): só o que não depende do pátio genérico
  function addOsm(ap, grp, L) {
    shared();
    try { runwayLights(ap, grp, L); } catch (e) { console.warn('[realismo] luzes de pista:', e); }
    try { fence(ap, grp, L); } catch (e) { console.warn('[realismo] cerca:', e); }
    try { runwayMarks(ap, grp, L); } catch (e) { console.warn('[realismo] marcas de pista:', e); }
  }
  window.DFS_REAL = { cfg: CFG, add, addOsm };
})();
