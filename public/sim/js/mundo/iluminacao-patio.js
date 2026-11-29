'use strict';
/* =========================================================================
   ILUMINAÇÃO NOTURNA DOS PÁTIOS
   - Todo pátio ganha "poças" de luz no chão sob cada poste (baratas: 1 malha por aeroporto, brilho aditivo),
     visíveis também de longe/do ar.
   - Os postes mais próximos da câmera recebem luzes de verdade (um conjunto fixo, reposicionado),
     que iluminam o avião, as marcações, o caminhão e os hangares.
   Tudo acompanha a variável `night` (0 = dia, 1 = noite) via DFS_PATIO.update(), chamado por updateSky().
   Depende de (globais do jogo): THREE, scene, camera, airports.
   ========================================================================= */
(function () {
  const CFG = {
    luzes: 4,            // luzes reais reposicionadas nos postes mais próximos
    altura: 14,          // m acima do pátio
    alcance: 130,        // m
    intensidade: 100,    // com a noite cheia
    cor: 0xffe6bd,
    brilhoChao: 0.15,    // opacidade das poças de luz com a noite cheia
    raioMax: 1800,       // m: além disso as luzes reais ficam apagadas
  };
  let mat = null, pool = null, tNext = 0;
  const _c = { x: 0, y: 0, z: 0 };

  function glowMaterial() {
    if (mat) return mat;
    const c = document.createElement('canvas'); c.width = c.height = 128;
    const g = c.getContext('2d'), gr = g.createRadialGradient(64, 64, 0, 64, 64, 64);
    gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.35, 'rgba(255,255,255,0.62)'); gr.addColorStop(0.7, 'rgba(255,255,255,0.18)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = gr; g.fillRect(0, 0, 128, 128);
    const tex = new THREE.CanvasTexture(c);
    mat = new THREE.MeshBasicMaterial({ map: tex, color: CFG.cor, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -5, polygonOffsetUnits: -10 });
    mat.visible = false;
    return mat;
  }

  // chamado por aeroportos.js · addAirportDetails(), com as mesmas medidas usadas para os postes do pátio
  function add(ap, grp, L, apronU, apronD, apronL) {
    const back = ap.wid / 2 + ap.off + 0.5 + apronD, nP = Math.max(ap.main ? 6 : 2, Math.round(apronL / 70));
    const v = back - Math.min(apronD * 0.45, 18), r = Math.max(28, Math.min(52, apronD * 0.8));
    const pos = [], uv = [], idx = [], spots = [];
    grp.updateMatrixWorld(true);
    for (let i = 0; i < nP; i++) {
      const u = apronU - apronL / 2 + 25 + i * (apronL - 50) / Math.max(1, nP - 1), k = pos.length / 3;
      for (const [du, dv] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) { const w = L(u + du * r, v + dv * r, 0.1); pos.push(w.x, w.y, w.z); uv.push((du + 1) / 2, (dv + 1) / 2); }
      idx.push(k, k + 1, k + 2, k, k + 2, k + 3);
      spots.push(grp.localToWorld(L(u, v, CFG.altura)));
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx);
    const m = new THREE.Mesh(g, glowMaterial()); m.renderOrder = 3; grp.add(m);
    ap.apronSpots = spots; tNext = 0;
  }

  function ensurePool() {
    if (pool) return pool;
    pool = [];
    for (let i = 0; i < CFG.luzes; i++) { const l = new THREE.PointLight(CFG.cor, 0, CFG.alcance, 1.5); l.castShadow = false; scene.add(l); pool.push(l); }
    return pool;
  }

  function update(night) {
    if (typeof scene === 'undefined' || typeof THREE === 'undefined') return;
    const n = Math.max(0, Math.min(1, night || 0)), m = glowMaterial(), lights = ensurePool();
    m.opacity = CFG.brilhoChao * n; m.visible = n > 0.02;
    if (n <= 0.02) { for (const l of lights) l.intensity = 0; return; }
    const now = performance.now();
    if (now >= tNext) {   // escolhe os postes mais próximos da câmera (2x por segundo)
      tNext = now + 500;
      const list = typeof airports !== 'undefined' ? airports : [], cp = typeof camera !== 'undefined' ? camera.position : _c, best = [];
      for (const ap of list) {
        if (!ap.apronSpots || !ap.grp || !ap.grp.parent) continue;
        for (const s of ap.apronSpots) {
          const d = Math.hypot(s.x - cp.x, s.y - cp.y, s.z - cp.z); if (d > CFG.raioMax) continue;
          let j = best.length; while (j > 0 && best[j - 1].d > d) j--;
          if (j < lights.length) { best.splice(j, 0, { d, s }); if (best.length > lights.length) best.pop(); }
        }
      }
      lights.forEach((l, i) => { const b = best[i]; l.userData.on = !!b; if (b) l.position.copy(b.s); });
    }
    for (const l of lights) l.intensity = l.userData.on ? CFG.intensidade * n : 0;
  }

  // pontos de luz em posições livres (u,v) — usado pelos pátios do traçado real (osm-ligacao.js)
  function addSpots(ap, grp, L, pts, r) {
    const pos = [], uv = [], idx = [], spots = [];
    grp.updateMatrixWorld(true);
    for (const [u, v] of pts) {
      const k = pos.length / 3;
      for (const [du, dv] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) { const w = L(u + du * r, v + dv * r, 0.1); pos.push(w.x, w.y, w.z); uv.push((du + 1) / 2, (dv + 1) / 2); }
      idx.push(k, k + 1, k + 2, k, k + 2, k + 3);
      spots.push(grp.localToWorld(L(u, v, CFG.altura)));
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx);
    const m = new THREE.Mesh(g, glowMaterial()); m.renderOrder = 3; grp.add(m);
    ap.apronSpots = spots; tNext = 0;
  }

  window.DFS_PATIO = { cfg: CFG, add, addSpots, update };
})();
