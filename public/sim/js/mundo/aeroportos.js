'use strict';
/* =========================================================================
   AEROPORTOS: pavimentos, taxiways, sinalização, terminal e objetos
   ========================================================================= */
const paved = [];
function pavedAt(x, z) {
  for (const p of paved) { if (p.ap.osmApron === p) continue; const [u, v] = localUV(p.ap, x, z); if (Math.abs(u - p.u) < p.hu && Math.abs(v - p.v) < p.hv) return true; }
  return !!(window.DFS_OSM && DFS_OSM.pavedAt(x, z));   // pavimento do traçado real (OSM)
}
let taxiTex = null;
function getTaxiTexture() {
  if (taxiTex) return taxiTex;
  const cv = document.createElement('canvas'); cv.width = 64; cv.height = 128; const g = cv.getContext('2d'), r = mulberry32(55);
  g.fillStyle = '#44464a'; g.fillRect(0, 0, 64, 128);
  for (let i = 0; i < 700; i++) { const v = 52 + r() * 26 | 0; g.fillStyle = `rgba(${v},${v},${v + 3},0.5)`; g.fillRect(r() * 64, r() * 128, 1.5, 1.5); }
  g.fillStyle = '#e8c94a'; g.fillRect(31, 0, 2, 128);
  taxiTex = new THREE.CanvasTexture(cv); taxiTex.wrapS = taxiTex.wrapT = THREE.RepeatWrapping; taxiTex.colorSpace = THREE.SRGBColorSpace; taxiTex.anisotropy = MAX_ANISO;
  return taxiTex;
}
function signTexture(letter) {
  const cv = document.createElement('canvas'); cv.width = 128; cv.height = 64; const g = cv.getContext('2d');
  g.fillStyle = '#111'; g.fillRect(0, 0, 128, 64); g.strokeStyle = '#e8c94a'; g.lineWidth = 4; g.strokeRect(3, 3, 122, 58);
  g.fillStyle = '#e8c94a'; g.font = 'bold 46px Arial, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(letter, 64, 34);
  const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; return t;
}
function makeFuelTruckProcedural() {   // provisório (e reserva se o GLB não carregar)
  const g = new THREE.Group(), M = (c, r = 0.6, o = {}) => new THREE.MeshStandardMaterial({ color: c, roughness: r, ...o }), add = (geo, mat, x, y, z) => { const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); g.add(m); return m; };
  const cv = document.createElement('canvas'); cv.width = 256; cv.height = 96; const c = cv.getContext('2d');
  c.fillStyle = '#f08a00'; c.fillRect(0, 0, 256, 96); c.fillStyle = '#fff'; c.font = '800 38px Arial, sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText('AVGAS 100LL', 128, 34);
  c.fillStyle = '#0b1222'; c.font = '700 24px Arial, sans-serif'; c.fillText('DFS COMBUSTÍVEL', 128, 70);
  const lab = new THREE.CanvasTexture(cv); lab.colorSpace = THREE.SRGBColorSpace;
  add(new THREE.BoxGeometry(2.5, 0.5, 8.8), M(0x2a2e34), 0, 0.6, 0.3);
  add(new THREE.BoxGeometry(2.4, 1.9, 1.9), M(0xf08a00, 0.5), 0, 1.75, -3.4);
  add(new THREE.BoxGeometry(2.0, 0.8, 0.06), M(0x1a2a40, 0.1, { metalness: 0.4 }), 0, 2.1, -4.37);
  add(new THREE.BoxGeometry(2.3, 0.7, 0.08), M(0xf08a00), 0, 0.95, -4.4);
  add(new THREE.CylinderGeometry(1.05, 1.05, 5.2, 18).rotateX(Math.PI / 2), M(0xf2f2f2, 0.4, { metalness: 0.2 }), 0, 2.15, 1.2);
  for (const z of [-1.3, 3.7]) add(new THREE.CylinderGeometry(1.07, 1.07, 0.5, 18).rotateX(Math.PI / 2), M(0xf08a00), 0, 2.15, z);
  for (const sx of [-1, 1]) { const l = add(new THREE.PlaneGeometry(3.4, 1.28), new THREE.MeshStandardMaterial({ map: lab, roughness: 0.5 }), sx * 1.075, 2.15, 1.2); l.rotation.y = sx * Math.PI / 2; }
  add(new THREE.BoxGeometry(2.3, 1.2, 1.0), M(0x8c9199), 0, 1.35, 4.9);
  for (const z of [-3.0, 2.1, 3.7]) for (const sx of [-1, 1]) add(new THREE.CylinderGeometry(0.55, 0.55, 0.35, 14).rotateZ(Math.PI / 2), M(0x15171a, 0.9), sx * 1.15, 0.55, z);
  for (const sx of [-1, 1]) add(new THREE.BoxGeometry(0.3, 0.15, 0.06), new THREE.MeshBasicMaterial({ color: 0xfff4c0 }), sx * 0.8, 0.95, -4.46);
  const bc = add(new THREE.SphereGeometry(0.16, 8, 6), new THREE.MeshBasicMaterial({ color: 0xffb020 }), 0, 2.8, -3.4); bc.visible = false; g.userData.beacon = bc;
  g.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
  return g;
}
/* Caminhão de abastecimento: modelo "Fuel Truck" de zairiqzairiq (Sketchfab) — CC-BY-4.0, ver assets/CREDITS.md.
   Aparece o provisório na hora; quando o GLB carrega (uma vez só, compartilhado), ele o substitui. */
const FUEL_TRUCK_URL = './assets/fuel_truck.glb', FUEL_TRUCK_LEN = 9;   // comprimento final em metros (o original sai com ~11 m)
let fuelTruckTpl = null, fuelTruckPromise = null;
function loadFuelTruckTpl() {
  if (fuelTruckPromise) return fuelTruckPromise;
  return fuelTruckPromise = new GLTFLoader().loadAsync(FUEL_TRUCK_URL).then((gltf) => {
    const src = gltf.scene, bx = new THREE.Box3(), c = new THREE.Vector3();
    src.updateMatrixWorld(true);
    const find = (re) => { let r = null; src.traverse((o) => { if (o.isMesh && re.test(o.name)) r = r || o; }); return r; };
    const ctr = (o) => bx.setFromObject(o).getCenter(c).clone();
    const fl = find(/front_lights/), rl = find(/rear_lights/);
    const holder = new THREE.Group(); holder.add(src);
    // gira para a frente do caminhão ficar em -Z (convenção do jogo); frente = das lanternas traseiras para as dianteiras
    if (fl && rl) { const f = ctr(fl).sub(ctr(rl)); holder.rotation.y = Math.atan2(f.x, -f.z); }
    holder.updateMatrixWorld(true);
    const size = bx.setFromObject(holder).getSize(new THREE.Vector3()), k = FUEL_TRUCK_LEN / size.z;
    holder.scale.setScalar(k); holder.updateMatrixWorld(true);
    const b = bx.setFromObject(holder); b.getCenter(c);
    const wrap = new THREE.Group(); wrap.add(holder); holder.position.set(-c.x, -b.min.y, -c.z + 0.4);   // centrado, rodas no chão
    wrap.updateMatrixWorld(true);
    const win = find(/windows/); let beacon = new THREE.Vector3(0, 3.4, -2.5);
    if (win) { const w = bx.setFromObject(win); w.getCenter(c); beacon.set(c.x, w.max.y + 0.12, c.z); }
    wrap.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
    return fuelTruckTpl = { wrap, beacon };
  }).catch((e) => { console.warn('[caminhão] GLB não carregou, mantendo o provisório', e); return null; });
}
function upgradeFuelTruck(g) {
  const t = fuelTruckTpl; if (!t || g.userData.glb) return;
  const bc = g.userData.beacon;
  for (const ch of g.children.slice()) if (ch !== bc) g.remove(ch);
  g.add(t.wrap.clone(true)); if (bc) bc.position.copy(t.beacon); g.userData.glb = true;
}
function makeFuelTruck() {
  const g = makeFuelTruckProcedural();
  if (fuelTruckTpl) upgradeFuelTruck(g); else loadFuelTruckTpl().then((t) => { if (t) upgradeFuelTruck(g); });
  return g;
}
function addAirportDetails(ap, grp, L, apronU, apronD, apronL) {
  if (typeof osmHas === 'function' && osmHas(ap)) return addOsmDetails(ap, grp, L);   // traçado real (osm-ligacao.js)
  if (!ap.real) {   // sem traçado real: não se inventa taxiway, pátio, terminal nem vagas — fica só a pista real
    if (window.DFS_REAL && DFS_REAL.addOsm) DFS_REAL.addOsm(ap, grp, L);   // luzes/marcas de pista e cerca
    return;
  }
  const wid = ap.wid, len = ap.len, APRON_OFF = ap.off;
  paved.push({ ap, u: apronU, v: wid / 2 + APRON_OFF + 0.5 + apronD / 2, hu: apronL / 2, hv: apronD / 2 });
  // taxiway paralela entre a pista e o pátio, com ligações (conectores) pista ↔ taxiway; o pátio encosta na taxiway
  const tw = ap.tw, tv = wid / 2 + APRON_OFF + 0.5 - tw / 2, tl = len - 80, tex = getTaxiTexture();
  const strip = (w, l, u, v, rotY) => {
    const geo = new THREE.PlaneGeometry(w, l).rotateX(-Math.PI / 2), uv = geo.attributes.uv;
    for (let i = 0; i < uv.count; i++) uv.setY(i, uv.getY(i) * l / 16);
    const m = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ map: tex, roughness: 0.95, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4 }));
    m.position.copy(L(u, v, 0.045)); m.rotation.y = rotY; m.receiveShadow = true; grp.add(m); return m;
  };
  strip(tw, tl, 0, tv, 0); paved.push({ ap, u: 0, v: tv, hu: tl / 2, hv: tw / 2 });
  const cu = len > 700 ? [-len / 2 + 70, 0, len / 2 - 70] : [-len / 2 + 70, len / 2 - 70], cl = tv - tw / 2 - wid / 2 + 1;   // do bordo da pista ao bordo da taxiway
  const lp = [], lc = [], blue = [0.2, 0.4, 1];
  const pushL = (u, v, c) => { const w = L(u, v, 0.35); lp.push(w.x, w.y, w.z); lc.push(c[0], c[1], c[2]); };
  const yellow = new THREE.MeshStandardMaterial({ color: 0xe8c94a, roughness: 0.9 });
  cu.forEach((u, i) => {
    const vc = wid / 2 - 1 + cl / 2;
    strip(tw, cl, u, vc, Math.PI / 2); paved.push({ ap, u, v: vc, hu: tw / 2, hv: cl / 2 });
    for (const dv of [wid / 2 + 7, wid / 2 + 8.6]) {   // marca de espera antes da pista
      const h = new THREE.Mesh(new THREE.PlaneGeometry(0.35, tw).rotateX(-Math.PI / 2), yellow); h.position.copy(L(u, dv, 0.06)); grp.add(h);
    }
    const sign = new THREE.Mesh(new THREE.PlaneGeometry(1.8, 0.9), new THREE.MeshBasicMaterial({ map: signTexture('ABC'[i]), side: THREE.DoubleSide, toneMapped: false }));
    sign.position.copy(L(u + tw / 2 + 4, tv - tw / 2 - 3, 1.2)); grp.add(sign);
    const post = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 1.1, 6), new THREE.MeshStandardMaterial({ color: 0x777777 })); post.position.copy(L(u + tw / 2 + 4, tv - tw / 2 - 3, 0.55)); grp.add(post);
    for (let v = wid / 2 + 4; v < tv - tw / 2; v += 12) { pushL(u - tw / 2 - 0.5, v, blue); pushL(u + tw / 2 + 0.5, v, blue); }
  });
  for (let u = -tl / 2; u <= tl / 2; u += 30) { pushL(u, tv - tw / 2, blue); pushL(u, tv + tw / 2, blue); }
  // postes de luz do pátio
  const nP = Math.max(ap.main ? 6 : 2, Math.round(apronL / 70)), pm = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.12, 0.16, 9, 6).translate(0, 4.5, 0), new THREE.MeshStandardMaterial({ color: 0x666b70 }), nP), m4 = new THREE.Matrix4();
  for (let i = 0; i < nP; i++) {
    const u = apronU - apronL / 2 + 25 + i * (apronL - 50) / Math.max(1, nP - 1), v = wid / 2 + APRON_OFF + 0.5 + apronD - 1, w = L(u, v, 0);
    pm.setMatrixAt(i, m4.makeTranslation(w.x, 0, w.z)); const t = L(u, v, 9.3); lp.push(t.x, t.y, t.z); lc.push(1, 0.93, 0.72);
  }
  pm.castShadow = true; pm.computeBoundingSphere(); grp.add(pm);
  const lg = new THREE.BufferGeometry(); lg.setAttribute('position', new THREE.Float32BufferAttribute(lp, 3)); lg.setAttribute('color', new THREE.Float32BufferAttribute(lc, 3)); grp.add(new THREE.Points(lg, lightsMat));
  // cones, caminhão de combustível e terminal
  const cones = new THREE.InstancedMesh(new THREE.ConeGeometry(0.2, 0.55, 8).translate(0, 0.275, 0), new THREE.MeshStandardMaterial({ color: 0xff6a1a }), 8);
  for (let i = 0; i < 8; i++) { const w = L(apronU - apronL / 2 + 8 + i * 5, wid / 2 + APRON_OFF + 4, 0.04); cones.setMatrixAt(i, m4.makeTranslation(w.x, w.y, w.z)); }
  cones.computeBoundingSphere(); grp.add(cones);
  // marcações do pátio: eixo amarelo, entrada curva até a vaga, barra de parada e via de serviço azul junto aos hangares
  const back = wid / 2 + APRON_OFF + 0.5 + apronD, vS = back - apronD / 2, vLane = wid / 2 + APRON_OFF + 6.5, hl = apronL / 2 - 6;
  const flat = (c, o) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.9, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: o, polygonOffsetUnits: o * 2 });
  const yM = flat(0xe8c94a, -3), bM = flat(0x2a63d6, -2), wM = flat(0xe9eef4, -3);
  const ribbon = (pts, w, mat) => {
    const pos = [], idx = [];
    pts.forEach((q, i) => {
      const a = pts[Math.max(0, i - 1)], b = pts[Math.min(pts.length - 1, i + 1)]; let du = b[0] - a[0], dv = b[1] - a[1]; const l = Math.hypot(du, dv) || 1; du /= l; dv /= l;
      const p1 = L(q[0] - dv * w / 2, q[1] + du * w / 2, 0.07), p2 = L(q[0] + dv * w / 2, q[1] - du * w / 2, 0.07); pos.push(p1.x, p1.y, p1.z, p2.x, p2.y, p2.z);
      if (i < pts.length - 1) { const k = i * 2; idx.push(k, k + 1, k + 2, k + 1, k + 3, k + 2); }
    });
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(pos.map((_, i) => (i % 3 === 1 ? 1 : 0)), 3)); g.setIndex(idx);
    const m = new THREE.Mesh(g, mat); m.receiveShadow = true; grp.add(m);
  };
  const bez = (a, b, c, n = 16) => Array.from({ length: n + 1 }, (_, i) => { const t = i / n, k = 1 - t; return [k * k * a[0] + 2 * k * t * b[0] + t * t * c[0], k * k * a[1] + 2 * k * t * b[1] + t * t * c[1]]; });
  ribbon([[apronU - hl, vLane], [apronU + hl, vLane]], 0.22, yM);
  ribbon([[apronU, vS + 3], [apronU, vS - 2], ...bez([apronU, vS - 2], [apronU, vLane], [apronU + 16, vLane])], 0.22, yM);
  ribbon([[apronU - 4, vS - 4.6], [apronU + 4, vS - 4.6]], 0.4, yM);
  const vr = back - 4.5; ribbon([[apronU - hl - 4, vr], [apronU + hl + 4, vr]], 3.4, bM);
  for (const dv of [-1.6, 1.6]) ribbon([[apronU - hl - 4, vr + dv], [apronU + hl + 4, vr + dv]], 0.15, wM);
  const hg = new THREE.InstancedMesh(new THREE.BoxGeometry(1.6, 0.22, 0.5), new THREE.MeshStandardMaterial({ color: 0x2d3238, emissive: 0x39342a, roughness: 0.6 }), nP);
  for (let i = 0; i < nP; i++) { const u = apronU - apronL / 2 + 25 + i * (apronL - 50) / Math.max(1, nP - 1), w = L(u, back - 1.8, 9.15); hg.setMatrixAt(i, m4.makeTranslation(w.x, w.y, w.z)); }
  hg.computeBoundingSphere(); grp.add(hg);
  // caminhão de abastecimento estacionado na via de serviço, ao lado de um hangar (vai até o avião quando chamado)
  const truck = makeFuelTruck(), hu = ap.main ? apronU + 26 : apronU - 25;
  truck.position.copy(L(hu, vr, 0)); grp.add(truck);
  ap.L = L; ap.truck = { g: truck, u: hu, v: vr, th: 0, home: [hu, vr], hth: 0, beacon: truck.userData.beacon, path: null, fin: null };
  if (ap.main && !ap.real) {
    const tu = apronU + 135, tvv = back + 14.5, wall = new THREE.MeshStandardMaterial({ color: 0xe6e2da, roughness: 0.85 });
    const t1 = new THREE.Mesh(new THREE.BoxGeometry(22, 11, 46).translate(0, 5.5, 0), wall), t2 = new THREE.Mesh(new THREE.BoxGeometry(22.3, 3.6, 46.3).translate(0, 4.6, 0), new THREE.MeshStandardMaterial({ color: 0x6f8aa0, roughness: 0.12, metalness: 0.3 }));
    const t3 = new THREE.Mesh(new THREE.BoxGeometry(23, 0.7, 47).translate(0, 11.3, 0), new THREE.MeshStandardMaterial({ color: 0x3a3d42 }));
    const term = new THREE.Group(); term.add(t1, t2, t3); term.position.copy(L(tu, tvv, 0)); term.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } }); grp.add(term);
    addCollider(ap, 'o terminal', tu, tvv, 23, 11, 12);
  }
  if (window.DFS_REAL) DFS_REAL.add(ap, grp, L, apronU, apronD, apronL);   // luzes de pista, vagas, aviões estacionados (aeroportos-realismo.js)
  if (window.DFS_PATIO) DFS_PATIO.add(ap, grp, L, apronU, apronD, apronL);   // iluminação noturna do pátio (iluminacao-patio.js)
}
