'use strict';
/* =========================================================================
   ENTRADA: teclado, mouse (manche) e controle (gamepad)
   ========================================================================= */
const keys = new Set();
let mouseFly = false;
const mouse = { x: 0, y: 0, rdown: false, lastX: 0, lastY: 0 };
const look = { yaw: 0, pitch: 0 };
function readInput() {
  const I = window.DFS_INPUT || {};   // ajustes de controles (configuracoes.js): dispositivos ativos, sensibilidade, zona morta, eixo invertido
  const useKb = I.kb !== false, useMouse = I.mouse !== false, usePad = I.pad !== false, useTouch = I.touch !== false, inv = I.invert ? -1 : 1;
  const k = (c) => (useKb && keys.has(c) ? 1 : 0);
  let pitch = k('ArrowDown') - k('ArrowUp');
  let roll = (k('KeyD') || k('ArrowRight')) - (k('KeyA') || k('ArrowLeft'));
  let yaw = k('KeyE') - k('KeyQ');
  // No solo, as setas laterais também comandam a roda do nariz.
  // Em voo elas continuam sendo aileron/rolagem. Q/E seguem disponíveis como leme.
  if (P.onGround) {
    const groundYaw = k('ArrowLeft') - k('ArrowRight');
    if (groundYaw) { yaw = groundYaw; roll = k('KeyD') - k('KeyA'); }
  }
  let thr = k('KeyW') - k('KeyS'), thrAbs = null, analog = false;
  let brake = k('Space') || (k('KeyS') && P.thr <= 0.001) ? 1 : 0;
  if (mouseFly && useMouse) {
    const dz = (v) => Math.sign(v) * Math.max(0, Math.abs(v) - 0.04) / 0.96, g = 1.3 * (I.sens || 1);
    pitch = clamp(pitch + dz(mouse.y) * g * inv, -1, 1); roll = clamp(roll + dz(mouse.x) * g, -1, 1); analog = !keys.size || analog;
    if (!k('ArrowDown') && !k('ArrowUp') && !k('KeyA') && !k('KeyD') && !k('ArrowLeft') && !k('ArrowRight')) analog = true;
  }
  const T = window.DFS_TOUCH;   // controles de toque (celular)
  if (T && useTouch) {
    if (T.pitch || T.roll || T.yaw) { pitch = clamp(pitch + T.pitch * inv, -1, 1); roll = clamp(roll + T.roll, -1, 1); yaw = clamp(yaw + T.yaw, -1, 1); analog = true; }
    if (T.thr !== null) thrAbs = T.thr;
  }
  const gp = usePad && navigator.getGamepads ? [...navigator.getGamepads()].find((g) => g && g.connected) : null;
  if (gp) {
    const dzp = I.dead === undefined ? 0.08 : I.dead;
    const ax = (i) => { const v = gp.axes[i] || 0; return Math.abs(v) < dzp ? 0 : (v - Math.sign(v) * dzp) / (1 - dzp); };
    if (Math.abs(ax(0)) + Math.abs(ax(1)) + Math.abs(ax(2)) > 0.01) { roll = ax(0); pitch = ax(1) * inv; yaw = ax(2); analog = true; }
    const rt = gp.buttons[7]?.value || 0, lt = gp.buttons[6]?.value || 0;
    if (rt > 0.05 || lt > 0.05) thr += rt - lt;
    if (gp.buttons[0]?.pressed) brake = 1;
    if (gp.buttons[12]?.pressed) P.trim = clamp(P.trim - 0.006, -1, 1);
    if (gp.buttons[13]?.pressed) P.trim = clamp(P.trim + 0.006, -1, 1);
  }
  if (k('PageUp') || k('BracketLeft')) P.trim = clamp(P.trim - 0.004, -1, 1);
  if (k('PageDown') || k('BracketRight')) P.trim = clamp(P.trim + 0.004, -1, 1);
  return { pitch, roll, yaw, thr, thrAbs, brake, analog };
}

let state = 'loading', helpOpen = false, hudOn = false, mapOn = false, autoRudder = true, landLightOn = false;
let pitchAssist = true, pitchAssistTarget = 0; // assistente de atitude longitudinal: inicia ativado
let camMode = 'cockpit', chaseDist = 15, mapZoom = 0, orbit = { yaw: 0.6, pitch: 0.25, dist: 18 };
const MAP_RANGES = [3000, 8000, 18000];
addEventListener('keydown', (e) => {
  if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space', 'PageUp', 'PageDown'].includes(e.code)) e.preventDefault();
  if (state === 'menu') {
    if (!$('settings').classList.contains('hidden')) { if (e.code === 'Escape' && window.DFS_SET) window.DFS_SET.close(); return; }
    if (sel.open) { selKey(e); return; }
    if ((e.code === 'Enter' || e.code === 'Space') && !$('startBtn').disabled) selOpen(); return;
  }
  if (FUEL.dlg) { if (e.code === 'Escape') fuelReturn('Abastecimento cancelado'); return; }
  keys.add(e.code);
  if (e.repeat) return;
  if (e.code === 'KeyP' || e.code === 'Escape') return togglePause();
  if (e.code === 'KeyH') return toggleHelp();
  if (state !== 'play') return;
  switch (e.code) {
    case 'KeyC': setCam(CAMS[(CAMS.indexOf(camMode) + 1) % CAMS.length]); break;
    case 'KeyT':
      pitchAssist = !pitchAssist;
      if (pitchAssist) { pitchAssistTarget = pitchDeg(); toast('Assistente de nariz LIGADO — atitude capturada'); }
      else toast('Assistente de nariz DESLIGADO — trim manual');
      break;
    case 'Digit1': case 'Digit2': case 'Digit3': case 'Digit4': case 'Digit5': setCam(CAMS[+e.code.slice(5) - 1]); break;
    case 'KeyI': toggleEngine(); break;
    case 'KeyF': if (P.flapSel < 3) { P.flapSel++; toast(`Flaps ${AC.FLAPS[P.flapSel]}°`); } break;
    case 'KeyG': if (P.flapSel > 0) { P.flapSel--; toast(`Flaps ${AC.FLAPS[P.flapSel]}°`); } break;
    case 'KeyX': if (window.DFS_GEAR) DFS_GEAR.toggle(); break;
    case 'KeyB': if (FUEL.busy()) { toast('Aguarde o fim do abastecimento'); break; } P.parking = !P.parking; toast(P.parking ? 'Freio de estacionamento ACIONADO' : 'Freio de estacionamento solto'); break;
    case 'KeyR': respawn(); break;
    case 'KeyN': mapZoom = (mapZoom + 1) % MAP_RANGES.length; break;
    case 'KeyU': hudOn = !hudOn; break;
    case 'KeyY': applyQuality(qual === 'low' ? 'med' : qual === 'med' ? 'high' : 'low'); break;
    case 'KeyL': landLightOn = !landLightOn; toast(landLightOn ? 'Farol de pouso LIGADO (precisa do motor ligado)' : 'Farol de pouso desligado'); break;
    case 'KeyJ': dbgOn = !dbgOn; dbg.style.display = dbgOn ? 'block' : 'none'; break;
    case 'KeyV': mapOn = !mapOn; toast(mapOn ? 'Mapa ligado' : 'Mapa desligado'); break;
    case 'KeyZ': look.yaw = 0; look.pitch = 0; break;
    case 'KeyM':
      if (window.DFS_INPUT && window.DFS_INPUT.mouse === false) { toast('Mouse desligado em Configurações › Controles'); break; }
      mouseFly = !mouseFly; $('cross').style.display = $('center').style.display = mouseFly ? 'block' : 'none';
      toast(mouseFly ? 'Manche no mouse LIGADO (mouse abaixo do centro = puxa)' : 'Manche no mouse desligado'); break;
    case 'KeyO': Sound.on = !Sound.on; toast(Sound.on ? 'Som ligado' : 'Som desligado'); break;
    case 'KeyK': autoRudder = !autoRudder; toast(autoRudder ? 'Leme automático LIGADO (coordena as curvas)' : 'Leme automático desligado — use Q/E para coordenar'); break;
  }
});
addEventListener('keyup', (e) => keys.delete(e.code));
addEventListener('blur', () => keys.clear());
document.addEventListener('visibilitychange', () => { if (document.hidden && state === 'play') togglePause(); });
addEventListener('mousemove', (e) => {
  mouse.x = clamp((e.clientX / innerWidth) * 2 - 1, -1, 1); mouse.y = clamp((e.clientY / innerHeight) * 2 - 1, -1, 1);
  if (mouseFly) { $('cross').style.left = e.clientX + 'px'; $('cross').style.top = e.clientY + 'px'; }
  if (mouse.rdown) {
    const dx = e.clientX - mouse.lastX, dy = e.clientY - mouse.lastY; mouse.lastX = e.clientX; mouse.lastY = e.clientY;
    if (camMode === 'cockpit') { look.yaw = clamp(look.yaw - dx * 0.005, -2.6, 2.6); look.pitch = clamp(look.pitch - dy * 0.005, -1.1, 1.2); }
    else { orbit.yaw -= dx * 0.006; orbit.pitch = clamp(orbit.pitch + dy * 0.005, -0.4, 1.4); }
  }
});
canvas.addEventListener('mousedown', (e) => { canvas.focus(); if (e.button === 2) { mouse.rdown = true; mouse.lastX = e.clientX; mouse.lastY = e.clientY; } if (e.button === 1) { look.yaw = 0; look.pitch = 0; } });
addEventListener('mouseup', (e) => { if (e.button === 2) mouse.rdown = false; });
addEventListener('wheel', (e) => {
  if (state !== 'play') return;
  if (camMode === 'cockpit') camera.fov = clamp(camera.fov + Math.sign(e.deltaY) * 4, 30, 90);
  else if (camMode === 'orbit') orbit.dist = clamp(orbit.dist + Math.sign(e.deltaY) * 2, 8, 80);
  else chaseDist = clamp(chaseDist + Math.sign(e.deltaY) * 2, 8, 45);
  camera.updateProjectionMatrix();
}, { passive: true });
addEventListener('contextmenu', (e) => e.preventDefault());

function startGame() {
  if (state !== 'menu') return;
  Sound.init();
  $('start').classList.add('hidden'); $('sel').classList.add('hidden'); sel.open = false; menuCam.span = 0; $('hud').style.display = 'block';
  hudOn = false; mapOn = false;   // o voo começa com os painéis (dados, bússola, instrumentos e mapa) ocultos; U / V os mostram
  const sa = airports[+$('apSel').value] || mainAirport; lastAirport = sa;
  windDir = Math.round((sa.hdg + (rng() < 0.5 ? 0 : 180) + (rng() - 0.5) * 50 + 360) % 360); if (Math.abs(wrapDeg(windDir - sa.hdg)) > 90) windDir = (windDir + 180) % 360;
  try { if (navigator.wakeLock) navigator.wakeLock.request('screen').catch(() => {}); } catch (e) { /* sem wake lock */ }   // tela acesa durante o voo
  state = 'play'; respawn(sa);
  P.fuel = 0;   // o primeiro voo começa com o tanque vazio: é preciso chamar o caminhão de abastecimento
  toast('Tanque vazio · abra GROUND › COMBUSTÍVEL para chamar o caminhão e abastecer antes de ligar o motor (ligue também a BATERIA em SYSTEMS)', 7); canvas.focus();
}
function togglePause() {
  if (state === 'play') { state = 'paused'; $('pause').classList.remove('hidden'); keys.clear(); }
  else if (state === 'paused') { state = 'play'; $('pause').classList.add('hidden'); Sound.init(); }
}
function toggleHelp() { if (state !== 'play' && !helpOpen) return; helpOpen = !helpOpen; $('help').classList.toggle('hidden', !helpOpen); keys.clear(); }
$('startBtn').addEventListener('click', selOpen);

/* ---- seleção de aeronave e aeroporto (2 etapas, sobre a cena 3D) ---- */
const sel = { open: false, step: 0, ac: 'c172', ap: 0, loading: null, prog: 0, err: {}, tok: 0 };
try { const v = localStorage.getItem('dfs_aircraft'); if (AIRCRAFT.some((a) => a.id === v)) sel.ac = v; } catch (e) { /* sem armazenamento */ }
const esc = (t) => String(t).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
function selRender() {
  const box = $('selCards');
  if (sel.step === 0) {
    box.innerHTML = AIRCRAFT.map((a) => `<button type="button" class="sel-card${a.id === sel.ac ? ' on' : ''}${sel.loading === a.id ? ' loading' : ''}${sel.err[a.id] ? ' err' : ''}" data-i="${esc(a.id)}">
      <div class="k">${esc(a.kind)}</div><div class="n">${esc(a.name)}</div>
      <div class="st">${a.stats.map((s) => `<span>${esc(s[0])}<b>${esc(s[1])}</b></span>`).join('')}</div>
      <div class="ld"><i style="width:${Math.round(sel.prog * 100)}%"></i></div>
      <div class="msg">${sel.err[a.id] ? 'Não foi possível carregar (' + esc(a.file) + ')' : 'Baixando o modelo… ' + Math.round(sel.prog * 100) + '%'}</div></button>`).join('');
  } else {
    box.innerHTML = airports.map((a, i) => `<button type="button" class="sel-card${i === sel.ap ? ' on' : ''}" data-i="${i}">
      <div class="k">${a.main ? 'Aeroporto principal' : 'Aeródromo'}</div><div class="code">${esc(a.code)}</div><div class="n sm">${esc(a.name)}</div>
      <div class="st"><span>Pista<b>${esc(a.numA)}/${esc(a.numB)}</b></span><span><b>${Math.round(a.len).toLocaleString('pt-BR')} m</b></span><span><b>${Math.round(heightAt(a.x, a.z) * FT).toLocaleString('pt-BR')} ft</b></span></div></button>`).join('') + `<button type="button" class="brcard" id="brOpen"><div class="k" style="font-size:10px;letter-spacing:.16em;color:#6fb4ff">BRASIL</div><b>PLANO DE VOO</b><small>Todos os aeroportos do Brasil · escolha origem, rota e destino</small></button>`;
  }
  const on = box.querySelector('.sel-card.on'); if (on) box.scrollTo({ left: on.offsetLeft - (box.clientWidth - on.offsetWidth) / 2, behavior: 'smooth' });
  $('selGo').disabled = !!sel.loading;
  selLivRender();
}
/* pinturas na seleção de aeronave: botões PINTURAS e EDITAR MATRÍCULA no canto superior direito (aplicam na hora no avião mostrado) */
const LIV_STYLES = [['LISTRAS', 'cheat'], ['BARRIGA', 'belly'], ['PONTAS', 'tips'], ['COMPLETO', 'full']];
function selLivRender() {
  const box = $('selLiv'), tr = $('selTR'); if (!box || !tr) return;
  tr.classList.toggle('hidden', sel.step !== 0);
  if (sel.step !== 0) box.classList.add('hidden');
  $('selPaintBtn').classList.toggle('on', !box.classList.contains('hidden'));
  if (sel.step !== 0 || (box.contains(document.activeElement) && document.activeElement.tagName === 'INPUT')) return;
  const u = LIV.ui(), L = window.DFS_LIVERIES || [];
  $('selRegBtn').innerHTML = 'EDITAR MATRÍCULA <b>' + esc(u.livReg) + '</b>';
  box.innerHTML = '<div class="lv-t">PINTURAS</div><div class="lv-grid">' + L.map((l) => `<button type="button" class="lvc${l.id === u.livId ? ' on' : ''}" data-lv="${esc(l.id)}"><span class="sw">${l.c.map((c) => `<i style="background:${c}"></i>`).join('')}</span>${esc(l.n)}</button>`).join('') + '</div>' +
    (u.livId === 'custom' ? '<div class="lv-cu">' + ['BASE', 'COR 1', 'COR 2'].map((n, i) => `<label>${n}<input type="color" data-lc="${i}" value="${u.livC[i]}"></label>`).join('') +
      LIV_STYLES.map((s) => `<button type="button" class="lvc${u.livStyle === s[1] ? ' on' : ''}" data-ls="${s[1]}">${s[0]}</button>`).join('') + '</div>' : '');
}
$('selPaintBtn').addEventListener('click', () => { $('selLiv').classList.toggle('hidden'); selLivRender(); });
$('selRegBtn').addEventListener('click', () => { const r = window.prompt('Matrícula da aeronave (ex.: PR-DFS)', LIV.ui().livReg); if (r !== null) LIV.setReg(r); selLivRender(); });
$('selLiv').addEventListener('click', (e) => {
  const b = e.target.closest('button'); if (!b) return;
  if (b.dataset.lv) LIV.select(b.dataset.lv); else if (b.dataset.ls) LIV.custom({ style: b.dataset.ls }); else return;
  selLivRender();
});
$('selLiv').addEventListener('input', (e) => {
  if (!e.target.dataset.lc) return;
  LIV.custom({ c: [...$('selLiv').querySelectorAll('input[data-lc]')].map((i) => i.value) });
});
document.addEventListener('pointerdown', (e) => { if (sel.open && !$('selLiv').classList.contains('hidden') && !e.target.closest('#selTR')) { $('selLiv').classList.add('hidden'); selLivRender(); } });
function selProgress() {   // atualiza só a barra de download (sem recriar os cartões)
  const c = $('selCards').querySelector('.sel-card.loading'); if (!c) return;
  c.querySelector('.ld i').style.width = Math.round(sel.prog * 100) + '%'; c.querySelector('.msg').textContent = 'Baixando o modelo… ' + Math.round(sel.prog * 100) + '%';
}
function selShow(step) {
  sel.step = step;
  $('selTitle').textContent = step === 0 ? 'AERONAVE' : 'AEROPORTO';
  $('selGo').textContent = step === 0 ? 'SEGUIR→' : 'VOAR→';
  document.querySelectorAll('.sel-tab').forEach((b) => b.classList.toggle('on', +b.dataset.step === step));
  selRender();
}
async function selPickAircraft(id) {
  const def = AIRCRAFT.find((a) => a.id === id); if (!def) return;
  const tok = ++sel.tok; sel.ac = id; delete sel.err[id];
  if (!acStore[id]) {
    sel.loading = id; sel.prog = 0; selRender();
    try { await ensureAircraft(id, (p) => { sel.prog = p; selProgress(); }); }
    catch (err) {
      console.error(err); sel.err[id] = true; sel.loading = null;
      if (tok === sel.tok) { sel.ac = curAc; selRender(); }
      return;
    }
    sel.loading = null;
    if (tok !== sel.tok) { selRender(); return; }
  }
  activateAircraft(id); respawn(airports[sel.ap]); menuCam.span = def.span;
  try { localStorage.setItem('dfs_aircraft', id); } catch (e) { /* sem armazenamento */ }
  selRender();
}
function selPickAirport(i) {
  if (!airports[i]) return; sel.ap = i; lastAirport = airports[i]; respawn(airports[i]); selRender();
  try { localStorage.setItem('dfs_airport', airports[i].code); } catch (e) { /* sem armazenamento */ }
}
function selOpen() {
  if (state !== 'menu' || sel.open) return;
  sel.open = true; sel.ap = Math.max(0, +$('apSel').value || 0);
  try { const c = localStorage.getItem('dfs_airport'), i = airports.findIndex((a) => a.code === c); if (i >= 0) sel.ap = i; } catch (e) { /* sem armazenamento */ }
  $('start').classList.add('hidden'); $('sel').classList.remove('hidden');
  selShow(0); lastAirport = airports[sel.ap]; menuCam.span = AIRCRAFT.find((a) => a.id === curAc).span;
  respawn(airports[sel.ap]); selPickAircraft(sel.ac);
}
function selClose() {   // volta à tela inicial
  sel.open = false; sel.tok++; menuCam.span = 0; $('sel').classList.add('hidden'); $('start').classList.remove('hidden');
}
function selNext() {
  if (sel.loading) return;
  if (sel.step === 0) { if (window.BR && window.BR.openPlan) window.BR.openPlan(); else selShow(1); return; }   // escolhida a aeronave, vai direto ao plano de voo
  $('apSel').value = String(sel.ap); startGame();
}
function selBack() { if (sel.step === 1) selShow(0); else selClose(); }
function selStep(d) {
  if (sel.step === 0) { const i = AIRCRAFT.findIndex((a) => a.id === sel.ac); selPickAircraft(AIRCRAFT[(i + d + AIRCRAFT.length) % AIRCRAFT.length].id); }
  else selPickAirport((sel.ap + d + airports.length) % airports.length);
}
function selKey(e) {
  if (e.code === 'ArrowRight' || e.code === 'ArrowDown') selStep(1);
  else if (e.code === 'ArrowLeft' || e.code === 'ArrowUp') selStep(-1);
  else if (e.code === 'Enter' || e.code === 'Space') selNext();
  else if (e.code === 'Escape' || e.code === 'Backspace') selBack();
}
$('selCards').addEventListener('click', (e) => {
  const c = e.target.closest('.sel-card'); if (!c) return;
  if (sel.step === 0) selPickAircraft(c.dataset.i); else selPickAirport(+c.dataset.i);
});
$('selGo').addEventListener('click', selNext);
$('selBack').addEventListener('click', selBack);
document.querySelectorAll('.sel-tab').forEach((b) => b.addEventListener('click', () => { if (+b.dataset.step !== sel.step) selShow(+b.dataset.step); }));

/* ---- tela inicial: configurações e perfil do piloto (horas voadas salvas no aparelho) ---- */
$('settingsBtn').addEventListener('click', () => window.DFS_SET && window.DFS_SET.open('menu'));   // janela montada em js/interface/configuracoes.js
/* controles (ajuda) também podem ser vistos no menu inicial; toque em qualquer ponto fecha */
$('hmHelp').addEventListener('click', () => { $('help').classList.add('mh'); $('help').classList.remove('hidden'); });
$('help').addEventListener('click', () => { if (state === 'menu') { $('help').classList.add('hidden'); $('help').classList.remove('mh'); } });
const prof = { hours: 0, t: 0 };
try { prof.hours = Math.max(0, parseFloat(localStorage.getItem('dfs_hours')) || 0); } catch (e) { /* sem armazenamento */ }
const fmtHours = (h) => h.toFixed(1).replace('.', ',');
function renderProfile() {
  const lvl = 1 + Math.floor(Math.sqrt(prof.hours * 10)), h0 = (lvl - 1) ** 2 / 10, h1 = lvl ** 2 / 10;   // horas que abrem este nível e o próximo
  $('hmHours').textContent = `${fmtHours(prof.hours)}h`;
  $('hmLevel').textContent = `NVL ${lvl}`;
  $('hmNext').textContent = `${fmtHours(prof.hours)} / ${fmtHours(h1)} h`;
  $('hmBar').style.width = `${Math.min(100, Math.max(0, (prof.hours - h0) / (h1 - h0) * 100)).toFixed(1)}%`;
}
function saveProfile() { try { localStorage.setItem('dfs_hours', String(prof.hours)); } catch (e) { /* sem armazenamento */ } }
function trackFlightTime(dt) {   // conta só o tempo em voo (fora do solo) com o jogo rodando
  if (P.onGround) return;
  prof.hours += dt / 3600;
  if ((prof.t += dt) > 10) { prof.t = 0; saveProfile(); }
}
addEventListener('pagehide', saveProfile);
try { screen.orientation.lock('landscape').catch(() => {}); } catch (e) { /* o navegador só permite travar em tela cheia (feito ao tocar em Voo Livre) */ }
renderProfile();
$('resumeBtn').addEventListener('click', togglePause);
$('retryBtn').addEventListener('click', () => respawn());
const KEYS = [
  ['<kbd>W</kbd><kbd>S</kbd>', 'Manete de potência + / − (com 0%, <kbd>S</kbd> freia)'],
  ['<kbd>↓</kbd><kbd>↑</kbd>', 'Profundor: ↓ puxa (nariz sobe) · ↑ empurra'],
  ['<kbd>A</kbd><kbd>D</kbd> / <kbd>←</kbd><kbd>→</kbd>', 'Ailerons (inclinar as asas)'],
  ['<kbd>Q</kbd><kbd>E</kbd>', 'Pedais do leme · bequilha no solo'],
  ['<kbd>PgUp</kbd><kbd>PgDn</kbd>', 'Compensador do profundor (nariz baixo / alto)'],
  ['<kbd>F</kbd> / <kbd>G</kbd>', 'Flaps: baixar / recolher (0°, 10°, 20°, 30°)'],
  ['<kbd>I</kbd>', 'Partida / corte do motor'],
  ['<kbd>,</kbd><kbd>.</kbd>', 'Mistura (C172): empobrecer / enriquecer — segure · magnetos e mais no menu SYSTEMS › ENGINE'],
  ['<kbd>Espaço</kbd> · <kbd>B</kbd>', 'Freios · freio de estacionamento'],
  ['<kbd>C</kbd> · <kbd>1</kbd>–<kbd>5</kbd>', 'Câmera: cockpit, perseguição, traseira, lateral, livre'],
  ['Botão direito', 'Olhar ao redor (cockpit) / girar a órbita'],
  ['<kbd>Z</kbd> · roda', 'Centralizar a vista · zoom'],
  ['<kbd>M</kbd>', 'Manche no mouse (liga/desliga)'],
  ['<kbd>K</kbd>', 'Leme automático em voo (liga/desliga)'],
  ['Gamepad', 'Analógicos = manche/leme · gatilhos = potência'],
  ['<kbd>V</kbd> · <kbd>N</kbd>', 'Mostrar/ocultar o mapa · zoom do mapa'],
  ['<kbd>U</kbd>', 'Esconder painéis (o mapa continua)'],
  ['<kbd>X</kbd>', 'Trem de pouso: recolher/estender (Meridian; limite de operação 129 kt)'],
  ['<kbd>L</kbd>', 'Farol de pouso (beacon e navegação: menu SYSTEMS › LUZES; o beacon liga sozinho na partida)'],
  ['<kbd>J</kbd>', 'Diagnóstico de desempenho (FPS, chamadas, memória)'],
  ['<kbd>Y</kbd>', 'Qualidade gráfica: baixa / média / alta'],
  ['<kbd>R</kbd>', 'Reiniciar no pátio do último aeródromo'],
  ['<kbd>O</kbd> · <kbd>P</kbd> · <kbd>H</kbd>', 'Som · pausa · ajuda'],
];
$('keysHelp').innerHTML = KEYS.map(([k, d]) => `<div>${k}</div><div>${d}</div>`).join('');
