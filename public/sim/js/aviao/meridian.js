'use strict';
/* =========================================================================
   AVIÃO — Piper PA-46 Meridian (assets/meridian.glb): o modelo vem em metros, nariz para +Z, Y para cima
   ========================================================================= */
function setupMeridian(gltf) {
  const model = gltf.scene, S = 1.043, O = { x: 0, y: 1.167, z: 0.9 };   // escala (envergadura 13,1 m) e origem no centro de gravidade
  const isCk = (o) => /^(interior_|texCocpit)/.test(o.name);
  shrinkTextures(model, QUAL[qual].tex, (o) => !isCk(o));
  shrinkTextures(model, qual === 'high' ? 4096 : QUAL[qual].tex, isCk);   // cockpit nítido: texturas do painel e do interior em resolução total na qualidade Alta
  model.traverse((o) => { if (o.isMesh) for (const m of [].concat(o.material)) for (const k of ['map', 'normalMap', 'roughnessMap', 'metalnessMap', 'aoMap', 'emissiveMap']) if (m[k]) m[k].anisotropy = MAX_ANISO; });   // evita borrado nos ângulos rasantes do painel
  model.scale.setScalar(S); model.rotation.y = Math.PI; model.position.set(S * O.x, -S * O.y, S * O.z);   // nariz -> -Z, rodas a ~1,27 m abaixo do CG (igual ao Cessna)
  AV.root.add(model); AV.root.updateMatrixWorld(true);
  const Gp = (x, y, z) => new THREE.Vector3(-(x - O.x) * S, (y - O.y) * S, -(z - O.z) * S);   // coords do GLB -> coords do jogo
  const glass = new THREE.MeshPhysicalMaterial({ color: 0xbfd6e4, roughness: 0.03, metalness: 0, transparent: true, opacity: 0.16, depthWrite: false, side: THREE.DoubleSide, envMapIntensity: 1.6 });
  const meshes = []; model.traverse((o) => { if (o.isMesh) meshes.push(o); });
  for (const o of meshes) {
    const mats = [].concat(o.material);
    if (mats.some((m) => /glass/i.test(m.name || ''))) { o.material = glass; o.renderOrder = 2; o.castShadow = false; o.receiveShadow = false; }
    else { o.castShadow = true; o.receiveShadow = true; }
    if (/^(interior_|texCocpit)/.test(o.name)) { AV.interior.push(o); o.castShadow = false; } else AV.exterior.push(o);
  }
  // peças móveis: cada grupo ganha um pivô no seu centro (hélice e rodas giram)
  const pivot = (name, list, center) => {
    if (!list.length) return;
    const g = new THREE.Group(); g.name = name;
    if (center) g.position.copy(center); else { const b = new THREE.Box3(); list.forEach((m) => b.expandByObject(m)); b.getCenter(g.position); }
    AV.root.add(g); g.updateMatrixWorld(true);
    list.forEach((m) => g.attach(m));
    AV.parts[name] = g; AV.base[name] = { q: g.quaternion.clone(), p: g.position.clone() };
  };
  pivot('propeller', meshes.filter((m) => /propeller/.test(m.name)), Gp(0, 1.25, 3.7));
  const wheels = meshes.filter((m) => /_wheel_(left|right|front)/.test(m.name));
  const bx = (m) => new THREE.Box3().setFromObject(m).getCenter(new THREE.Vector3()).x;
  pivot('wheel_N', wheels.filter((m) => /front/.test(m.name)));
  pivot('wheel_L', wheels.filter((m) => !/front/.test(m.name) && bx(m) < 0));   // esquerda do avião = x negativo no jogo
  pivot('wheel_R', wheels.filter((m) => !/front/.test(m.name) && bx(m) >= 0));
  AV.pts = {
    gearL: Gp(1.745, 0.15, 0.51), gearR: Gp(-1.745, 0.15, 0.51), gearN: Gp(0, 0.17, 2.79), eye: Gp(0.3, 1.72, 0.95),
    wingL: Gp(6.0, 1.28, 0.58), wingR: Gp(-6.0, 1.28, 0.58), tail: Gp(0, 1.2, -4.0), fin: Gp(0, 3.25, -3.9), nose: Gp(0, 1.25, 4.15), hub: Gp(0, 1.25, 3.7),
  };
  AV.radius = { L: 0.2 * S, R: 0.2 * S, N: 0.16 * S }; AV.propR = 0.87 * S;
  // telas vivas (estilo G1000) sobre as telas fotografadas do painel: PFD do piloto, tela central (motor + mapa) e PFD do copiloto
  // posições medidas na textura do painel (plano em z = 1,425 do GLB): [x do centro, y do centro, largura, altura] em metros
  const gk = qual === 'high' ? 2 : 1;   // fator de supersampling das telas
  [['pfd_L', 0.2895, 1.514, 0.18, 0.135, 512, 384], ['mfd', -0.052, 1.527, 0.19, 0.188, 512, 508], ['pfd_R', -0.315, 1.5175, 0.178, 0.136, 512, 384]].forEach(([key, x, y, w, h, cw, ch]) => {
    const cv = document.createElement('canvas'); cv.width = cw * gk; cv.height = ch * gk;
    const tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = MAX_ANISO;
    const mat = new THREE.MeshBasicMaterial({ map: tex, toneMapped: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w * S, h * S), mat);
    m.position.copy(Gp(x, y, 1.415)); AV.root.add(m); AV.interior.push(m);
    AV.gauges[key] = { cv, ctx: cv.getContext('2d'), tex, mat, k: gk };
  });
  buildAircraftLights(Gp(0, 0.8, 2.8));
  LIV.prepare();
}
