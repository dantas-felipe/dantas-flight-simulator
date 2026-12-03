'use strict';
/* =========================================================================
   MENU INICIAL — Cessna 172 real (o mesmo cessna172.glb do jogo) girando suavemente num mini-renderizador próprio.
   Se algo falhar, continua o desenho SVG que já está na tela.
   ========================================================================= */
function startMenuCessna(srcScene) {
  // OTIMIZAÇÃO: o CSS (index.html) esconde este canvas para sempre (a tela inicial usa o #hmPlane3d); criar o renderizador só gastava um 3º contexto
  // WebGL com antialias, PMREM e um desenho por quadro invisível. Para reativar, defina window.DFS_MENU_CESSNA_LEGACY = true antes do carregamento.
  if (!window.DFS_MENU_CESSNA_LEGACY) return;
  const hero = document.querySelector('.hm-hero'); if (!hero || !srcScene) return;
  const model = srcScene.clone(true);   // cópia feita ANTES do setupAircraft mexer no modelo do jogo
  const isGlass = (m) => /glass/i.test((m && m.name) || '');
  model.traverse((o) => {
    if (!o.isMesh) return;
    const fix = (m) => { const c = m.clone(); if (isGlass(m)) { c.color.set(0xbfd6e4); c.roughness = 0.05; c.metalness = 0; c.transparent = true; c.opacity = 0.3; c.depthWrite = false; c.side = THREE.DoubleSide; } return c; };
    o.material = Array.isArray(o.material) ? o.material.map(fix) : fix(o.material);
    if (isGlass(Array.isArray(o.material) ? o.material[0] : o.material)) o.renderOrder = 2;
  });
  // hélice: pivô no eixo do motor (mesmos números do jogo) para girar
  let prop = null;
  const ext = [], extRoot = model.getObjectByName('Cessna_Exterior');
  if (extRoot) extRoot.traverse((o) => { if (o.isMesh) ext.push(o); });
  model.updateMatrixWorld(true);
  if (ext.length >= 28) { prop = new THREE.Group(); prop.position.set(0, 1.545, 2.45); model.add(prop); prop.updateMatrixWorld(true); prop.attach(ext[2]); }
  // centraliza e mede
  model.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(model), size = box.getSize(new THREE.Vector3()), ctr = box.getCenter(new THREE.Vector3());
  model.position.sub(ctr);
  const cv = document.createElement('canvas'); cv.className = 'hm-cessna'; cv.setAttribute('aria-hidden', 'true'); hero.appendChild(cv);
  let renderer;
  try { renderer = new THREE.WebGLRenderer({ canvas: cv, antialias: true, alpha: true, powerPreference: 'low-power' }); } catch (e) { cv.remove(); return; }
  renderer.setClearColor(0x000000, 0); renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 1.05;
  const scene = new THREE.Scene(), cam = new THREE.PerspectiveCamera(26, 2, 0.1, 200);
  const rig = new THREE.Group(), tilt = new THREE.Group(); scene.add(rig); rig.add(tilt); tilt.add(model);   // modelo bruto: nariz para +Z, Y para cima
  scene.add(new THREE.HemisphereLight(0xa9c8ff, 0x1a2538, 0.9));
  const key = new THREE.DirectionalLight(0xfff1de, 2.4); key.position.set(7, 9, 8); scene.add(key);
  const rim = new THREE.DirectionalLight(0x58a8ff, 1.8); rim.position.set(-8, 3, -7); scene.add(rim);
  import('three/addons/environments/RoomEnvironment.js').then(({ RoomEnvironment }) => {
    const pm = new THREE.PMREMGenerator(renderer); scene.environment = pm.fromScene(new RoomEnvironment(), 0.04).texture; pm.dispose();
    model.traverse((o) => { if (o.isMesh) [].concat(o.material).forEach((m) => { m.envMapIntensity = 0.85; }); });
  }).catch(() => { /* só com as luzes */ });
  const BASE_YAW = Math.PI / 2 - 0.5;   // nariz para a direita e um pouco para o observador
  tilt.rotation.x = -0.1;               // nariz levemente para cima
  const R = Math.hypot(size.x, size.z) / 2;
  function fit() {
    const w = hero.clientWidth, h = hero.clientHeight; if (!w || !h) return;
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2)); renderer.setSize(w, h, false);
    cam.aspect = w / h; cam.updateProjectionMatrix();
    const tv = Math.tan(cam.fov * Math.PI / 360), th = tv * cam.aspect;
    const dist = Math.max(R / th, (size.y * 0.5 * 1.5) / tv) * 1.02;
    cam.position.set(0, dist * 0.2, dist); cam.lookAt(0, 0, 0);
  }
  fit(); if (window.ResizeObserver) new ResizeObserver(fit).observe(hero); else addEventListener('resize', fit);
  let last = performance.now(), t = 0, shown = false;
  const loop = (now) => {
    requestAnimationFrame(loop);
    const st = document.getElementById('start');
    if (document.hidden || !st || st.classList.contains('hidden')) { last = now; return; }   // pausa quando o menu não está na tela
    const dt = Math.min(0.05, (now - last) / 1000); last = now; t += dt;
    rig.rotation.y = BASE_YAW + Math.sin(t * 0.35) * 0.14;
    tilt.rotation.z = 0.1 + Math.sin(t * 0.6) * 0.03;
    rig.position.y = Math.sin(t * 0.9) * 0.12;
    if (prop) prop.rotation.z += dt * 22;
    renderer.render(scene, cam);
    if (!shown) { shown = true; hero.classList.add('has3d'); }
  };
  requestAnimationFrame(loop);
}
