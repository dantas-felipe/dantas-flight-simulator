'use strict';
/* =========================================================================
   ESTADO DO MUNDO (heightmap do Blender + rios/lagos)
   ========================================================================= */
const W = {};
let CELL = 1, HALF = 1;
function hG(i, j) {
  const n = W.n; i = i < 0 ? 0 : i >= n ? n - 1 : i; j = j < 0 ? 0 : j >= n ? n - 1 : j;
  return W.H[j * n + i];
}
const cub = (p0, p1, p2, p3, t) => p1 + 0.5 * t * (p2 - p0 + t * (2 * p0 - 5 * p1 + 4 * p2 - p3 + t * (3 * (p1 - p2) + p3 - p0)));
function baseHeight(x, z) {
  if (!W.H) return 0;   // mundo ainda não carregado (o HUD/estatísticas podem consultar antes)
  const gx = (x + HALF) / CELL, gz = (z + HALF) / CELL;
  const i = Math.floor(gx), j = Math.floor(gz), tx = gx - i, tz = gz - j;
  const r0 = cub(hG(i - 1, j - 1), hG(i, j - 1), hG(i + 1, j - 1), hG(i + 2, j - 1), tx);
  const r1 = cub(hG(i - 1, j), hG(i, j), hG(i + 1, j), hG(i + 2, j), tx);
  const r2 = cub(hG(i - 1, j + 1), hG(i, j + 1), hG(i + 1, j + 1), hG(i + 2, j + 1), tx);
  const r3 = cub(hG(i - 1, j + 2), hG(i, j + 2), hG(i + 1, j + 2), hG(i + 2, j + 2), tx);
  let h = cub(r0, r1, r2, r3, tz);
  return h;
}
function sampleWater(arr, x, z) {   // grade 512 (água/plataformas)
  if (!arr) return arr === W.lake ? -1e9 : 0;   // antes do carregamento do mundo
  const n = W.wn, c = W.size / n;
  const i = clamp(Math.floor((x + HALF) / c), 0, n - 1), j = clamp(Math.floor((z + HALF) / c), 0, n - 1);
  return arr[j * n + i];
}
function flatAt(x, z) {
  if (!W.flat) return 0;
  const n = W.wn, c = W.size / n;
  const gx = clamp((x + HALF) / c - 0.5, 0, n - 1.001), gz = clamp((z + HALF) / c - 0.5, 0, n - 1.001);
  const i = Math.floor(gx), j = Math.floor(gz), tx = gx - i, tz = gz - j, f = W.flat;
  return ((f[j * n + i] * (1 - tx) + f[j * n + i + 1] * tx) * (1 - tz) + (f[(j + 1) * n + i] * (1 - tx) + f[(j + 1) * n + i + 1] * tx) * tz) / 255;
}
// --- rios: segmentos indexados numa grade espacial ---
const RIV_BANK = 45, RIV_GRID = 256;
let rivSeg = null, rivCells = null, RIV_N = 0;
function buildRiverIndex() {
  const segs = [];
  for (const r of W.rivers) for (let k = 0; k < r.length - 1; k++) {
    const a = r[k], b = r[k + 1];
    segs.push(a[0], a[1], b[0], b[1], a[2], b[2], a[3], b[3]);
  }
  rivSeg = new Float32Array(segs);
  RIV_N = Math.ceil(W.size / RIV_GRID);
  rivCells = new Array(RIV_N * RIV_N);
  const ns = rivSeg.length / 8;
  for (let s = 0; s < ns; s++) {
    const o = s * 8, rad = Math.max(rivSeg[o + 6], rivSeg[o + 7]) / 2 + RIV_BANK + 25;
    const x0 = Math.min(rivSeg[o], rivSeg[o + 2]) - rad, x1 = Math.max(rivSeg[o], rivSeg[o + 2]) + rad;
    const z0 = Math.min(rivSeg[o + 1], rivSeg[o + 3]) - rad, z1 = Math.max(rivSeg[o + 1], rivSeg[o + 3]) + rad;
    for (let j = Math.floor((z0 + HALF) / RIV_GRID); j <= Math.floor((z1 + HALF) / RIV_GRID); j++)
      for (let i = Math.floor((x0 + HALF) / RIV_GRID); i <= Math.floor((x1 + HALF) / RIV_GRID); i++) {
        if (i < 0 || j < 0 || i >= RIV_N || j >= RIV_N) continue;
        const k = j * RIV_N + i; (rivCells[k] || (rivCells[k] = [])).push(s);
      }
  }
}
const RIV = { d: 1e9, w: 0, s: 0 };
function riverAt(x, z) {   // preenche RIV com o rio mais próximo (distância à borda d, largura w, cota s)
  RIV.d = 1e9;
  const i = Math.floor((x + HALF) / RIV_GRID), j = Math.floor((z + HALF) / RIV_GRID);
  if (i < 0 || j < 0 || i >= RIV_N || j >= RIV_N) return RIV;
  const list = rivCells[j * RIV_N + i];
  if (!list) return RIV;
  for (let q = 0; q < list.length; q++) {
    const o = list[q] * 8, ax = rivSeg[o], az = rivSeg[o + 1], bx = rivSeg[o + 2], bz = rivSeg[o + 3];
    const vx = bx - ax, vz = bz - az, L2 = vx * vx + vz * vz || 1;
    const t = clamp(((x - ax) * vx + (z - az) * vz) / L2, 0, 1);
    const dx = x - (ax + vx * t), dz = z - (az + vz * t), w = lerp(rivSeg[o + 6], rivSeg[o + 7], t);
    const d = Math.sqrt(dx * dx + dz * dz) - w / 2;
    if (d < RIV.d) { RIV.d = d; RIV.w = w; RIV.s = lerp(rivSeg[o + 4], rivSeg[o + 5], t); }
  }
  return RIV;
}
// altura final do terreno (mesma função para a malha e para a física)
function heightAt(x, z) {
  let h = baseHeight(x, z);
  const r = riverAt(x, z);
  const nearRiver = r.d < RIV_BANK + 40 ? 1 - smooth(0, RIV_BANK + 40, r.d) : 0;
  if (h > 1.5) {
    const m = (1 - flatAt(x, z)) * (1 - nearRiver) * smooth(1.5, 8, h);
    if (m > 0.001) h += m * (noise(x * 0.0085, z * 0.0085) * 2.4 + noise(x * 0.021 + 7.3, z * 0.021 - 3.1) * 0.9);
  }
  if (r.d < RIV_BANK) {
    const bed = r.s - 1.9;
    const target = bed + (h - bed) * smooth(0, RIV_BANK, r.d);
    if (target < h) h = target;
  }
  return padFlat(x, z, h);
}
function padFlat(x, z, h) {   // aplaina o terreno sob a pista, a taxiway e o pátio (cota do aeródromo) com transição de 45 m
  for (let i = 0; i < airports.length; i++) {
    const ap = airports[i], dx = x - ap.x, dz = z - ap.z, pd = ap.pad, R = pd ? Math.hypot(Math.max(-pd.u0, pd.u1) + 50, Math.max(-pd.v0, pd.v1) + 50) : Math.hypot(ap.len / 2 + 90, ap.vExt + 50);   // pd: área do traçado real (OSM)
    if (dx * dx + dz * dz > R * R) continue;
    const u = dx * ap.fx + dz * ap.fz, v = dx * ap.rx + dz * ap.rz;
    const eu = pd ? Math.max(0, u - pd.u1, pd.u0 - u) : Math.max(0, Math.abs(u) - (ap.len / 2 + 40)), ev = pd ? Math.max(0, v - pd.v1, pd.v0 - v) : Math.max(0, v > 0 ? v - ap.vExt : -v - (ap.wid / 2 + 30));
    const w = 1 - smooth(0, 45, Math.hypot(eu, ev));
    if (w > 0) h = lerp(h, ap.elev, w);
  }
  return h;
}
function lakeLevelAt(x, z) { const l = sampleWater(W.lake, x, z); return l > -1e8 ? l : -1e9; }
// nível de água sobre o ponto (mar, lago ou rio) ou -Infinity
function waterAt(x, z, h) {
  let w = 0;   // mar
  const l = lakeLevelAt(x, z); if (l > w) w = l;
  const r = riverAt(x, z); if (r.d < 3 && r.s > w) w = r.s;
  return w >= h - 0.05 ? w : -Infinity;
}
function surfaceAt(x, z) { const h = heightAt(x, z); const w = waterAt(x, z, h); return w > h ? w : h; }
