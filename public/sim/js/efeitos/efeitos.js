'use strict';
/* =========================================================================
   EFEITOS (explosão / espirro de água)
   ========================================================================= */
const spriteTex = (() => {
  const c = document.createElement('canvas'); c.width = c.height = 64;
  const g = c.getContext('2d'), gr = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.4, 'rgba(255,255,255,0.6)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = gr; g.fillRect(0, 0, 64, 64); return new THREE.CanvasTexture(c);
})();
const FX = (() => {
  const make = (n, mat) => {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(n * 3), 3)); g.setAttribute('color', new THREE.BufferAttribute(new Float32Array(n * 3), 3));
    const p = new THREE.Points(g, mat); p.frustumCulled = false; p.visible = false; scene.add(p);
    return { p, n, vel: new Float32Array(n * 3) };
  };
  const fire = make(180, new THREE.PointsMaterial({ size: 7, map: spriteTex, vertexColors: true, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false }));
  const smoke = make(100, new THREE.PointsMaterial({ size: 26, map: spriteTex, vertexColors: true, transparent: true, opacity: 0.6, depthWrite: false }));
  let t = 99;
  return {
    spawn(pos, isWater) {
      t = 0;
      for (const [sys, isSmoke] of [[fire, false], [smoke, true]]) {
        const pa = sys.p.geometry.attributes.position.array, ca = sys.p.geometry.attributes.color.array;
        for (let i = 0; i < sys.n; i++) {
          pa[i * 3] = pos.x + (rng() - 0.5) * 3; pa[i * 3 + 1] = pos.y + (rng() - 0.5) * 2; pa[i * 3 + 2] = pos.z + (rng() - 0.5) * 3;
          const th = rng() * Math.PI * 2, ph = rng() * Math.PI * 0.5, sp = isSmoke ? 2 + rng() * 6 : 8 + rng() * 24;
          sys.vel[i * 3] = Math.cos(th) * Math.cos(ph) * sp; sys.vel[i * 3 + 1] = Math.sin(ph) * sp + (isSmoke ? 3 : 6); sys.vel[i * 3 + 2] = Math.sin(th) * Math.cos(ph) * sp;
          if (isWater) { const v = 0.8 + rng() * 0.2; ca[i * 3] = v * 0.85; ca[i * 3 + 1] = v * 0.92; ca[i * 3 + 2] = v; }
          else if (isSmoke) { const v = 0.12 + rng() * 0.1; ca[i * 3] = ca[i * 3 + 1] = ca[i * 3 + 2] = v; }
          else { ca[i * 3] = 1; ca[i * 3 + 1] = 0.45 + rng() * 0.45; ca[i * 3 + 2] = 0.1 * rng(); }
        }
        sys.p.geometry.attributes.position.needsUpdate = true; sys.p.geometry.attributes.color.needsUpdate = true; sys.p.visible = true;
      }
      smoke.p.material.opacity = isWater ? 0.35 : 0.6;
    },
    update(dt) {
      if (t > 12) return; t += dt;
      const fa = fire.p.geometry.attributes.position.array, fc = fire.p.geometry.attributes.color.array;
      for (let i = 0; i < fire.n; i++) {
        fire.vel[i * 3] *= 0.985; fire.vel[i * 3 + 2] *= 0.985; fire.vel[i * 3 + 1] -= 7 * dt;
        fa[i * 3] += fire.vel[i * 3] * dt; fa[i * 3 + 1] += fire.vel[i * 3 + 1] * dt; fa[i * 3 + 2] += fire.vel[i * 3 + 2] * dt;
        const k = Math.exp(-dt * 1.6); fc[i * 3] *= k; fc[i * 3 + 1] *= k; fc[i * 3 + 2] *= k;
      }
      const sa = smoke.p.geometry.attributes.position.array;
      for (let i = 0; i < smoke.n; i++) { smoke.vel[i * 3 + 1] += 0.6 * dt; sa[i * 3] += smoke.vel[i * 3] * dt; sa[i * 3 + 1] += smoke.vel[i * 3 + 1] * dt; sa[i * 3 + 2] += smoke.vel[i * 3 + 2] * dt; }
      smoke.p.material.opacity = Math.max(0, smoke.p.material.opacity - dt * 0.05);
      fire.p.geometry.attributes.position.needsUpdate = true; fire.p.geometry.attributes.color.needsUpdate = true; smoke.p.geometry.attributes.position.needsUpdate = true;
      if (t > 12) this.clear();
    },
    clear() { t = 99; fire.p.visible = false; smoke.p.visible = false; },
  };
})();
