'use strict';
/* =========================================================================
   CÚMULOS REALISTAS — substitui as esferas opacas por "puffs" macios voltados para a câmera:
   bordas esfiapadas por ruído, base plana e acinzentada, topo iluminado pelo sol, brilho nas bordas contra o sol,
   cores do nascer/pôr do sol e do luar, e sumiço suave na névoa.
   Mantém os contratos usados por nuvens.js / qualidade-grafica.js / ciclo-dia-noite.js:
   cloudMesh (.count, .position, .userData.cells[{x,y,z,r,n,puffs}], .userData.total/cnt), cloudPuffs, cloudWrap, cloudMat.color.
   Se a construção falhar, volta para as nuvens originais ([DFS][Weather] no console).
   ========================================================================= */
(function () {
  const buildOrig = buildClouds, cellsOrig = updateCloudCells;
  const N_CLOUDS = 520, VIS_R = 1.18;   // VIS_R: raio desenhado em relação ao raio "físico" do puff (a borda é corroída pelo ruído)
  let U = null, meshes = [], sortBudget = 0;

  function noiseTexture() {   // ruído fbm que se repete sem emenda (3 canais independentes)
    const W = 256, data = new Uint8Array(W * W * 4);
    const hash = (x, y, s) => { let h = (x * 374761393 + y * 668265263 + s * 2147483647) | 0; h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967295; };
    const vn = (x, y, P, s) => { const ix = Math.floor(x), iy = Math.floor(y); let fx = x - ix, fy = y - iy; fx = fx * fx * (3 - 2 * fx); fy = fy * fy * (3 - 2 * fy);
      const a = hash(ix % P, iy % P, s), b = hash((ix + 1) % P, iy % P, s), c = hash(ix % P, (iy + 1) % P, s), d = hash((ix + 1) % P, (iy + 1) % P, s);
      return a + (b - a) * fx + (c - a) * fy + (a - b - c + d) * fx * fy; };
    for (let y = 0; y < W; y++) for (let x = 0; x < W; x++) for (let ch = 0; ch < 3; ch++) {
      let v = 0, amp = 0.5, f = 8;
      for (let o = 0; o < 4; o++) { v += amp * vn(x / W * f, y / W * f, f, ch * 17 + o); amp *= 0.5; f *= 2; }
      data[(y * W + x) * 4 + ch] = Math.max(0, Math.min(255, Math.round((v / 0.9375) * 255)));
    }
    for (let i = 3; i < data.length; i += 4) data[i] = 255;
    const t = new THREE.DataTexture(data, W, W, THREE.RGBAFormat);
    t.wrapS = t.wrapT = THREE.RepeatWrapping; t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true; t.needsUpdate = true;
    return t;
  }

  function makeMaterial() {
    U = { uNoise: { value: noiseTexture() }, uCloudCam: cloudWrap, uS: { value: CLOUD_S },
      uSunDir: { value: new THREE.Vector3(0, 1, 0) }, uSunCol: { value: new THREE.Color(1, 1, 1) }, uAmb: { value: new THREE.Color(0.5, 0.55, 0.6) },
      uTint: { value: cloudMat.color }, uFogCol: { value: scene.fog.color }, uFogNear: { value: 2500 }, uFogFar: { value: 30000 } };
    const HALF = (CLOUD_PER / 2).toFixed(1), PER = CLOUD_PER.toFixed(1);
    const vert = `attribute vec4 iPos; attribute vec4 iInf; attribute vec3 iCn;
      uniform vec2 uCloudCam; uniform float uS;
      varying vec2 vUv; varying vec3 vR, vU, vF, vCn; varying vec4 vI; varying float vDist, vSq, vFade;
      void main() {
        vec4 c = modelMatrix * vec4(iPos.xyz, 1.0);
        c.xz = uCloudCam + mod(c.xz - uCloudCam + ${HALF}, ${PER}) - ${HALF};   // repetição em torno da câmera, por puff
        vec3 toC = cameraPosition - c.xyz; float dist = length(toC); vec3 F = toC / max(dist, 1.0);
        vec3 R = normalize(cross(vec3(0.0, 1.0, 0.0), F) + vec3(1e-4, 0.0, 0.0)), Uv = cross(F, R);   // alinhado ao "para cima" do mundo: a base continua plana quando o avião inclina
        float rad = iPos.w * uS * ${VIS_R.toFixed(2)}, sq = mix(0.72, 1.0, abs(F.y));
        vec3 p = c.xyz + R * position.x * rad + Uv * position.y * rad * sq;
        vUv = position.xy; vR = R; vU = Uv; vF = F; vCn = iCn; vDist = dist; vSq = sq;
        vI = vec4(iInf.x, iInf.y * uS, iPos.y * uS, rad);   // semente, altura da nuvem (m), altura do centro do puff sobre a base (m), raio (m)
        vFade = smoothstep(rad * 0.25, rad * 1.3, dist);   // some ao atravessar o puff (o branco da tela cuida do voo dentro da nuvem)
        gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
      }`;
    const frag = `uniform sampler2D uNoise; uniform vec3 uSunDir, uSunCol, uAmb, uTint, uFogCol; uniform float uFogNear, uFogFar;
      varying vec2 vUv; varying vec3 vR, vU, vF, vCn; varying vec4 vI; varying float vDist, vSq, vFade;
      void main() {
        float r2 = dot(vUv, vUv); if (r2 > 1.0) discard;
        float fog = smoothstep(uFogNear, uFogFar, vDist), aEnv = vFade * (1.0 - smoothstep(0.8, 1.0, fog)); if (aEnv < 0.01) discard;
        float z = sqrt(1.0 - r2);
        vec2 nuv = vUv * 0.2 + vI.x * vec2(7.31, 3.17);
        vec3 n1 = texture2D(uNoise, nuv).rgb, n2 = texture2D(uNoise, nuv * 2.9 + 0.37).rgb;
        float nz = n1.r * 0.55 + n2.g * 0.45;
        float dens = (1.0 - r2) + (nz - 0.5) * 1.5 - 0.22;                 // perfil de esfera corroído pelo ruído: bordas esfiapadas
        float a = smoothstep(0.0, 0.5, dens);
        float hy = vI.z + vUv.y * vI.w * vSq * vU.y, hf = hy / max(vI.y, 1.0);   // altura do pixel sobre a base da nuvem
        a *= smoothstep(-0.03, 0.12, hf + (n2.b - 0.5) * 0.08);   // base plana
        a *= aEnv; if (a < 0.012) discard;
        vec3 N = normalize(vR * (vUv.x + (n1.g - 0.5) * 1.1 + (n2.r - 0.5) * 1.0) + vU * (vUv.y + (n1.b - 0.5) * 1.1 + (n2.b - 0.5) * 1.0) + vF * z);
        N = normalize(mix(N, vCn, 0.32));                         // a nuvem inteira tem lado de sol e lado de sombra
        float dif = smoothstep(-0.5, 0.85, dot(N, uSunDir));
        float occ = mix(0.8, 1.0, smoothstep(0.0, 0.5, hf)) * mix(0.76, 1.05, smoothstep(0.3, 0.7, nz));   // base e reentrâncias mais escuras
        vec3 col = uAmb * mix(0.95, 1.5, N.y * 0.5 + 0.5) * occ + uSunCol * dif * occ * 1.25;
        float thin = 1.0 - smoothstep(0.0, 0.75, dens);
        col += uSunCol * pow(max(dot(-vF, uSunDir), 0.0), 10.0) * thin * 0.7;   // borda brilhante contra o sol
        col *= uTint;
        col = mix(col, uFogCol, fog);
        gl_FragColor = vec4(col, a);
        #include <colorspace_fragment>
      }`;
    return new THREE.ShaderMaterial({ uniforms: U, vertexShader: vert, fragmentShader: frag, transparent: true, depthWrite: false, fog: false, toneMapped: false });
  }

  function build() {
    const r = mulberry32(77), puffs = [], inf = [], cn = [];
    for (let c = 0; c < N_CLOUDS; c++) {
      const cx = (r() - 0.5) * 50000, cz = (r() - 0.5) * 50000, t = r();
      const R = t < 0.5 ? 110 + r() * 90 : t < 0.88 ? 200 + r() * 140 : 340 + r() * 150;   // humilis · mediocris · congestus (×CLOUD_S = metros)
      const H = Math.min(390, R * (0.55 + r() * 0.6)), n = clamp(Math.round(6 + R / 22), 8, 26), el = 1.15 + r() * 0.6, ang = r() * Math.PI, ca = Math.cos(ang), sa = Math.sin(ang);
      const first = puffs.length; let top = 1;
      for (let i = 0; i < n; i++) {
        const a = r() * Math.PI * 2, u = Math.sqrt(r()), d = u * R * 0.8, dome = 1 - u * u;
        const s = R * (0.3 + 0.28 * dome + 0.12 * r());
        const y = i < n * 0.45 ? s * 0.5 : s * 0.5 + r() * Math.max(0, dome * H - s * 1.0);   // metade dos puffs forma a base plana; o resto empilha a torre
        const lx = Math.cos(a) * d * el, lz = Math.sin(a) * d, px = lx * ca - lz * sa, pz = lx * sa + lz * ca;
        puffs.push([cx + px, y, cz + pz, s]); top = Math.max(top, y + s * 0.6);
        let nx = px / (R * el), ny = (y - H * 0.28) / H * 1.3, nz2 = pz / R; const nl = Math.hypot(nx, ny, nz2) || 1; cn.push([nx / nl, ny / nl, nz2 / nl]);
        inf.push([r() * 10, 0, 0, 0]);
      }
      for (let i = first; i < puffs.length; i++) inf[i][1] = top;
    }
    const SPAN = 50000 + 2 * 1400, cw = SPAN / CLOUD_GRID, cells = new Map();
    puffs.forEach((pf, i) => {
      const gx = clamp(Math.floor((pf[0] + SPAN / 2) / cw), 0, CLOUD_GRID - 1), gz = clamp(Math.floor((pf[2] + SPAN / 2) / cw), 0, CLOUD_GRID - 1), key = gz * CLOUD_GRID + gx;
      let c = cells.get(key); if (!c) cells.set(key, c = []); c.push(i);
    });
    const mat = makeMaterial(), quad = new THREE.PlaneGeometry(2, 2);
    const grp = new THREE.Group(); grp.scale.setScalar(CLOUD_S); grp.userData.cells = []; grp.userData.total = puffs.length; grp.userData.cnt = puffs.length;
    Object.defineProperty(grp, 'count', { get() { return this.userData.cnt; }, set(v) { this.userData.cnt = v; } });
    const list = [];
    for (const ids of cells.values()) {
      const n = ids.length, sp = new Float32Array(n * 4), si = new Float32Array(n * 4), sc = new Float32Array(n * 3);
      let sx = 0, sy = 0, sz = 0, rad = 0;
      ids.forEach((id, k) => { sp.set(puffs[id], k * 4); si.set(inf[id], k * 4); sc.set(cn[id], k * 3); sx += puffs[id][0]; sy += puffs[id][1]; sz += puffs[id][2]; });
      const cx = sx / n, cy = sy / n, cz = sz / n;
      for (const id of ids) rad = Math.max(rad, Math.hypot(puffs[id][0] - cx, puffs[id][1] - cy, puffs[id][2] - cz) + puffs[id][3] * VIS_R * 1.05);
      const g = new THREE.InstancedBufferGeometry(); g.index = quad.index; g.setAttribute('position', quad.getAttribute('position'));
      const aP = new THREE.InstancedBufferAttribute(sp.slice(), 4), aI = new THREE.InstancedBufferAttribute(si.slice(), 4), aC = new THREE.InstancedBufferAttribute(sc.slice(), 3);
      aP.setUsage(THREE.DynamicDrawUsage); aI.setUsage(THREE.DynamicDrawUsage); aC.setUsage(THREE.DynamicDrawUsage);
      g.setAttribute('iPos', aP); g.setAttribute('iInf', aI); g.setAttribute('iCn', aC); g.instanceCount = n;
      const im = new THREE.Mesh(g, mat); im.frustumCulled = false; im.renderOrder = 3; grp.add(im);
      const cell = { im, n, x: cx, y: cy, z: cz, r: rad, puffs: ids.map((id) => puffs[id]), sp, si, sc, aP, aI, aC, idx: new Uint16Array(n), key: new Float32Array(n), sn: -1, qx: 1e12, qy: 0, qz: 0 };
      grp.userData.cells.push(cell); list.push(im);
    }
    if (cloudMesh && cloudMesh.parent) cloudMesh.parent.remove(cloudMesh);
    scene.add(grp); cloudMesh = grp; cloudPuffs = puffs; meshes = list;
  }

  function sortCell(c, n, cp, ox, lowAlt, oz) {   // de trás para frente: nuvem de perto cobre a de longe
    const S = CLOUD_S, sp = c.sp, si = c.si, sc = c.sc, idx = c.idx, key = c.key;
    for (let i = 0; i < n; i++) {
      let dx = ox + sp[i * 4] * S - cp.x, dz = oz + sp[i * 4 + 2] * S - cp.z; dx -= CLOUD_PER * Math.round(dx / CLOUD_PER); dz -= CLOUD_PER * Math.round(dz / CLOUD_PER);
      const dy = lowAlt + sp[i * 4 + 1] * S - cp.y; key[i] = dx * dx + dy * dy + dz * dz; idx[i] = i;
    }
    idx.subarray(0, n).sort((a, b) => key[b] - key[a]);
    const dp = c.aP.array, di = c.aI.array, dc = c.aC.array;
    for (let k = 0; k < n; k++) { const i = idx[k], k4 = k * 4, i4 = i * 4, k3 = k * 3, i3 = i * 3;
      dp[k4] = sp[i4]; dp[k4 + 1] = sp[i4 + 1]; dp[k4 + 2] = sp[i4 + 2]; dp[k4 + 3] = sp[i4 + 3];
      di[k4] = si[i4]; di[k4 + 1] = si[i4 + 1]; di[k4 + 2] = si[i4 + 2]; di[k4 + 3] = si[i4 + 3];
      dc[k3] = sc[i3]; dc[k3 + 1] = sc[i3 + 1]; dc[k3 + 2] = sc[i3 + 2]; }
    c.aP.needsUpdate = c.aI.needsUpdate = c.aC.needsUpdate = true;
  }

  const layers = [];
  function update(cp, ox, lowAlt, oz) {
    const S = CLOUD_S, cells = cloudMesh.userData.cells, frac = cloudMesh.userData.total ? cloudMesh.userData.cnt / cloudMesh.userData.total : 0, far = scene.fog.far;
    // luz: mesmas cores das camadas de nuvens (nuvens.js), para o céu inteiro combinar
    const sunI = clamp(sun.intensity / 3.2, 0.07, 1.1);
    U.uSunDir.value.copy(lightDir); U.uSunCol.value.copy(sun.color).multiplyScalar(sunI); U.uAmb.value.copy(skyHor).multiplyScalar(0.55);
    U.uFogNear.value = scene.fog.near; U.uFogFar.value = far;
    // ordem de desenho entre os cúmulos e as camadas: o que está mais longe na vertical é desenhado primeiro
    layers.length = 0; for (const d of DECKS) layers.push(d); layers.push({ cum: true, alt: lowAlt + 1 });
    layers.sort((a, b) => Math.abs(b.alt - cp.y) - Math.abs(a.alt - cp.y));
    let cumOrder = 3; layers.forEach((l, i) => { if (l.cum) cumOrder = 3 + i * 0.2; else l.mesh.renderOrder = 3 + i * 0.2; });
    camera.updateMatrixWorld(); _cpm.multiplyMatrices(camera.projectionMatrix, _cpm.copy(camera.matrixWorld).invert()); _cfr.setFromProjectionMatrix(_cpm);
    const rx = cp.x - ox, ry = cp.y - lowAlt, rz = cp.z - oz; sortBudget = 6;
    for (const c of cells) {
      const n = Math.ceil(frac * c.n); let vis = n > 0, dist = 0;
      if (vis) {
        let dx = ox + c.x * S - cp.x, dz = oz + c.z * S - cp.z; dx -= CLOUD_PER * Math.round(dx / CLOUD_PER); dz -= CLOUD_PER * Math.round(dz / CLOUD_PER);
        const dy = lowAlt + c.y * S - cp.y, rad = c.r * S; dist = Math.hypot(dx, dz);
        vis = dist - rad < far && _cfr.intersectsSphere(_csp.set(_cv.set(cp.x + dx, cp.y + dy, cp.z + dz), rad));
      }
      if (c.im.visible !== vis) c.im.visible = vis;
      if (!vis) continue;
      if (c.im.geometry.instanceCount !== n) c.im.geometry.instanceCount = n;
      c.im.renderOrder = cumOrder + 0.1 - Math.min(0.1, dist * 1e-6);   // células distantes primeiro
      const moved = Math.abs(rx - c.qx) + Math.abs(ry - c.qy) + Math.abs(rz - c.qz);
      if ((c.sn !== n || moved > 220) && sortBudget > 0) { sortBudget--; sortCell(c, n, cp, ox, lowAlt, oz); c.sn = n; c.qx = rx; c.qy = ry; c.qz = rz; }
    }
  }

  let ok = false;
  buildClouds = function () {
    try { build(); ok = true; }
    catch (e) {
      ok = false; if (window.DFS_SAFE && DFS_SAFE.fail) DFS_SAFE.fail('Weather', e, 'nuvens realistas (usando as nuvens originais)'); else console.error('[DFS][Weather] nuvens realistas falharam; usando as nuvens originais', e);
      buildOrig();
    }
  };
  updateCloudCells = function (cp, ox, lowAlt, oz) { return ok ? update(cp, ox, lowAlt, oz) : cellsOrig(cp, ox, lowAlt, oz); };
})();
