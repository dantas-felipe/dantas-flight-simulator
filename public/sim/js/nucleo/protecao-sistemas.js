'use strict';
/* =========================================================================
   V12.0 — Proteção dos sistemas secundários e verificação da inicialização
   Carrega depois de audio.js, instrumentos.js e cameras.js. Não muda o comportamento
   de nenhum sistema: só impede que a falha de um deles pare os outros.
   ========================================================================= */

/* ---- ÁUDIO: nenhum erro de som pode interromper o simulador ---- */
(() => {
  let fails = 0;
  const disable = () => {
    Sound.disabled = true;
    try { if (Sound.ctx && Sound.ctx.state !== 'closed') Sound.ctx.suspend(); } catch (e) { /* já parado */ }
    console.error('[DFS][Audio] áudio desativado após falhas repetidas — o simulador continua sem som.');
  };
  for (const m of ['init', 'update', 'burst', 'tone', 'crash', 'thump', 'chime', 'starter', 'starterSynth', 'stopStarter', 'loadStarterSample']) {
    const orig = Sound[m]; if (typeof orig !== 'function') continue;
    Sound[m] = function (...args) {
      if (Sound.disabled) return undefined;
      try { const r = orig.apply(Sound, args); if (m === 'update') fails = 0; return r; }
      catch (e) { DFS_SAFE.fail('Audio', e, m); if (++fails >= 5) disable(); return undefined; }
    };
  }
})();

/* ---- Dados do painel lateral: sempre números válidos ---- */
(() => {
  const orig = window.DFS_STAT; if (typeof orig !== 'function') return;
  const SAFE = { fps: 60, ete: -1 };
  let lastGood = { ias: 0, agl: 0, msl: 0, hdg: 0, fps: 60, pwr: 0, comb: '—', aut: 0, ete: -1 };
  window.DFS_STAT = () => {
    let s;
    try { s = orig(); } catch (e) { DFS_SAFE.fail('HUD', e, 'DFS_STAT'); return lastGood; }
    for (const k in s) {
      if (typeof s[k] === 'number' && !Number.isFinite(s[k]) && k !== 'aut') { DFS_SAFE.invalid('HUD', 'stat.' + k, s[k]); s[k] = k in SAFE ? SAFE[k] : 0; }
      else if (typeof s[k] === 'string') s[k] = DFS_SAFE.text(s[k]);
    }
    if (Number.isNaN(s.aut)) { DFS_SAFE.invalid('HUD', 'stat.aut', s.aut); s.aut = 0; }   // autonomia pode ser legitimamente infinita com consumo zero
    return (lastGood = s);
  };
})();

/* ---- CÂMERA: se a vista atual falhar, usa uma câmera externa simples (nunca tela vazia) ---- */
const _camGood = { has: false, p: new THREE.Vector3(), q: new THREE.Quaternion() };
function safeUpdateCamera(dt, t) {
  let err = null;
  if (!CAMS.includes(camMode)) { DFS_SAFE.invalid('Camera', 'camMode', camMode); camMode = 'chase'; }
  if (!Number.isFinite(camera.fov) || camera.fov <= 0 || camera.fov >= 180) { DFS_SAFE.invalid('Camera', 'fov', camera.fov); camera.fov = 72; camera.updateProjectionMatrix(); }
  try { updateCamera(dt, t); } catch (e) { err = e; }
  if (!err && DFS_SAFE.vecOk(camera.position) && DFS_SAFE.quatOk(camera.quaternion)) { _camGood.p.copy(camera.position); _camGood.q.copy(camera.quaternion); _camGood.has = true; return true; }
  DFS_SAFE.fail('Camera', err || new Error('posição/orientação inválida'), `vista "${camMode}" — usando câmera de reserva`);
  camBlend.t = 1;
  const focus = P.crashed ? crashPos : P.pos;
  if (DFS_SAFE.vecOk(focus)) { camera.position.set(focus.x + 14, focus.y + 6, focus.z + 14); camera.up.set(0, 1, 0); camera.lookAt(focus); }
  else if (_camGood.has) { camera.position.copy(_camGood.p); camera.quaternion.copy(_camGood.q); }
  else { camera.position.set(0, 200, 0); camera.up.set(0, 1, 0); camera.lookAt(0, 0, -100); }
  return false;
}

/* ---- Verificação final da inicialização (antes de ligar o loop principal) ---- */
const DFS_BOOT = {
  verify() {
    const has = (f) => { try { return !!f(); } catch (e) { return false; } };
    const checks = [   // [sistema, crítico?, teste]
      ['Render', true, () => renderer && renderer.getContext()],
      ['Scene', true, () => scene && scene.isScene],
      ['Environment', false, () => airports.length > 0 && typeof updateSky === 'function'],
      ['Aircraft', true, () => AV.root && curAc && DFS_STATE.checkAircraft('boot').filter((p) => p.startsWith('AV.')).length === 0],
      ['Physics', true, () => typeof physicsStep === 'function' && DFS_STATE.checkInitial('boot') | 1],
      ['Engine', true, () => window.DFS_ENGINE && typeof DFS_ENGINE.compute === 'function' && ['off', 'starting', 'on'].includes(P.engine)],
      ['Instruments', false, () => window.DFS_AV && typeof updateCockpitGauges === 'function'],
      ['HUD', false, () => pctx && cctx && mctx && typeof drawHUDPanel === 'function'],
      ['Camera', true, () => camera && camera.isCamera && CAMS.includes(camMode)],
      ['Audio', false, () => typeof Sound.update === 'function'],
      ['Weather', false, () => typeof updateWeather === 'function' && wx],
    ];
    const failed = [], report = checks.map(([name, critical, test]) => { const ok = has(test); if (!ok) failed.push({ name, critical }); return `${name} ${ok ? 'ok' : 'FALHOU'}`; });
    console.info('[DFS][Boot] ' + report.join(' · '));
    for (const f of failed) if (!f.critical) console.error(`[DFS][${f.name}] sistema secundário indisponível — o simulador segue sem ele.`);
    const crit = failed.filter((f) => f.critical).map((f) => f.name);
    if (crit.length) throw new Error('sistema essencial não iniciou: ' + crit.join(', '));
    return failed;
  },
};
window.DFS_BOOT = DFS_BOOT;
