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
  const broadFar = mergeColored([[new THREE.IcosahedronGeometry(3.2, 0).scale(1, 0.95, 1).translate(0, 5.5, 0), 0x4a842f]]);
  // de perto: árvores modeladas no Blender (cores por vértice)
  const fromB = (o) => { if (!o) return null; let g = null; o.traverse((m) => { if (m.isMesh && !g) g = m.geometry; }); if (!g || !g.attributes.color) return null; g = g.clone(); if (!g.attributes.normal) g.computeVertexNormals(); return g; };
  treeGeos = [fromB(B.tree_pine) || pine, fromB(B.tree_broad) || broad, pineFar, broadFar];
  B.houseGeos = [fromB(B.house_a), fromB(B.house_b)].filter(Boolean);
  treeMat = new THREE.MeshLambertMaterial({ vertexColors: true });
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
  const geos = B.houseGeos && B.houseGeos.length ? B.houseGeos : [houseGeo];
  const hmat = new THREE.MeshLambertMaterial({ vertexColors: true });
  geos.forEach((geo, gi) => {
    const mine = mats.filter((_, i) => i % geos.length === gi);
    if (!mine.length) return;
    const im = new THREE.InstancedMesh(geo, hmat, mine.length);
    mine.forEach((m, i) => { im.setMatrixAt(i, m); im.setColorAt(i, tints[(i + gi) % tints.length]); });
    im.castShadow = true; im.receiveShadow = true; im.computeBoundingSphere(); scene.add(im); worldObjs.push(im);
  });
}
const CLOUD_S = 2.2, CLOUD_PER = 50000 * CLOUD_S;   // escala dos cúmulos e período da repetição (m)
const cloudMat = new THREE.MeshLambertMaterial({ color: 0xffffff, emissive: 0x7083a0, emissiveIntensity: 0.3 });
const cloudWrap = { value: new THREE.Vector2() };
cloudMat.onBeforeCompile = (sh) => {   // as nuvens se repetem em torno da câmera: cobrem qualquer região do mapa
  sh.uniforms.uCloudCam = cloudWrap;
  sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nuniform vec2 uCloudCam;').replace('#include <project_vertex>', `vec4 mvPosition = vec4( transformed, 1.0 );
#ifdef USE_INSTANCING
  mvPosition = instanceMatrix * mvPosition;
#endif
  vec4 wpos = modelMatrix * mvPosition;
  wpos.xz = uCloudCam + mod(wpos.xz - uCloudCam + ${CLOUD_PER / 2}.0, ${CLOUD_PER}.0) - ${CLOUD_PER / 2}.0;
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
  cloudMesh = new THREE.InstancedMesh(new THREE.SphereGeometry(1, 7, 5), cloudMat, puffs.length);
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), col = new THREE.Color();
  puffs.forEach(([x, y, z, s], i) => {
    q.setFromAxisAngle(UP, r() * Math.PI);
    cloudMesh.setMatrixAt(i, m.compose(new THREE.Vector3(x, y, z), q, new THREE.Vector3(s, s * 0.6, s)));
    cloudMesh.setColorAt(i, col.setScalar(shade[i]));
  });
  cloudMesh.scale.setScalar(CLOUD_S); cloudMesh.frustumCulled = false; scene.add(cloudMesh); cloudPuffs = puffs;
}
