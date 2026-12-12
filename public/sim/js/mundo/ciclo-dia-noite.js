'use strict';
/* =========================================================================
   CICLO DIA/NOITE, CÂMERA, ANIMAÇÕES
   ========================================================================= */
/* Posição solar astronômica (declinação + equação do tempo + ângulo horário) para a latitude/longitude
   do mundo (DFST.latlon) e a data atual. Mundo: +x leste, -z norte, +y cima. Sem coordenadas -> retorna false. */
function solarDirection(out, tod) {
  try {
    const ll = window.DFST && window.DFST.latlon ? window.DFST.latlon(P.pos.x, P.pos.z) : null;
    if (!ll || !Number.isFinite(ll[0]) || !Number.isFinite(ll[1])) return false;
    const d = new Date(), N = Math.floor((d - new Date(d.getFullYear(), 0, 0)) / 864e5), R = Math.PI / 180;
    const decl = 23.44 * R * Math.sin(2 * Math.PI * (284 + N) / 365);
    const B = 2 * Math.PI * (N - 81) / 364, eot = 9.87 * Math.sin(2 * B) - 7.53 * Math.cos(B) - 1.5 * Math.sin(B);   // minutos
    const utc = tod + d.getTimezoneOffset() / 60;   // hora local do relógio -> UTC
    const solar = utc + ll[1] / 15 + eot / 60, H = (solar - 12) * 15 * R, la = ll[0] * R;
    const up = Math.sin(la) * Math.sin(decl) + Math.cos(la) * Math.cos(decl) * Math.cos(H);
    const east = -Math.cos(decl) * Math.sin(H), north = Math.sin(decl) * Math.cos(la) - Math.cos(decl) * Math.sin(la) * Math.cos(H);
    out.set(east, up, -north);
    return out.lengthSq() > 0.5;
  } catch (e) { return false; }
}
const _fogDir = new THREE.Vector3();
function updateSky(force = false) {
  if (!solarDirection(sunDir, timeOfDay)) {   // fallback: arco genérico (sem coordenadas do mundo)
    const a = (timeOfDay / 24) * Math.PI * 2 - Math.PI / 2;
    sunDir.set(Math.cos(a) * 0.95, Math.sin(a) * 0.86, -0.42);
  }
  sunDir.normalize();
  const e = sunDir.y; let A, B, t;
  const MS = window.DFS_SKY ? DFS_SKY.update(timeOfDay, e) : null;   // Lua/estrelas/planetas reais (ceu-astronomico.js)
  if (e > 0.03) { A = PAL.golden; B = PAL.day; t = smooth(0.03, 0.4, e); } else { A = PAL.night; B = PAL.golden; t = smooth(-0.22, 0.03, e); }
  skyHor.lerpColors(A.hor, B.hor, t);
  if (MS) { skyHor.r += 0.012 * MS.skyLift; skyHor.g += 0.022 * MS.skyLift; skyHor.b += 0.040 * MS.skyLift; }   // luar clareia o céu
  { const gl = (skyHor.r + skyHor.g + skyHor.b) / 3 * 0.9; skyHor.lerp(wxGray.setRGB(gl, gl, gl), wx.cover * 0.7); }   // céu encoberto
  skyU.uTop.value.lerpColors(A.top, B.top, t); { const gt = (skyU.uTop.value.r + skyU.uTop.value.g + skyU.uTop.value.b) / 3 * 0.8; skyU.uTop.value.lerp(wxGray.setRGB(gt, gt, gt), wx.cover * 0.75); } skyU.uHorizon.value.copy(skyHor); skyU.uSunDir.value.copy(sunDir); if (MS) { skyU.uTop.value.r += 0.008 * MS.skyLift; skyU.uTop.value.g += 0.016 * MS.skyLift; skyU.uTop.value.b += 0.034 * MS.skyLift; }
  skyU.uSunColor.value.lerpColors(A.sun, B.sun, t); skyU.uSunVis.value = smooth(-0.06, 0.02, e) * (1 - 0.9 * wx.cover);
  skyU.uGlow.value = smooth(-0.14, 0.0, e) * (1 - smooth(0.04, 0.30, e)) * (1 - wx.cover);
  scene.fog.color.copy(skyHor);
  {   // perspectiva atmosférica: a névoa do horizonte esquenta/clareia do lado do Sol, igual ao brilho do céu
    camera.getWorldDirection(_fogDir); const hl = Math.hypot(_fogDir.x, _fogDir.z) || 1, sl = Math.hypot(sunDir.x, sunDir.z) || 1;
    const al = Math.max(0, (_fogDir.x * sunDir.x + _fogDir.z * sunDir.z) / (hl * sl)), k = Math.pow(al, 5) * skyU.uGlow.value * 0.45 * 0.7;
    scene.fog.color.r = Math.min(1, scene.fog.color.r + skyU.uSunColor.value.r * k); scene.fog.color.g = Math.min(1, scene.fog.color.g + skyU.uSunColor.value.g * k); scene.fog.color.b = Math.min(1, scene.fog.color.b + skyU.uSunColor.value.b * k);
  }
  renderer.setClearColor(scene.fog.color);
  hemi.color.lerpColors(A.hs, B.hs, t); hemi.groundColor.lerpColors(A.hg, B.hg, t); hemi.intensity = lerp(A.hi, B.hi, t) * (1 - 0.15 * wx.cover) + flash * 2.5;
  const sunI = lerp(A.li, B.li, t) * smooth(-0.03, 0.08, e) * (1 - 0.55 * wx.cover), moonI = 0.35 * (1 - smooth(-0.16, -0.03, e)) * (MS ? 0.12 + 0.88 * MS.light : 1);   // luar: fase e altura reais da Lua
  if (sunI >= moonI) { lightDir.copy(sunDir); sun.color.lerpColors(A.light, B.light, t); sun.intensity = sunI; }
  else { if (MS) lightDir.copy(MS.lightDir); else lightDir.copy(sunDir).negate(); sun.color.setHex(0x9db4e8); sun.intensity = moonI; }
  night = 1 - smooth(-0.12, 0.06, e);
  if (MS) hemi.intensity *= 1 - 0.3 * night * (1 - MS.light);   // noite sem Lua fica mais escura
  if (cityMat) cityMat.emissiveIntensity = night * 1.1;   // janelas acesas à noite
  starsMat.opacity = night * 0.9; lightsMat.opacity = 0.35 + 0.65 * night; lightsMat.size = 3 + night * 1.5;
  if (window.DFS_PATIO) DFS_PATIO.update(night);   // pátios iluminados à noite
  cloudMat.emissive.copy(skyHor); cloudMat.emissiveIntensity = 0.12 + 0.2 * (1 - night);
  // iluminação do painel à noite
  for (const k in AV.gauges) AV.gauges[k].mat.color.setScalar(lerp(1, 0.75, night));
  let dT = Math.abs(timeOfDay - lastEnvT); if (dT > 12) dT = 24 - dT;
  if (force || dT > 0.2) rebuildEnv();
}
const menuCam = { span: 0 };   // >0 enquadra uma aeronave dessa envergadura (tela de seleção)
const camDir = new THREE.Vector3(0, 0, -1), _camUp = new THREE.Vector3(), _e = new THREE.Euler(0, 0, 0, 'YXZ');
function updateCamera(dt, t) {
  if (state === 'menu' || state === 'loading') {
    const a = t * 0.1;
    let R = 22, H = 4, LY = 0.5;
    if (menuCam.span) {   // tela de seleção: enquadra o avião inteiro (mais afastado em tela estreita), câmera baixa
      const hf = 2 * Math.atan(Math.tan(camera.fov * DEG / 2) * camera.aspect);
      R = clamp(menuCam.span * 0.64 / Math.tan(hf / 2), 15, 60); H = 1.6 + R * 0.1; LY = 0.9;
    }
    camera.position.set(P.pos.x + Math.cos(a) * R, P.pos.y + H, P.pos.z + Math.sin(a) * R);
    camera.up.set(0, 1, 0); camera.lookAt(P.pos.x, P.pos.y + LY, P.pos.z); return;
  }
  if (P.crashed) {
    const a = t * 0.2;
    camera.position.set(crashPos.x + Math.cos(a) * 60, Math.max(crashPos.y, surfaceAt(crashPos.x, crashPos.z)) + 25, crashPos.z + Math.sin(a) * 60);
    camera.up.set(0, 1, 0); camera.lookAt(crashPos); return;
  }
  if (camMode === 'cockpit') {
    // cabeça do piloto: sacode um pouco com as acelerações
    _v1.copy(AV.pts.eye).add(_v2.set(0, clamp((P.nz - 1) * -0.012, -0.04, 0.04), 0));
    camera.position.copy(_v1.applyQuaternion(P.q).add(P.pos));
    _e.set(look.pitch - 0.05, look.yaw, 0, 'YXZ'); _q.setFromEuler(_e);
    camera.quaternion.copy(P.q).multiply(_q);
  } else if (camMode === 'chase') {
    camDir.lerp(P.fwd, 1 - Math.exp(-dt * 3.5)); if (camDir.lengthSq() < 1e-4) camDir.copy(P.fwd); camDir.normalize();
    camera.position.copy(P.pos).addScaledVector(camDir, -chaseDist); camera.position.y += chaseDist * 0.24 + 1.4;
    const gmin = surfaceAt(camera.position.x, camera.position.z) + 1.5; if (camera.position.y < gmin) camera.position.y = gmin;
    _camUp.set(0, 1, 0).lerp(P.up, 0.3).normalize(); camera.up.copy(_camUp);
    camera.lookAt(_v1.copy(P.pos).addScaledVector(P.fwd, 8).add(_v2.set(0, 1.4, 0)));
  } else if (camMode === 'tail') {   // traseira: presa à aeronave, olhando para a frente
    camera.position.copy(P.pos).addScaledVector(P.fwd, -chaseDist * 0.75).addScaledVector(P.up, 2.2 + chaseDist * 0.08);
    const gmin = surfaceAt(camera.position.x, camera.position.z) + 1.2; if (camera.position.y < gmin) camera.position.y = gmin;
    camera.up.copy(P.up); camera.lookAt(_v1.copy(P.pos).addScaledVector(P.fwd, 12));
  } else if (camMode === 'side') {   // lateral: ao lado direito, seguindo o rumo com suavidade
    camDir.lerp(P.fwd, 1 - Math.exp(-dt * 3)); if (camDir.lengthSq() < 1e-4) camDir.copy(P.fwd); camDir.normalize();
    _v2.crossVectors(camDir, UP).normalize();
    camera.position.copy(P.pos).addScaledVector(_v2, chaseDist * 0.9).addScaledVector(camDir, 2); camera.position.y += 2.5;
    const gmin = surfaceAt(camera.position.x, camera.position.z) + 1.2; if (camera.position.y < gmin) camera.position.y = gmin;
    camera.up.set(0, 1, 0); camera.lookAt(P.pos);
  } else {
    const hd = Math.atan2(P.fwd.x, P.fwd.z);
    camera.position.set(P.pos.x + Math.sin(hd + orbit.yaw) * Math.cos(orbit.pitch) * orbit.dist, P.pos.y + Math.sin(orbit.pitch) * orbit.dist, P.pos.z + Math.cos(hd + orbit.yaw) * Math.cos(orbit.pitch) * orbit.dist);
    const gmin = surfaceAt(camera.position.x, camera.position.z) + 1.2; if (camera.position.y < gmin) camera.position.y = gmin;
    camera.up.set(0, 1, 0); camera.lookAt(P.pos);
  }
  if (camBlend.t < 1) {   // transição suave entre câmeras (a origem acompanha o avião)
    camBlend.t = Math.min(1, camBlend.t + dt / 0.8); const k = smooth(0, 1, camBlend.t);
    _tq.copy(camera.quaternion); _v1.copy(P.pos).add(camBlend.o);
    camera.position.lerpVectors(_v1, camera.position, k); camera.quaternion.slerpQuaternions(camBlend.q, _tq, k);
  }
}
const _lx = new THREE.Vector3(), _ly = new THREE.Vector3(), _focus = new THREE.Vector3();
function updateWorldFollow(t) {
  const cp = camera.position;
  const hz = smooth(0, 3000, cp.y); scene.fog.near = Math.min(lerp(1500, 3500, hz), wx.vis * 0.12); scene.fog.far = Math.min(lerp(22000, 36000, hz) * (1 - 0.2 * night), wx.vis * 2.5);   // névoa recua com a altitude
  updateRoads(cp);
  for (const a of airports) if (a.grp) a.grp.visible = Math.hypot(a.x - cp.x, a.z - cp.z) < 9000;
  sky.position.copy(cp); stars.position.copy(cp);
  ocean.position.set(Math.round(cp.x / WATER_TILE) * WATER_TILE, 0, Math.round(cp.z / WATER_TILE) * WATER_TILE);
  waterNormal.offset.set(t * 0.03, t * 0.017);
  _focus.copy(P.crashed ? crashPos : P.pos);
  _lx.crossVectors(UP, lightDir); if (_lx.lengthSq() < 1e-6) _lx.set(1, 0, 0); _lx.normalize(); _ly.crossVectors(lightDir, _lx);
  const tx = 140 / 2048, a = Math.round(_focus.dot(_lx) / tx) * tx, b = Math.round(_focus.dot(_ly) / tx) * tx, cc = _focus.dot(lightDir);
  _focus.copy(_lx).multiplyScalar(a).addScaledVector(_ly, b).addScaledVector(lightDir, cc);
  sun.target.position.copy(_focus); sun.position.copy(_focus).addScaledVector(lightDir, 1500);
  updateClouds(cp); updatePlaces(cp);
  for (const b of beacons) { const d = Math.hypot(b.x - cp.x, b.z - cp.z); b.mesh.material.opacity = (0.14 + 0.16 * night) * smooth(1200, 4500, d); }
  const blink = (t % 1.4) < 0.7; for (const tb of towerBeacons) tb.visible = blink;
  for (const p of papis) {
    const d = Math.hypot(P.pos.x - p.x, P.pos.z - p.z); if (d > 9000) continue;
    const ang = Math.atan2(P.pos.y - p.y, d) / DEG;
    p.mesh.setColorAt(p.idx, ang > [3.5, 3.17, 2.83, 2.5][p.i] ? PAPI_W : PAPI_R); p.mesh.instanceColor.needsUpdate = true;
  }
  for (const ws of windsocks) ws.pivot.rotation.y = -(windDir + 90) * DEG + ws.ap.h + Math.sin(t * 1.3) * 0.08;
}
const PAPI_W = new THREE.Color(1, 1, 1), PAPI_R = new THREE.Color(1, 0.08, 0.05);
const _qa = new THREE.Quaternion(), XAXIS = new THREE.Vector3(1, 0, 0), YAXIS = new THREE.Vector3(0, 1, 0), ZAXIS = new THREE.Vector3(0, 0, 1);
let propAngle = 0;
function animateAircraft(dt, t) {
  AV.root.position.copy(P.pos); AV.root.quaternion.copy(P.q);
  const rot = (n, axis, ang) => { const o = AV.parts[n], b = AV.base[n]; if (!o || !b) return; o.quaternion.copy(b.q).multiply(_qa.setFromAxisAngle(axis, ang)); };
  rot('aileron_R', XAXIS, -P.da); rot('aileron_L', XAXIS, P.da);
  rot('flap_R', XAXIS, P.flapDeg * DEG); rot('flap_L', XAXIS, P.flapDeg * DEG);
  rot('elevator', XAXIS, P.de); rot('rudder', YAXIS, P.dr);
  rot('nosegear', YAXIS, -P.steer);
  for (const [n, id] of [['wheel_L', 'L'], ['wheel_R', 'R'], ['wheel_N', 'N']]) { const g = P.gear[id]; g.ang = (g.ang || 0) - g.spin * dt; rot(n, XAXIS, g.ang); }
  // compressão do trem (as rodas sobem com o peso)
  for (const [n, id] of [['wheel_L', 'L'], ['wheel_R', 'R']]) { const o = AV.parts[n], b = AV.base[n]; if (o && b) o.position.copy(b.p).add(_v1.set(0, Math.min(P.gear[id].comp, 0.2), 0)); }
  if (AV.gearRig) updateGearRig(P.gearPos === undefined ? 1 : P.gearPos);
  propAngle += P.rpm / 60 * Math.PI * 2 * dt;
  rot('propeller', ZAXIS, -propAngle);
  const blur = smooth(500, 1100, P.rpm);
  if (AV.parts.propeller) AV.parts.propeller.visible = blur < 0.95 || camMode !== 'cockpit';
  if (AV.disc) AV.disc.material.opacity = blur * (camMode === 'cockpit' ? 0.22 : 0.6);
  // manche, manete e compensador
  const yk = (n) => { const o = AV.parts[n], b = AV.base[n]; if (!o || !b) return; o.position.copy(b.p).add(_v1.set(0, 0, -P.inp.pitch * -0.06)); o.quaternion.copy(b.q).multiply(_qa.setFromAxisAngle(ZAXIS, -P.inp.roll * 0.6)); };
  yk('yoke_L'); yk('yoke_R');
  const kn = (n, v) => { const o = AV.parts[n], b = AV.base[n]; if (!o || !b) return; o.position.copy(b.p).add(_v1.set(0, 0.17, 0.98).normalize().multiplyScalar((1 - v) * 0.06)); };
  kn('throttle', P.thr); kn('mixture', window.DFS_CURRENT_AIRCRAFT === 'pa46' || !Number.isFinite(P.mix) ? 1 : P.mix);
  rot('trim_wheel', XAXIS, P.trim * 3);
  // luz anticolisão e piloto
  if (AV.parts.strobe_tail) AV.parts.strobe_tail.visible = (t % 1.1) < 0.08;
  if (AV.lights) {   // luzes ligam com o motor; farol de pouso com a tecla L
    const eOn = P.engine !== 'off' && !P.crashed, ph = t % 1.3, fl = eOn && (ph < 0.07 || (ph > 0.18 && ph < 0.25));
    AV.lights.navL.visible = AV.lights.navR.visible = AV.lights.navT.visible = eOn;
    AV.lights.strobes.forEach((sp) => { sp.visible = fl; });
    AV.lights.spot.intensity = landLightOn && eOn ? 6000 * (0.35 + 0.65 * night) : 0;
  }
  const inside = camMode === 'cockpit' && state === 'play' && !P.crashed;
  if (AV.parts.pilot) AV.parts.pilot.visible = !inside;
  const near = camera.position.distanceTo(P.pos) < 60;
  for (const m of AV.interior) m.visible = near;
}
function updateWarnings(t) {
  const el = $('warn'); let txt = '';
  if (state === 'play' && !P.crashed) {
    const agl = P.pos.y - 1.4 - surfaceAt(P.pos.x, P.pos.z);
    if (P.stallSig > 0.15 && !P.onGround) txt = '⚠ ESTOL — BAIXE O NARIZ E APLIQUE POTÊNCIA';
    else if (P.overstress) txt = `⚠ EXCESSO DE G (${P.nz.toFixed(1)})`;
    else if (P.vne) txt = '⚠ VELOCIDADE MÁXIMA (VNE)';
    else if ((P.flapDeg > 10.5 && P.ias * KT > AC.vfe2) || (P.flapDeg > 0.5 && P.ias * KT > AC.vfe1)) txt = '⚠ VELOCIDADE DE FLAPS EXCEDIDA (VFE)';
    else if (!P.onGround && agl < 100 && P.vel.y < -8 && !padAt(P.pos.x, P.pos.z)) txt = '⚠ TERRENO — PUXE!';
    else if (Math.max(Math.abs(P.pos.x), Math.abs(P.pos.z)) > HALF - 500) txt = 'SAINDO DA ÁREA DE EXPLORAÇÃO';
  }
  el.textContent = txt; el.style.visibility = txt && (t * 2.5) % 1 < 0.65 ? 'visible' : 'hidden';
}
function updateScale() { const s = clamp(Math.min(innerWidth / 1500, innerHeight / 820), 0.55, 1); document.documentElement.style.setProperty('--s', s.toFixed(3)); }
addEventListener('resize', () => { renderer.setSize(innerWidth, innerHeight); camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix(); updateScale(); });
updateScale();
