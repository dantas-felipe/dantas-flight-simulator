/* Controles de toque: manche virtual, manete, pedais, menus laterais e barra de status. Só reaproveitam as funções que já existem (via teclado). */
(function () {
  var T = window.DFS_TOUCH = { pitch: 0, roll: 0, yaw: 0, thr: null };
  var isTouch = ('ontouchstart' in window) || (navigator.maxTouchPoints > 0) || (window.matchMedia && matchMedia('(pointer: coarse)').matches);
  if (!isTouch) return;
  document.documentElement.classList.add('is-touch');
  var root = document.getElementById('touch'), $ = function (id) { return document.getElementById(id); };
  var key = function (code, down) { window.dispatchEvent(new KeyboardEvent(down ? 'keydown' : 'keyup', { code: code, bubbles: true })); };
  var tap = function (code) { key(code, true); key(code, false); };
  var fs = function () {
    var el = document.documentElement;
    try { (el.requestFullscreen || el.webkitRequestFullscreen).call(el); if (screen.orientation && screen.orientation.lock) screen.orientation.lock('landscape').catch(function () {}); } catch (e) {}
  };
  var SA = 'env(safe-area-inset-left)';
  // yoke (desenho em SVG): Cessna 172 = yoke em "U" com empunhaduras; Meridian = chifres de carneiro. O HUD troca pelo atributo data-ac.
  var YG = function (n) { return '<defs><linearGradient id="ykG' + n + '" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#f2f6fb"/><stop offset=".5" stop-color="#9fb0c4"/><stop offset="1" stop-color="#5d6c80"/></linearGradient><radialGradient id="ykH' + n + '" cx=".4" cy=".35" r=".8"><stop offset="0" stop-color="#e8eef6"/><stop offset="1" stop-color="#46556a"/></radialGradient></defs>'; };
  var grip = function (x) { return '<path d="M' + x + ' 12V34" stroke="#0a0f18" stroke-width="16" stroke-linecap="round"/><path d="M' + x + ' 12V34" stroke="#1d2735" stroke-width="13" stroke-linecap="round"/><path d="M' + (x - 3) + ' 16V30" stroke="#3a4a60" stroke-width="2" stroke-linecap="round"/>'; };
  var YOKE =
    '<svg class="yk yk-c172" viewBox="0 0 140 100">' + YG('a') +
      '<path d="M18 26C16 48 28 62 48 62H92C112 62 124 48 122 26" fill="none" stroke="#0a0f18" stroke-width="12" stroke-linecap="round"/>' +
      '<path d="M18 26C16 48 28 62 48 62H92C112 62 124 48 122 26" fill="none" stroke="url(#ykGa)" stroke-width="8" stroke-linecap="round"/>' +
      grip(18) + grip(122) + '<circle cx="23" cy="22" r="2.6" fill="#ff5a4e"/>' +
      '<circle cx="70" cy="62" r="16" fill="#0a0f18"/><circle cx="70" cy="62" r="14" fill="url(#ykHa)"/><circle cx="70" cy="62" r="7.5" fill="#1d2735" stroke="#7cc2ff" stroke-width="1.2"/>' +
    '</svg>' +
    '<svg class="yk yk-pa46" viewBox="0 0 140 100">' + YG('b') +
      '<path d="M46 60H94" stroke="#0a0f18" stroke-width="13" stroke-linecap="round"/><path d="M46 60H94" stroke="url(#ykGb)" stroke-width="9" stroke-linecap="round"/>' +
      '<path d="M46 60C28 62 10 50 14 22" fill="none" stroke="#0a0f18" stroke-width="12" stroke-linecap="round"/><path d="M46 60C28 62 10 50 14 22" fill="none" stroke="url(#ykGb)" stroke-width="8" stroke-linecap="round"/>' +
      '<path d="M94 60C112 62 130 50 126 22" fill="none" stroke="#0a0f18" stroke-width="12" stroke-linecap="round"/><path d="M94 60C112 62 130 50 126 22" fill="none" stroke="url(#ykGb)" stroke-width="8" stroke-linecap="round"/>' +
      grip(14) + grip(126) + '<circle cx="19" cy="22" r="2.6" fill="#ff5a4e"/>' +
      '<rect x="54" y="48" width="32" height="26" rx="9" fill="#0a0f18"/><rect x="56" y="50" width="28" height="22" rx="8" fill="url(#ykHb)"/><circle cx="70" cy="61" r="6" fill="#1d2735" stroke="#7cc2ff" stroke-width="1.2"/>' +
    '</svg>';
  var pb = function (label, attr) { return '<div class="pb" ' + attr + '>' + label + '</div>'; };
  root.innerHTML =
    '<div id="tRot">↻ Gire o celular para o modo paisagem</div>' +
    // pilotagem
    '<div class="tb" id="tThr"><div id="tThrFill"></div><div id="tThrLbl">POT. 0%</div></div>' +
    '<div id="tPed">' +
      '<div class="tp" data-yaw="-1" aria-label="Leme esquerdo"><svg viewBox="0 0 24 24"><path d="M12 6l-6 6 6 6"/><path d="M19 6l-6 6 6 6"/></svg><span>LEME ESQ</span></div>' +
      '<div class="tp brk" data-hold="Space" aria-label="Freio"><svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="5.5"/><circle cx="12" cy="12" r="1.8"/><path d="M4.5 8a9 9 0 0 0 0 8"/><path d="M19.5 8a9 9 0 0 1 0 8"/></svg><span>FREIO</span></div>' +
      '<div class="tp" data-yaw="1" aria-label="Leme direito"><svg viewBox="0 0 24 24"><path d="M12 6l6 6-6 6"/><path d="M5 6l6 6-6 6"/></svg><span>LEME DIR</span></div>' +
    '</div>' +
    '<div class="tb" id="tStick"><div id="tKnob">' + YOKE + '</div></div>' +
    '';
  // botões: toque, segurar, pedais, funções
  root.querySelectorAll('[data-tap],[data-hold],[data-yaw],[data-fn]').forEach(function (b) {
    b.addEventListener('pointerdown', function (e) {
      e.preventDefault(); b.setPointerCapture(e.pointerId); b.classList.add('on');
      if (b.dataset.tap && b.dataset.tap !== 'KeyB') tap(b.dataset.tap); else if (b.dataset.hold) key(b.dataset.hold, true); else if (b.dataset.fn) fs(); else if (b.dataset.yaw) T.yaw = +b.dataset.yaw;
    });
    var up = function () {
      if (!b.classList.contains('on')) return; b.classList.remove('on');
      if (b.dataset.hold) key(b.dataset.hold, false); else if (b.dataset.yaw) T.yaw = 0;
    };
    b.addEventListener('pointerup', up); b.addEventListener('pointercancel', up);
  });
  // manete de potência
  var thr = $('tThr'), setThr = function (e) { var r = thr.getBoundingClientRect(); T.thr = Math.max(0, Math.min(1, 1 - (e.clientY - r.top) / r.height)); };
  thr.addEventListener('pointerdown', function (e) { e.preventDefault(); thr.setPointerCapture(e.pointerId); thr.dragging = true; setThr(e); });
  thr.addEventListener('pointermove', function (e) { if (thr.dragging) setThr(e); });
  var thrUp = function () { thr.dragging = false; T.thr = null; };
  thr.addEventListener('pointerup', thrUp); thr.addEventListener('pointercancel', thrUp);
  // manche virtual (para baixo = puxa)
  var st = $('tStick'), kn = $('tKnob'), R = 48, curve = function (v) { return Math.sign(v) * Math.pow(Math.abs(v), 1.25); };
  var moveStick = function (e) {
    var r = st.getBoundingClientRect(), dx = e.clientX - (r.left + r.width / 2), dy = e.clientY - (r.top + r.height / 2), l = Math.hypot(dx, dy);
    if (l > R) { dx *= R / l; dy *= R / l; }
    kn.style.transition = 'none'; kn.style.transform = 'translate(0,' + (dy * 0.45) + 'px) rotate(' + (dx / R * 60) + 'deg) scale(' + (1 + dy / R * 0.12) + ')'; T.roll = curve(dx / R); T.pitch = curve(dy / R);
  };
  st.addEventListener('pointerdown', function (e) { e.preventDefault(); st.setPointerCapture(e.pointerId); st.dragging = true; moveStick(e); });
  st.addEventListener('pointermove', function (e) { if (st.dragging) moveStick(e); });
  var stUp = function () { st.dragging = false; T.roll = T.pitch = 0; kn.style.transition = 'transform .18s ease-out'; kn.style.transform = ''; };
  st.addEventListener('pointerup', stUp); st.addEventListener('pointercancel', stUp);
  $('startBtn').addEventListener('click', fs);
  $('help').addEventListener('click', function () { tap('KeyH'); });
  // olhar ao redor: arrastar um dedo na cena (simula o botão direito do mouse)
  var cv = $('scene'), lookId = null;
  cv.addEventListener('touchstart', function (e) { e.preventDefault(); }, { passive: false });
  cv.addEventListener('pointerdown', function (e) {
    if (e.pointerType === 'mouse' || lookId !== null) return; lookId = e.pointerId;
    cv.dispatchEvent(new MouseEvent('mousedown', { button: 2, clientX: e.clientX, clientY: e.clientY, bubbles: true }));
  });
  cv.addEventListener('pointermove', function (e) { if (e.pointerId === lookId) window.dispatchEvent(new MouseEvent('mousemove', { clientX: e.clientX, clientY: e.clientY })); });
  var lookUp = function (e) { if (e.pointerId === lookId) { lookId = null; window.dispatchEvent(new MouseEvent('mouseup', { button: 2 })); } };
  cv.addEventListener('pointerup', lookUp); cv.addEventListener('pointercancel', lookUp);
  // leituras da manete
  var lastH = '', lastT = '';
  (function loop() {
    try { var p = window.DFS_P; if (p) { var h = (p.thr * 100).toFixed(1); if (h !== lastH) { lastH = h; $('tThrFill').style.height = h + '%'; } var t = 'POT. ' + Math.round(p.thr * 100) + '%'; if (t !== lastT) { lastT = t; $('tThrLbl').textContent = t; } } } catch (e) {}   // OTIMIZAÇÃO: só mexe no DOM quando muda
    requestAnimationFrame(loop);
  })();
})();
