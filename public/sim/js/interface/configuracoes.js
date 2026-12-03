'use strict';
/* =========================================================================
   CONFIGURAÇÕES — uma janela só, no mesmo estilo das de abastecimento / embarque (.fd)
   Abas:  GRÁFICOS · CONTROLES · HORA E CLIMA
   - Gráficos: predefinição (baixa/média/alta) + ajustes finos (sombras, resolução, árvores, nuvens, brilho, FOV, FPS, painéis).
   - Controles: quais dispositivos valem (teclado, mouse, controle, toque), sensibilidade, zona morta, eixo invertido, assistências.
   - Hora e clima: tempo real ou hora escolhida (com relógio opcional correndo) · clima real (Open-Meteo) ou clima escolhido + vento.
   Tudo é salvo no aparelho (localStorage "dfs_settings_v1") e reaplicado ao abrir o jogo.
   Exposto em window.DFS_SET: open(origem), close(), isOpen, atcWx().  window.DFS_INPUT é lido por readInput() (entrada.js).
   Carrega DEPOIS de entrada/qualidade/meteorologia/nuvens/inicializacao e ANTES de iniciar.js: os ganchos abaixo
   (realHours, pickWeather, applyQuality, startGame, DFS_WX_SET) precisam estar no lugar antes de init() terminar de carregar o mundo.
   ========================================================================= */
(function () {
  const STORE = 'dfs_settings_v1';
  const AUTO_KT = 7;                       // vento "automático": 7 kt × multiplicador do clima (WX[k].wind)
  const $ = (id) => document.getElementById(id);
  const warn = (n, e) => { try { console.warn('[config] ' + n, e); } catch (x) { /* sem console */ } };
  const clampN = (v, a, b) => Math.min(b, Math.max(a, v));

  /* ---------------------------------------------------------------- dados salvos */
  const DEFAULTS = () => ({
    gfx: { preset: 'high', over: {} },                                                  // over: ajustes finos sobre a predefinição
    view: { fov: 72, bright: 1, fps: false, hud: false, map: false },
    inp: { kb: true, mouse: true, pad: true, touch: true, mouseFly: false, sens: 1, dead: 0.08, invert: false, rudder: true, assist: true },
    time: { mode: 'real', hour: 12, speed: 0, cur: 12 },                                // speed: 0 parado · 1 / 10 / 60 = × tempo real
    wx: { mode: 'real', key: 'clear', windAuto: true, windKt: 8, windDir: 90 },         // windDir no mesmo referencial do HUD (magnético)
  });
  const merge = (d, s) => {
    if (!s || typeof s !== 'object') return d;
    for (const k in d) {
      if (d[k] && typeof d[k] === 'object' && !Array.isArray(d[k])) d[k] = merge(d[k], s[k]);
      else if (k in s && typeof s[k] === typeof d[k] && (typeof s[k] !== 'number' || isFinite(s[k]))) d[k] = s[k];
    }
    return d;
  };
  const cleanOver = (o) => {
    const r = {}; if (!o || typeof o !== 'object') return r;
    if (typeof o.shadows === 'boolean') r.shadows = o.shadows;
    if (o.smap === 1024 || o.smap === 2048) r.smap = o.smap;
    if (typeof o.pr === 'number' && o.pr >= 0.4 && o.pr <= 3) r.pr = o.pr;
    if (typeof o.treeR === 'number' && o.treeR >= 500 && o.treeR <= 6000) r.treeR = o.treeR;
    if (typeof o.clouds === 'number' && o.clouds >= 0 && o.clouds <= 1) r.clouds = o.clouds;
    return r;
  };
  let saved = null; try { saved = JSON.parse(localStorage.getItem(STORE) || 'null'); } catch (e) { /* sem armazenamento */ }
  const S = merge(DEFAULTS(), saved);
  S.gfx.over = cleanOver(saved && saved.gfx && saved.gfx.over);
  if (!['low', 'med', 'high'].includes(S.gfx.preset)) S.gfx.preset = 'high';
  S.time.cur = S.time.hour;
  const save = () => { try { localStorage.setItem(STORE, JSON.stringify(S)); } catch (e) { /* sem armazenamento */ } };
  window.DFS_INPUT = S.inp;               // lido a cada quadro por readInput()

  const BASEQ = JSON.parse(JSON.stringify(QUAL));   // predefinições originais (QUAL é alterado para refletir os ajustes finos)
  const DPR = () => window.devicePixelRatio || 1;
  const inFlight = () => { try { return state === 'play' || state === 'paused'; } catch (e) { return false; } };
  const hhmm = (h) => { h = ((h % 24) + 24) % 24; const m = Math.floor(h * 60 + 1e-6); return String(Math.floor(m / 60)).padStart(2, '0') + ':' + String(m % 60).padStart(2, '0'); };
  const toTrue = (mag) => ((mag - MAGVAR) % 360 + 360) % 360;
  const toMag = (tru) => ((tru + MAGVAR) % 360 + 360) % 360;
  const pad3 = (n) => String(Math.round(n) % 360).padStart(3, '0');
  const kmTxt = (m) => (m >= 20000 ? '>20 km' : (m / 1000).toFixed(1).replace('.', ',') + ' km');

  /* ---------------------------------------------------------------- hora do voo */
  let lastCall = 0;
  function fixedHours() {   // chamada uma vez por quadro (só com o jogo rodando): o relógio só anda em voo, não na pausa
    const T = S.time, n = performance.now(), dt = lastCall ? Math.min(0.25, (n - lastCall) / 1000) : 0; lastCall = n;
    if (T.speed > 0) T.cur = (T.cur + dt * T.speed / 3600) % 24;
    return T.cur;
  }
  try {
    const orig = realHours;
    realHours = function () {   // realHours() é usado no loop e na inicialização: com hora escolhida devolve a nossa
      try { if (S.time.mode === 'fixed' && !(sel && sel.open)) return fixedHours(); } catch (e) { /* cai no relógio real */ }
      return orig();
    };
  } catch (e) { warn('hora', e); }
  function applyTime(force) {
    if (S.time.mode === 'fixed') S.time.cur = S.time.hour;
    try { if (state === 'loading') return; timeOfDay = realHours(); updateSky(!!force); } catch (e) { /* mundo ainda não pronto: o init usa realHours() */ }
  }
  let tmr = 0; const applyTimeSoon = () => { if (!tmr) tmr = setTimeout(() => { tmr = 0; applyTime(false); }, 120); };

  /* ---------------------------------------------------------------- clima */
  let lastReal = null, rawSet = null, hooked = false;
  try {
    const op = pickWeather;
    pickWeather = function (h, from) { return S.wx.mode === 'manual' && WX[S.wx.key] ? S.wx.key : op(h, from); };   // sorteio e "mudança gradual" param no modo manual
  } catch (e) { warn('clima', e); }
  function hookWx() {   // clima real (Open-Meteo): no modo manual a leitura é guardada, mas não aplicada
    if (hooked || typeof window.DFS_WX_SET !== 'function') return;
    const prev = window.DFS_WX_SET; rawSet = prev;
    window.DFS_WX_SET = function (d, first) { if (d) lastReal = d; if (S.wx.mode === 'manual') return; return prev.apply(this, arguments); };
    hooked = true;
  }
  hookWx();
  function applyWind() {
    const W = S.wx; if (W.mode !== 'manual') return;
    try {
      const k = WX[W.key] || WX.clear;
      if (W.windAuto) windKt = clampN(AUTO_KT * k.wind, 0, 35); else { windKt = clampN(W.windKt, 0, 35); windDir = toTrue(W.windDir); }
    } catch (e) { warn('vento', e); }
  }
  function applyWeather() {
    const W = S.wx;
    try {
      if (W.mode === 'manual') {
        if (!WX[W.key]) W.key = 'clear';
        wxLive = null; window.wxLive = null;
        if (state === 'play') setWeather(W.key); else wxKey = W.key;
        applyWind();
        if (state !== 'play' && state !== 'loading') { Object.assign(wx, WX[wxKey]); updateSky(true); }
      } else {
        if (lastReal && rawSet) rawSet(lastReal, false);
        else wxKey = pickWeather(timeOfDay);                 // ainda sem dado real: tempo sorteado até chegar
        if (window.DFSW) window.DFSW.refresh();              // busca de novo na posição atual
        if (state !== 'play' && state !== 'loading') { Object.assign(wx, WX[wxKey]); updateSky(true); }
      }
    } catch (e) { warn('aplicar clima', e); }
  }

  /* ---------------------------------------------------------------- gráficos / tela */
  try {
    const oq = applyQuality;
    applyQuality = function (k) {   // os ajustes finos valem por cima da predefinição (inclusive no Y, na pausa e no início do jogo)
      if (!QUAL[k]) return oq.apply(this, arguments);
      Object.assign(QUAL[k], BASEQ[k], S.gfx.over);
      const r = oq.apply(this, arguments);
      try { const pr = S.gfx.over.pr; if (pr) { BASE_PR = pixelRatio = pr; renderer.setPixelRatio(pr); } } catch (e) { warn('resolução', e); }
      S.gfx.preset = k; save();
      if (isOpen && tab === 'gfx') renderPane();
      return r;
    };
    if (QUAL[S.gfx.preset]) qual = S.gfx.preset;   // o init() chama applyQuality(qual) já com a predefinição salva
  } catch (e) { warn('qualidade', e); }
  function applyView() {
    const V = S.view;
    try { camera.fov = clampN(V.fov, 40, 90); camera.updateProjectionMatrix(); } catch (e) { warn('fov', e); }
    try { renderer.toneMappingExposure = clampN(V.bright, 0.6, 1.5); } catch (e) { warn('brilho', e); }
    try { dbgOn = !!V.fps; dbg.style.display = V.fps ? 'block' : 'none'; } catch (e) { warn('fps', e); }
  }

  /* ---------------------------------------------------------------- controles */
  const touchOk = () => document.documentElement.classList.contains('is-touch');
  function applyInput() {
    const I = S.inp;
    try {
      autoRudder = !!I.rudder;
      if (I.assist && !pitchAssist) pitchAssistTarget = pitchDeg();   // ligando: captura a atitude atual (igual à tecla T)
      pitchAssist = !!I.assist;
      mouseFly = !!(I.mouse && I.mouseFly);
      $('cross').style.display = $('center').style.display = mouseFly ? 'block' : 'none';
    } catch (e) { warn('controles', e); }
    try { const tu = $('touch'); if (tu) tu.style.display = I.touch ? '' : 'none'; } catch (e) { /* sem controles de toque */ }
  }
  addEventListener('gamepadconnected', () => { if (isOpen && tab === 'ctl') renderPane(); });
  addEventListener('gamepaddisconnected', () => { if (isOpen && tab === 'ctl') renderPane(); });
  const padName = () => { try { const g = [...(navigator.getGamepads ? navigator.getGamepads() : [])].find((x) => x && x.connected); return g ? String(g.id).replace(/\s*\(.*$/, '').slice(0, 40) : null; } catch (e) { return null; } };

  /* ---------------------------------------------------------------- início do voo: reaplica o que o jogo zera */
  try {
    const sg = startGame;
    startGame = function () {
      const r = sg.apply(this, arguments);
      try { if (state === 'play') { applyInput(); hudOn = !!S.view.hud; mapOn = !!S.view.map; applyWind(); } } catch (e) { warn('início do voo', e); }
      return r;
    };
  } catch (e) { warn('início', e); }

  /* ---------------------------------------------------------------- definição das linhas */
  const OO = [['1', 'LIGADO'], ['0', 'DESLIGADO']];
  const b01 = (v) => (v ? '1' : '0');
  const qNow = () => BASEQ[qual] || BASEQ.high;
  const effOver = (k) => (S.gfx.over[k] !== undefined ? S.gfx.over[k] : qNow()[k]);
  const resPct = () => Math.round((S.gfx.over.pr !== undefined ? S.gfx.over.pr : Math.min(DPR(), qNow().pr)) / DPR() * 100);
  const km1 = (m) => (m / 1000).toFixed(1).replace('.', ',') + ' km';

  const RG = {   // barras deslizantes: get/set/fmt (+ after: efeito extra enquanto arrasta; done: ao soltar)
    res:    { min: 50, max: 200, step: 5, get: resPct, fmt: (v) => v + '%',
              set(v) { const pr = DPR() * v / 100; S.gfx.over.pr = pr; try { QUAL[qual].pr = pr; BASE_PR = pixelRatio = pr; renderer.setPixelRatio(pr); } catch (e) { warn('res', e); } } },
    tree:   { min: 800, max: 4000, step: 100, get: () => effOver('treeR'), fmt: km1,
              set(v) { S.gfx.over.treeR = v; try { QUAL[qual].treeR = v; TREE_R = v; } catch (e) { warn('árvores', e); } } },
    cloud:  { min: 0, max: 100, step: 5, get: () => Math.round(effOver('clouds') * 100), fmt: (v) => v + '%',
              set(v) { S.gfx.over.clouds = v / 100; try { QUAL[qual].clouds = v / 100; } catch (e) { warn('nuvens', e); } } },
    bright: { min: 60, max: 150, step: 5, get: () => Math.round(S.view.bright * 100), fmt: (v) => v + '%', set(v) { S.view.bright = v / 100; applyView(); } },
    fov:    { min: 40, max: 90, step: 1, get: () => Math.round(S.view.fov), fmt: (v) => v + '°', set(v) { S.view.fov = v; applyView(); } },
    sens:   { min: 30, max: 200, step: 5, get: () => Math.round(S.inp.sens * 100), fmt: (v) => v + '%', set(v) { S.inp.sens = v / 100; } },
    dead:   { min: 0, max: 25, step: 1, get: () => Math.round(S.inp.dead * 100), fmt: (v) => v + '%', set(v) { S.inp.dead = v / 100; } },
    tclock: { min: 0, max: 1435, step: 5, get: () => Math.round(S.time.hour * 60 / 5) * 5, fmt: (v) => hhmm(v / 60),
              set(v) { S.time.hour = v / 60; S.time.cur = S.time.hour; applyTimeSoon(); },
              after(v) { const e = $('cfgBigT'); if (e) e.textContent = hhmm(v / 60); }, done() { applyTime(true); } },
    wkt:    { min: 0, max: 35, step: 1, get: () => Math.round(S.wx.windKt), fmt: (v) => v + ' kt', set(v) { S.wx.windKt = v; applyWind(); } },
    wdir:   { min: 0, max: 355, step: 5, get: () => Math.round(S.wx.windDir / 5) * 5 % 360, fmt: (v) => pad3(v) + '°', set(v) { S.wx.windDir = v; applyWind(); } },
  };
  const SEG = {   // botões de escolha (segmentados): cada um aplica na hora
    preset(v) { S.gfx.over = {}; applyQuality(v, true); },
    shadows(v) { S.gfx.over.shadows = v === '1'; applyQuality(qual, true); },
    smap(v) { S.gfx.over.smap = +v; applyQuality(qual, true); },
    fps(v) { S.view.fps = v === '1'; applyView(); },
    hud(v) { S.view.hud = v === '1'; try { if (inFlight()) hudOn = S.view.hud; } catch (e) { /* menu */ } },
    map(v) { S.view.map = v === '1'; try { if (inFlight()) mapOn = S.view.map; } catch (e) { /* menu */ } },
    mouseFly(v) { S.inp.mouseFly = v === '1'; applyInput(); },
    invert(v) { S.inp.invert = v === '1'; },
    rudder(v) { S.inp.rudder = v === '1'; applyInput(); },
    assist(v) { S.inp.assist = v === '1'; applyInput(); },
    tmode(v) { S.time.mode = v; applyTime(true); },
    tspeed(v) { S.time.speed = +v; },
    wmode(v) { S.wx.mode = v; applyWeather(); },
    wwind(v) { S.wx.windAuto = v === 'auto'; applyWind(); },
  };

  const sec = (t) => '<div class="cfg-sec">' + t + '</div>';
  const seg = (id, opts, cur) => '<div class="fd-units" data-seg="' + id + '">' + opts.map((o) => '<button type="button" data-v="' + o[0] + '"' + (String(cur) === String(o[0]) ? ' class="on"' : '') + '>' + o[1] + '</button>').join('') + '</div>';
  const txt = (title, desc) => '<div class="cfg-t"><b>' + title + '</b>' + (desc ? '<span>' + desc + '</span>' : '') + '</div>';
  const row = (title, desc, ctl, dis) => '<div class="cfg-row' + (dis ? ' dis' : '') + '">' + txt(title, desc) + ctl + '</div>';
  const slider = (id, title, desc, dis) => {
    const r = RG[id], v = r.get();
    return '<div class="cfg-row sl' + (dis ? ' dis' : '') + '"><div class="cfg-top">' + txt(title, desc) + '<div class="cfg-v" id="cfgv_' + id + '">' + r.fmt(v) + '</div></div>' +
      '<input class="cfg-r" type="range" data-rg="' + id + '" min="' + r.min + '" max="' + r.max + '" step="' + r.step + '" value="' + v + '"></div>';
  };
  const note = (h) => '<div class="cfg-note">' + h + '</div>';

  /* ---------------------------------------------------------------- abas */
  function paneGfx() {
    const custom = Object.keys(S.gfx.over).length > 0, shOn = S.gfx.over.shadows !== undefined ? S.gfx.over.shadows : qNow().shadows, smap = effOver('smap');
    return sec('QUALIDADE GRÁFICA') +
      row('Predefinição', custom ? '<span class="y" style="display:inline;color:var(--accent)">Personalizada</span> — escolher outra restaura os ajustes finos' : 'Atalho em voo: tecla Y', seg('preset', [['low', 'BAIXA'], ['med', 'MÉDIA'], ['high', 'ALTA']], qual)) +
      sec('AJUSTES FINOS') +
      row('Sombras', 'Sombra do sol no avião e no terreno', seg('shadows', OO, b01(shOn))) +
      row('Qualidade das sombras', 'Resolução do mapa de sombras', seg('smap', [['1024', 'NORMAL'], ['2048', 'ALTA']], smap), !shOn) +
      slider('res', 'Resolução de renderização', '100% = resolução nativa da tela · menos = mais FPS') +
      slider('tree', 'Distância das árvores', 'Alcance da vegetação ao redor do avião') +
      slider('cloud', 'Densidade de nuvens', 'Quantidade de cúmulos em 3D') +
      slider('bright', 'Brilho', 'Exposição da imagem') +
      sec('TELA') +
      slider('fov', 'Campo de visão (FOV)', 'Abertura da câmera · a roda do mouse também ajusta no cockpit') +
      row('Painéis de dados', 'Dados de voo, bússola e instrumentos (tecla U) · valem também ao iniciar o voo', seg('hud', OO, b01(S.view.hud))) +
      row('Mapa', 'Minimapa (tecla V) · vale também ao iniciar o voo', seg('map', OO, b01(S.view.map))) +
      row('Contador de FPS', 'Diagnóstico de desempenho (tecla J)', seg('fps', OO, b01(S.view.fps)));
  }
  function paneCtl() {
    const I = S.inp, pn = padName(), tOk = touchOk();
    const devs = [['kb', 'TECLADO', 'Pilotagem e atalhos', true], ['mouse', 'MOUSE', 'Manche (tecla M)', true], ['pad', 'CONTROLE', pn || 'Nenhum detectado', true], ['touch', 'TOQUE', tOk ? 'Controles na tela' : 'Indisponível', tOk]];
    return sec('DISPOSITIVOS DE ENTRADA') +
      '<div class="cfg-grid cfg-g4">' + devs.map((d) => '<button type="button" data-dev="' + d[0] + '"' + (I[d[0]] && d[3] ? ' class="on"' : '') + (d[3] ? '' : ' disabled') + '>' + d[1] + '<small>' + d[2] + '</small></button>').join('') + '</div>' +
      note('Desligar um dispositivo ignora só os comandos de <b>voo</b> dele. <b>Esc</b>, <b>P</b> e os menus continuam funcionando.' + (pn ? '' : ' Para usar um controle, conecte-o e mova um analógico.')) +
      sec('MOUSE') +
      row('Manche no mouse', 'Mouse abaixo do centro puxa o nariz (tecla M)', seg('mouseFly', OO, b01(I.mouseFly)), !I.mouse) +
      slider('sens', 'Sensibilidade do mouse', 'Quanto o manche responde ao movimento', !I.mouse) +
      sec('CONTROLE E ANALÓGICOS') +
      slider('dead', 'Zona morta do controle', 'Ignora pequenos desvios do analógico parado', !I.pad) +
      row('Eixo vertical', 'Vale para mouse, controle e toque (teclado não muda)', seg('invert', [['0', 'NORMAL'], ['1', 'INVERTIDO']], b01(I.invert))) +
      sec('ASSISTÊNCIAS') +
      row('Leme automático', 'Coordena as curvas em voo (tecla K)', seg('rudder', OO, b01(I.rudder))) +
      row('Assistente de nariz', 'Mantém a atitude longitudinal (tecla T)', seg('assist', OO, b01(I.assist))) +
      sec('ATALHOS DO TECLADO') +
      '<button type="button" class="cfg-link" id="cfgKeysBtn">' + (keysOpen ? 'OCULTAR ATALHOS' : 'VER ATALHOS') + '</button>' +
      (keysOpen ? '<div class="cfg-keys"><div class="keys">' + KEYS.map((k) => '<div>' + k[0] + '</div><div>' + k[1] + '</div>').join('') + '</div></div>' : '');
  }
  const PRESETS = [['MADRUGADA', 3], ['AMANHECER', 5.5], ['MANHÃ', 9], ['MEIO-DIA', 12], ['TARDE', 15.5], ['PÔR DO SOL', 17.5], ['ANOITECER', 19], ['NOITE', 22]];
  const WXD = { clear: ['LIMPO', 'Céu aberto'], cloudy: ['NUBLADO', 'Nuvens'], fog: ['NEBLINA', 'Visib. 1 km'], rain: ['CHUVA', 'Vento forte'], storm: ['TEMPESTADE', 'Raios'] };
  function paneEnv() {
    const T = S.time, W = S.wx, real = T.mode === 'real'; shownReal = lastReal;
    let h = sec('HORA DO VOO') + row('Hora', 'Real segue o relógio do aparelho', seg('tmode', [['real', 'TEMPO REAL'], ['fixed', 'ESCOLHER HORA']], T.mode));
    if (real) h += note('Agora: <b>' + hhmm(new Date().getHours() + new Date().getMinutes() / 60) + '</b> · o sol, a lua e as estrelas seguem a data e o horário reais do local.');
    else {
      const v = RG.tclock.get();
      h += '<div class="cfg-big"><b id="cfgBigT">' + hhmm(v / 60) + '</b><span>horário local</span></div>' +
        '<input class="cfg-r" type="range" data-rg="tclock" min="0" max="1435" step="5" value="' + v + '">' +
        '<div class="fd-sc"><span>00h</span><span>06h</span><span>12h</span><span>18h</span><span>24h</span></div>' +
        '<div class="cfg-grid cfg-g4">' + PRESETS.map((p) => '<button type="button" data-h="' + p[1] + '"' + (Math.abs(T.hour - p[1]) < 0.05 ? ' class="on"' : '') + '>' + p[0] + '<small>' + hhmm(p[1]) + '</small></button>').join('') + '</div>' +
        row('Passagem do tempo', 'O relógio corre a partir da hora escolhida', seg('tspeed', [['0', 'PARADO'], ['1', '×1'], ['10', '×10'], ['60', '×60']], T.speed));
    }
    h += sec('CLIMA') + row('Clima', 'Real vem da sua posição (Open-Meteo)', seg('wmode', [['real', 'CLIMA REAL'], ['manual', 'ESCOLHER CLIMA']], W.mode));
    if (W.mode === 'real') {
      const off = typeof window.DFSW === 'undefined';
      h += note(off ? 'O clima real está desativado (<b>?weather=off</b>): o tempo é sorteado durante o voo.' : lastReal ? 'Agora: <b>' + lastReal.name + '</b> · ' + Math.round(lastReal.temp) + ' °C · nuvens ' + Math.round(lastReal.cover * 100) + '% · vento ' + pad3(toMag(lastReal.windDir)) + '°/' + Math.round(lastReal.windKt) + ' kt. Atualiza sozinho a cada 10 min ou ao se afastar 25 km.' : '<span class="y">Obtendo o clima real…</span> Sem conexão, o simulador usa um tempo sorteado.');
    } else {
      h += '<div class="cfg-grid cfg-g5">' + WX_ORDER.map((k) => '<button type="button" data-wx="' + k + '"' + (W.key === k ? ' class="on"' : '') + '>' + WXD[k][0] + '<small>' + WXD[k][1] + '</small></button>').join('') + '</div>' +
        row('Vento', 'Automático: de proa na pista e proporcional ao clima', seg('wwind', [['auto', 'AUTOMÁTICO'], ['manual', 'MANUAL']], W.windAuto ? 'auto' : 'manual')) +
        (W.windAuto ? '' : slider('wkt', 'Velocidade do vento', 'Em nós') + slider('wdir', 'Direção do vento', 'De onde sopra · rumo magnético, como no HUD'));
    }
    return h;
  }
  const TABS = [['gfx', 'GRÁFICOS', paneGfx], ['ctl', 'CONTROLES', paneCtl], ['env', 'HORA E CLIMA', paneEnv]];
  const STRIPS = { gfx: [['FPS', 'cfgS1', 1], ['RESOLUÇÃO', 'cfgS2'], ['QUALIDADE', 'cfgS3'], ['SOMBRAS', 'cfgS4'], ['ÁRVORES', 'cfgS5']], env: [['HORA', 'cfgS1', 1], ['TEMPO', 'cfgS2'], ['VISIBILIDADE', 'cfgS3'], ['VENTO', 'cfgS4'], ['NUVENS', 'cfgS5']], ctl: [] };
  function stats() {
    const set = (id, t) => { const e = $(id); if (e && e.textContent !== t) e.textContent = t; };
    try {
      if (tab === 'gfx') {
        set('cfgS1', String(typeof fps === 'number' ? fps : '-')); set('cfgS2', Math.round(innerWidth * pixelRatio) + '×' + Math.round(innerHeight * pixelRatio));
        set('cfgS3', QUAL[qual].name + (Object.keys(S.gfx.over).length ? '*' : '')); set('cfgS4', QUAL[qual].shadows ? 'LIGADAS' : 'DESLIG.'); set('cfgS5', km1(QUAL[qual].treeR));
      } else if (tab === 'env') {
        set('cfgS1', hhmm(timeOfDay)); set('cfgS2', (WX[wxKey] || WX.clear).name); set('cfgS3', kmTxt((WX[wxKey] || WX.clear).vis));
        set('cfgS4', pad3(toMag(windDir)) + '° / ' + Math.round(windKt) + ' kt'); set('cfgS5', Math.round(wx.cover * 100) + '%');
      }
    } catch (e) { /* mundo ainda carregando */ }
  }

  /* ---------------------------------------------------------------- janela */
  let root = null, isOpen = false, tab = 'gfx', resume = false, keysOpen = false, resetAsk = 0, timer = 0, openedAt = 0, shownReal = null;
  function build() {
    root = $('settings'); if (!root) return false;
    const el = document.createElement('div'); el.className = 'fd cfg'; el.setAttribute('role', 'dialog'); el.setAttribute('aria-modal', 'true'); el.setAttribute('aria-label', 'Configurações');
    el.innerHTML =
      '<div class="fd-h"><div><div class="fd-t">CONFIGURAÇÕES</div><div class="fd-s">Gráficos · controles · hora e clima</div></div><span class="fd-tag" id="cfgTag"></span><button id="cfgX" class="gs-x" type="button" aria-label="Fechar">×</button></div>' +
      '<div class="cfg-tabs" id="cfgTabs">' + TABS.map((t) => '<button type="button" data-tab="' + t[0] + '">' + t[1] + '</button>').join('') + '</div>' +
      '<div class="cfg-body" id="cfgBody"></div><div class="cfg-st" id="cfgSt"></div>' +
      '<div class="fd-act"><button type="button" id="cfgReset">RESTAURAR PADRÕES</button><button type="button" class="cfg-go" id="cfgOk"></button></div>';
    root.appendChild(el);
    root.addEventListener('click', (e) => { if (e.target === root && performance.now() - openedAt > 350) close(); });
    el.addEventListener('click', onClick);
    el.addEventListener('input', (e) => { const t = e.target; if (t.dataset && t.dataset.rg) onRange(t, false); });
    el.addEventListener('change', (e) => { const t = e.target; if (t.dataset && t.dataset.rg) onRange(t, true); });
    return true;
  }
  function renderPane() {
    const body = $('cfgBody'); if (!body) return;
    const keep = body.scrollTop, t = TABS.find((x) => x[0] === tab) || TABS[0];
    body.innerHTML = t[2](); body.scrollTop = keep;
    document.querySelectorAll('#cfgTabs button').forEach((b) => b.classList.toggle('on', b.dataset.tab === tab));
    $('cfgSt').innerHTML = STRIPS[tab].map((c) => '<div>' + c[0] + '<b' + (c[2] ? ' class="y"' : '') + ' id="' + c[1] + '">-</b></div>').join('');
    $('cfgOk').textContent = resume ? 'RETOMAR VOO →' : 'CONCLUÍDO →';
    $('cfgTag').textContent = inFlight() ? 'EM VOO · PAUSADO' : 'MENU INICIAL';
    stats();
  }
  function onRange(el, done) {
    const id = el.dataset.rg, r = RG[id]; if (!r) return;
    const v = +el.value; if (!done) { r.set(v); save(); const t = $('cfgv_' + id); if (t) t.textContent = r.fmt(v); if (r.after) r.after(v); }
    else if (r.done) { r.done(v); }
  }
  function onClick(e) {
    const t = e.target.closest('button'); if (!t) return;
    if (t.id === 'cfgX' || t.id === 'cfgOk') return close();
    if (t.id === 'cfgReset') return reset();
    if (t.id === 'cfgKeysBtn') { keysOpen = !keysOpen; return renderPane(); }
    if (t.dataset.tab) { tab = t.dataset.tab; const b = $('cfgBody'); if (b) b.scrollTop = 0; return renderPane(); }
    const sg = t.closest('[data-seg]');
    if (sg && SEG[sg.dataset.seg]) { SEG[sg.dataset.seg](t.dataset.v); save(); return renderPane(); }
    if (t.dataset.dev) { const k = t.dataset.dev; S.inp[k] = !S.inp[k]; applyInput(); save(); return renderPane(); }
    if (t.dataset.wx) { S.wx.key = t.dataset.wx; S.wx.mode = 'manual'; applyWeather(); save(); return renderPane(); }
    if (t.dataset.h) { S.time.hour = +t.dataset.h; S.time.cur = S.time.hour; applyTime(true); save(); return renderPane(); }
  }
  function reset() {   // 1º toque pede confirmação (some em 3 s), 2º restaura tudo
    const b = $('cfgReset'); if (!b) return;
    if (!resetAsk) { resetAsk = setTimeout(() => { resetAsk = 0; b.classList.remove('ask'); b.textContent = 'RESTAURAR PADRÕES'; }, 3000); b.classList.add('ask'); b.textContent = 'TOQUE DE NOVO PARA CONFIRMAR'; return; }
    clearTimeout(resetAsk); resetAsk = 0; b.classList.remove('ask'); b.textContent = 'RESTAURAR PADRÕES';
    const D = DEFAULTS();
    S.gfx = D.gfx; S.view = D.view; Object.assign(S.inp, D.inp); S.time = D.time; S.wx = D.wx;
    applyQuality('high', true); applyView(); applyInput(); applyTime(true); applyWeather(); save(); renderPane();
    try { toast('Configurações restauradas'); } catch (e) { /* sem HUD */ }
  }
  function syncLive() {   // atalhos (K, T, M, J, U, V, roda do mouse) mudam o jogo por fora: a janela mostra o estado de verdade
    try { S.view.fov = Math.round(camera.fov); } catch (e) { /* sem câmera */ }
    if (!inFlight()) return;
    try { S.inp.mouseFly = !!mouseFly; S.inp.rudder = !!autoRudder; S.inp.assist = !!pitchAssist; S.view.fps = !!dbgOn; S.view.hud = !!hudOn; S.view.map = !!mapOn; } catch (e) { /* sem estado */ }
  }
  function openWin() {
    if (isOpen) return;
    if (!root && !build()) return;
    syncLive();
    resume = false;
    try { if (state === 'play') { togglePause(); resume = state === 'paused'; } } catch (e) { warn('pausa', e); }   // em voo a janela pausa o jogo
    try { keys.clear(); } catch (e) { /* sem teclas */ }
    isOpen = true; openedAt = performance.now(); keysOpen = false;
    root.classList.remove('hidden'); renderPane();
    timer = setInterval(() => { stats(); if (tab === 'env' && S.wx.mode === 'real' && shownReal !== lastReal) renderPane(); }, 500);
  }
  function close() {
    if (!isOpen) return;
    isOpen = false; clearInterval(timer); clearTimeout(resetAsk); resetAsk = 0; root.classList.add('hidden'); save();
    if (resume) { resume = false; try { if (state === 'paused') togglePause(); } catch (e) { warn('retomar', e); } }
  }
  /* com a janela aberta, o jogo não recebe as teclas (nada de Espaço/W/P por trás); Esc fecha */
  addEventListener('keydown', (e) => {
    if (!isOpen) return;
    e.stopImmediatePropagation();
    if (e.code === 'Escape') { e.preventDefault(); close(); }
  }, true);
  const pb = $('pauseCfg'); if (pb) pb.addEventListener('click', () => openWin());

  window.DFS_SET = {
    open: openWin, close, get isOpen() { return isOpen; },
    atcWx() {   // o rádio ATC lê o vento/QNH que o jogador escolheu (no clima real ele continua lendo o dado real)
      if (S.wx.mode !== 'manual') return null;
      try { return { windDir: windDir, windKt: windKt, gustKt: Math.round(windKt * (WX[S.wx.key] || WX.clear).gust), press: 1013 }; } catch (e) { return null; }
    },
  };
  applyView(); applyInput();
})();
