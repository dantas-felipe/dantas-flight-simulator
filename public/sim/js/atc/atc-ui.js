/* DFS ATC — rádio compacto, sem histórico de conversa */
(() => {
  'use strict';
  const core = () => window.DFS_ATC_CORE;
  const voice = () => window.DFS_ATC_VOICE;
  let rec = null;
  const $ = id => document.getElementById(id);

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
        <div class="dfs-atc-status"><span id="dfsAtcSector">SOLO</span><b id="dfsAtcFreq">121.900 MHz</b><i id="dfsAtcState">EM ESCUTA</i></div>
        <div class="dfs-atc-channels" aria-label="Selecionar órgão ATC">
          <button type="button" data-sector="ground" class="selected">SOLO</button>
          <button type="button" data-sector="tower">TORRE</button>
          <button type="button" data-sector="approach">APROXIMAÇÃO</button>
        </div>
        <div class="dfs-atc-controls">
          <button type="button" id="dfsAtcMic" class="dfs-atc-mic"><span>🎙</span> SEGURE PARA FALAR</button>
          <button type="button" id="dfsAtcStop" class="dfs-atc-stop" aria-label="Parar transmissão">■</button>
        </div>
        <p class="dfs-atc-hint">Sintonize o órgão, segure o botão e fale. Ao receber instrução de frequência, troque de canal.</p>
        <small class="dfs-atc-disclaimer">ATC DE SIMULAÇÃO · NÃO UTILIZAR EM OPERAÇÕES REAIS</small>
      </div>`;
    document.body.appendChild(panel);

    // O HUD do simulador pode ter listeners globais de toque/clique.
    // Mantém todos os eventos originados no rádio dentro do painel.
    ['pointerdown', 'pointerup', 'touchstart', 'touchend', 'mousedown', 'mouseup', 'click'].forEach(type => {
      panel.addEventListener(type, event => {
        // Em bubble: deixa o botão receber o evento primeiro e só depois impede
        // que o evento alcance os controles globais do simulador.
        event.stopPropagation();
      }, { passive: type.startsWith('touch') });
    });

    $('dfsAtcClose').addEventListener('click', event => {
      event.preventDefault();
      event.stopPropagation();
      close();
    });
    const mic = $('dfsAtcMic');
    mic.addEventListener('pointerdown', event => {
      event.preventDefault();
      event.stopPropagation();
      try { mic.setPointerCapture(event.pointerId); } catch (_) {}
      startListening();
    });
    ['pointerup', 'pointercancel'].forEach(type => mic.addEventListener(type, event => {
      event.preventDefault();
      event.stopPropagation();
      stopListening();
    }));
    mic.addEventListener('contextmenu', event => event.preventDefault());
    window.addEventListener('dfs-atc-tx', event => {
      if (event.detail?.active) { try { rec?.abort(); } catch (_) {} setListening(false, 'ATC TRANSMITINDO'); }
      else updateStatus();
    });
    $('dfsAtcStop').addEventListener('click', event => {
      event.preventDefault();
      event.stopPropagation();
      try { rec?.stop(); } catch (_) {}
      core()?.interrupt?.();
      setListening(false);
    });
    panel.querySelectorAll('[data-sector]').forEach(btn => {
      btn.addEventListener('click', event => {
        event.preventDefault();
        event.stopPropagation();
        const c = core();
        if (!c) return;
        c.setSector(btn.dataset.sector);
        updateStatus();
      });
    });
    window.addEventListener('dfs-atc-sector', updateStatus);
    window.addEventListener('dfs-atc-phase', updateStatus);
    updateStatus();
  }

  function updateStatus() {
    const c = core();
    if (!c || !$('dfsAtcSector')) return;
    const sec = c.state.sector, s = c.sectors[sec] || {};
    $('dfsAtcSector').textContent = s.name || sec.toUpperCase();
    $('dfsAtcFreq').textContent = `${s.frequency || c.state.frequency || '---'} MHz`;
    $('dfsAtcState').textContent = String(c.state.phase || 'EM ESCUTA').replace(/_/g, ' ').toUpperCase();
    document.querySelectorAll('#dfsAtcPanel [data-sector]').forEach(b =>
      b.classList.toggle('selected', b.dataset.sector === sec));
  }

  function setListening(active, status) {
    const b = $('dfsAtcMic');
    if (!b) return;
    b.classList.toggle('listening', !!active);
    b.innerHTML = active ? '<span>●</span> OUVINDO…' : '<span>🎙</span> SEGURE PARA FALAR';
    $('dfsAtcState').textContent = status || (active ? 'MICROFONE ATIVO' : 'EM ESCUTA');
  }

  function startListening() {
    if (!voice()?.supported) {
      setListening(false, 'VOZ INDISPONÍVEL');
      return;
    }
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
      if (!rec) { setListening(false, 'VOZ INDISPONÍVEL'); return; }
      rec.start();
    } catch (e) {
      setListening(false, 'MICROFONE INDISPONÍVEL');
      console.warn('[DFS ATC]', e);
    }
  }

  function stopListening() {
    try { rec?.stop(); } catch (_) {}
  }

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
      updateStatus();
    },
    close
  };
})();
