/* Menus laterais (ASSIST · TRIM · CÂMERA | GROUND · SYSTEMS · FLAPS), barra inferior e freio P: usam as mesmas teclas/funções do simulador, no mouse e no toque. */
(function () {
  var $ = function (i) { return document.getElementById(i); }, hud = $('hud');
  var key = function (c, d) { window.dispatchEvent(new KeyboardEvent(d ? 'keydown' : 'keyup', { code: c, bubbles: true })); };
  var fs = function () { try { var el = document.documentElement; (el.requestFullscreen || el.webkitRequestFullscreen).call(el); if (screen.orientation && screen.orientation.lock) screen.orientation.lock('landscape').catch(function () {}); } catch (e) {} };
  var S = function (p) { return '<svg viewBox="0 0 24 24">' + p + '</svg>'; };
  var IC = { shield: S('<path d="M12 3l7 3v5c0 5-3 8-7 10-4-2-7-5-7-10V6z"/><path d="M9 12l2 2 4-4"/>'), trim: S('<path d="M12 4v16M8 8l4-4 4 4M8 16l4 4 4-4"/>'),
    ap: S('<path d="M12 3l8 17-8-4-8 4z"/><path d="M12 8v6"/>'),
    cam: S('<rect x="3" y="7" width="18" height="13" rx="2"/><circle cx="12" cy="13.5" r="3.5"/><path d="M8 7l1.5-3h5L16 7"/>'), truck: S('<path d="M2 7h11v9H2zM13 10h4l3 3v3h-7"/><circle cx="6" cy="17.5" r="1.6"/><circle cx="16" cy="17.5" r="1.6"/>'),
    sys: S('<path d="M4 7h9M17 7h3M4 17h3M11 17h9M4 12h16"/><circle cx="15" cy="7" r="2"/><circle cx="9" cy="17" r="2"/>'), flap: S('<path d="M3 14c5-5 11-6 18-2M3 19h13"/>'),
    menu: S('<path d="M4 6h16M4 12h16M4 18h10"/>'), ctr: S('<path d="M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5"/><circle cx="12" cy="12" r="2"/>'), full: S('<path d="M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5"/>'), gear: S('<path d="M12 3v9"/><circle cx="12" cy="16.5" r="4"/><circle cx="12" cy="16.5" r="1"/>'), sbk: S('<path d="M3 18h18"/><path d="M7 18l2-7h6l2 7"/>') };
  var CAMS = [['COCKPIT', 'Digit1', 'cockpit'], ['PERSEG.', 'Digit2', 'chase'], ['TRASEIRA', 'Digit3', 'tail'], ['LATERAL', 'Digit4', 'side'], ['LIVRE', 'Digit5', 'orbit']];
  /* OCULTOS (não são mais renderizados; para voltar com eles, mova para RAILS.L): ASSIST e TRIM */
  var HIDDEN = [
    { id: 'assist', n: 'ASSIST', ic: 'shield', cols: 3, t: 'Assistência', tiles: [{ t: 'LEME AUTO', k: 'KeyK', st: 'rud', oo: 1 }, { t: 'ASSIST. NARIZ', k: 'KeyT', st: 'pitchAssist', oo: 1 }, { t: 'MANCHE MOUSE', k: 'KeyM', st: 'mouse', oo: 1 }] },
    { id: 'trim', n: 'TRIM', ic: 'trim', val: 'trim', cols: 1, t: 'Compensador', tiles: [{ t: 'TRIM', v: 'trim', drag: 'trim' }] }];
  /* botões "de interface": guardam o estado ON/OFF no HUD (window.DFS_SYS) e avisam o resto do jogo pelo evento 'dfs-sys'. Ainda não mexem na física do simulador. */
  var LOC = { bat: false, beacon: false, nav: false, apu: false, belt: false, smoke: false, ext: false, push: false, cargo: false, pax: false };
  var LOCN = { bat: 'Bateria', beacon: 'Beacon', nav: 'Luz de navegação', apu: 'APU', belt: 'Seat belts', smoke: 'No smoke', ext: 'Ext. power', push: 'Pushback', cargo: 'Carga', pax: 'Pax' };
  window.DFS_SYS = { state: LOC, set: function (k, v) { if (!(k in LOC)) return; LOC[k] = !!v; window.dispatchEvent(new CustomEvent('dfs-sys', { detail: { key: k, on: LOC[k] } })); }, toggle: function (k) { this.set(k, !LOC[k]); return LOC[k]; } };
  /* Equipamentos por aeronave: true = o avião tem, o botão fica ativo; false = botão cinza (N/D).
     Aeronave não listada = tudo liberado. Edite à vontade. */
  var CAPS = { c172: { apu: false, ext: false, belt: false, smoke: false },
               pa46: { apu: false, ext: true,  belt: true,  smoke: true } };
  var CAPK = { apu: 1, ext: 1, belt: 1, smoke: 1 };
  var sysOk = function (k, ac) { return !(k in CAPK) || !CAPS[ac] || !!CAPS[ac][k]; };
  /* Leitura para o código das luzes do avião: navegação = botão LUZES › NAVEGAÇÃO (nunca automática);
     beacon = botão LUZES › BEACON (também liga sozinho ao dar partida); pouso = botão/tecla L. */
  window.DFS_LIGHTS = {
    nav: function () { return !!LOC.nav; },
    beacon: function () { return !!LOC.beacon; },
    landing: function () { try { return !!landLightOn; } catch (e) { return false; } }
  };
  var stl = document.createElement('style'); stl.textContent = '.tl.off{opacity:.38;filter:grayscale(1);cursor:not-allowed}'; document.head.appendChild(stl);
  var RAILS = { L: [],
  R: [
    { id: 'ap', n: 'PILOTO', ic: 'ap', val: 'apR', cols: 1, t: 'Piloto automático', custom: 1, tiles: [] },
    { id: 'ground', n: 'GROUND', ic: 'truck', cols: 2, t: 'Serviços de solo', tiles: [{ t: 'COMBUSTÍVEL', fn: 'fuel', v: 'fuelS', close: 1 }, { t: 'PUSHBACK', fn: 'push', live: 'push', st: 'push', close: 1 }, { t: 'CARGA', fn: 'cargo', live: 'cargo', close: 1 }, { t: 'PAX', fn: 'pax', live: 'pax', close: 1 }, { t: 'ATC', fn: 'atc', close: 1 }] },
    { id: 'sys', n: 'SYSTEMS', ic: 'sys', cols: 2, t: 'Sistemas', tiles: [{ t: 'BATERIA', loc: 'bat' }, { t: 'MOTOR', k: 'KeyI', st: 'engine', oo: 1, hold: 1 }, { t: 'LUZES', fn: 'lights' }, { t: 'ENGINE', fn: 'engine' }, { t: 'APU', loc: 'apu' }, { t: 'SEAT BELTS', loc: 'belt' }, { t: 'NO SMOKE', loc: 'smoke' }, { t: 'EXT PWR', loc: 'ext' }] },
    { id: 'flaps', n: 'FLAPS', ic: 'flap', val: 'fl', cols: 2, t: 'Flaps', tiles: [{ t: 'UP', fn: 'flap:0', st: 'flap:0' }, { t: '10°', fn: 'flap:1', st: 'flap:1' }, { t: '20°', fn: 'flap:2', st: 'flap:2' }, { t: '30°', fn: 'flap:3', st: 'flap:3' }] },
    { id: 'sbrk', n: 'SPD BRK', ic: 'sbk', btn: 'sbrk', live: 'sbrk' },
    { id: 'gear', n: 'TREM', ic: 'gear', btn: 'gear', live: 'gear' }] };   /* trem retrátil (Meridian): botão direto; mostra DOWN / UP / em curso */   /* speed brake: botão direto (sem painel), abaixo de FLAPS; só ativo em aeronaves que têm */
  /* janelas sem botão na lateral: CÂMERA (ícone na barra inferior) e MENU (sanduíche na barra inferior) */
  var EXTRA = [
    { side: 'R', id: 'engine', cols: 2, t: 'Motor a pistão', x: 1, tiles: [{ t: 'MISTURA', v: 'mixTxt', drag: 'mix' }, { t: 'MAGNETOS', fn: 'mag', v: 'magTxt' }] },
    { side: 'R', id: 'lights', cols: 3, t: 'Luzes', x: 1, tiles: [{ t: 'BEACON', loc: 'beacon' }, { t: 'NAVEGAÇÃO', loc: 'nav' }, { t: 'POUSO', k: 'KeyL', st: 'land', oo: 1 }] },
    { side: 'B', id: 'cam', cols: 5, t: 'Câmera', tiles: CAMS.map(function (c) { return { t: c[0], k: c[1], st: 'cam:' + c[2], close: 1 }; }) },
    { side: 'M', id: 'menu', cols: 3, t: 'Menu', x: 1, tiles: [{ t: 'REINICIAR', k: 'KeyR', close: 1 }, { t: 'SAIR', fn: 'exit', close: 1 }, { t: 'PAINÉIS', k: 'KeyU', st: 'hud', oo: 1 }, { t: 'MAPA', k: 'KeyV', st: 'map', oo: 1 }, { t: 'GRÁFICOS', k: 'KeyY', v: 'q' },
      { t: 'DIAGNÓSTICO', k: 'KeyJ', st: 'dbg', oo: 1 }, { t: 'PAUSA', k: 'KeyP', close: 1 }, { t: 'AJUDA', k: 'KeyH', close: 1 }, { t: 'TELA CHEIA', fn: 'fs', close: 1 }, { t: 'AJUSTES', fn: 'settings', close: 1 }] }];
  /* painel do piloto automático: 8 botões. SPD, ALT, VS e HDG: tocar liga/desliga; clicar e arrastar para cima/baixo ajusta o valor */
  var apB = function (lbl, o) {
    return '<div class="tl ap-b' + (o.drag ? ' dr' : '') + '"' + (o.drag ? ' data-drag="' + o.drag + '" data-tap="' + o.tap + '"' : ' data-fn="ap:' + o.tap + '"') + ' data-st="' + o.st + '"><small>' + lbl + '</small><b ' + (o.oo ? 'data-oo="' + o.oo + '"' : 'data-v="' + o.v + '"') + '></b></div>';
  };
  var apHtml = function (t) {
    return '<div class="dt">' + t + '<span class="ap-st" data-v="apS"></span></div><div class="ap-grid">' +
      apB('AP', { tap: 'toggle', st: 'apOn', oo: 'apOn' }) + apB('SPD', { drag: 'spd', tap: 'spd', st: 'apSPD', v: 'apSpdSel' }) +
      apB('LNAV', { tap: 'lnav', st: 'apLNAV', oo: 'apLNAV' }) + apB('VNAV', { tap: 'vnav', st: 'apVNAV', oo: 'apVNAV' }) +
      apB('ALT', { drag: 'alt', tap: 'alt', st: 'apALT', v: 'apAltSel' }) + apB('VS', { drag: 'vs', tap: 'vs', st: 'apVS', v: 'apVsSel' }) +
      apB('HDG', { drag: 'hdg', tap: 'hdg', st: 'apHDG', v: 'apHdgSel' }) + apB('APPR', { tap: 'appr', st: 'apAPPR', v: 'apApprS' }) + '</div>';
  };
  var tile = function (x) {
    var act = x.fn ? ' data-fn="' + x.fn + '"' : x.k ? ' data-k="' + x.k + '"' : x.loc ? ' data-loc="' + x.loc + '"' : '';
    var tv = x.live ? '<i class="tv" data-live="' + x.live + '"></i>' : x.loc ? '<i class="tv" data-lv="' + x.loc + '"></i>' : x.v ? '<i class="tv" data-v="' + x.v + '"></i>' : x.oo ? '<i class="tv" data-oo="' + x.st + '"></i>' : '';
    return '<div class="tl' + (x.info ? ' inf' : '') + (x.drag ? ' dr' : '') + '"' + (x.drag ? ' data-drag="' + x.drag + '"' : '') + act + (x.hold ? ' data-hold="1"' : '') + (x.rep ? ' data-rep="1"' : '') + (x.only ? ' data-only="' + x.only + '"' : '') + (x.st ? ' data-st="' + x.st + '"' : '') + (x.close ? ' data-close="1"' : '') + '><b>' + x.t + '</b>' + tv + '</div>';
  };
  var mkPanel = function (side, r) {
    var d = document.createElement('div'); d.className = 'dp ' + side; d.id = 'dp_' + r.id;
    d.innerHTML = r.custom ? apHtml(r.t) : '<div class="dt">' + r.t + (r.x ? '<span class="dx" title="Fechar">✕</span>' : '') + '</div><div class="dg" style="grid-template-columns:repeat(' + r.cols + ',minmax(' + (r.cols > 3 ? 66 : 86) + 'px,1fr))">' + r.tiles.map(tile).join('') + '</div>'; hud.appendChild(d);
  };
  ['L', 'R'].forEach(function (side) {
    if (!RAILS[side].length) return;
    var rail = document.createElement('div'); rail.className = 'rail'; rail.id = 'rail' + side;
    rail.innerHTML = RAILS[side].map(function (r) { return '<div class="ri" ' + (r.btn ? 'data-btn="' + r.btn + '"' : 'data-pop="' + r.id + '"') + '>' + IC[r.ic] + r.n + (r.val ? '<small data-v="' + r.val + '"></small>' : r.live ? '<small data-live="' + r.live + '"></small>' : '') + '</div>'; }).join('');
    hud.appendChild(rail);
    RAILS[side].forEach(function (r) { if (!r.btn) mkPanel(side, r); });
  });
  EXTRA.forEach(function (r) { mkPanel(r.side, r); });
  var bar = document.createElement('div'); bar.id = 'bar';
  bar.innerHTML = '<span class="bi" data-pop="menu" title="Menu">' + IC.menu + '</span><span>SPD<b id="bSpd">0</b><u>kt</u></span><span>AGL<b id="bAgl">0</b></span><span>MSL<b id="bMsl">0</b></span><span>HDG<b id="bHdg">000</b></span>' +
    '<span class="opt">AUT<b id="bAut">--:--</b></span><span class="opt">ETE<b id="bEte">--:--</b></span><span>COMB<b id="bComb">0</b><u>kg</u></span><span>PWR<b id="bPwr" class="a">0%</b></span><span>FPS<b id="bFps">0</b></span>' +
    '<span class="bi" data-k="KeyZ" title="Centralizar vista">' + IC.ctr + '</span><span class="bi" data-pop="cam" title="Câmera">' + IC.cam + '</span>';
  hud.appendChild(bar);
  var closeAll = function () { hud.querySelectorAll('.dp.open').forEach(function (p) { p.classList.remove('open'); }); hud.querySelectorAll('.ri.on, #bar .bi.on').forEach(function (b) { b.classList.remove('on'); }); };
  var toggle = function (id) { var p = $('dp_' + id), was = p.classList.contains('open'); closeAll(); if (!was) { p.classList.add('open'); var r = hud.querySelector('[data-pop="' + id + '"]'); if (r) r.classList.add('on'); } };
  var run = function (b, down) {
    if (b.dataset.loc) { if (!down) return; var k = b.dataset.loc; if (!sysOk(k, hud.dataset.ac)) { if (typeof toast === 'function') toast(LOCN[k] + ': indisponível neste avião'); return; } var on = window.DFS_SYS.toggle(k); if (typeof toast === 'function') toast(LOCN[k] + ': ' + (on ? 'ON' : 'OFF')); return; }
    if (b.dataset.fn) { if (!down) return; var f = b.dataset.fn; if (f === 'fs') fs(); else if (f === 'lights') toggle('lights'); else if (f === 'engine') toggle('engine'); else if (f === 'mag') { window.DFS_ACT && window.DFS_ACT.mag && window.DFS_ACT.mag(); } else if (f === 'exit') { if (confirm('Sair do voo e voltar ao menu inicial?')) location.href = location.pathname; } else if (f === 'atc') { window.DFS_ATC_UI && window.DFS_ATC_UI.open(); } else if (f === 'settings') { window.DFS_SET && window.DFS_SET.open('play'); } else if (f === 'fuel') window.DFS_ACT && window.DFS_ACT.fuel(); else if (f === 'push') window.DFS_PUSH && window.DFS_PUSH.open(); else if (f === 'pax' || f === 'cargo') window.DFS_GS && window.DFS_GS.open(f); else if (f.indexOf('flap:') === 0) window.DFS_ACT && window.DFS_ACT.flap(+f.slice(5)); else if (f.indexOf('ap:') === 0) window.DFS_ACT && window.DFS_ACT.ap && window.DFS_ACT.ap(f.slice(3)); return; }
    if (!b.dataset.k || b.classList.contains('inf')) return;
    if (b.dataset.hold) key(b.dataset.k, down); else if (down) { key(b.dataset.k, true); key(b.dataset.k, false); }
  };
  hud.querySelectorAll('[data-pop]').forEach(function (b) { b.addEventListener('pointerdown', function (e) { e.preventDefault(); toggle(b.dataset.pop); }); });
  hud.querySelectorAll('[data-btn]').forEach(function (b) { b.addEventListener('pointerdown', function (e) { e.preventDefault(); closeAll(); if (b.dataset.btn === 'sbrk' && window.DFS_SPEEDBRAKE) window.DFS_SPEEDBRAKE.toggle(); else if (b.dataset.btn === 'gear' && window.DFS_GEAR) window.DFS_GEAR.toggle(); }); });
  hud.querySelectorAll('.tl, #bar .bi[data-k], #bar .bi[data-fn]').forEach(function (b) {
    b.addEventListener('pointerdown', function (e) { e.preventDefault(); if (b.dataset.hold) b.setPointerCapture(e.pointerId); run(b, true); if (b.dataset.rep) { clearInterval(b._r); b._r = setTimeout(function () { b._r = setInterval(function () { run(b, true); }, 110); }, 350); } if (b.dataset.close) closeAll(); });
    var up = function () { clearTimeout(b._r); clearInterval(b._r); if (b.dataset.hold) run(b, false); }; b.addEventListener('pointerup', up); b.addEventListener('pointercancel', up); b.addEventListener('pointerleave', up);
  });
  /* botões de valor: clicar e arrastar para cima aumenta, para baixo diminui (roda do mouse também); um toque simples liga/desliga o modo */
  var ACT = function () { return window.DFS_ACT || {}; };
  var DR = {
    trim: { px: 2, step: 1, min: -100, max: 100, get: function (u) { return Math.round(u.trimV * 100); }, put: function (v) { ACT().trim && ACT().trim(v / 100); } },
    mix: { px: 2, step: 1, min: 0, max: 100, w: 2, get: function (u) { return u.mixV; }, put: function (v) { ACT().mix && ACT().mix(v / 100); } },
    hdg: { px: 3, step: 1, wrap: 360, w: 5, get: function (u) { return u.apHdgV; } },
    alt: { px: 7, step: 100, min: 0, max: 25000, get: function (u) { return u.apAltV; } },
    vs: { px: 7, step: 100, vs: 1, get: function (u) { return u.apVsV; } },
    spd: { px: 4, step: 1, w: 5, get: function (u) { return u.apSpdV; } }
  };
  var fit = function (k, d, v, u) {
    if (d.wrap) return ((v % d.wrap) + d.wrap) % d.wrap;
    var lo = d.vs ? -u.apVsMax : k === 'spd' ? u.apSpdMin : d.min, hi = d.vs ? u.apVsMax : k === 'spd' ? u.apSpdMax : d.max; return Math.max(lo, Math.min(hi, v));
  };
  var put = function (k, d, v) { if (d.put) d.put(v); else ACT().ap && ACT().ap('set:' + k + ':' + v); };
  hud.querySelectorAll('[data-drag]').forEach(function (el) {
    var k = el.dataset.drag, d = DR[k], y0 = 0, v0 = 0, last = null, on = false, moved = false;
    el.addEventListener('pointerdown', function (e) { e.preventDefault(); on = true; moved = false; y0 = e.clientY; v0 = d.get(window.DFS_UI()); last = null; el.classList.add('drag'); try { el.setPointerCapture(e.pointerId); } catch (x) {} });
    el.addEventListener('pointermove', function (e) {
      if (!on) return; var dy = y0 - e.clientY; if (!moved && Math.abs(dy) < 6) return; moved = true;
      var u = window.DFS_UI(), v = fit(k, d, v0 + Math.round((dy - Math.sign(dy) * 6) / d.px) * d.step, u);
      if (v !== last) { last = v; put(k, d, v); }
    });
    el.addEventListener('pointerup', function () { if (on && !moved && el.dataset.tap && ACT().ap) ACT().ap(el.dataset.tap); on = false; el.classList.remove('drag'); });
    el.addEventListener('pointercancel', function () { on = false; el.classList.remove('drag'); });
    el.addEventListener('wheel', function (e) { e.preventDefault(); var u = window.DFS_UI(); put(k, d, fit(k, d, d.get(u) + (e.deltaY < 0 ? 1 : -1) * d.step * (d.w || 1), u)); }, { passive: false });
  });
  hud.querySelectorAll('.dx').forEach(function (x) { x.addEventListener('pointerdown', function (e) { e.preventDefault(); closeAll(); }); });
  $('pBrake').addEventListener('pointerdown', function (e) { e.preventDefault(); key('KeyB', true); key('KeyB', false); });
  $('scene').addEventListener('pointerdown', closeAll);
  var set = function (id, v) { var el = $(id); if (el && el.textContent !== v) el.textContent = v; }, hm = function (sec) { return sec < 0 || !isFinite(sec) ? '--:--' : Math.floor(sec / 3600) + ':' + String(Math.floor(sec % 3600 / 60)).padStart(2, '0'); };
  setInterval(function () {
    try {
      if (!window.DFS_UI || !window.DFS_STAT) return; var u = window.DFS_UI(), s = window.DFS_STAT();
      $('pBrake').classList.toggle('on', !!u.park); if (hud.dataset.ac !== u.acId) hud.dataset.ac = u.acId;
      hud.querySelectorAll('[data-st]').forEach(function (b) { var k = b.dataset.st, on = k.indexOf('cam:') === 0 ? u.cam === k.slice(4) : k.indexOf('flap:') === 0 ? u.flapSel === +k.slice(5) : !!u[k]; b.classList.toggle('on', on); });
      hud.querySelectorAll('[data-loc]').forEach(function (b) { var k = b.dataset.loc, ok = sysOk(k, u.acId); if (!ok && LOC[k]) LOC[k] = false; var on = !!LOC[k]; b.classList.toggle('on', on); b.classList.toggle('off', !ok); var v = b.querySelector('[data-lv]'); if (v) set2(v, !ok ? 'N/D' : on ? 'ON' : 'OFF'); });
      hud.querySelectorAll('[data-oo]').forEach(function (e) { set2(e, u[e.dataset.oo] ? 'ON' : 'OFF'); });
      hud.querySelectorAll('[data-v]').forEach(function (e) { set2(e, String(u[e.dataset.v])); });
      var GS = window.DFS_GS, SB = window.DFS_SPEEDBRAKE, sbOk = !!(SB && SB.available()), GR = window.DFS_GEAR, grOk = !!(GR && GR.available());
      hud.querySelectorAll('[data-live]').forEach(function (e) { var k = e.dataset.live; set2(e, k === 'sbrk' ? (sbOk ? (SB.sel() ? 'EXT' : 'RET') : 'N/D') : k === 'gear' ? (grOk ? GR.label() : 'FIXO') : k === 'push' ? (window.DFS_PUSH ? window.DFS_PUSH.label() : '') : GS ? GS.label(k) : ''); });
      hud.querySelectorAll('[data-btn="sbrk"]').forEach(function (b) { b.classList.toggle('off', !sbOk); b.classList.toggle('act', sbOk && SB.pos() > 0.02); });
      hud.querySelectorAll('[data-btn="gear"]').forEach(function (b) { b.classList.toggle('off', !grOk); b.classList.toggle('act', grOk && GR.pos() < 0.98); });
      set('bSpd', String(Math.round(s.ias))); set('bAgl', String(Math.round(s.agl))); set('bMsl', String(Math.round(s.msl))); set('bHdg', String(Math.round(s.hdg) % 360).padStart(3, '0'));
      set('bAut', hm(s.aut)); set('bEte', hm(s.ete)); set('bComb', String(Math.round(s.comb))); set('bPwr', Math.round(s.pwr * 100) + '%'); set('bFps', String(s.fps));
    } catch (e) {}
    function set2(el, t) { if (el.textContent !== t) el.textContent = t; }
  }, 150);
})();
