'use strict';
/* =========================================================================
   PINTURAS (liveries): recolorem a pintura branca dos dois aviões por shader, sem mexer nos .glb.
   Cada vértice guarda sua posição de repouso (atributo aRoot), então as listras e a matrícula acompanham as partes móveis.
   Console: DFS_LIV.dump() · DFS_LIV.thr(lo,hi,ref) · DFS_LIV.decal(dz,dy,escala)
   ========================================================================= */
const LIV = (() => {
  const LIST = window.DFS_LIVERIES || [];
  const STYLES = {   // s1/s2 = [altura, largura, subida p/ a cauda, início 0..1] · low = [altura, subida] · feat = cores [barriga, leme, pontas de asa, capô] (0 = nada, 1/2 = cor 1/2) · f2 = [início do leme, início da ponta, fim do capô]
    cheat: { s1: [-0.06, 0.14, 0.16, 0.14], s2: [-0.20, 0.05, 0.16, 0.14], low: [0, 0], feat: [0, 1, 0, 0], f2: [0.62, 0.82, 0.17] },
    belly: { s1: [0, 0, 0, 0], s2: [0.03, 0.04, 0.16, 0], low: [-0.02, 0.16], feat: [1, 1, 1, 0], f2: [0.62, 0.82, 0.17] },
    tips: { s1: [-0.02, 0.08, 0.12, 0.10], s2: [0, 0, 0, 0], low: [0, 0], feat: [0, 1, 1, 2], f2: [0.45, 0.78, 0.17] },
    full: { s1: [-0.06, 0.14, 0.16, 0.14], s2: [-0.20, 0.05, 0.16, 0.14], low: [0, 0], feat: [0, 1, 1, 2], f2: [0.5, 0.8, 0.17] },
  };
  const KEY = 'dfs_livery', HEX = /^#[0-9a-f]{6}$/i;
  let state = { id: 'stock', c: ['#f4f6f8', '#ff6a1a', '#1a2a44'], style: 'cheat', reg: 'PR-DFS' };
  try {
    const s = JSON.parse(localStorage.getItem(KEY) || 'null');
    if (s && typeof s === 'object') {
      if (s.id === 'custom' || LIST.some((l) => l.id === s.id)) state.id = s.id;
      if (Array.isArray(s.c) && s.c.length === 3 && s.c.every((x) => HEX.test(x))) state.c = s.c.map((x) => x.toLowerCase());
      if (STYLES[s.style]) state.style = s.style;
      if (typeof s.reg === 'string' && /^[A-Z0-9]{2}-[A-Z0-9]{2,4}$/.test(s.reg)) state.reg = s.reg;
    }
  } catch (e) { /* sem armazenamento */ }
  const save = () => { try { localStorage.setItem(KEY, JSON.stringify(state)); } catch (e) { /* sem armazenamento */ } };
  const tune = { dz: 0, dy: 0, sc: 1 };
  const decalCv = document.createElement('canvas'); decalCv.width = 1024; decalCv.height = 192;
  const decalTex = new THREE.CanvasTexture(decalCv); decalTex.colorSpace = THREE.SRGBColorSpace;
  const U = {
    uLiv: { value: 0 }, uC0: { value: new THREE.Color() }, uC1: { value: new THREE.Color() }, uC2: { value: new THREE.Color() },
    uS1: { value: new THREE.Vector4() }, uS2: { value: new THREE.Vector4() }, uLow: { value: new THREE.Vector2() },
    uFeat: { value: new THREE.Vector4() }, uFeat2: { value: new THREE.Vector3() }, uDim: { value: new THREE.Vector4(-4, 4, 0, 5) },
    uFinY: { value: 1 }, uThr: { value: new THREE.Vector3(0.32, 0.5, 0.7) }, uDecal: { value: decalTex }, uDecalRect: { value: new THREE.Vector4() },
  };
  const FRAG_DECL = `
uniform float uLiv, uFinY; uniform vec3 uC0, uC1, uC2, uFeat2, uThr; uniform vec4 uS1, uS2, uFeat, uDim, uDecalRect; uniform vec2 uLow; uniform sampler2D uDecal;
varying vec3 vLivP;
vec3 livPick(float i) { return i > 1.5 ? uC2 : (i > 0.5 ? uC1 : uC0); }
float livBand(float d, float w, float aa) { return w > 0.0001 ? 1.0 - smoothstep(w * 0.5 - aa, w * 0.5 + aa, abs(d)) : 0.0; }`;
  const FRAG_MAIN = `
{
  vec3 lc = diffuseColor.rgb;
  float lum = dot(lc, vec3(0.2126, 0.7152, 0.0722));
  float mx = max(lc.r, max(lc.g, lc.b)), mn = min(lc.r, min(lc.g, lc.b));
  float sat = (mx - mn) / max(mx, 0.001);
  float wM = smoothstep(uThr.x, uThr.y, lum) * (1.0 - smoothstep(0.16, 0.34, sat));
  float aM = smoothstep(0.34, 0.5, sat) * smoothstep(0.02, 0.07, lum);
  float pm = max(wM, aM) * step(0.5, uLiv);
  vec3 P = vLivP;
  float len = max(uDim.y - uDim.x, 0.5);
  float t = clamp((P.z - uDim.x) / len, 0.0, 1.0);
  float dy = P.y - uDim.z;
  float ax = abs(P.x);
  float aa = clamp(fwidth(P.y) * 0.8, 0.003, 0.06);
  float fus = 1.0 - smoothstep(0.85, 1.0, ax);
  float tn1 = clamp((t - uS1.w) / max(1.0 - uS1.w, 0.01), 0.0, 1.0);
  float tn2 = clamp((t - uS2.w) / max(1.0 - uS2.w, 0.01), 0.0, 1.0);
  float s1 = livBand(dy - (uS1.x + uS1.z * tn1), uS1.y, aa) * step(uS1.w, t) * fus;
  float s2 = livBand(dy - (uS2.x + uS2.z * tn2), uS2.y, aa) * step(uS2.w, t) * fus;
  float lw = step(0.5, uFeat.x) * (1.0 - smoothstep(-aa, aa, dy - (uLow.x + uLow.y * t))) * fus;
  float fw = step(0.5, uFeat.y) * smoothstep(uFinY - aa, uFinY + aa, P.y) * smoothstep(0.62, 0.66, t);
  float tw = step(0.5, uFeat.z) * smoothstep(uFeat2.y * uDim.w - aa, uFeat2.y * uDim.w + aa, ax);
  float cw = step(0.5, uFeat.w) * (1.0 - smoothstep(uFeat2.z - 0.004, uFeat2.z + 0.004, t)) * fus;
  vec3 L = uC0;
  L = mix(L, livPick(uFeat.x), lw);
  L = mix(L, livPick(uFeat.w), cw);
  L = mix(L, livPick(uFeat.z), tw);
  L = mix(L, livPick(uFeat.y), fw);
  L = mix(L, uC2, s2);
  L = mix(L, uC1, s1);
  float isA = step(wM + 0.001, aM);
  float tone = mix(clamp(lum / uThr.z, 0.0, 1.0), clamp(lum / 0.35, 0.0, 1.0), isA);
  vec3 painted = mix(L, uC1, isA) * (0.55 + 0.5 * tone);
  float sd = P.x >= 0.0 ? 1.0 : -1.0;
  vec2 duv = vec2(-sd * (P.z - uDecalRect.x) / (2.0 * uDecalRect.z + 0.0001) + 0.5, (P.y - uDecalRect.y) / (2.0 * uDecalRect.w + 0.0001) + 0.5);
  vec4 dcl = texture2D(uDecal, clamp(duv, 0.0, 1.0));
  float din = step(0.0, duv.x) * step(duv.x, 1.0) * step(0.0, duv.y) * step(duv.y, 1.0) * step(0.12, ax) * (1.0 - step(1.1, ax)) * step(0.001, uDecalRect.z);
  painted = mix(painted, dcl.rgb, dcl.a * din);
  diffuseColor.rgb = mix(lc, painted, pm);
}`;
  function patch(shader) {
    Object.assign(shader.uniforms, U);   // objetos de uniform compartilhados: trocar a pintura atualiza todos os materiais
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec3 aRoot;\nvarying vec3 vLivP;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvLivP = aRoot;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\n' + FRAG_DECL)
      .replace('#include <map_fragment>', '#include <map_fragment>\n' + FRAG_MAIN);
  }
  const paintable = (m) => !!m && m.isMeshStandardMaterial && !m.transparent && !/glass|window|lens|lamp|tire|tyre|rubber/i.test(m.name || '');
  const pct = (a, p) => { if (!a.length) return 0; const s = Float32Array.from(a).sort(); return s[Math.min(s.length - 1, Math.max(0, Math.floor(p * (s.length - 1))))]; };
  function lumSamples(mat) {   // luminância linear (aprox.) de uma amostra da textura × cor do material
    const c = mat.color || new THREE.Color(1, 1, 1), img = mat.map && mat.map.image, out = [];
    if (img && (img.width || img.videoWidth)) {
      try {
        const cv = document.createElement('canvas'); cv.width = cv.height = 24;
        const g = cv.getContext('2d', { willReadFrequently: true }); g.drawImage(img, 0, 0, 24, 24);
        const d = g.getImageData(0, 0, 24, 24).data;
        for (let i = 0; i < d.length; i += 4) {
          if (d[i + 3] < 8) continue;
          out.push(0.2126 * Math.pow(d[i] / 255, 2.2) * c.r + 0.7152 * Math.pow(d[i + 1] / 255, 2.2) * c.g + 0.0722 * Math.pow(d[i + 2] / 255, 2.2) * c.b);
        }
      } catch (e) { /* textura inacessível: usa só a cor */ }
    }
    if (!out.length) out.push(0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b);
    return out;
  }
  function prepare() {   // chamado no fim de cada setup de aeronave (AV = esse avião)
    const root = AV.root, skip = new Set();
    for (const n of ['propeller', 'nosegear', 'wheel_N', 'wheel_L', 'wheel_R']) if (AV.parts[n]) AV.parts[n].traverse((o) => skip.add(o));
    root.updateMatrixWorld(true);
    const inv = new THREE.Matrix4().copy(root.matrixWorld).invert(), mm = new THREE.Matrix4(), v = new THREE.Vector3();
    const use = new Map(); AV.exterior.forEach((m) => use.set(m.geometry, (use.get(m.geometry) || 0) + 1));
    const clones = new Map(), list = [], sx = [], sy = [], sz = [], sc = [];
    let wSum = 0, lSum = 0;
    const mk = (m) => { if (!paintable(m)) return m; if (!clones.has(m)) { const c = m.clone(); c.onBeforeCompile = patch; c.customProgramCacheKey = () => 'dfs-liv1'; clones.set(m, c); } return clones.get(m); };
    for (const mesh of AV.exterior) {
      if (!mesh.isMesh || mesh.isSkinnedMesh || skip.has(mesh)) continue;
      const mats = [].concat(mesh.material); if (!mats.some(paintable)) continue;
      let geo = mesh.geometry; if (use.get(geo) > 1) geo = mesh.geometry = geo.clone();
      const pos = geo.attributes.position; if (!pos) continue;
      mm.multiplyMatrices(inv, mesh.matrixWorld);
      const arr = new Float32Array(pos.count * 3), stp = Math.max(1, Math.floor(pos.count / 400));
      for (let i = 0; i < pos.count; i++) {
        v.fromBufferAttribute(pos, i).applyMatrix4(mm); arr[i * 3] = v.x; arr[i * 3 + 1] = v.y; arr[i * 3 + 2] = v.z;
        if (i % stp === 0) { sx.push(v.x); sy.push(v.y); sz.push(v.z); if (Math.abs(v.x) < 0.6) sc.push(v.y); }
      }
      geo.setAttribute('aRoot', new THREE.BufferAttribute(arr, 3));
      const orig = mesh.material; mesh.userData.livOrig = orig; mesh.userData.livPaint = Array.isArray(orig) ? orig.map(mk) : mk(orig);
      list.push(mesh);
      for (const m of mats) if (paintable(m)) { const s = lumSamples(m).sort((a, b) => a - b); lSum += s[Math.floor(s.length * 0.85)] * pos.count; wSum += pos.count; }
    }
    const ref = Math.min(0.92, Math.max(0.25, wSum ? lSum / wSum : 0.7));
    const d = { zNose: pct(sz, 0.01), zTail: pct(sz, 0.99), halfSpan: Math.max(1, pct(sx.map(Math.abs), 0.999)), yTop: pct(sy, 0.995), yC: pct(sc, 0.5), thr: [ref * 0.6, ref * 0.82, ref], n: list.length };
    AV.livDims = d; AV.livMeshes = list;
  }
  function setDims(d) {
    if (!d) return;
    U.uDim.value.set(d.zNose, d.zTail, d.yC, d.halfSpan); U.uThr.value.set(d.thr[0], d.thr[1], d.thr[2]);
    const len = d.zTail - d.zNose, hw = 0.1 * len * tune.sc;
    U.uDecalRect.value.set(d.zNose + 0.68 * len + tune.dz, d.yC + 0.2 + tune.dy, hw, hw * decalCv.height / decalCv.width);
  }
  const cur = () => state.id === 'custom' ? { id: 'custom', n: 'PERSONALIZADA', s: 'PERS.', c: state.c, st: state.style } : (LIST.find((l) => l.id === state.id) || LIST[0] || { id: 'stock', c: ['#fff', '#fff', '#fff'] });
  function drawDecal(l) {
    const g = decalCv.getContext('2d'), w = decalCv.width, h = decalCv.height;
    g.clearRect(0, 0, w, h);
    const b = new THREE.Color(l.c[0]), dark = 0.2126 * b.r + 0.7152 * b.g + 0.0722 * b.b > 0.22;
    let fs = 168; g.font = `800 ${fs}px Arial, Helvetica, sans-serif`;
    const tw = g.measureText(state.reg).width; if (tw > w * 0.94) { fs = Math.floor(fs * w * 0.94 / tw); g.font = `800 ${fs}px Arial, Helvetica, sans-serif`; }
    g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillStyle = l.txt || (dark ? '#141b26' : '#f2f4f6'); g.fillText(state.reg, w / 2, h / 2 + fs * 0.04);
    decalTex.anisotropy = MAX_ANISO; decalTex.needsUpdate = true;
  }
  function apply() {
    const l = cur(), on = l.id !== 'stock', d = AV.livDims;
    U.uLiv.value = on ? 1 : 0;
    if (AV.livMeshes) for (const m of AV.livMeshes) m.material = on ? m.userData.livPaint : m.userData.livOrig;
    if (!on || !d) return;
    const st = STYLES[l.st] || STYLES.cheat;
    U.uC0.value.set(l.c[0]); U.uC1.value.set(l.c[1]); U.uC2.value.set(l.c[2]);
    U.uS1.value.fromArray(st.s1); U.uS2.value.fromArray(st.s2); U.uLow.value.fromArray(st.low); U.uFeat.value.fromArray(st.feat); U.uFeat2.value.fromArray(st.f2);
    U.uFinY.value = d.yC + st.f2[0] * (d.yTop - d.yC);
    drawDecal(l);
  }
  const say = (t) => { try { toast(t); } catch (e) { /* toast indisponível */ } };
  return {
    prepare, apply,
    refresh() { setDims(AV.livDims); apply(); },   // ao trocar de aeronave
    select(id) { if (id !== 'custom' && !LIST.some((l) => l.id === id)) return; state.id = id; save(); apply(); say('Pintura: ' + cur().n); },
    custom(o) {
      if (o && Array.isArray(o.c) && o.c.length === 3 && o.c.every((x) => HEX.test(x))) state.c = o.c.map((x) => x.toLowerCase());
      if (o && STYLES[o.style]) state.style = o.style;
      state.id = 'custom'; save(); apply();
    },
    setReg(t) {
      t = String(t || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
      if (t.length < 4 || t.length > 6) { say('Matrícula inválida (use 4 a 6 caracteres, ex.: PR-DFS)'); return; }
      state.reg = t.slice(0, 2) + '-' + t.slice(2); save(); apply(); say('Matrícula: ' + state.reg);
    },
    ui() { const l = cur(); return { livId: state.id, livN: l.s || l.n, livReg: state.reg, livC: state.c.map((x) => x.toLowerCase()), livStyle: state.style }; },
    dump() { console.log('DFS_LIV dims', AV.livDims, 'malhas pintáveis', AV.livMeshes && AV.livMeshes.length); console.table((AV.livMeshes || []).map((m) => ({ malha: m.name, material: [].concat(m.userData.livOrig).map((x) => x.name).join('|') }))); },
    thr(lo, hi, ref) { if (AV.livDims) AV.livDims.thr = [lo, hi, ref]; setDims(AV.livDims); },
    decal(dz, dy, sc) { tune.dz = +dz || 0; tune.dy = +dy || 0; tune.sc = +sc || 1; setDims(AV.livDims); },
  };
})();
window.DFS_LIV = LIV;

function setupAircraft(gltf) {
  // Cessna 172 (assets/cessna172.glb): escala, orientação (nariz para -Z) e origem no centro de gravidade
  const model = gltf.scene, S = 0.9, O = { x: 0, y: 1.35, z: 0 };
  shrinkTextures(model, QUAL[qual].tex);
  model.scale.setScalar(S); model.rotation.y = Math.PI; model.position.set(S * O.x, -S * O.y, S * O.z);
  AV.root.add(model); AV.root.updateMatrixWorld(true);
  const Gp = (x, y, z) => new THREE.Vector3(-(x - O.x) * S, (y - O.y) * S, -(z - O.z) * S);   // coords do GLB -> coords do jogo
  const glass = new THREE.MeshPhysicalMaterial({ color: 0xbfd6e4, roughness: 0.03, metalness: 0, transparent: true, opacity: 0.16, depthWrite: false, side: THREE.DoubleSide, envMapIntensity: 1.6 });
  const ext = [], extRoot = model.getObjectByName('Cessna_Exterior');
  if (extRoot) extRoot.traverse((o) => { if (o.isMesh) ext.push(o); });
  model.traverse((o) => {
    if (!o.isMesh) return;
    if (/glass/i.test((o.material && o.material.name) || '')) { o.material = glass; o.renderOrder = 2; o.castShadow = false; o.receiveShadow = false; }
    else { o.castShadow = true; o.receiveShadow = true; }
    if (ext.includes(o)) AV.exterior.push(o); else { AV.interior.push(o); o.castShadow = false; }
  });
  // peças móveis: cada uma ganha um pivô na articulação
  const pivot = (name, hx, hy, hz, meshes) => {
    const g = new THREE.Group(); g.name = name; g.position.copy(Gp(hx, hy, hz));
    AV.root.add(g); g.updateMatrixWorld(true);
    meshes.forEach((m) => m && g.attach(m));
    AV.parts[name] = g;
  };
  if (ext.length >= 28) {
    pivot('propeller', 0, 1.545, 2.45, [ext[2]]);
    pivot('aileron_L', 4.5, 2.13, -0.75, [ext[15]]);
    pivot('aileron_R', -4.5, 2.13, -0.75, [ext[16]]);
    pivot('flap_L', 1.8, 2.03, -0.8, [ext[17]]);
    pivot('flap_R', -1.8, 2.03, -0.8, [ext[18]]);
    pivot('elevator', 0, 1.15, -5.2, [ext[13], ext[14]]);
    pivot('rudder', 0, 1.9, -5.4, [ext[9]]);
    pivot('nosegear', 0, 0.5, 1.55, [ext[20], ext[22]]);
  }
  // manches do piloto e do copiloto: pivô no centro de cada peça
  const yokeMeshes = []; model.traverse((o) => { if (o.isMesh && /Steering/.test(o.name)) yokeMeshes.push(o); });
  yokeMeshes.forEach((o) => {
    const c = new THREE.Box3().setFromObject(o).getCenter(new THREE.Vector3()), g = new THREE.Group();
    g.name = c.x < 0 ? 'yoke_L' : 'yoke_R'; g.position.copy(c); AV.root.add(g); g.updateMatrixWorld(true); g.attach(o); AV.parts[g.name] = g;
  });
  for (const n of ['aileron_L', 'aileron_R', 'flap_L', 'flap_R', 'elevator', 'rudder', 'nosegear', 'propeller', 'yoke_L', 'yoke_R'])
    if (AV.parts[n]) AV.base[n] = { q: AV.parts[n].quaternion.clone(), p: AV.parts[n].position.clone() };
  AV.pts = {
    gearL: Gp(1.425, 0.21, -0.31), gearR: Gp(-1.425, 0.21, -0.31), gearN: Gp(0, 0.22, 1.55), eye: Gp(0.27, 2.0, 0.1),
    wingL: Gp(6.28, 2.26, 0.17), wingR: Gp(-6.28, 2.26, 0.17), tail: Gp(0, 0.95, -6.2), fin: Gp(0, 3.2, -5.9), nose: Gp(0, 1.55, 2.85), hub: Gp(0, 1.545, 2.45),
  };
  AV.radius = { L: 0.27 * S, R: 0.27 * S, N: 0.27 * S }; AV.propR = 1.15 * S;
  // instrumentos vivos exatamente sobre os mostradores impressos do painel do modelo (posições medidas na textura do painel)
  const gaugeMeshes = {};
  [['gauge_asi', 0.354, 1.754, 0.092], ['gauge_ai', 0.261, 1.754, 0.092], ['gauge_alt', 0.151, 1.754, 0.092], ['gauge_rpm', 0.054, 1.754, 0.092],
   ['gauge_tc', 0.354, 1.651, 0.092], ['gauge_hdg', 0.258, 1.651, 0.092], ['gauge_vsi', 0.154, 1.651, 0.092],
   ['gauge_fuel', 0.154, 1.545, 0.092], ['gauge_oil', 0.051, 1.545, 0.092], ['gauge_vor', 0.354, 1.54, 0.1]].forEach(([key, x, y, sz]) => {
    const cv = document.createElement('canvas'); cv.width = cv.height = GAUGE_SIZE;
    const tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = MAX_ANISO;
    const mat = new THREE.MeshBasicMaterial({ map: tex, alphaTest: 0.5, toneMapped: false });
    const m = new THREE.Mesh(new THREE.PlaneGeometry(sz * S, sz * S), mat);
    m.position.copy(Gp(x, y, 0.765)); AV.root.add(m); AV.interior.push(m);
    AV.gauges[key] = { cv, ctx: cv.getContext('2d'), tex, mat }; gaugeMeshes[key] = m;
  });
  if (window.DFS_COCKPIT) DFS_COCKPIT.install({ model, root: AV.root, interior: AV.interior, Gp, S, gaugeMeshes });   // painel novo (painel-c172.js); se não carregar, vale o antigo
  buildAircraftLights(Gp(0, 0.9, 2.7));
  LIV.prepare();
}
