'use strict';
/*CLOUDS_BEGIN*/
/* =========================================================================
   NUVENS EM CAMADAS (baixas / médias / altas) — shader procedural cuja cobertura vem da meteorologia real (weather.js).
   Base das nuvens baixas estimada por 125·(T − Td); cúmulos 3D só em tempo bom; decks seguem o avião (sem limite de mundo).
   ========================================================================= */
const DECKS = [], cloudDrift = new THREE.Vector2();
let cloudLastT = 0, deckRef = null, cbAgl = 1500, cloudFxEl = null, cloudFxOp = '';
function buildCloudDecks() {
  const vert = `varying vec3 vW; void main() { vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }`;
  const frag = `uniform float uCover, uScale, uAlt, uBand, uDark, uOp, uCirrus; uniform vec2 uDrift; uniform vec3 uSunDir, uSunCol, uAmb, uHor; varying vec3 vW;
    float h21(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
    float vn(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(h21(i), h21(i + vec2(1.0, 0.0)), f.x), mix(h21(i + vec2(0.0, 1.0)), h21(i + vec2(1.0, 1.0)), f.x), f.y); }
    float fbm(vec2 p) { float a = 0.5, s = 0.0; for (int i = 0; i < 5; i++) { s += a * vn(p); p = p * 2.03 + vec2(17.1, 9.2); a *= 0.5; } return s; }
    void main() {
      vec3 rel = vW - cameraPosition; float dist = length(rel.xz);
      float aEnv = uOp * (1.0 - smoothstep(35000.0, 62000.0, dist)) * smoothstep(0.0, uBand, abs(cameraPosition.y - uAlt));
      if (aEnv < 0.004) discard;   // OTIMIZAÇÃO: fora da faixa de altitude da camada / na borda distante o resultado é transparente: não calcula o ruído
      vec3 view = normalize(rel);
      vec2 p = (vW.xz - uDrift) / uScale, q = p;
      if (uCirrus > 0.5) { vec2 w = normalize(vec2(0.8, 0.6)); q = vec2(dot(p, w) * 0.28, dot(p, vec2(-w.y, w.x)) * 1.5); }
      float n = fbm(q + 0.35 * vec2(vn(q * 1.7), vn(q * 1.7 + 7.0)));
      float thr = mix(0.82, 0.16, uCover), d = smoothstep(thr, thr + 0.2, n), thick = smoothstep(thr, thr + 0.45, n);
      if (d <= 0.0) discard;   // OTIMIZAÇÃO: pixel de céu limpo: pula o 2º fbm (sombreamento)
      float ns = fbm(q + normalize(uSunDir.xz + vec2(1e-4)) * 0.07), shade = clamp(0.62 + (n - ns) * 3.2, 0.0, 1.0);
      vec3 col = mix(uAmb * 0.7, uAmb + uSunCol * 0.85, shade);
      col = mix(col, col * vec3(0.55, 0.58, 0.64), uDark * thick);
      col += uSunCol * pow(max(dot(view, normalize(uSunDir)), 0.0), 6.0) * 0.25 * d * (1.0 - 0.6 * thick);
      col = mix(col, uHor, smoothstep(6000.0, 60000.0, dist) * 0.75);
      float a = d * aEnv;
      gl_FragColor = vec4(col, a);
      #include <colorspace_fragment>
    }`;
  for (const d of [{ k: 'low', scale: 3600, band: 500, cirrus: 0, op: 0.96 }, { k: 'mid', scale: 6500, band: 700, cirrus: 0, op: 0.8 }, { k: 'high', scale: 9000, band: 400, cirrus: 1, op: 0.7 }]) {
    const u = { uCover: { value: 0 }, uScale: { value: d.scale }, uAlt: { value: 3000 }, uBand: { value: d.band }, uDark: { value: 0 }, uOp: { value: d.op }, uCirrus: { value: d.cirrus }, uDrift: { value: cloudDrift },
      uSunDir: { value: new THREE.Vector3(0, 1, 0) }, uSunCol: { value: new THREE.Color() }, uAmb: { value: new THREE.Color() }, uHor: { value: new THREE.Color() } };
    const mat = new THREE.ShaderMaterial({ uniforms: u, vertexShader: vert, fragmentShader: frag, transparent: true, depthWrite: false, side: THREE.DoubleSide, fog: false, toneMapped: false });
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(130000, 130000).rotateX(-Math.PI / 2), mat);
    mesh.frustumCulled = false; mesh.renderOrder = 3; scene.add(mesh); DECKS.push({ ...d, mesh, u, alt: 3000 });
  }
}
function updateClouds(cp) {
  const now = performance.now(), dt = Math.min(0.1, Math.max(0, (now - cloudLastT) / 1000)); cloudLastT = now;
  const wd = windDir * DEG, sp = windKt / KT * 1.4 + 1.5;
  cloudDrift.x += -Math.sin(wd) * sp * dt; cloudDrift.y += Math.cos(wd) * sp * dt;
  const gh = heightAt(cp.x, cp.z); if (deckRef === null) deckRef = gh; deckRef += (gh - deckRef) * Math.min(1, dt / 90);
  const cbT = wxLive ? clamp(125 * (wxLive.temp - wxLive.dew), 350, 3500) : 1500 + (1 - wx.cover) * 500; cbAgl += (cbT - cbAgl) * Math.min(1, dt / 20);
  const lowAlt = deckRef + cbAgl, midAlt = Math.max(lowAlt + 1500, deckRef + 4200), highAlt = Math.max(midAlt + 2500, deckRef + 8500);
  let white = 0;
  if (cloudMesh) {   // cúmulos 3D: base comum (real), repetição infinita em torno da câmera
    cloudMesh.position.set(cloudDrift.x, lowAlt, cloudDrift.y); cloudWrap.value.set(cp.x, cp.z);
    const S = CLOUD_S, ox = cloudMesh.position.x, oz = cloudMesh.position.z, cells = cloudMesh.userData.cells, frac = cloudMesh.userData.total ? cloudMesh.userData.cnt / cloudMesh.userData.total : 0;
    updateCloudCells(cp, ox, lowAlt, oz);
    if (cp.y > lowAlt - 60 && cp.y < lowAlt + 900) {   // dentro da base do cúmulo: voo por instrumentos (só testa as células onde a câmera está)
      for (const c of cells) {
        let ddx = cp.x - (ox + c.x * S), ddz = cp.z - (oz + c.z * S); ddx -= CLOUD_PER * Math.round(ddx / CLOUD_PER); ddz -= CLOUD_PER * Math.round(ddz / CLOUD_PER);
        const rc = c.r * S; if (ddx * ddx + ddz * ddz > rc * rc * 1.1) continue;
        for (let ci = 0, cn = Math.ceil(frac * c.n); ci < cn; ci++) {
          const [x, y, z, s] = c.puffs[ci], rr = s * S, dy = (cp.y - (lowAlt + y * S)) / (rr * 0.6); if (dy > 1.2 || dy < -1.2) continue;
          let px = cp.x - (ox + x * S), pz = cp.z - (oz + z * S); px -= CLOUD_PER * Math.round(px / CLOUD_PER); pz -= CLOUD_PER * Math.round(pz / CLOUD_PER);
          const dx = px / rr, dz = pz / rr, d2 = dx * dx + dy * dy + dz * dz; if (d2 < 1.3) white = Math.max(white, 1 - Math.sqrt(d2) / 1.14);
        }
      }
    }
  }
  const sunI = clamp(sun.intensity / 3.2, 0.07, 1.1), dark = clamp(wx.cover * 0.3 + wx.rain * 0.5, 0, 0.75), alts = { low: lowAlt, mid: midAlt, high: highAlt };
  for (const d of DECKS) {
    const u = d.u; d.alt = alts[d.k]; d.mesh.visible = !(qual === 'low' && d.k === 'mid') && wx[d.k] > 0.012;   // camada sem cobertura nem é desenhada
    d.mesh.position.set(cp.x, d.alt, cp.z); u.uAlt.value = d.alt; u.uCover.value = wx[d.k]; u.uDark.value = d.k === 'high' ? 0 : dark;
    u.uSunDir.value.copy(lightDir); u.uSunCol.value.copy(sun.color).multiplyScalar(sunI); u.uAmb.value.copy(skyHor).multiplyScalar(0.55); u.uHor.value.copy(skyHor);
    if (!d.cirrus) { const dyc = Math.abs(cp.y - d.alt), half = d.band * 0.5; if (dyc < half) white = Math.max(white, Math.pow(wx[d.k], 1.4) * 0.9 * (1 - dyc / half)); }   // dentro da camada: voo por instrumentos
  }
  const op = (clamp(white, 0, 1) * 0.92).toFixed(3); if (op !== cloudFxOp) { cloudFxOp = op; (cloudFxEl || (cloudFxEl = $('cloudfx'))).style.opacity = op; }
}
// meteorologia real (weather.js → Open-Meteo)
let wxLive = null;
window.DFS_WX_SET = (d, first) => {
  const storm = d.code >= 95, driz = d.code >= 51 && d.code <= 57, rainy = (d.code >= 61 && d.code <= 67) || (d.code >= 80 && d.code <= 82);
  let rainI = clamp(d.precip / 4, 0, 1); if (driz) rainI = Math.max(rainI, 0.15); if (rainy) rainI = Math.max(rainI, 0.3); if (storm) rainI = Math.max(rainI, 0.9);
  const fog = d.code === 45 || d.code === 48 || d.vis < 1500, vis = clamp(fog ? Math.min(d.vis, 1200) : d.vis, 300, 1e5);
  WX.live = { name: d.name, cover: clamp(Math.max(d.cover, rainI * 0.85), 0, 1), vis, rain: rainI, gust: 1 + clamp((d.gustKt - d.windKt) / 10, 0, 1.4), turb: clamp(0.8 + rainI * 1.2 + (storm ? 1.2 : 0) + d.low * 0.3, 0.6, 2.8), wind: 1, clouds: 1,
    low: clamp(Math.max(d.low, rainI * 0.9, fog ? 0.8 : 0), 0, 1), mid: clamp(Math.max(d.mid, rainy || storm ? 0.7 : 0), 0, 1), high: d.high };
  wxLive = d; window.wxLive = d; wxKey = 'live'; windDir = Math.round(d.windDir) % 360; windKt = clamp(d.windKt, 0, 35);
  toast(`Meteorologia real · ${d.name} · nuvens ${Math.round(d.cover * 100)}% · vento ${String(windDir).padStart(3, '0')}°/${Math.round(windKt)} kt · ${Math.round(d.temp)}°C`, first ? 5 : 3.5);
};
/*CLOUDS_END*/

function updateWeather(dt) {
  if (!wxLive && (wxTimer -= dt) <= 0) { wxTimer = (8 + Math.random() * 10) * 60; setWeather(pickWeather(timeOfDay, wxKey)); }   // a cada 8–18 min de voo
  const T = WX[wxKey], a = 1 - Math.exp(-dt / 6);
  for (const k of ['cover', 'rain', 'gust', 'turb', 'wind', 'clouds', 'low', 'mid', 'high']) wx[k] += (T[k] - wx[k]) * a;
  wx.vis = Math.exp(lerp(Math.log(wx.vis), Math.log(T.vis), a));
  cloudMat.color.setRGB(1, 1, 1).lerp(wxGray.setRGB(0.5, 0.53, 0.57), wx.cover * 0.55);
  if (cloudMesh) { const f = smooth(0.02, 0.28, wx.low) * (1 - smooth(0.55, 0.85, wx.low)), c = Math.floor(cloudPuffs.length * QUAL[qual].clouds * f); if (cloudMesh.count !== c) cloudMesh.count = c; }   // cúmulos 3D só com nuvens baixas esparsas
  if (wx.rain > 0.7) {   // relâmpagos e trovões na tempestade
    if ((nextFlash -= dt) <= 0) { flash = 1; nextFlash = 5 + rng() * 12; setTimeout(() => Sound.burst(2.2, 260, 0.5), 700 + rng() * 2500); }
  }
  flash *= Math.exp(-dt * 9);
}
const rain = (() => {
  const N = 2200, pos = new Float32Array(N * 6), off = new Float32Array(N * 3), B = 70;
  for (let i = 0; i < N * 3; i++) off[i] = (rng() - 0.5) * B * 2;
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  const l = new THREE.LineSegments(g, new THREE.LineBasicMaterial({ color: 0xc9d6e4, transparent: true, opacity: 0.3, depthWrite: false, fog: false }));
  l.frustumCulled = false; l.visible = false; l.renderOrder = 3; scene.add(l);
  return { l, g, N, pos, off, B };
})();
function updateRain(dt, cp) {   // gotas no referencial do avião: riscam na direção do vento relativo
  const ra = wx.rain; rain.l.visible = ra > 0.02; if (!rain.l.visible) return;
  const n = Math.floor(rain.N * clamp(ra, 0, 1) * (qual === 'low' ? 0.4 : qual === 'med' ? 0.7 : 1)), B = rain.B, o = rain.off, p = rain.pos;
  const vx = -P.vel.x, vy = -9 - P.vel.y, vz = -P.vel.z; let sl = Math.hypot(vx, vy, vz) * 0.03; const k = sl > 6 ? 6 / sl : 1; sl = 0.03 * k;
  rain.l.material.opacity = 0.12 + 0.3 * ra; rain.g.setDrawRange(0, n * 2);
  for (let i = 0; i < n; i++) {
    for (let a = 0; a < 3; a++) {   // OTIMIZAÇÃO: sem criar um array [vx,vy,vz] por gota e por eixo (6.600 alocações/quadro na chuva forte)
      let v = o[i * 3 + a] + (a === 0 ? vx : a === 1 ? vy : vz) * dt; if (v > B) v -= 2 * B; else if (v < -B) v += 2 * B; o[i * 3 + a] = v;
    }
    const x = cp.x + o[i * 3], y = cp.y + o[i * 3 + 1], z = cp.z + o[i * 3 + 2];
    p[i * 6] = x; p[i * 6 + 1] = y; p[i * 6 + 2] = z; p[i * 6 + 3] = x - vx * sl; p[i * 6 + 4] = y - vy * sl; p[i * 6 + 5] = z - vz * sl;
  }
  rain.g.attributes.position.needsUpdate = true;
}
