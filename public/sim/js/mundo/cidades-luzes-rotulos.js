'use strict';
/*PLACES_BEGIN*/
/* =========================================================================
   CIDADES: luzes noturnas (ruas iluminadas + brilho no céu), rótulos com o nome e faixa "cidade sobrevoada".
   Posições e nomes: world.json (Caruaru) + OpenStreetMap (places.js). Funciona também nos mundos do brasil.js.
   ========================================================================= */
const PLC = { group: new THREE.Group(), list: [], lights: null, glows: [], labels: [], gen: 0, cur: '', t: 0, last: 0 };
scene.add(PLC.group);
const cityLightMat = new THREE.PointsMaterial({ size: 2.4, sizeAttenuation: false, vertexColors: true, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending, fog: false, toneMapped: false });
const PL_TYPE = { city: 'cidade', town: 'cidade', suburb: 'bairro', village: 'vilarejo', hamlet: 'povoado' };
let glowTex = null;
function glowTexture() {
  if (glowTex) return glowTex; const c = document.createElement('canvas'); c.width = c.height = 128; const g = c.getContext('2d'), gr = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  gr.addColorStop(0, 'rgba(255,190,110,1)'); gr.addColorStop(0.35, 'rgba(255,150,70,0.45)'); gr.addColorStop(1, 'rgba(255,120,40,0)'); g.fillStyle = gr; g.fillRect(0, 0, 128, 128);
  glowTex = new THREE.CanvasTexture(c); glowTex.colorSpace = THREE.SRGBColorSpace; return glowTex;
}
function labelSprite(name, type) {
  const c = document.createElement('canvas'), g = c.getContext('2d'), fs = type === 'city' ? 46 : type === 'town' ? 40 : 34, font = `600 ${fs}px system-ui, sans-serif`;
  g.font = font; c.width = Math.ceil(g.measureText(name).width) + 58; c.height = fs + 36; g.font = font; g.textBaseline = 'middle'; g.lineJoin = 'round';
  g.fillStyle = '#ffd24a'; g.beginPath(); g.arc(20, c.height / 2, 8, 0, 7); g.fill(); g.strokeStyle = 'rgba(0,0,0,.65)'; g.lineWidth = 3; g.stroke();
  g.lineWidth = 7; g.strokeStyle = 'rgba(0,0,0,.7)'; g.strokeText(name, 40, c.height / 2 + 2); g.fillStyle = '#fff'; g.fillText(name, 40, c.height / 2 + 2);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
  const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: t, sizeAttenuation: false, depthWrite: false, transparent: true, fog: false, toneMapped: false })), h = type === 'city' ? 0.05 : type === 'town' ? 0.042 : 0.034;
  sp.scale.set(h * c.width / c.height, h, 1); sp.renderOrder = 10; return sp;
}
function clearPlaces() {
  PLC.gen++;
  PLC.group.traverse((o) => { if (o.geometry) o.geometry.dispose(); if (o.material && o.material !== cityLightMat) { if (o.material.map && o.material.map !== glowTex) o.material.map.dispose(); o.material.dispose(); } });
  PLC.group.clear(); PLC.list = []; PLC.lights = null; PLC.glows = []; PLC.labels = []; PLC.cur = ''; const b = $('cityBanner'); if (b) b.style.opacity = 0;
}
const placeRadius = (p) => clamp(3.3 * Math.sqrt(p.pop), p.type === 'hamlet' ? 90 : 150, 4200);
async function buildPlaces() {
  clearPlaces(); const gen = PLC.gen;
  const ps = W.villages.map((v) => ({ name: v.name || '', type: v.name ? (v.r >= 1000 ? 'city' : 'town') : 'hamlet', x: v.x, z: v.z, r: Math.max(v.r, 120) }));
  if (window.DFSP && window.DFST) {
    const cs = [[-HALF, -HALF], [HALF, -HALF], [-HALF, HALF], [HALF, HALF]].map(([x, z]) => window.DFST.latlon(x, z)).filter(Boolean);
    if (cs.length === 4) {
      let osm = []; try { osm = await window.DFSP.load(Math.min(...cs.map((q) => q[0])), Math.min(...cs.map((q) => q[1])), Math.max(...cs.map((q) => q[0])), Math.max(...cs.map((q) => q[1]))); } catch (e) { /* sem rede: só o que o mundo já tem */ }
      if (gen !== PLC.gen) return;
      for (const o of osm) {
        const xz = window.DFST.toXZ(o.lat, o.lon); if (!xz || Math.abs(xz[0]) > HALF - 200 || Math.abs(xz[1]) > HALF - 200) continue;
        const near = ps.find((q) => Math.hypot(q.x - xz[0], q.z - xz[1]) < Math.max(q.r * 0.9, 600));
        if (near) { if (!near.name) { near.name = o.name; near.type = o.type; near.r = Math.max(near.r, o.pop > 3000 ? placeRadius(o) : 0); } continue; }
        ps.push({ name: o.name, type: o.type, x: xz[0], z: xz[1], r: placeRadius(o) });
      }
    }
  }
  const pos = [], col = [], rn = mulberry32(31337);
  for (const p of ps) {
    p.h = heightAt(p.x, p.z);
    const R = Math.min(p.r, 3600), th = rn() * Math.PI, c = Math.cos(th), s = Math.sin(th), street = R > 900 ? 100 : R > 400 ? 80 : 60, step = R > 900 ? 26 : 20;
    for (let a = -R; a <= R; a += street) for (let b = -R; b <= R; b += step) for (let sw = 0; sw < 2; sw++) {
      const u = sw ? b : a, v = sw ? a : b, rr = Math.hypot(u, v) / R;
      if (rr > 0.93 + 0.12 * noise((p.x + u) * 0.004, (p.z + v) * 0.004) || rn() > 0.9 * (1 - 0.65 * rr * rr)) continue;
      const x = p.x + u * c - v * s + (rn() - 0.5) * 5, z = p.z + u * s + v * c + (rn() - 0.5) * 5, h = heightAt(x, z);
      if (h < 1.5 || waterAt(x, z, h) > -Infinity || nearRunway(x, z, 40)) continue;
      const w = rn(); pos.push(x, h + 7, z); col.push(1, 0.58 + 0.3 * w, 0.22 + (w > 0.8 ? 0.5 * w : 0.05));   // sódio âmbar, alguns LED brancos
    }
    if (pos.length > 330000) break;
    await new Promise((r) => setTimeout(r, 0)); if (gen !== PLC.gen) return;
  }
  const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3)); geo.computeBoundingSphere();
  PLC.lights = new THREE.Points(geo, cityLightMat); PLC.lights.frustumCulled = false; PLC.lights.visible = false; PLC.group.add(PLC.lights);
  for (const p of ps) {
    if (p.r >= 450) {
      const m = new THREE.Mesh(new THREE.CircleGeometry(Math.min(p.r, 3600) * 1.5, 28).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ map: glowTexture(), transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending, fog: false, toneMapped: false }));
      m.position.set(p.x, p.h + 55, p.z); m.userData.k = clamp(p.r / 2000, 0.35, 1); m.visible = false; PLC.group.add(m); PLC.glows.push(m);
    }
    if (p.name && PLC.labels.length < 140) { const sp = labelSprite(p.name, p.type); sp.position.set(p.x, p.h + 160 + p.r * 0.1, p.z); sp.userData.p = p; sp.visible = false; PLC.group.add(sp); PLC.labels.push(sp); }
  }
  PLC.list = ps;
}
function updatePlaces(cp) {
  const now = performance.now(), dt = Math.min(0.2, (now - PLC.last) / 1000); PLC.last = now;
  const k = clamp(night * 1.15, 0, 1);
  cityLightMat.opacity = 0.95 * k; if (PLC.lights) PLC.lights.visible = k > 0.02;
  for (const g of PLC.glows) { g.visible = k > 0.02; g.material.opacity = 0.34 * k * g.userData.k; }
  if ((PLC.t -= dt) > 0) return; PLC.t = 0.4;
  const vis = [];
  for (const sp of PLC.labels) {
    const p = sp.userData.p, d = Math.hypot(p.x - cp.x, p.z - cp.z), range = p.type === 'city' || p.type === 'town' ? 45000 : p.type === 'suburb' ? 9000 : 14000;
    sp.visible = false; if (d < range && d > 1200) { sp.material.opacity = smooth(1200, 3500, d) * (1 - smooth(range * 0.7, range, d)); vis.push([d, sp]); }
  }
  vis.sort((a, b) => a[0] - b[0]); for (let i = 0; i < Math.min(vis.length, 14); i++) vis[i][1].visible = true;
  let best = null, bd = 1e18;
  for (const p of PLC.list) { if (!p.name) continue; const lim = Math.max(p.r * 1.1, 700), d = Math.hypot(p.x - cp.x, p.z - cp.z) / lim; if (d < 1 && d < bd) { bd = d; best = p; } }
  const b = $('cityBanner'); if (!b) return;
  if (best) { const t = `📍 ${best.name}`; if (PLC.cur !== t) { PLC.cur = t; b.innerHTML = `${t} <small style="opacity:.7;font-weight:500">· ${PL_TYPE[best.type] || ''}</small>`; } b.style.opacity = 1; } else { PLC.cur = ''; b.style.opacity = 0; }
}
/*PLACES_END*/
