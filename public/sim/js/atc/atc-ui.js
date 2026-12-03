/* DFS ATC — painel de rádio: sintonia, legenda, cotejamento e pedidos por botão (além da voz) */
(() => {
  'use strict';
  const core = () => window.DFS_ATC_CORE;
  const voice = () => window.DFS_ATC_VOICE;
  let rec = null, reqSig = '', logItems = [];
  const $ = id => document.getElementById(id);
  const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

  const PHASES = {
    cold: 'MOTOR APAGADO', startup: 'PARTIDA', taxi: 'TÁXI', hold: 'PONTO DE ESPERA', lineup: 'ALINHADO', takeoff: 'DECOLAGEM',
    airborne: 'EM VOO', pattern: 'CIRCUITO', inbound: 'INGRESSO', final: 'FINAL', landed: 'POUSADO', goaround: 'ARREMETIDA',
    emergency: 'EMERGÊNCIA', enroute: 'NAVEGAÇÃO'
  };
  const GROUPS = { solo: 'SOLO', torre: 'TORRE', circuito: 'CIRCUITO / POUSO', aprox: 'APROXIMAÇÃO' };
  const OPT_KEY = 'dfsAtcOpts';

  function lockLandscape() {
    // Tenta manter o jogo em tela cheia e travar em paisagem. O Android/navegador
    // pode negar o bloqueio fora de tela cheia ou se a API não estiver disponível.
    try {
      const root = document.documentElement;
      const fs = document.fullscreenElement ? Promise.resolve() :
        (root.requestFullscreen ? root.requestFullscreen().catch(() => {}) : Promise.resolve());
      fs.then(() => {
        try {
          const p = screen.orientation?.lock?.('landscape');
          if (p?.catch) p.catch(() => {});
        } catch (_) {}
      });
    } catch (_) {}
  }

  function loadOpts() { try { return JSON.parse(localStorage.getItem(OPT_KEY) || '{}'); } catch (_) { return {}; } }
  function saveOpts(o) { try { localStorage.setItem(OPT_KEY, JSON.stringify(o)); } catch (_) {} }

  function addPanel() {
    if ($('dfsAtcPanel')) return;
    const panel = document.createElement('section');
    panel.id = 'dfsAtcPanel';
    panel.setAttribute('aria-label', 'Rádio ATC');
    panel.innerHTML = `
      <header class="dfs-atc-head">
        <div><small>DFS · COMUNICAÇÕES</small><strong>ATC RADIO</strong></div>
        <button type="button" id="dfsAtcClose" aria-label="Fechar ATC">×</button>
      </header>
      <div class="dfs-atc-content">
        <div class="dfs-atc-status"><span id="dfsAtcSector">SOLO</span><b id="dfsAtcFreq">121.900 MHz</b><em id="dfsAtcAtis" title="Última informação ATIS">ATIS —</em><i id="dfsAtcState">EM ESCUTA</i></div>
        <div class="dfs-atc-channels" aria-label="Selecionar órgão ATC">
          <button type="button" data-sector="ground" class="selected">SOLO<small>121.900</small></button>
          <button type="button" data-sector="tower">TORRE<small>118.000</small></button>
          <button type="button" data-sector="approach">APROXIMAÇÃO<small>119.300</small></button>
        </div>
        <div id="dfsAtcLog" class="dfs-atc-log" aria-live="polite"><p class="sys">Selecione o órgão e faça um pedido pelos botões ou por voz.</p></div>
        <div id="dfsAtcRb" class="dfs-atc-rb" hidden>
          <div><small>COTEJAR (READBACK)</small><span id="dfsAtcRbText"></span></div>
          <button type="button" id="dfsAtcRbBtn">COTEJAR</button>
        </div>
        <div class="dfs-atc-sect"><span id="dfsAtcReqTitle">PEDIDOS</span></div>
        <div id="dfsAtcReqs" class="dfs-atc-reqs"></div>
        <div id="dfsAtcGen" class="dfs-atc-gen"></div>
        <div class="dfs-atc-controls">
          <button type="button" id="dfsAtcMic" class="dfs-atc-mic"><span>🎙</span> SEGURE PARA FALAR</button>
          <button type="button" id="dfsAtcStop" class="dfs-atc-stop" aria-label="Parar transmissão">■</button>
        </div>
        <div class="dfs-atc-opts">
          <label><input type="checkbox" id="dfsOptTune"> Sintonia auto</label>
          <label><input type="checkbox" id="dfsOptRb"> Cotejo auto</label>
          <label><input type="checkbox" id="dfsOptPilot"> Voz do piloto</label>
          <label><input type="checkbox" id="dfsOptLog"> Legenda</label>
        </div>
        <p class="dfs-atc-hint">Use os botões do órgão sintonizado ou segure o microfone e fale (ex.: “Solo, PT-DFS, solicita acionamento”). Cotejar as autorizações é obrigatório.</p>
        <small class="dfs-atc-disclaimer">ATC DE SIMULAÇÃO · NÃO UTILIZAR EM OPERAÇÕES REAIS</small>
      </div>`;
    document.body.appendChild(panel);

    // O HUD do simulador pode ter listeners globais de toque/clique.
    // Mantém todos os eventos originados no rádio dentro do painel.
    ['pointerdown', 'pointerup', 'touchstart', 'touchend', 'mousedown', 'mouseup', 'click'].forEach(type => {
      panel.addEventListener(type, event => { event.stopPropagation(); }, { passive: type.startsWith('touch') });
    });

    $('dfsAtcClose').addEventListener('click', event => { event.preventDefault(); event.stopPropagation(); close(); });
    const mic = $('dfsAtcMic');
    mic.addEventListener('pointerdown', event => {
      event.preventDefault(); event.stopPropagation();
      try { mic.setPointerCapture(event.pointerId); } catch (_) {}
      startListening();
    });
    ['pointerup', 'pointercancel'].forEach(type => mic.addEventListener(type, event => { event.preventDefault(); event.stopPropagation(); stopListening(); }));
    mic.addEventListener('contextmenu', event => event.preventDefault());
    window.addEventListener('dfs-atc-tx', event => {
      if (event.detail?.active) { try { rec?.abort(); } catch (_) {} setListening(false, event.detail.role === 'pilot' ? 'PILOTO TRANSMITINDO' : 'ATC TRANSMITINDO'); }
      else updateStatus();
    });
    $('dfsAtcStop').addEventListener('click', event => {
      event.preventDefault(); event.stopPropagation();
      try { rec?.stop(); } catch (_) {}
      core()?.interrupt?.();
      setListening(false);
    });
    panel.querySelectorAll('[data-sector]').forEach(btn => {
      btn.addEventListener('click', event => {
        event.preventDefault(); event.stopPropagation();
        const c = core(); if (!c) return;
        c.setSector(btn.dataset.sector);
        updateStatus();
      });
    });

    // Pedidos por botão (delegação): cada botão gera a chamada do piloto e passa pelo mesmo motor da voz
    const onReq = event => {
      const b = event.target.closest('button[data-req]');
      if (!b) return;
      event.preventDefault(); event.stopPropagation();
      voice()?.unlock?.();
      core()?.request?.(b.dataset.req);
    };
    $('dfsAtcReqs').addEventListener('click', onReq);
    $('dfsAtcGen').addEventListener('click', onReq);

    $('dfsAtcRbBtn').addEventListener('click', event => {
      event.preventDefault(); event.stopPropagation();
      voice()?.unlock?.();
      core()?.autoReadback?.();
    });

    // opções
    const o = Object.assign({ autoTune: true, autoReadback: false, speakPilot: true, log: true }, loadOpts());
    const bind = (id, key) => {
      const el = $(id); el.checked = !!o[key];
      const apply = () => { o[key] = el.checked; saveOpts(o); if (key === 'log') $('dfsAtcLog').style.display = el.checked ? '' : 'none'; else core()?.setOption?.(key, el.checked); };
      el.addEventListener('change', apply); apply();
    };
    bind('dfsOptTune', 'autoTune'); bind('dfsOptRb', 'autoReadback'); bind('dfsOptPilot', 'speakPilot'); bind('dfsOptLog', 'log');

    window.addEventListener('dfs-atc-sector', () => { updateStatus(); renderRequests(true); });
    window.addEventListener('dfs-atc-phase', () => { updateStatus(); renderRequests(); });
    window.addEventListener('dfs-atc-telemetry', () => { if ($('dfsAtcPanel')?.classList.contains('open')) renderRequests(); });
    window.addEventListener('dfs-atc-log', e => addLog(e.detail));
    window.addEventListener('dfs-atc-pending', e => showReadback(e.detail));
    window.addEventListener('dfs-atc-readback', () => { flash('✓ COTEJADO'); });
    window.addEventListener('dfs-atc-emergency', e => $('dfsAtcPanel').classList.toggle('emergency', !!e.detail));
    updateStatus(); renderRequests(true);
  }

  /* ---------- legenda ---------- */
  function addLog(item) {
    if (!item) return;
    logItems.push(item); if (logItems.length > 40) logItems.shift();
    const box = $('dfsAtcLog'); if (!box) return;
    if (box.firstElementChild?.classList.contains('sys') && logItems.length === 1) box.innerHTML = '';
    const p = document.createElement('p');
    p.className = item.pilot ? 'pilot' : item.atc ? 'atc' : 'sys';
    p.innerHTML = `<time>${esc(item.time || '')}</time><b>${esc(item.pilot ? 'PILOTO' : item.from || '')}</b> ${esc(item.text)}`;
    box.appendChild(p);
    while (box.children.length > 40) box.removeChild(box.firstChild);
    box.scrollTop = box.scrollHeight;
  }

  /* ---------- cotejamento ---------- */
  function showReadback(phrase) {
    const box = $('dfsAtcRb'); if (!box) return;
    if (!phrase) { box.hidden = true; updateStatus(); return; }
    $('dfsAtcRbText').textContent = phrase;
    box.hidden = false;
    updateStatus();
  }
  function flash(text) {
    const el = $('dfsAtcState'); if (!el) return;
    el.textContent = text; setTimeout(updateStatus, 1600);
  }

  /* ---------- pedidos ---------- */
  function renderRequests(force) {
    const c = core(), host = $('dfsAtcReqs'); if (!c || !host) return;
    const list = c.actions(), sec = c.state.sector;
    const mine = list.filter(a => a.sector === sec).sort((a, b) => (b.recommended ? 1 : 0) - (a.recommended ? 1 : 0));
    const gen = list.filter(a => a.sector === '*');
    const sig = sec + '|' + mine.map(a => a.id + (a.recommended ? '*' : '')).join() + '|' + gen.map(a => a.id + (a.recommended ? '*' : '')).join();
    if (!force && sig === reqSig) return;
    reqSig = sig;
    const btn = a => `<button type="button" data-req="${a.id}" class="${a.recommended ? 'rec' : ''}${a.group === 'emerg' ? ' emerg' : ''}">${esc(a.label)}</button>`;
    $('dfsAtcReqTitle').textContent = `PEDIDOS · ${(c.sectors[sec]?.name || sec).toUpperCase()}`;
    // Pedidos do órgão sintonizado, agrupados; recomendados (conforme a fase do voo) em destaque
    let html = '', last = '';
    for (const a of mine) {
      if (a.group !== last && (a.group === 'circuito')) html += `<div class="sub">${GROUPS[a.group]}</div>`;
      last = a.group; html += btn(a);
    }
    host.innerHTML = html || '<p class="sys">Sem pedidos neste órgão.</p>';
    $('dfsAtcGen').innerHTML = gen.map(btn).join('');
    updateChannelHints();
  }
  function updateChannelHints() {
    const c = core(); if (!c) return;
    const want = c.state.pending?.kind === 'handoff' ? c.state.pending.to : null;
    document.querySelectorAll('#dfsAtcPanel [data-sector]').forEach(b => b.classList.toggle('suggest', !!want && b.dataset.sector === want));
  }

  function updateStatus() {
    const c = core();
    if (!c || !$('dfsAtcSector')) return;
    const sec = c.state.sector, s = c.sectors[sec] || {};
    $('dfsAtcSector').textContent = s.name || sec.toUpperCase();
    $('dfsAtcFreq').textContent = `${s.frequency || c.state.frequency || '---'} MHz`;
    $('dfsAtcState').textContent = PHASES[c.state.phase] || String(c.state.phase || 'EM ESCUTA').toUpperCase();
    $('dfsAtcAtis').textContent = `ATIS ${c.state.atis?.heard ? c.state.atis.heard.toUpperCase().slice(0, 3) : '—'}`;
    document.querySelectorAll('#dfsAtcPanel [data-sector]').forEach(b => b.classList.toggle('selected', b.dataset.sector === sec));
    updateChannelHints();
  }

  function setListening(active, status) {
    const b = $('dfsAtcMic');
    if (!b) return;
    b.classList.toggle('listening', !!active);
    b.innerHTML = active ? '<span>●</span> OUVINDO…' : '<span>🎙</span> SEGURE PARA FALAR';
    if (status) $('dfsAtcState').textContent = status; else updateStatus();
  }

  function startListening() {
    if (!voice()?.supported) { setListening(false, 'VOZ INDISPONÍVEL — USE OS BOTÕES'); return; }
    voice().unlock?.();
    core()?.interrupt?.();
    try {
      if (!rec) rec = voice().createRecognition(text => {
        const c = core();
        if (!c) return;
        c.handle(text);
        updateStatus();
      }, (state, err) => {
        if (state === 'idle') setListening(false);
        else if (state === 'listening') setListening(true);
        else setListening(false, state === 'permission' ? 'PERMISSÃO NEGADA' : 'ERRO DE MICROFONE');
        if (err) console.warn('[DFS ATC] microfone:', err);
      });
      if (!rec) { setListening(false, 'VOZ INDISPONÍVEL — USE OS BOTÕES'); return; }
      rec.start();
    } catch (e) {
      setListening(false, 'MICROFONE INDISPONÍVEL');
      console.warn('[DFS ATC]', e);
    }
  }

  function stopListening() { try { rec?.stop(); } catch (_) {} }

  function close() {
    try { rec?.stop(); } catch (_) {}
    core()?.interrupt?.();
    setListening(false);
    $('dfsAtcPanel')?.classList.remove('open');
  }

  function boot() { addPanel(); }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot, { once: true });
  else boot();

  window.DFS_ATC_UI = {
    open() {
      const p = $('dfsAtcPanel');
      if (!p) return;
      p.classList.add('open');
      lockLandscape();
      updateStatus(); renderRequests(true);
    },
    close
  };
})();
