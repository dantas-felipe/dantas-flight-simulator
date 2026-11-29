'use strict';
/* =========================================================================
   ÁGUA (oceano + lagos e rios do Blender)
   ========================================================================= */
function makeWaterNormals() {
  const S = 256, data = new Uint8Array(S * S * 4), h = new Float32Array(S * S);
  const waves = [[3, 1, 0.5, 0.3], [1, 4, 0.35, 1.7], [5, -2, 0.25, 2.2], [-4, 3, 0.2, 0.9], [7, 5, 0.12, 4.1], [2, -7, 0.1, 5.3], [9, -3, 0.07, 1.1], [-6, -8, 0.06, 2.8], [13, 4, 0.04, 0.4]];
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) { let v = 0; for (const [kx, ky, a, ph] of waves) v += a * Math.sin(2 * Math.PI * (kx * x / S + ky * y / S) + ph); h[y * S + x] = v; }
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const dx = h[y * S + ((x + 1) % S)] - h[y * S + ((x - 1 + S) % S)], dy = h[((y + 1) % S) * S + x] - h[((y - 1 + S) % S) * S + x];
    const nx = -dx * 2.5, ny = -dy * 2.5, l = Math.hypot(nx, ny, 1), i = (y * S + x) * 4;
    data[i] = (nx / l * 0.5 + 0.5) * 255; data[i + 1] = (ny / l * 0.5 + 0.5) * 255; data[i + 2] = (1 / l * 0.5 + 0.5) * 255; data[i + 3] = 255;
  }
  const t = new THREE.DataTexture(data, S, S, THREE.RGBAFormat);
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true; t.anisotropy = MAX_ANISO; t.needsUpdate = true;
  return t;
}
const WATER_SIZE = 90000, WATER_TILE = 90;
const waterNormal = makeWaterNormals();
waterNormal.repeat.set(WATER_SIZE / WATER_TILE, WATER_SIZE / WATER_TILE);
const ocean = new THREE.Mesh(new THREE.PlaneGeometry(WATER_SIZE, WATER_SIZE).rotateX(-Math.PI / 2),
  new THREE.MeshStandardMaterial({ color: 0x1d5f80, roughness: 0.08, metalness: 0.1, normalMap: waterNormal, normalScale: new THREE.Vector2(0.4, 0.4), transparent: true, opacity: 0.86 }));
ocean.receiveShadow = true; scene.add(ocean);
const inlandMat = new THREE.MeshStandardMaterial({ color: 0x2a5a63, roughness: 0.06, metalness: 0.15, transparent: true, opacity: 0.92, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -2 });
