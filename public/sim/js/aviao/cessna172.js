'use strict';
/* =========================================================================
   AVIÃO — Cessna 172 (assets/cessna172.glb) e peças animadas
   ========================================================================= */
const AV = { root: new THREE.Group(), parts: {}, base: {}, pts: {}, gauges: {}, interior: [], exterior: [], gearRig: null };
scene.add(AV.root);
const GAUGE_SIZE = 256;
function shrinkTextures(root, maxSize, only) {   // reduz a memória de vídeo: redimensiona texturas maiores que o limite (only = filtro opcional de malhas)
  const seen = new Set();
  root.traverse((o) => {
    if (!o.isMesh || (only && !only(o))) return;
    for (const m of [].concat(o.material)) for (const k of ['map', 'normalMap', 'roughnessMap', 'metalnessMap', 'aoMap', 'emissiveMap']) {
      const t = m[k]; if (!t || seen.has(t) || !t.image) continue; seen.add(t);
      const im = t.image, sc = Math.min(1, maxSize / Math.max(im.width, im.height)); if (sc >= 1) continue;
      const c = document.createElement('canvas'); c.width = Math.max(1, Math.round(im.width * sc)); c.height = Math.max(1, Math.round(im.height * sc));
      c.getContext('2d').drawImage(im, 0, 0, c.width, c.height);
      if (im.close) im.close(); t.image = c; t.needsUpdate = true;
    }
  });
}
/* luzes (navegação, strobe, farol de pouso) e disco de hélice borrada — usados por todas as aeronaves */
function buildAircraftLights(spotPos) {
  const spr = (pos, color, size) => {
    const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: spriteTex, color, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false }));
    sp.scale.setScalar(size); sp.position.copy(pos); sp.visible = false; AV.root.add(sp); return sp;
  };
  const tailPos = AV.pts.fin.clone().add(new THREE.Vector3(0, -0.5, 0.25));
  const spot = new THREE.SpotLight(0xfff1d6, 0, 600, 0.32, 0.5, 2);
  spot.position.copy(spotPos); spot.target.position.set(0, -12, -90); AV.root.add(spot, spot.target);
  AV.lights = { navL: spr(AV.pts.wingL, 0xff2a1a, 0.7), navR: spr(AV.pts.wingR, 0x2aff55, 0.7), navT: spr(tailPos, 0xffffff, 0.5),
    strobes: [spr(AV.pts.wingL, 0xffffff, 2.2), spr(AV.pts.wingR, 0xffffff, 2.2), spr(tailPos, 0xffffff, 2.2)], spot };
  // disco de hélice borrada
  const dc = document.createElement('canvas'); dc.width = dc.height = 128;
  const dg = dc.getContext('2d'), gr = dg.createRadialGradient(64, 64, 6, 64, 64, 64);
  gr.addColorStop(0, 'rgba(30,30,30,0)'); gr.addColorStop(0.2, 'rgba(30,30,30,0.5)'); gr.addColorStop(0.85, 'rgba(40,40,40,0.35)'); gr.addColorStop(0.92, 'rgba(230,200,40,0.5)'); gr.addColorStop(1, 'rgba(0,0,0,0)');
  dg.fillStyle = gr; dg.fillRect(0, 0, 128, 128);
  const discTex = new THREE.CanvasTexture(dc);
  AV.disc = new THREE.Mesh(new THREE.CircleGeometry(AV.propR, 40), new THREE.MeshBasicMaterial({ map: discTex, transparent: true, depthWrite: false, side: THREE.DoubleSide, opacity: 0 }));
  AV.disc.position.copy(AV.pts.hub).add(new THREE.Vector3(0, 0, -0.1));
  AV.root.add(AV.disc);
}
