'use strict';
/* =========================================================================
   CIDADES E RODOVIAS (procedurais, sobre o terreno existente)
   ========================================================================= */
const roads = [];
let cityMat = null;
function makeFacadeTextures() {
  const S = 256, a = document.createElement('canvas'), b = document.createElement('canvas'); a.width = a.height = b.width = b.height = S;
  const g = a.getContext('2d'), e = b.getContext('2d'), r = mulberry32(31);
  g.fillStyle = '#d2cec4'; g.fillRect(0, 0, S, S); e.fillStyle = '#000'; e.fillRect(0, 0, S, S);
  for (let j = 0; j < 4; j++) for (let i = 0; i < 4; i++) {
    const x = i * 64 + 12, y = j * 64 + 14;
    const gr = g.createLinearGradient(0, y, 0, y + 34); gr.addColorStop(0, '#5c7a94'); gr.addColorStop(1, '#2f4558');
    g.fillStyle = gr; g.fillRect(x, y, 40, 34);
    if (r() < 0.42) { e.fillStyle = r() < 0.5 ? '#ffd98c' : '#fff0c4'; e.fillRect(x, y, 40, 34); }
  }
  const mk = (cv, srgb) => { const t = new THREE.CanvasTexture(cv); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = MAX_ANISO; if (srgb) t.colorSpace = THREE.SRGBColorSpace; return t; };
  return [mk(a, true), mk(b, true)];
}
function buildCities() {
  const list = W.villages.filter((v) => v.tall !== false).sort((p, q) => q.n - p.n).slice(0, 4);
  const r = mulberry32(909), mats = [], cols = [];
  const tints = [0xffffff, 0xe9e2d3, 0xd3dde8, 0xeadad0].map((h) => new THREE.Color(h));
  for (const v of list) {
    v.city = true;
    const R = Math.min(v.r || 400, 500);
    for (let gx = -R; gx <= R; gx += 46) for (let gz = -R; gz <= R; gz += 46) {
      const x = v.x + gx + (r() - 0.5) * 14, z = v.z + gz + (r() - 0.5) * 14, d = Math.hypot(gx, gz) / R;
      if (d > 1 || r() < 0.22) continue;
      const w = 14 + r() * 18, dp = 14 + r() * 18;
      let hmin = 1e9, hmax = -1e9, bad = false;
      for (const [ox, oz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
        const px = x + ox * w / 2, pz = z + oz * dp / 2, h = heightAt(px, pz);
        if (h < 2 || waterAt(px, pz, h) > -Infinity) bad = true; hmin = Math.min(hmin, h); hmax = Math.max(hmax, h);
      }
      if (bad || hmax - hmin > 3 || nearRunway(x, z, 60)) continue;
      const H = 9 + Math.pow(1 - d, 1.6) * (35 + r() * 90) + r() * 8, total = H + (hmax - hmin) + 2;
      mats.push(new THREE.Matrix4().compose(new THREE.Vector3(x, hmin - 2, z), new THREE.Quaternion(), new THREE.Vector3(w, total, dp)));
      cols.push(tints[(r() * tints.length) | 0]);
      colliders.push({ name: 'um prédio', x, z, fx: 1, fz: 0, rx: 0, rz: 1, hu: w / 2, hv: dp / 2, top: hmin - 2 + total, base: hmin - 4, r2: (w + dp + 10) ** 2 });
    }
  }
  if (!mats.length) return;
  const [map, em] = makeFacadeTextures();
  cityMat = new THREE.MeshLambertMaterial({ map, emissiveMap: em, emissive: 0xffffff, emissiveIntensity: 0 });
  cityMat.onBeforeCompile = (sh) => {   // janelas em escala real (4 m × 3,6 m), independente do tamanho do prédio
    sh.vertexShader = sh.vertexShader.replace('#include <uv_vertex>', `#include <uv_vertex>
      { vec3 sc = vec3(length(instanceMatrix[0].xyz), length(instanceMatrix[1].xyz), length(instanceMatrix[2].xyz)); vec2 q;
        if (abs(normal.y) > 0.5) q = vec2(0.02);
        else if (abs(normal.x) > 0.5) q = vec2(position.z * sc.z, position.y * sc.y) / vec2(16.0, 14.4);
        else q = vec2(position.x * sc.x, position.y * sc.y) / vec2(16.0, 14.4);
        vMapUv = q; vEmissiveMapUv = q; }`);
  };
  const im = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0), cityMat, mats.length);
  mats.forEach((m, i) => { im.setMatrixAt(i, m); im.setColorAt(i, cols[i]); });
  im.castShadow = true; im.receiveShadow = true; im.computeBoundingSphere(); scene.add(im); worldObjs.push(im);
}
function buildRoads() {
  const nodes = [...W.villages.map((v) => ({ x: v.x, z: v.z })), ...airports.map((a) => ({ x: a.x, z: a.z }))];
  const edges = new Set(), pairs = [];
  nodes.forEach((a, i) => {
    nodes.map((b, j) => ({ j, d: i === j ? 1e9 : Math.hypot(a.x - b.x, a.z - b.z) })).sort((p, q) => p.d - q.d).slice(0, 2).forEach(({ j, d }) => {
      const k = Math.min(i, j) + '-' + Math.max(i, j); if (d < 9000 && !edges.has(k)) { edges.add(k); pairs.push([i, j]); }
    });
  });
  const cv = document.createElement('canvas'); cv.width = 64; cv.height = 128; const g = cv.getContext('2d');
  g.fillStyle = '#3b3d40'; g.fillRect(0, 0, 64, 128); g.fillStyle = '#d9d6c8'; g.fillRect(4, 0, 2, 128); g.fillRect(58, 0, 2, 128); g.fillStyle = '#e8c94a'; g.fillRect(31, 0, 2, 44);
  const tex = new THREE.CanvasTexture(cv); tex.wrapS = tex.wrapT = THREE.RepeatWrapping; tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = MAX_ANISO;
  const mat = new THREE.MeshLambertMaterial({ map: tex });
  pairs.forEach(([i, j], n) => {
    const A = nodes[i], Bn = nodes[j], dx = Bn.x - A.x, dz = Bn.z - A.z, L = Math.hypot(dx, dz), px = -dz / L, pz = dx / L, N = Math.ceil(L / 24), amp = Math.min(150, L * 0.04);
    const pos = [], uv = [], idx = []; let run = [], dist = 0;
    const flush = () => {
      if (run.length >= 2) {
        const base = pos.length / 3;
        for (let k = 0; k < run.length; k++) {
          const a = run[Math.max(0, k - 1)], b = run[Math.min(run.length - 1, k + 1)], tx = b.x - a.x, tz = b.z - a.z, tl = Math.hypot(tx, tz) || 1, nx = -tz / tl * 3.6, nz = tx / tl * 3.6;
          const p = run[k];
          pos.push(p.x - nx, heightAt(p.x - nx, p.z - nz) + 0.35, p.z - nz, p.x + nx, heightAt(p.x + nx, p.z + nz) + 0.35, p.z + nz);
          uv.push(0, p.d / 12, 1, p.d / 12);
          if (k) { const q = base + k * 2; idx.push(q - 2, q - 1, q, q - 1, q + 1, q); }
        }
      }
      run = [];
    };
    for (let k = 0; k <= N; k++) {
      const t = k / N, off = noise(t * L * 0.0012 + n * 13.7, n * 7.1) * amp * Math.sin(Math.PI * t), x = A.x + dx * t + px * off, z = A.z + dz * t + pz * off, h = heightAt(x, z);
      if (k) dist += L / N;
      if (h < 2 || waterAt(x, z, h) > -Infinity || nearRunway(x, z, 0)) flush(); else run.push({ x, z, d: dist });
    }
    flush();
    if (!idx.length) return;
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    geo.setIndex(idx); geo.computeVertexNormals(); geo.computeBoundingSphere();
    const mesh = new THREE.Mesh(geo, mat); mesh.receiveShadow = true; scene.add(mesh);
    roads.push({ mesh, cx: geo.boundingSphere.center.x, cz: geo.boundingSphere.center.z, rad: geo.boundingSphere.radius });
  });
}
function updateRoads(cp) {   // só desenha rodovias próximas; de longe sobe um pouco porque o terreno distante é menos detalhado
  for (const r of roads) {
    const d = Math.hypot(cp.x - r.cx, cp.z - r.cz) - r.rad;
    r.mesh.visible = d < 7000; r.mesh.position.y = d > 0 ? d * 0.0008 : 0;
  }
}
