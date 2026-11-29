'use strict';
/* =========================================================================
   PARTIDA MANUAL (aviões a pistão)
   No Cessna 172 é preciso SEGURAR a tecla I (ou o botão MOTOR do menu lateral)
   para o motor de partida girar. Soltou antes do motor pegar = partida
   abortada. Com o motor ligado, um toque em I desliga como sempre.
   O Meridian (turboprop) continua com toque único.
   Não altera o toggleEngine original: só o envolve (wrapper).
   ========================================================================= */
(function () {
  const isPiston = () => (window.DFS_CURRENT_AIRCRAFT || 'c172') !== 'pa46';
  let heldStart = false;   // true = a partida em andamento foi iniciada segurando a tecla

  function release() {
    if (!heldStart) return;
    heldStart = false;
    if (typeof P !== 'undefined' && P.engine === 'starting') {
      P.engine = 'off'; P.starter = 0;                       // aborta a partida
      if (typeof Sound !== 'undefined' && Sound.stopStarter) Sound.stopStarter(0.1);
      if (typeof toast === 'function') toast('Partida interrompida — mantenha pressionado até o motor pegar', 3);
    }
  }

  function install() {
    if (typeof window.toggleEngine !== 'function') return false;
    if (window.toggleEngine.__manual) return true;
    const orig = window.toggleEngine;
    const wrapped = function () {
      const before = P.engine;
      const r = orig.apply(this, arguments);
      if (isPiston() && before !== 'starting' && P.engine === 'starting') {
        const ev = window.event;   // só vale como "segurar" se veio da tecla I (o botão do menu também dispara a tecla)
        heldStart = !!(ev && ev.type === 'keydown' && ev.code === 'KeyI');
        if (heldStart && typeof toast === 'function') toast('Segure I (ou o botão MOTOR) até o motor pegar', 3);
      }
      return r;
    };
    wrapped.__manual = true;
    window.toggleEngine = wrapped;
    return true;
  }

  /* Interlock da bateria: sem BATERIA ligada (menu SYSTEMS) não há partida.
     Roda na fase de captura, antes do handler da tecla I; desligar o motor continua livre. */
  window.addEventListener('keydown', (e) => {
    if (e.code !== 'KeyI' || e.repeat) return;
    if (typeof state !== 'undefined' && state !== 'play') return;
    if (typeof P === 'undefined' || P.engine === 'on' || P.engine === 'starting') return;
    const sys = window.DFS_SYS;
    if (sys && sys.state && !sys.state.bat) {
      e.stopImmediatePropagation();
      if (typeof toast === 'function') toast('Bateria desligada — ligue a BATERIA (menu SYSTEMS) antes de dar partida', 3);
    }
  }, true);

  /* Rede de segurança: qualquer caminho que tente iniciar a partida (tecla, botão, outro script)
     com a bateria desligada é desfeito no quadro seguinte. Motor que já nasce ligado no pátio não é afetado. */
  let lastEng = typeof P !== 'undefined' ? P.engine : 'off';
  (function guard() {
    try {
      if (typeof P !== 'undefined' && P.engine !== lastEng) {
        const sys = window.DFS_SYS;
        if (lastEng === 'off' && P.engine === 'starting' && sys && sys.state && !sys.state.bat) {
          P.engine = 'off'; P.starter = 0; heldStart = false;
          if (typeof Sound !== 'undefined' && Sound.stopStarter) Sound.stopStarter(0.05);
          if (typeof toast === 'function') toast('Bateria desligada — ligue a BATERIA (menu SYSTEMS) antes de dar partida', 3);
        }
        lastEng = P.engine;
      }
    } catch (e) {}
    requestAnimationFrame(guard);
  })();

  window.addEventListener('keyup', (e) => { if (e.code === 'KeyI') release(); });
  window.addEventListener('blur', release);
  document.addEventListener('visibilitychange', () => { if (document.hidden) release(); });

  if (!install()) window.addEventListener('load', () => {
    if (!install()) console.warn('[partida-manual] toggleEngine não encontrado como função global (talvez declarado com const). Envie o arquivo que o define para ajustar.');
  });
})();
