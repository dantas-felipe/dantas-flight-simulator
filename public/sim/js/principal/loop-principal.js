'use strict';
/* =========================================================================
   LOOP PRINCIPAL
   ========================================================================= */
const dbg = document.createElement('div');
dbg.style.cssText = 'position:fixed;left:10px;bottom:56px;z-index:15;padding:6px 10px;font:11px/1.5 monospace;color:#9fffb0;background:rgba(0,0,0,.65);border-radius:8px;display:none;pointer-events:none;white-space:pre';
document.body.appendChild(dbg);
let dbgOn = false, dbgT = 0;
let last = performance.now(), accum = 0, infoT = 0, gaugeT = 0, hudT = 0, fpsFrames = 0, fpsT = 0, lowFpsT = 0, highFpsT = 0, playT = 0;
const IS_TOUCH = (() => { try { return matchMedia('(pointer: coarse)').matches || navigator.maxTouchPoints > 0 && !matchMedia('(pointer: fine)').matches; } catch (e) { return false; } })();
const TERRAIN_BUDGET = IS_TOUCH ? { run: 2.5, idle: 5 } : { run: 4, idle: 8 };   // ms por quadro para gerar terreno: menor no celular (menos engasgos)
let menuWarm = 0, startEl = null;
const PHYS_DT = 1 / 120;   // física a 120 Hz (estável para o trem de pouso e os atuadores)
function frame(now) { requestAnimationFrame(frame); stepFrame(now); }
let frameN = 0;
function stepFrame(now) {
  frameN++;
  const dt = Math.min(0.1, (now - last) / 1000); last = now;
  const t = now / 1000, running = state === 'play' && !helpOpen;
  if (running) {
    // campo atmosférico contínuo: vento, cisalhamento e turbulência entram na física
    gustT += dt; trackFlightTime(dt);
    if (window.DFS_ATM) DFS_ATM.update(dt);
    if (window.DFS_ATM) DFS_ATM.windVectorAt(P.pos, wind);
    const ti = clamp((windKt + Math.max(0, (DFS_ATM?.gustKt || windKt) - windKt)) / 10, 0.15, 2.5) * wx.turb;
    P.tl = P.onGround ? 0 : 0.0026 * ti * noise(gustT * 1.25, 11.7);
    P.tm = P.onGround ? 0 : 0.0018 * ti * noise(gustT * 1.05, 21.3);
    P.tn = P.onGround ? 0 : 0.00075 * ti * noise(gustT * 0.88, 31.9);
    // acumulador desacoplado do render: não descarta tempo físico quando há queda de FPS
    accum = Math.min(accum + dt, 0.25); let n = 0;
    while (accum >= PHYS_DT && n < 30) { physicsStep(PHYS_DT); accum -= PHYS_DT; n++; }
    if (n === 30) accum = 0;
    timeOfDay = realHours(); updateWeather(dt); updateSky(); FX.update(dt); fuelUpdate(dt, t);
    if (toastT > 0 && (toastT -= dt) <= 0) $('toast').style.opacity = 0;
    if (msgT > 0 && (msgT -= dt) <= 0) hideMsg();
  }
  TREE_TIME.value = t; TREE_WIND.value = Math.min(1.5, (typeof windKt === 'number' ? windKt : 5) / 12);
  animateAircraft(dt, t);
  updateCamera(dt, t);
  updateRain(running ? dt : 0, camera.position);
  if ((frameN & 1) === 0) updateTerrain(camera.position, running ? TERRAIN_BUDGET.run : TERRAIN_BUDGET.idle);   // seleção de terreno e árvores em quadros alternados
  else updateTrees(camera.position, 1);
  if (window.DFST) window.DFST.update(camera.position, P.vel, camera.position.y - heightAt(camera.position.x, camera.position.z));
  renderer.shadowMap.needsUpdate = (frameN & 1) === 0;
  updateWorldFollow(t);
  updateHouses(camera.position, dt);
  // OTIMIZAÇÃO: o menu inicial (#start) é opaco e cobre o canvas; renderizar o mundo inteiro por trás dele só gasta GPU/bateria.
  // Os 4 primeiros quadros são desenhados normalmente (compila shaders e sobe texturas para o início do voo não engasgar).
  if (!startEl) startEl = $('start');
  if (state === 'menu' && menuWarm >= 4 && !startEl.classList.contains('hidden') && !document.hidden) { /* menu opaco por cima: pula o render */ }
  else { if (state === 'menu') menuWarm++; renderer.render(scene, camera); }
  if (state !== 'menu' && state !== 'loading') {
    const hdg = headingMag(), tgt = targetAirport();
    const showPanel = hudOn && (camMode !== 'cockpit' || !Object.keys(AV.gauges).length);
    const disp = (id, on) => { const el = $(id), v = on ? 'block' : 'none'; if (el.style.display !== v) el.style.display = v; };
    disp('instruments', showPanel); disp('info', hudOn); disp('minimapWrap', mapOn); disp('compass', hudOn); disp('tr', hudOn);
    if ((hudT -= dt) <= 0) {
      hudT = 1 / 20;
      if (showPanel) drawHUDPanel();
      if (hudOn) drawCompass(hdg, tgt);
      if (mapOn) drawMinimap(hdg, tgt);
    }
    if (camMode === 'cockpit' && (gaugeT -= dt) <= 0) { gaugeT = 1 / 20; updateCockpitGauges(tgt); }
    updateWarnings(t);
    if ((infoT -= dt) <= 0) { infoT = 0.25; if (hudOn || mapOn) updateInfo(); }
  }
  if (window.DFS_FTB) DFS_FTB.update(running ? dt : 0);
  if (dbgOn && (dbgT -= dt) <= 0) {
    dbgT = 0.5; const ri = renderer.info;
    dbg.textContent = `FPS ${fps} · qualidade ${QUAL[qual].name} · resolução ×${pixelRatio}\nchamadas ${ri.render.calls} · triângulos ${(ri.render.triangles / 1000).toFixed(0)} mil\ngeometrias ${ri.memory.geometries} · texturas ${ri.memory.textures}\nterreno ${tCache.size} nós · árvores ${treeCells.size} células`;
  }
  Sound.update(running, camMode === 'cockpit');
  fpsFrames++; fpsT += dt; if (running) playT += dt;
  if (fpsT >= 1) {
    fps = Math.round(fpsFrames / fpsT); fpsFrames = 0; fpsT = 0;
    // sem redução automática de qualidade nem de resolução: o jogo roda sempre na qualidade escolhida pelo usuário (padrão: Alta)
  }
}
