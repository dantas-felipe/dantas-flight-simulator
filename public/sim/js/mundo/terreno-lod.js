'use strict';
/* =========================================================================
   TERRENO: QUADTREE COM NÍVEIS DE DETALHE (LOD)
   ========================================================================= */
let terrainMat = null;
const T_RES = 32, T_MAXL = 7;          // uma folha extra para reduzir a escala de detalhe perto da aeronave
const tCache = new Map(); const tGroup = new THREE.Group(); scene.add(tGroup);
let tFrame = 0;
function makeDetailTexture() {
  const S = 256, c = document.createElement('canvas'); c.width = c.height = S;
  const g = c.getContext('2d'), img = g.createImageData(S, S), n1 = makeSimplex(11), n2 = makeSimplex(12);
  const tile = (nf, x, y, f) => {   // ruído periódico por mistura bilinear das 4 cópias
    const u = x / S, v = y / S;
    const a = nf(x * f / S * 8, y * f / S * 8), b = nf((x - S) * f / S * 8, y * f / S * 8);
    const cc = nf(x * f / S * 8, (y - S) * f / S * 8), d = nf((x - S) * f / S * 8, (y - S) * f / S * 8);
    return lerp(lerp(a, b, u), lerp(cc, d, u), v);
  };
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const r = 0.5 + 0.35 * tile(n1, x, y, 1) + 0.15 * tile(n1, x, y, 3);
    const gg = 0.5 + 0.3 * tile(n2, x, y, 2) + 0.2 * tile(n2, x, y, 6);
    const o = (y * S + x) * 4; img.data[o] = clamp(r, 0, 1) * 255; img.data[o + 1] = clamp(gg, 0, 1) * 255; img.data[o + 2] = 128; img.data[o + 3] = 255;
  }
  g.putImageData(img, 0, 0);
  const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = MAX_ANISO; return t;
}
function makeTerrainMaterial(colorTex) {
  const m = new THREE.MeshStandardMaterial({ map: colorTex, roughness: 0.97, metalness: 0, side: THREE.DoubleSide });
  const detail = makeDetailTexture();
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uDetail = { value: detail };
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vWPos;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvWPos = (modelMatrix * vec4(position, 1.0)).xyz;');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vWPos;\nuniform sampler2D uDetail;')
      .replace('#include <map_fragment>', `#include <map_fragment>
        float dCam = length(vWPos - cameraPosition);
        float d1 = texture2D(uDetail, vWPos.xz / 41.0).r;
        float d2 = texture2D(uDetail, vWPos.xz / 7.0).g;
        float f1 = 1.0 - smoothstep(400.0, 3500.0, dCam);
        float f2 = 1.0 - smoothstep(20.0, 260.0, dCam);
        diffuseColor.rgb *= mix(1.0, 0.70 + 0.60 * d1, 0.55 * f1) * mix(1.0, 0.78 + 0.44 * d2, 0.55 * f2);
        /*DFST_OVERLAY*/`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
        {
          // micro-relevo: o ruído de detalhe também perturba a normal (grama, terra, pedras) perto da aeronave
          float fb = 1.0 - smoothstep(12.0, 220.0, dCam);
          if (fb > 0.002) {
            vec2 uvb = vWPos.xz / 7.0; float e = 0.012;
            float gx = texture2D(uDetail, uvb + vec2(e, 0.0)).g - texture2D(uDetail, uvb - vec2(e, 0.0)).g;
            float gz = texture2D(uDetail, uvb + vec2(0.0, e)).g - texture2D(uDetail, uvb - vec2(0.0, e)).g;
            normal = normalize(normal + (viewMatrix * vec4(gx, 0.0, gz, 0.0)).xyz * 2.6 * fb);
          }
          // encostas íngremes ficam mais secas/rochosas e escuras; planícies mantêm a ortofoto
          vec3 wN = inverseTransformDirection(normal, viewMatrix);
          float slope = 1.0 - clamp(wN.y, 0.0, 1.0);
          float rockM = smoothstep(0.10, 0.34, slope);
          float lm = dot(diffuseColor.rgb, vec3(0.299, 0.587, 0.114));
          vec3 rock = mix(vec3(lm), vec3(0.50, 0.43, 0.35), 0.55) * (0.78 + 0.30 * d1);
          diffuseColor.rgb = mix(diffuseColor.rgb, rock, rockM * 0.45);
          // gradação leve: mais saturação e contraste (as ortofotos chegam lavadas)
          float lg = dot(diffuseColor.rgb, vec3(0.299, 0.587, 0.114));
          diffuseColor.rgb = mix(vec3(lg), diffuseColor.rgb, 1.14);
          diffuseColor.rgb = clamp((diffuseColor.rgb - 0.5) * 1.07 + 0.5, 0.0, 1.0);
        }`);
    if (window.DFST) window.DFST.patch(sh);   // tiles de satélite online (tiles.js)
  };
  return m;
}
function buildNode(cx, cz, size) {
  const R = T_RES, step = size / R, GW = R + 3;
  const hs = new Float32Array(GW * GW);
  const x0 = cx - size / 2, z0 = cz - size / 2;
  for (let j = 0; j < GW; j++) for (let i = 0; i < GW; i++) hs[j * GW + i] = heightAt(x0 + (i - 1) * step, z0 + (j - 1) * step);
  const nv = (R + 1) * (R + 1), ns = 4 * (R + 1);
  const pos = new Float32Array((nv + ns) * 3), nor = new Float32Array((nv + ns) * 3), uv = new Float32Array((nv + ns) * 2);
  let k = 0;
  const put = (ii, jj, drop) => {
    const h = hs[(jj + 1) * GW + ii + 1];
    const dx = hs[(jj + 1) * GW + ii + 2] - hs[(jj + 1) * GW + ii], dz = hs[(jj + 2) * GW + ii + 1] - hs[jj * GW + ii + 1];
    let nx = -dx, ny = 1.6 * step, nz = -dz;   // relevo ~25% mais marcado na iluminação (a geometria não muda)
     const l = Math.hypot(nx, ny, nz); nx /= l; ny /= l; nz /= l;
    const x = x0 + ii * step, z = z0 + jj * step;
    pos[k * 3] = x - cx; pos[k * 3 + 1] = h - drop; pos[k * 3 + 2] = z - cz;
    nor[k * 3] = nx; nor[k * 3 + 1] = ny; nor[k * 3 + 2] = nz;
    uv[k * 2] = (x + HALF) / W.size; uv[k * 2 + 1] = 1 - (z + HALF) / W.size;
    return k++;
  };
  for (let j = 0; j <= R; j++) for (let i = 0; i <= R; i++) put(i, j, 0);
  const idx = [];
  for (let j = 0; j < R; j++) for (let i = 0; i < R; i++) {
    const a = j * (R + 1) + i, b = a + R + 1, c = a + 1, d = b + 1;
    idx.push(a, b, c, b, d, c);
  }
  // saias nas bordas (escondem as frestas entre níveis de detalhe diferentes)
  const drop = step * 1.5 + 6;
  const edge = (list) => {
    const base = k; list.forEach(([i, j]) => put(i, j, drop));
    for (let q = 0; q < list.length - 1; q++) {
      const a = list[q][1] * (R + 1) + list[q][0], b = list[q + 1][1] * (R + 1) + list[q + 1][0];
      idx.push(a, base + q, b, b, base + q, base + q + 1);
    }
  };
  const top = [], bot = [], lef = [], rig = [];
  for (let i = 0; i <= R; i++) { top.push([i, 0]); bot.push([R - i, R]); lef.push([0, R - i]); rig.push([R, i]); }
  edge(top.reverse()); edge(bot.reverse()); edge(lef.reverse()); edge(rig.reverse());
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  geo.setIndex(idx);
  geo.computeBoundingSphere();
  const mesh = new THREE.Mesh(geo, terrainMat);
  mesh.position.set(cx, 0, cz); mesh.receiveShadow = true;
  mesh.matrixAutoUpdate = false; mesh.updateMatrix();
  return mesh;
}
const tKey = (cx, cz, s) => `${Math.round(cx)},${Math.round(cz)},${Math.round(s)}`;
const tQueue = [];
function getNode(cx, cz, s) {
  const e = tCache.get(tKey(cx, cz, s));
  if (e) { e.used = tFrame; return e.mesh; }
  return null;
}
function ensureNode(cx, cz, s) {
  const key = tKey(cx, cz, s);
  let e = tCache.get(key);
  if (!e) { e = { mesh: buildNode(cx, cz, s), used: tFrame, s }; tCache.set(key, e); }
  return e.mesh;
}
function wantSplit(cx, cz, s, level, cam) {
  if (level >= T_MAXL) return false;
  const dx = Math.max(Math.abs(cam.x - cx) - s / 2, 0), dz = Math.max(Math.abs(cam.z - cz) - s / 2, 0);
  const dy = Math.max(cam.y - 900, 0) * 0.6;
  return Math.hypot(dx, dz, dy) < s * 1.25;
}
function collect(cx, cz, s, level, cam, out, missing) {
  if (!wantSplit(cx, cz, s, level, cam)) {
    const m = getNode(cx, cz, s);
    if (m) { out.push(m); return true; }
    missing.push([cx, cz, s, level]); return false;
  }
  const h = s / 4, sub = [];
  const ok = [[-h, -h], [h, -h], [-h, h], [h, h]].map(([ox, oz]) => collect(cx + ox, cz + oz, s / 2, level + 1, cam, sub, missing)).every(Boolean);
  if (ok) { for (const m of sub) out.push(m); return true; }
  const m = getNode(cx, cz, s);
  if (m) { out.push(m); return true; }
  missing.push([cx, cz, s, level]);
  return false;
}
function updateTerrain(cam, budgetMs = 5) {
  tFrame++;
  const out = [], missing = [];
  const root = W.size;
  // a raiz fica sempre pronta
  for (const m of [ensureNode(0, 0, root)]) void m;
  collect(0, 0, root, 0, cam, out, missing);
  missing.sort((a, b) => Math.hypot(a[0] - cam.x, a[1] - cam.z) / a[2] - Math.hypot(b[0] - cam.x, b[1] - cam.z) / b[2]);
  const t0 = performance.now();
  for (const [cx, cz, s] of missing) { if (performance.now() - t0 > budgetMs) break; ensureNode(cx, cz, s); }
  tGroup.children.length = 0;
  for (const m of out) tGroup.children.push(m);
  if (tCache.size > 700) {
    const arr = [...tCache.entries()].filter(([, e]) => e.s < W.size).sort((a, b) => a[1].used - b[1].used);
    for (let i = 0; i < arr.length - 600; i++) { arr[i][1].mesh.geometry.dispose(); tCache.delete(arr[i][0]); }
  }
  return missing.length;
}
