'use strict';
/* =========================================================================
   PAINEL NOVO DO CESSNA 172 (assets/cessna_skyhawk_cockpit.glb)
   Modelo "cessna skyhawk Cockpit" de Shady Tex (Sketchfab) — CC-BY-4.0, ver assets/CREDITS.md

   Como funciona: o painel é carregado à parte e encaixado no GLB do Cessna (que fica na CDN e não é alterado).
   - escala: o modelo é ~5,75x maior que um painel real; o fator K faz o passo entre colunas de instrumentos = 0,10 m,
     o mesmo do painel antigo (3 colunas x 3 linhas de mostradores do Cessna);
   - posição: o ASI do painel novo é ancorado exatamente onde ficava o ASI vivo do painel antigo;
   - instrumentos vivos (canvas do instrumentos.js) são reposicionados sobre os furos do painel novo;
   - o painel antigo (malha fina e larga no plano z≈0,765 do GLB) é escondido por heurística; se algo falhar,
     nada muda e o painel antigo continua valendo.
   Ajuste fino pelo console: DFS_COCKPIT.nudge(dx, dy, dz) [m, referencial do jogo], .scale(f), .off(), .on(), .report()
   ========================================================================= */
window.DFS_COCKPIT = (() => {
  const URL_ = './assets/cessna_skyhawk_cockpit.glb';
  const K = 0.1738;                                   // 0,10 m / 0,5753 (passo entre colunas de furos no modelo)
  const COLS = [1.947, 1.381, 0.797, 0.221], ROWS = [1.731, 1.123, 0.514];   // centros dos furos (z, y do modelo) medidos na geometria
  const HOLE = 0.5, HOLE_SMALL = 0.375;               // diâmetros dos furos (modelo)
  const SPOTS = {                                     // instrumento vivo -> [z, y, diâmetro do furo]
    gauge_asi: [COLS[0], ROWS[0], HOLE], gauge_ai: [COLS[1], ROWS[0], HOLE], gauge_alt: [COLS[2], ROWS[0], HOLE], gauge_vor: [COLS[3], ROWS[0], HOLE],
    gauge_tc: [COLS[0], ROWS[1], HOLE], gauge_hdg: [COLS[1], ROWS[1], HOLE], gauge_vsi: [COLS[2], ROWS[1], HOLE], gauge_rpm: [COLS[2], ROWS[2], HOLE],
    gauge_fuel: [2.869, 1.193, HOLE_SMALL], gauge_oil: [2.476, 1.193, HOLE_SMALL],
  };
  const planeX = (y, z) => 0.01156 - 0.01622 * y - 0.011 * z;   // plano da textura do painel (ajuste por mínimos quadrados)
  const DROP = ['Cube.002_', 'Plane.001_'];             // teto e plano do espelho: o Cessna já tem os seus
  let tplPromise = null;
  const load = () => tplPromise || (tplPromise = new GLTFLoader().loadAsync(URL_).then((g) => g.scene).catch((e) => { console.warn('[painel-c172] não carregou, mantendo painel antigo', e); return null; }));
  const installs = [];   // painéis já montados (um por instância do Cessna)

  function hideOldPanel(ctx) {   // painel antigo = malha fina (em z) e larga, no plano do painel do GLB; medido no referencial do AV.root
    const { model, root, interior, extra } = ctx, hidden = [], box = new THREE.Box3(), sz = new THREE.Vector3(), c = new THREE.Vector3(), mat = new THREE.Matrix4();
    root.updateMatrixWorld(true); const inv = root.matrixWorld.clone().invert();
    for (const m of interior.slice()) {
      if (!m.isMesh || extra.includes(m) || !m.geometry) continue;
      if (!m.geometry.boundingBox) m.geometry.computeBoundingBox();
      mat.copy(inv).multiply(m.matrixWorld); box.copy(m.geometry.boundingBox).applyMatrix4(mat);
      if (box.isEmpty()) continue; box.getSize(sz); box.getCenter(c);
      if (sz.z < 0.12 && sz.x > 0.35 && sz.y > 0.12 && c.z > -0.9 && c.z < -0.5 && c.y > -0.1 && c.y < 0.6) hidden.push(m);
    }
    for (const m of hidden) { m.visible = false; const i = interior.indexOf(m); if (i >= 0) interior.splice(i, 1); }
    return hidden;
  }

  function build(tpl, ctx) {
    const { root, interior, Gp, S, gaugeMeshes } = ctx;
    const ck = new THREE.Group(); ck.name = 'painel_c172_novo';
    const src = tpl.clone(true), drop = [];
    src.traverse((o) => { if (o.isMesh && DROP.some((p) => o.name.startsWith(p))) drop.push(o); });
    drop.forEach((o) => o.parent.remove(o));
    const seen = new Set();
    src.traverse((o) => {
      if (!o.isMesh) return;
      o.castShadow = false; o.receiveShadow = false; o.frustumCulled = false;
      for (const mat of [].concat(o.material)) {
        if (seen.has(mat)) continue; seen.add(mat);
        if (mat.emissiveMap || (mat.emissive && mat.emissive.getHex() > 0)) mat.emissiveIntensity = Math.min(mat.emissiveIntensity == null ? 1 : mat.emissiveIntensity, 0.35);   // não brilhar demais à noite
        if (mat.map && mat.map.anisotropy !== undefined) mat.map.anisotropy = typeof MAX_ANISO !== 'undefined' ? MAX_ANISO : 4;
      }
      interior.push(o);
    });
    ck.add(src);
    // referencial: modelo (frente = -x, esquerda = +z, cima = +y)  ->  jogo (frente = -z, esquerda = -x, cima = +y)
    ck.rotation.y = -Math.PI / 2; ck.scale.setScalar(S * K);
    ck.updateMatrix();
    const asi = SPOTS.gauge_asi, a = new THREE.Vector3(planeX(asi[1], asi[0]), asi[1], asi[0]).applyMatrix4(ck.matrix);
    const target = Gp(0.354, 1.754, 0.765 - 0.03);   // ASI do painel antigo, 3 cm (GLB) mais perto do piloto: sem z-fighting
    ck.position.copy(target).sub(a); ck.updateMatrix();
    root.add(ck);
    // instrumentos vivos sobre os furos do painel novo
    const moved = {};
    for (const [key, [z, y, d]] of Object.entries(SPOTS)) {
      const m = gaugeMeshes[key]; if (!m) continue;
      const w = m.geometry.parameters.width;
      m.position.set(planeX(y, z) + 0.008, y, z).applyMatrix4(ck.matrix);
      m.scale.setScalar(d * 0.96 * K * S / w);
      moved[key] = m;
    }
    const hidden = hideOldPanel({ model: ctx.model, root, interior, extra: [...Object.values(gaugeMeshes), ...(() => { const l = []; ck.traverse((o) => o.isMesh && l.push(o)); return l; })()] });
    return { ck, hidden, moved, base: ck.position.clone(), S };
  }

  return {
    /* chamado ao fim do setupAircraft do C172 */
    install(ctx) {
      load().then((tpl) => {
        if (!tpl) return;
        try {
          const r = build(tpl, ctx); installs.push(r);
          console.info('[painel-c172] painel novo instalado; painel antigo escondido:', r.hidden.map((m) => m.name || '(sem nome)'));
        } catch (e) { console.warn('[painel-c172] falha ao montar, mantendo painel antigo', e); }
      });
    },
    nudge(dx = 0, dy = 0, dz = 0) { installs.forEach((r) => { r.ck.position.x += dx; r.ck.position.y += dy; r.ck.position.z += dz; Object.values(r.moved).forEach((m) => m.position.add(new THREE.Vector3(dx, dy, dz))); }); },
    scale(f = 1) { installs.forEach((r) => { r.ck.scale.multiplyScalar(f); }); },
    off() { installs.forEach((r) => { r.ck.visible = false; r.hidden.forEach((m) => { m.visible = true; }); }); },
    on() { installs.forEach((r) => { r.ck.visible = true; r.hidden.forEach((m) => { m.visible = false; }); }); },
    report() { console.table(installs.map((r) => ({ painelAntigoEscondido: r.hidden.map((m) => m.name).join(', '), pos: r.ck.position.toArray().map((v) => +v.toFixed(3)).join(' ') }))); },
  };
})();
