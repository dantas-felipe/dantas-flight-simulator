'use strict';
/* =========================================================================
   CONTROLES DO MOTOR A PISTÃO (Cessna 172): MISTURA e MAGNETOS
   -------------------------------------------------------------------------
   • Mistura: P.mix (0 = corte, 1 = cheia-rica). Menu SYSTEMS › ENGINE › MISTURA (clique e arraste para cima/baixo,
     ou roda do mouse) ou teclas  .  (enriquecer)  e  ,  (empobrecer) — segure para mover (≈3 s de curso total).
   • Magnetos: P.mag = off | r | l | both. Menu SYSTEMS › ENGINE › MAGNETOS: cada toque avança OFF → R → L → BOTH.
     Teste de magnetos: a ~1800 rpm vá para R e depois L (queda máx. 150 rpm, diferença máx. 50 rpm) e volte para BOTH.
   • Magnetos em OFF ou mistura em corte param o motor e impedem a partida (ver motor.js).
   • Só valem no C172 e fora do modo clássico (?motor=classico); no Meridian (turboprop) o botão mostra N/D.
   Depende de: motor.js (DFS_ENGINE), abastecimento.js (DFS_ACT), instrumentos.js (DFS_UI).
   ========================================================================= */
(function () {
  const MAGS = ['off', 'r', 'l', 'both'], MAGL = { off: 'OFF', r: 'R', l: 'L', both: 'BOTH' };
  const isPiston = () => (window.DFS_CURRENT_AIRCRAFT || 'c172') !== 'pa46';
  const legacy = () => !!(window.DFS_ENGINE && DFS_ENGINE.isLegacy && DFS_ENGINE.isLegacy());
  const avail = () => isPiston() && !legacy();
  const say = (m) => { try { if (typeof toast === 'function') toast(m, 2.2); } catch (e) { /* sem HUD */ } };
  const mixTxt = (m) => (m >= 0.995 ? 'RICH' : m <= 0.02 ? 'CUT' : Math.round(m * 100) + '%');

  function setMix(v, quiet) {
    if (!avail()) { if (!quiet) say(legacy() ? 'Mistura: desligada no modo clássico' : 'Mistura: indisponível neste avião'); return false; }
    P.mix = Math.max(0, Math.min(1, Number.isFinite(+v) ? +v : 1));
    return true;
  }
  function setMag(m) {
    if (!avail()) { say(legacy() ? 'Magnetos: desligados no modo clássico' : 'Magnetos: indisponível neste avião'); return false; }
    if (MAGS.indexOf(m) < 0) return false;
    P.mag = m; say('Magnetos: ' + MAGL[m]);
    return true;
  }
  /** Sem argumento: avança OFF → R → L → BOTH → OFF. Com 'off' | 'r' | 'l' | 'both': vai direto. */
  function cycleMag(cmd) {
    if (cmd && MAGS.indexOf(cmd) >= 0) return setMag(cmd);
    return setMag(MAGS[(MAGS.indexOf(P.mag) + 1) % MAGS.length]);
  }

  /* ----- teclas: . enriquece, , empobrece (segurar) ----- */
  let held = {}, lastKeyAt = 0;
  const typing = (t) => t && /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName);
  window.addEventListener('keydown', (e) => {
    if ((e.code !== 'Comma' && e.code !== 'Period') || e.ctrlKey || e.metaKey || e.altKey) return;
    if ((typeof state !== 'undefined' && state !== 'play') || typing(e.target)) return;
    if (!avail()) { if (!e.repeat) setMix(P.mix); return; }   // avisa uma vez
    held[e.code] = true; lastKeyAt = performance.now(); e.preventDefault();
  });
  window.addEventListener('keyup', (e) => {
    if (!held[e.code]) return;
    delete held[e.code];
    if (!held.Comma && !held.Period) say('Mistura: ' + mixTxt(P.mix));
  });
  window.addEventListener('blur', () => { held = {}; });
  setInterval(() => {
    const dir = (held.Period ? 1 : 0) - (held.Comma ? 1 : 0);
    if (dir && avail()) setMix(P.mix + dir * 0.0175, true);   // 0,35 por segundo
  }, 50);

  /* ----- ligação com o menu lateral (menus-laterais.js lê DFS_UI e chama DFS_ACT) ----- */
  function install() {
    window.DFS_ACT = window.DFS_ACT || {};
    window.DFS_ACT.mix = (v) => setMix(v);
    window.DFS_ACT.mag = (cmd) => cycleMag(cmd);
    if (typeof window.DFS_UI === 'function' && !window.DFS_UI.__motor) {
      const ui0 = window.DFS_UI;
      window.DFS_UI = () => Object.assign(ui0(), {
        mixV: Math.round((Number.isFinite(P.mix) ? P.mix : 1) * 100),
        mixTxt: avail() ? mixTxt(Number.isFinite(P.mix) ? P.mix : 1) : 'N/D',
        magTxt: avail() ? (MAGL[P.mag] || 'BOTH') : 'N/D',
      });
      window.DFS_UI.__motor = true;
    }
  }
  install();
  window.addEventListener('load', install);   // se algum outro script recriar DFS_ACT/DFS_UI depois, refaz a ligação
  window.DFS_ENGINE_CTL = { setMix, setMag, cycleMag, mixTxt, available: avail };
})();
