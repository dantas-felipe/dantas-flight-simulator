'use strict';
/* =========================================================================
   ÁRVORES (instanciadas por células perto da câmera) E CASAS
   ========================================================================= */
function mergeColored(parts) {
  const list = parts.map(([geo, color]) => [geo.index ? geo.toNonIndexed() : geo, new THREE.Color(color)]);
  const total = list.reduce((s, [g]) => s + g.attributes.position.count, 0);
  const pos = new Float32Array(total * 3), nor = new Float32Array(total * 3), col = new Float32Array(total * 3);
  let o = 0;
  for (const [g, c] of list) {
    const n = g.attributes.position.count;
    pos.set(g.attributes.position.array, o * 3); nor.set(g.attributes.normal.array, o * 3);
    for (let i = 0; i < n; i++) { col[(o + i) * 3] = c.r; col[(o + i) * 3 + 1] = c.g; col[(o + i) * 3 + 2] = c.b; }
    o += n;
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.BufferAttribute(pos, 3)); out.setAttribute('normal', new THREE.BufferAttribute(nor, 3)); out.setAttribute('color', new THREE.BufferAttribute(col, 3));
  return out;
}
let treeGeos = null, treeMat = null, houseGeo = null;
const TREE_TIME = { value: 0 }, TREE_WIND = { value: 0.3 };   // relógio e força do vento para o balanço das árvores
function makeTreeGeos() {
  const pine = mergeColored([
    [new THREE.CylinderGeometry(0.2, 0.32, 3, 5, 1, true).translate(0, 1.5, 0), 0x5b3f28],
    [new THREE.ConeGeometry(2.6, 5.0, 7, 1, true).translate(0, 4.6, 0), 0x2b5226],
    [new THREE.ConeGeometry(2.1, 4.4, 7, 1, true).translate(0, 7.0, 0), 0x2f5a2a],
    [new THREE.ConeGeometry(1.4, 3.6, 7, 1, true).translate(0, 9.4, 0), 0x356330],
  ]);
  const broad = mergeColored([
    [new THREE.CylinderGeometry(0.24, 0.38, 3.4, 5, 1, true).translate(0, 1.7, 0), 0x5b3f28],
    [new THREE.IcosahedronGeometry(2.9, 0).scale(1, 0.85, 1).translate(0, 5.3, 0), 0x46802f],
    [new THREE.IcosahedronGeometry(2.1, 0).translate(1.1, 6.5, 0.6), 0x528c36],
  ]);
  // versões distantes (bem simples)
  const pineFar = mergeColored([[new THREE.ConeGeometry(2.4, 10.5, 5, 1, true).translate(0, 5.6, 0), 0x2d5628]]);
  const broadFar = mergeColored([[new THREE.OctahedronGeometry(3.4, 0).scale(1, 0.9, 1).translate(0, 5.5, 0), 0x4a842f]]);   // OTIMIZAÇÃO: 8 triângulos em vez de 20 (a árvore ocupa poucos pixels a mais de 1 km)
  // de perto: árvores modeladas no Blender (cores por vértice)
  const fromB = (o) => { if (!o) return null; let g = null; o.traverse((m) => { if (m.isMesh && !g) g = m.geometry; }); if (!g || !g.attributes.color) return null; g = g.clone(); if (!g.attributes.normal) g.computeVertexNormals(); return g; };
  treeGeos = [fromB(B.tree_pine) || pine, fromB(B.tree_broad) || broad, pineFar, broadFar];
  B.houseGeos = [fromB(B.house_a), fromB(B.house_b)].filter(Boolean);
  treeMat = new THREE.MeshLambertMaterial({ vertexColors: true });
  treeMat.onBeforeCompile = (sh) => {   // realismo: copas balançam com o vento e cada árvore tem um tom de verde próprio
    sh.uniforms.uTreeTime = TREE_TIME; sh.uniforms.uTreeWind = TREE_WIND;
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nuniform float uTreeTime; uniform float uTreeWind;')
      .replace('#include <color_vertex>', `#include <color_vertex>
#if defined(USE_COLOR) && defined(USE_INSTANCING)
  { vec3 ip = instanceMatrix[3].xyz; float hsh = fract(sin(dot(ip.xz, vec2(12.9898, 78.233))) * 43758.5453);
    vColor.rgb *= vec3(0.84 + 0.30 * hsh, 0.88 + 0.22 * fract(hsh * 7.31), 0.82 + 0.26 * fract(hsh * 3.17)); }
#endif`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
#ifdef USE_INSTANCING
  { vec3 ip2 = instanceMatrix[3].xyz; float ph = ip2.x * 0.045 + ip2.z * 0.037; float k = clamp(position.y / 9.0, 0.0, 1.4); k *= k;
    float sw = sin(uTreeTime * 1.6 + ph) * 0.65 + sin(uTreeTime * 2.9 + ph * 1.7) * 0.35;
    transformed.x += sw * k * (0.05 + 0.20 * uTreeWind); transformed.z += sw * 0.6 * k * (0.05 + 0.20 * uTreeWind); }
#endif`);
  };
  houseGeo = mergeColored([
    [new THREE.BoxGeometry(7, 4, 9).translate(0, 2, 0), 0xf1ead8],
    [new THREE.ConeGeometry(5.6, 3.2, 4).rotateY(Math.PI / 4).scale(1, 1, 1.35).translate(0, 5.6, 0), 0xb4532f],
    [new THREE.BoxGeometry(0.2, 1.4, 1.5).translate(3.55, 1.8, 2), 0x3d5a78], [new THREE.BoxGeometry(0.2, 1.4, 1.5).translate(-3.55, 1.8, -2), 0x3d5a78],
    [new THREE.BoxGeometry(1.4, 2.2, 0.2).translate(0, 1.1, 4.55), 0x6b4a2f],
  ]);
}
function forestAt(x, z) {
  const n = W.n, gx = clamp(Math.round((x + HALF) / CELL), 0, n - 1), gz = clamp(Math.round((z + HALF) / CELL), 0, n - 1);
  return W.forest[gz * n + gx] / 255;
}
const TREE_CELL = 800, TREE_NEAR = 1000;
let TREE_R = 2600;
const treeCells = new Map();
function buildTreeCell(ci, cj) {
  const r = mulberry32(ci * 73856093 ^ cj * 19349663);
  const x0 = -HALF + ci * TREE_CELL, z0 = -HALF + cj * TREE_CELL;
  const buckets = [[], []], m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), p = new THREE.Vector3();
  for (let k = 0; k < 1200; k++) {
    const x = x0 + r() * TREE_CELL, z = z0 + r() * TREE_CELL, f = forestAt(x, z), dice = r();
    if (dice > f * 0.95 + 0.012) continue;
    const h = heightAt(x, z);
    if (h < 2 || h > 1700 || waterAt(x, z, h) > -Infinity || nearRunway(x, z, 30)) continue;
    const sl = Math.abs(heightAt(x + 8, z) - h) + Math.abs(heightAt(x, z + 8) - h);
    if (sl > 9) continue;
    const type = r() < 0.12 ? 0 : 1, sc = 0.7 + r() * 0.8;
    q.setFromAxisAngle(UP, r() * Math.PI * 2); s.set(sc, sc * (0.85 + r() * 0.35), sc); p.set(x, h - 0.3, z);
    buckets[type].push(m4.compose(p, q, s).clone(), 0.78 + r() * 0.4);
  }
  const group = new THREE.Group(), col = new THREE.Color();
  group.userData.near = []; group.userData.far = [];
  for (let t = 0; t < 2; t++) {
    const b = buckets[t]; if (!b.length) continue;
    for (const lod of [0, 1]) {
      const im = new THREE.InstancedMesh(treeGeos[t + lod * 2], treeMat, b.length / 2);
      for (let i = 0; i < b.length; i += 2) { im.setMatrixAt(i / 2, b[i]); const tt = b[i + 1]; im.setColorAt(i / 2, col.setRGB(tt, tt, tt * 0.92)); }
      im.receiveShadow = lod === 0; im.computeBoundingSphere(); group.add(im);
      group.userData[lod ? 'far' : 'near'].push(im);
    }
  }
  scene.add(group);
  return group;
}
function updateTrees(cam, budget = 2) {
  const ci0 = Math.floor((cam.x + HALF) / TREE_CELL), cj0 = Math.floor((cam.z + HALF) / TREE_CELL), R = Math.ceil(TREE_R / TREE_CELL);
  const want = [];
  for (let j = cj0 - R; j <= cj0 + R; j++) for (let i = ci0 - R; i <= ci0 + R; i++) {
    if (i < 0 || j < 0 || i >= W.size / TREE_CELL || j >= W.size / TREE_CELL) continue;
    const cx = -HALF + (i + 0.5) * TREE_CELL, cz = -HALF + (j + 0.5) * TREE_CELL, d = Math.hypot(cx - cam.x, cz - cam.z);
    if (d < TREE_R) want.push([d, i, j]);
  }
  want.sort((a, b) => a[0] - b[0]);
  const keep = new Set();
  for (const [d, i, j] of want) {
    const k = i + ',' + j; keep.add(k);
    let g = treeCells.get(k);
    if (!g && budget > 0) { g = buildTreeCell(i, j); treeCells.set(k, g); budget--; }
    if (g) {
      const nearC = d < TREE_NEAR;
      for (const im of g.userData.near) { im.visible = nearC; im.castShadow = d < 600; }
      for (const im of g.userData.far) im.visible = !nearC;
    }
  }
  for (const [k, g] of treeCells) {
    if (keep.has(k)) continue;
    const [i, j] = k.split(',').map(Number), cx = -HALF + (i + 0.5) * TREE_CELL, cz = -HALF + (j + 0.5) * TREE_CELL;
    if (Math.hypot(cx - cam.x, cz - cam.z) > TREE_R + 800) { scene.remove(g); g.children.forEach((im) => im.dispose()); treeCells.delete(k); }
  }
}
function buildHouses() {
  const mats = [], tints = [0xffffff, 0xfff1d6, 0xe3eefb, 0xffe2d6, 0xeef6e2, 0xfff9c9].map((h) => new THREE.Color(h));
  const r = mulberry32(5);
  for (const v of W.villages) {
    if (v.city) continue;   // nas cidades os prédios substituem as casas
    let made = 0;
    for (let t = 0; t < v.n * 30 && made < v.n; t++) {
      const a = r() * Math.PI * 2, d = Math.sqrt(r()) * v.r, x = v.x + Math.cos(a) * d, z = v.z + Math.sin(a) * d, h = heightAt(x, z);
      if (h < 2 || waterAt(x, z, h) > -Infinity || nearRunway(x, z, 20)) continue;
      if (Math.abs(heightAt(x + 6, z) - h) + Math.abs(heightAt(x, z + 6) - h) > 2.5) continue;
      const sc = 0.85 + r() * 0.5;
      mats.push(new THREE.Matrix4().compose(new THREE.Vector3(x, h - 0.25, z), new THREE.Quaternion().setFromAxisAngle(UP, Math.round(r() * 4) * Math.PI / 2 + (r() - 0.5) * 0.3), new THREE.Vector3(sc, sc, sc)));
      made++;
    }
  }
  // OTIMIZAÇÃO: antes todas as casas do mundo (~3.800) eram UM InstancedMesh por modelo, com uma única esfera de colisão
  // do mundo inteiro: nunca era descartado pelo frustum e desenhava (e projetava sombra) tudo, a cada quadro.
  // Agora as casas são agrupadas em células espaciais (HOUSE_CELL); cada célula tem a própria esfera, então a GPU só recebe
  // o que está no campo de visão, e updateHouses() esconde as células distantes e desliga a sombra das que estão longe do avião.
  const geos = B.houseGeos && B.houseGeos.length ? B.houseGeos : [houseGeo];
  const hmat = new THREE.MeshLambertMaterial({ vertexColors: true });
  houseChunks.length = 0;
  const cells = new Map();
  mats.forEach((m, i) => {
    const gi = i % geos.length, cx = Math.floor((m.elements[12] + HALF) / HOUSE_CELL), cz = Math.floor((m.elements[14] + HALF) / HOUSE_CELL), key = gi + ':' + cx + ':' + cz;
    let c = cells.get(key); if (!c) cells.set(key, c = { gi, list: [] });
    c.list.push([m, i]);
  });
  for (const { gi, list } of cells.values()) {
    const im = new THREE.InstancedMesh(geos[gi], hmat, list.length);
    list.forEach(([m, i], k) => { im.setMatrixAt(k, m); im.setColorAt(k, tints[(i + gi) % tints.length]); });
    im.castShadow = true; im.receiveShadow = true; im.computeBoundingSphere(); scene.add(im); worldObjs.push(im);
    // versão simples (parede + telhado, 16 triângulos) para as células distantes: a casa de 140 triângulos não se distingue dela a mais de ~1,3 km
    const far = new THREE.InstancedMesh(houseFarGeo(), hmat, list.length); far.instanceMatrix.array.set(im.instanceMatrix.array); far.instanceColor = im.instanceColor;
    far.receiveShadow = true; far.visible = false; far.computeBoundingSphere(); scene.add(far); worldObjs.push(far);
    const bs = im.boundingSphere; houseChunks.push({ im, far, x: bs.center.x, z: bs.center.z, r: bs.radius });
  }
}
let _houseFarGeo = null;
function houseFarGeo() {
  return _houseFarGeo || (_houseFarGeo = mergeColored([
    [new THREE.BoxGeometry(7, 4, 9).translate(0, 2, 0), 0xf1ead8],
    [new THREE.ConeGeometry(5.6, 3.2, 4, 1, true).rotateY(Math.PI / 4).scale(1, 1, 1.35).translate(0, 5.6, 0), 0xb4532f],
  ]));
}
const HOUSE_CELL = 1500, HOUSE_DRAW = 9000, HOUSE_SHADOW = 450, HOUSE_LOD = 1400;
const houseChunks = [];
let houseT = 0;
function updateHouses(cp, dt) {   // alcance de desenho e de sombra das casas (chamado ~4×/s)
  if ((houseT -= dt) > 0) return; houseT = 0.25;
  for (const c of houseChunks) {
    const d = Math.hypot(c.x - cp.x, c.z - cp.z) - c.r;
    const vis = d < HOUSE_DRAW, nearV = vis && d < HOUSE_LOD, farV = vis && !nearV;
    if (c.im.visible !== nearV) c.im.visible = nearV;
    if (c.far.visible !== farV) c.far.visible = farV;
    const sh = d < HOUSE_SHADOW; if (c.im.castShadow !== sh) c.im.castShadow = sh;
  }
}
const CLOUD_S = 2.2, CLOUD_PER = 50000 * CLOUD_S;   // escala dos cúmulos e período da repetição (m)
const cloudMat = new THREE.MeshLambertMaterial({ color: 0xffffff, emissive: 0x7083a0, emissiveIntensity: 0.3 });
const cloudWrap = { value: new THREE.Vector2() };
cloudMat.onBeforeCompile = (sh) => {   // CORREÇÃO: 50000*2.2 = 110000.00000000001 em JS gerava "55000.00000000001.0" no GLSL e o shader não compilava (cúmulos 3D nunca apareciam); agora usa toFixed(1)
  // as nuvens se repetem em torno da câmera: cobrem qualquer região do mapa
  sh.uniforms.uCloudCam = cloudWrap;
  sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nuniform vec2 uCloudCam;').replace('#include <project_vertex>', `vec4 mvPosition = vec4( transformed, 1.0 );
#ifdef USE_INSTANCING
  mvPosition = instanceMatrix * mvPosition;
#endif
  vec4 wpos = modelMatrix * mvPosition;
  #ifdef USE_INSTANCING
    vec4 cWorld = modelMatrix * (instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0));
  #else
    vec4 cWorld = modelMatrix * vec4(0.0, 0.0, 0.0, 1.0);
  #endif
  vec2 cWrap = uCloudCam + mod(cWorld.xz - uCloudCam + ${(CLOUD_PER / 2).toFixed(1)}, ${CLOUD_PER.toFixed(1)}) - ${(CLOUD_PER / 2).toFixed(1)};
  wpos.xz += cWrap - cWorld.xz;   // a repetição é por nuvem (centro), nunca por vértice: sem triângulos esticados
  mvPosition = viewMatrix * wpos;
  gl_Position = projectionMatrix * mvPosition;`);
};
let cloudMesh = null, cloudPuffs = [];
function buildClouds() {
  // cúmulos: base achatada, topo em cúpula, puffs menores e mais claros no alto (sombreamento por instância)
  const puffs = [], shade = [], r = mulberry32(77);
  for (let c = 0; c < 520; c++) {
    const cx = (r() - 0.5) * 50000, cz = (r() - 0.5) * 50000, cy = r() * 40, n = 8 + ((r() * 8) | 0), base = 55 + r() * 80;   // y relativo à base (comum a todos os cúmulos)
    for (let i = 0; i < n; i++) {
      const a = r() * Math.PI * 2, d = Math.sqrt(r()) * base * 1.7, dome = 1 - d / (base * 1.7);
      const s = base * (0.5 + 0.6 * dome + r() * 0.25), hy = dome * base * 0.9 * r();
      puffs.push([cx + Math.cos(a) * d * 1.5, cy + hy, cz + Math.sin(a) * d, s]);
      shade.push(0.7 + 0.3 * clamp(hy / (base * 0.5), 0, 1));
    }
  }
  // OTIMIZAÇÃO: antes eram ~6.000 esferas num único InstancedMesh sem frustum culling (o mundo inteiro, ~340 mil triângulos, todo quadro).
  // Agora os puffs ficam em células espaciais (CLOUD_GRID × CLOUD_GRID) e updateCloudCells() só liga as células que estão dentro
  // do alcance da névoa e do campo de visão. O resultado na tela é o mesmo (o que sai do campo/da névoa nunca aparecia).
  const geo = new THREE.SphereGeometry(1, 7, 5), m = new THREE.Matrix4(), q = new THREE.Quaternion(), col = new THREE.Color(), pv = new THREE.Vector3(), sv = new THREE.Vector3();
  const SPAN = 50000 + 2 * 600, cw = SPAN / CLOUD_GRID, cells = new Map();
  puffs.forEach((pf, i) => {
    q.setFromAxisAngle(UP, r() * Math.PI);   // mesma sequência aleatória de antes: o céu fica idêntico
    const gx = clamp(Math.floor((pf[0] + SPAN / 2) / cw), 0, CLOUD_GRID - 1), gz = clamp(Math.floor((pf[2] + SPAN / 2) / cw), 0, CLOUD_GRID - 1), key = gz * CLOUD_GRID + gx;
    let c = cells.get(key); if (!c) cells.set(key, c = { items: [] });
    c.items.push({ pf, qx: q.x, qy: q.y, qz: q.z, qw: q.w, shade: shade[i] });
  });
  cloudMesh = new THREE.Group(); cloudMesh.scale.setScalar(CLOUD_S); cloudMesh.userData.cells = []; cloudMesh.userData.total = puffs.length; cloudMesh.userData.cnt = puffs.length;
  Object.defineProperty(cloudMesh, 'count', { get() { return this.userData.cnt; }, set(v) { this.userData.cnt = v; } });   // compatível com o código antigo: nº de puffs ativos no total
  for (const { items } of cells.values()) {
    const im = new THREE.InstancedMesh(geo, cloudMat, items.length);
    let sx = 0, sy = 0, sz = 0; for (const it of items) { sx += it.pf[0]; sy += it.pf[1]; sz += it.pf[2]; }
    const cx = sx / items.length, cy = sy / items.length, cz = sz / items.length; let rad = 0;
    items.forEach((it, k) => {
      const [x, y, z, s] = it.pf; q.set(it.qx, it.qy, it.qz, it.qw);
      im.setMatrixAt(k, m.compose(pv.set(x, y, z), q, sv.set(s, s * 0.6, s))); im.setColorAt(k, col.setScalar(it.shade));
      rad = Math.max(rad, Math.hypot(x - cx, y - cy, z - cz) + s * 1.05);
    });
    im.frustumCulled = false; cloudMesh.add(im);
    cloudMesh.userData.cells.push({ im, n: items.length, x: cx, y: cy, z: cz, r: rad, puffs: items.map((it) => it.pf) });
  }
  scene.add(cloudMesh); cloudPuffs = puffs;
}
const CLOUD_GRID = 8;
const _cfr = new THREE.Frustum(), _cpm = new THREE.Matrix4(), _csp = new THREE.Sphere();
function updateCloudCells(cp, ox, lowAlt, oz) {   // liga só as células de cúmulos que aparecem (alcance da névoa + campo de visão)
  const S = CLOUD_S, cells = cloudMesh.userData.cells, frac = cloudMesh.userData.total ? cloudMesh.userData.cnt / cloudMesh.userData.total : 0, far = scene.fog.far;
  camera.updateMatrixWorld(); _cpm.multiplyMatrices(camera.projectionMatrix, _cpm.copy(camera.matrixWorld).invert()); _cfr.setFromProjectionMatrix(_cpm);
  for (const c of cells) {
    const n = Math.ceil(frac * c.n); let vis = n > 0;
    if (vis) {
      let dx = ox + c.x * S - cp.x, dz = oz + c.z * S - cp.z; dx -= CLOUD_PER * Math.round(dx / CLOUD_PER); dz -= CLOUD_PER * Math.round(dz / CLOUD_PER);
      const dy = lowAlt + c.y * S - cp.y, rad = c.r * S;
      vis = Math.hypot(dx, dz) - rad < far && _cfr.intersectsSphere(_csp.set(_cv.set(cp.x + dx, cp.y + dy, cp.z + dz), rad));
    }
    if (c.im.visible !== vis) c.im.visible = vis;
    if (vis && c.im.count !== n) c.im.count = n;
  }
}
const _cv = new THREE.Vector3();
