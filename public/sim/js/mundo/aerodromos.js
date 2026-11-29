'use strict';
/* =========================================================================
   AERÓDROMOS
   ========================================================================= */
/* Aeroportos reais do Brasil (pista: designação, rumo magnético, comprimento e largura conforme AIP-Brasil/ANAC).
   Taxiway paralela: largura (tw) e separação eixo da pista ↔ eixo da taxiway (sep) pelo código de referência ICAO/RBAC 154 de cada aeroporto;
   pátio: profundidade (apD) × comprimento (apL). O primeiro da lista é o aeroporto principal (ponto de partida). */
const REAL_AIRPORTS = [
  { code: 'SBGR', name: 'São Paulo/Guarulhos — Gov. André F. Montoro', rwy: '09R/27L', hdg: 90,  len: 3000, wid: 45, sep: 182.5, tw: 23,   apD: 150, apL: 700 },
  { code: 'SBGL', name: 'Rio de Janeiro/Galeão — Antonio Carlos Jobim', rwy: '10/28',   hdg: 100, len: 4000, wid: 45, sep: 182.5, tw: 23,   apD: 140, apL: 650 },
  { code: 'SBBR', name: 'Brasília — Presidente Juscelino Kubitschek',  rwy: '11L/29R', hdg: 110, len: 3300, wid: 45, sep: 182.5, tw: 23,   apD: 120, apL: 500 },
  { code: 'SBSV', name: 'Salvador — Dep. Luís Eduardo Magalhães',      rwy: '10/28',   hdg: 100, len: 3003, wid: 45, sep: 176,   tw: 23,   apD: 110, apL: 420 },
  { code: 'SBSP', name: 'São Paulo/Congonhas',                         rwy: '17R/35L', hdg: 170, len: 1940, wid: 45, sep: 168,   tw: 15,   apD: 90,  apL: 450 },
  { code: 'SBRJ', name: 'Rio de Janeiro/Santos Dumont',                rwy: '02R/20L', hdg: 20,  len: 1323, wid: 42, sep: 168,   tw: 15,   apD: 70,  apL: 280 },
  { code: 'SBBH', name: 'Belo Horizonte/Pampulha — Carlos Drummond de Andrade', rwy: '13/31', hdg: 130, len: 1600, wid: 45, sep: 168, tw: 15, apD: 70, apL: 320 },
  { code: 'SBMT', name: 'São Paulo/Campo de Marte',                    rwy: '12/30',   hdg: 120, len: 1600, wid: 45, sep: 57,    tw: 10.5, apD: 60,  apL: 300 },
  { code: 'SBFN', name: 'Fernando de Noronha — Gov. Carlos Wilson',    rwy: '11/29',   hdg: 110, len: 1845, wid: 45, sep: 168,   tw: 15,   apD: 60,  apL: 200 },
  { code: 'SBJR', name: 'Rio de Janeiro/Jacarepaguá — Roberto Marinho', rwy: '02/20',  hdg: 20,  len: 900,  wid: 30, sep: 52,    tw: 10.5, apD: 100, apL: 470 },
];
function applyRealAirports(list) {   // troca os aeródromos fictícios do world.json pelos reais (posição e cota do terreno continuam as do mundo)
  const order = list.slice().sort((a, b) => (b.main ? 1 : 0) - (a.main ? 1 : 0));   // principal primeiro; os demais na ordem original
  return list.map((a) => {
    const r = REAL_AIRPORTS[order.indexOf(a)];
    const g = r ? { code: r.code, name: r.name, hdg: r.hdg, len: r.len, wid: r.wid, tw: r.tw, off: r.sep - r.wid / 2 - 0.5 + r.tw / 2, apD: r.apD, apL: r.apL }
                : { tw: 12, off: 51.5, apD: a.main ? 40 : 24, apL: a.main ? 320 : 80 };
    const o = { ...a, ...g };
    o.vExt = o.wid / 2 + o.off + 0.5 + o.apD + 70;   // limite lateral (lado do pátio) da área do aeródromo
    return o;
  });
}
/* Aeroporto de Caruaru (SNRU — Oscar Laranjeira): pista 13/31 de 1.803 × 31 m; prédios e modelos 3D do pacote FlyNordeste (assets/snru).
   Posições dos objetos já convertidas para o referencial da pista (u ao longo, v à direita) em assets/snru/snru.json. */
let SNRU = null;   // [objetos, ...GLTF dos 11 modelos] ou null se não carregou
const airports = [];
const colliders = [], papis = [], beacons = [], towerBeacons = [], worldObjs = [];
const lightsMat = new THREE.PointsMaterial({ size: 3.2, sizeAttenuation: false, vertexColors: true, transparent: true, opacity: 0.6, depthWrite: false, toneMapped: false });
const rwNum = (deg) => pad2(Math.round((((deg % 360) + 360) % 360) / 10) || 36);
function localUV(ap, x, z) { const dx = x - ap.x, dz = z - ap.z; return [dx * ap.fx + dz * ap.fz, dx * ap.rx + dz * ap.rz]; }
function runwayAt(x, z) { for (const ap of airports) { const [u, v] = localUV(ap, x, z); if (Math.abs(u) <= ap.len / 2 + 6 && Math.abs(v) <= ap.wid / 2 + 3) return ap; } return null; }
function padAt(x, z) { for (const ap of airports) { const [u, v] = localUV(ap, x, z), pd = ap.pad; if (pd && u >= pd.u0 && u <= pd.u1 && v >= pd.v0 && v <= pd.v1) return ap; if (Math.abs(u) <= ap.len / 2 + 90 && v >= -(ap.wid / 2 + 70) && v <= ap.vExt) return ap; } return null; }
function nearRunway(x, z, m = 0) {
  for (const ap of airports) {
    const [u, v] = localUV(ap, x, z), pd = ap.pad;
    if (pd && u > pd.u0 - m && u < pd.u1 + m && v > pd.v0 - m && v < pd.v1 + m) return true;   // área do traçado real (OSM)
    if (Math.abs(u) < ap.len / 2 + 100 + m && v > -(ap.wid / 2 + 80 + m) && v < ap.vExt + 10 + m) return true;
    if (Math.abs(v) < 70 + m * 0.5 && Math.abs(u) < ap.len / 2 + 900) return true;
  }
  return false;
}
function makeRunwayTexture(numA, numB, len, wid) {
  const cw = 128, ch = 4096, cv = document.createElement('canvas'); cv.width = cw; cv.height = ch;
  const g = cv.getContext('2d'), r = mulberry32(len * 7 + Number(numA));
  g.fillStyle = '#3c3f43'; g.fillRect(0, 0, cw, ch);
  for (let i = 0; i < 26000; i++) { const v = (46 + r() * 34) | 0; g.fillStyle = `rgba(${v},${v},${v + 3},0.55)`; g.fillRect(r() * cw, r() * ch, 1 + r() * 1.5, 1 + r() * 1.5); }
  g.setTransform(cw / wid, 0, 0, ch / len, 0, 0);
  for (let i = 0; i < 16; i++) { g.fillStyle = `rgba(${r() < 0.5 ? '25,25,28' : '95,95,98'},0.12)`; g.fillRect(r() * wid, r() * len, 4 + r() * 10, 20 + r() * 80); }
  g.fillStyle = '#ecebe4';
  g.fillRect(0.6, 0, 0.9, len); g.fillRect(wid - 1.5, 0, 0.9, len);
  for (let y = 95; y < len - 125; y += 50) g.fillRect(wid / 2 - 0.45, y, 0.9, 30);
  const end = (num) => {
    for (let i = 0; i < 90; i++) { const side = r() < 0.5 ? -1 : 1; g.fillStyle = `rgba(12,12,14,${0.12 + r() * 0.2})`; g.fillRect(wid / 2 + side * (1.6 + r() * 1.2) + (r() - 0.5) * 3, len - 120 - r() * 260, 0.35 + r() * 0.3, 8 + r() * 40); }
    g.fillStyle = '#ecebe4';
    const nb = wid >= 28 ? 8 : wid >= 23 ? 6 : 4, side = (wid - 4 - 3) / 2, sp = side / (nb / 2 * 2) * 2, bw = sp * 0.6;
    for (let i = 0; i < nb / 2; i++) { g.fillRect(2 + i * sp + (sp - bw) / 2, len - 36, bw, 30); g.fillRect(wid / 2 + 1.5 + i * sp + (sp - bw) / 2, len - 36, bw, 30); }
    g.save(); g.translate(wid / 2, len - 46); g.scale(1, 2.3); g.font = 'bold 9px Arial, Helvetica, sans-serif'; g.textAlign = 'center'; g.fillText(num, 0, 0); g.restore();
    const aw = Math.max(2.5, wid * 0.12);
    g.fillRect(wid / 2 - wid * 0.3, len - 210, aw, 45); g.fillRect(wid / 2 + wid * 0.3 - aw, len - 210, aw, 45);
    if (len > 900) for (const d of [300, 450, 600]) for (let k = 0; k < 2; k++) { g.fillRect(wid / 2 - wid * 0.32 + k * 2, len - d - 22, 1.1, 22); g.fillRect(wid / 2 + wid * 0.32 - k * 2 - 1.1, len - d - 22, 1.1, 22); }
  };
  end(numA); g.save(); g.translate(wid, len); g.rotate(Math.PI); end(numB); g.restore();
  const tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = MAX_ANISO; return tex;
}
const matConcrete = new THREE.MeshStandardMaterial({ color: 0x9a9c9c, roughness: 0.95, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -2 });
const matRedLight = new THREE.MeshBasicMaterial({ color: 0xff2a1a, toneMapped: false });
function addCollider(ap, name, u, v, hu, hv, top) {
  const x = ap.x + ap.fx * u + ap.rx * v, z = ap.z + ap.fz * u + ap.rz * v;
  colliders.push({ name, x, z, fx: ap.fx, fz: ap.fz, rx: ap.rx, rz: ap.rz, hu, hv, top: ap.elev + top, base: ap.elev - 2, r2: (hu + hv + 10) ** 2 });
}
const windsocks = [];
const B = {};   // modelos do Blender (buildings.glb)
// distância entre o bordo da pista e o pátio (cabe a taxiway paralela): definida por aeroporto em ap.off
function addRealBuildings(ap, grp, L) {
  if (!SNRU) return;
  const [objs, ...gl] = SNRU, DEG_ = Math.PI / 180, solid = new Set([0, 1, 2, 3, 4, 6, 7, 8]);
  const bbs = gl.map((g) => new THREE.Box3().setFromObject(g.scene));
  for (const o of objs) {
    const g = gl[o.m]; if (!g) continue;
    const m = g.scene.clone(true), th = -o.rel * DEG_;
    m.position.copy(L(o.u, o.v, o.y)); m.rotation.y = th; m.scale.setScalar(o.s);
    m.traverse((q) => { if (q.isMesh) { q.castShadow = true; q.receiveShadow = true; } });
    grp.add(m);
    if (solid.has(o.m)) {   // colisão: retângulo da base do modelo, girado para o referencial da pista
      const b = bbs[o.m], c = Math.cos(th), s = Math.sin(th); let u0 = 1e9, u1 = -1e9, v0 = 1e9, v1 = -1e9;
      for (const x of [b.min.x, b.max.x]) for (const z of [b.min.z, b.max.z]) {
        const X = (x * c + z * s) * o.s, Z = (-x * s + z * c) * o.s, uu = o.u - Z, vv = o.v + X;
        u0 = Math.min(u0, uu); u1 = Math.max(u1, uu); v0 = Math.min(v0, vv); v1 = Math.max(v1, vv);
      }
      addCollider(ap, 'um prédio do aeroporto', (u0 + u1) / 2, (v0 + v1) / 2, (u1 - u0) / 2, (v1 - v0) / 2, b.max.y * o.s);
    }
  }
}
function addDisplacedThresholdMark(ap, grp, L) {
  if (!ap.displaced31) return;
  const d = ap.displaced31;
  const u = ap.len / 2 - d;
  const mat = new THREE.MeshBasicMaterial({ color: 0xf0f0e8, toneMapped: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 });
  // Barra transversal da cabeceira deslocada da RWY 31 (112 m).
  const bar = new THREE.Mesh(new THREE.PlaneGeometry(ap.wid - 3, 1.2).rotateX(-Math.PI / 2), mat);
  bar.position.copy(L(u, 0, 0.075)); grp.add(bar);
  // Marcas longitudinais de cabeceira deslocada.
  for (const side of [-1, 1]) {
    const x = side * (ap.wid * 0.22);
    const m = new THREE.Mesh(new THREE.PlaneGeometry(0.55, 12).rotateX(-Math.PI / 2), mat);
    m.position.copy(L(u + 7, x, 0.078)); grp.add(m);
  }
}

function buildAirport(ap) {
  const APRON_OFF = ap.off;
  const grp = new THREE.Group(); grp.position.set(ap.x, ap.elev, ap.z); grp.rotation.y = -ap.h; scene.add(grp); ap.grp = grp;
  const L = (u, v, y = 0) => new THREE.Vector3(v, y, -u);
  const rw = new THREE.Mesh(new THREE.PlaneGeometry(ap.wid, ap.len).rotateX(-Math.PI / 2),
    new THREE.MeshStandardMaterial({ map: makeRunwayTexture(ap.numA, ap.numB, ap.len, ap.wid), roughness: 0.93, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4 }));
  rw.position.y = 0.05; rw.receiveShadow = true; grp.add(rw);
  addDisplacedThresholdMark(ap, grp, L);
  const apronD = ap.apD, apronL = ap.apL, apronU = ap.apU0 ?? (ap.main ? -ap.len / 2 + 170 + apronL / 2 : -ap.len / 4);
  ap.apronU = apronU; ap.apronD = apronD; ap.apronL = apronL;
  const apron = new THREE.Mesh(new THREE.PlaneGeometry(apronD, apronL).rotateX(-Math.PI / 2), matConcrete);
  const osm = typeof osmHas === 'function' && osmHas(ap);   // com traçado real (OSM) o pátio e os prédios genéricos não são criados
  apron.position.copy(L(apronU, ap.wid / 2 + APRON_OFF + 0.5 + apronD / 2, 0.04)); apron.receiveShadow = true; if (!osm) grp.add(apron);
  const place = (src, u, v, rotY, s = 1) => {
    const o = src.clone(true); o.position.copy(L(u, v)); o.rotation.y = rotY; o.scale.setScalar(s);
    o.traverse((m) => { if (m.isMesh) { m.castShadow = true; m.receiveShadow = true; } });
    grp.add(o); return o;
  };
  // hangar do Blender: 32 m de largura (porta voltada para a pista), 26 m de fundo, ~15 m de altura
  const hangar = (u, v, s) => {
    place(B.hangar, u, v, Math.PI / 2, s);
    addCollider(ap, 'um hangar', u, v, 24 * s, 14 * s, 15 * s);
  };
  if (ap.real) addRealBuildings(ap, grp, L);
  else if (osm) { /* prédios reais desenhados por DFS_OSM.build */ }
  else if (ap.main) {
    for (let k = 0; k < 4; k++) hangar(apronU - 130 + k * 52, ap.wid / 2 + APRON_OFF + 0.5 + apronD + 15, 1);
    const tu = apronU + 95, tv = ap.wid / 2 + APRON_OFF + 0.5 + apronD + 21.5;
    place(B.tower, tu, tv, 0);
    const b = new THREE.Mesh(new THREE.SphereGeometry(0.35, 10, 8), matRedLight); b.position.copy(L(tu, tv, 28.6)); grp.add(b); towerBeacons.push(b);
    addCollider(ap, 'a torre de controle', tu, tv, 7.5, 5.5, 29);
  } else hangar(apronU - 25, ap.wid / 2 + APRON_OFF + 0.5 + apronD + 10, 0.62);
  const ws = place(B.windsock, -ap.len / 2 + 120, -(ap.wid / 2 + 28), 0);
  windsocks.push({ pivot: ws, ap });
  const lp = [], lc = [];
  const pushL = (u, v, c) => { const w = L(u, v, 0.5); lp.push(w.x, w.y, w.z); lc.push(c[0], c[1], c[2]); };
  for (let u = -ap.len / 2; u <= ap.len / 2 + 0.1; u += 60) { pushL(u, ap.wid / 2 + 1, [1, 0.9, 0.65]); pushL(u, -ap.wid / 2 - 1, [1, 0.9, 0.65]); }
  for (let v = -ap.wid / 2; v <= ap.wid / 2 + 0.1; v += 2.5) { pushL(-ap.len / 2 - 1, v, [0.3, 1, 0.45]); pushL(ap.len / 2 + 1, v, [0.3, 1, 0.45]); }
  const lg = new THREE.BufferGeometry(); lg.setAttribute('position', new THREE.Float32BufferAttribute(lp, 3)); lg.setAttribute('color', new THREE.Float32BufferAttribute(lc, 3));
  grp.add(new THREE.Points(lg, lightsMat));
  const pm = new THREE.InstancedMesh(new THREE.BoxGeometry(2, 0.9, 0.9), new THREE.MeshBasicMaterial({ toneMapped: false }), 8);
  const dA = Math.min(300, ap.len * 0.3), m4 = new THREE.Matrix4();
  for (let e = 0; e < 2; e++) for (let i = 0; i < 4; i++) {
    const u = e === 0 ? -ap.len / 2 + dA : ap.len / 2 - dA, v = (e === 0 ? -1 : 1) * (ap.wid / 2 + 14 + i * 7);
    const w = L(u, v, 0.6), idx = e * 4 + i;
    pm.setMatrixAt(idx, m4.makeTranslation(w.x, w.y, w.z)); pm.setColorAt(idx, new THREE.Color(1, 1, 1));
    papis.push({ mesh: pm, idx, i, x: ap.x + ap.fx * u + ap.rx * v, z: ap.z + ap.fz * u + ap.rz * v, y: ap.elev + 0.6 });
  }
  pm.computeBoundingSphere(); grp.add(pm);
  // (feixe de luz sobre o aeródromo removido)
  addAirportDetails(ap, grp, L, apronU, apronD, apronL);
}
function updateBeaconColors() { for (const b of beacons) b.mesh.material.color.setHex(b.ap.visited ? 0x47e08a : 0xffc23a); }
