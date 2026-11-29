'use strict';
/* =========================================================================
   FLIGHT TEST BENCH — telemetria e ensaios de desempenho
   Não altera a física: mede o estado do modelo em tempo real e permite
   registrar trechos para calibração posterior.
   ========================================================================= */
const DFS_FTB = (() => {
  const state = { on: false, recording: false, t: 0, sampleT: 0, samples: [], last: null, msg: '' };
  const panel = document.createElement('pre');
  panel.id = 'dfsFlightTestBench';
  panel.style.cssText = 'position:fixed;right:10px;top:10px;z-index:30;max-width:min(560px,calc(100vw - 20px));max-height:calc(100vh - 20px);overflow:auto;padding:10px 12px;margin:0;border-radius:10px;background:rgba(4,8,12,.88);color:#d8f6ff;font:11px/1.45 ui-monospace,SFMono-Regular,Consolas,monospace;white-space:pre;display:none;pointer-events:none';
  document.body.appendChild(panel);

  const fmt = (v, d = 1) => Number.isFinite(v) ? v.toFixed(d) : '—';
  const kt = v => v * KT;
  const fpm = v => v * FPM;
  const deg = v => v / DEG;
  const qnh = () => window.DFS_ATM ? DFS_ATM.qnhPa / 100 : 1013.25;

  function snapshot() {
    const h = P.pos.y;
    const agl = window.DFS_ATM ? DFS_ATM.agl(P.pos) : h - surfaceAt(P.pos.x, P.pos.z);
    const sigma = window.DFS_ATM ? DFS_ATM.densityAt(h) / 1.225 : 1;
    const tas = P.tas || 0;
    const ias = P.ias || 0;
    const qbar = 0.5 * (window.DFS_ATM ? DFS_ATM.densityAt(h) : 1.225) * tas * tas;
    const roc = P.vel.y;
    return {
      t: state.t,
      x: P.pos.x, y: h, z: P.pos.z,
      agl, tasKt: kt(tas), iasKt: kt(ias),
      rocFpm: fpm(roc), alphaDeg: deg(P.alpha), betaDeg: deg(P.beta),
      pitchDeg: typeof pitchDeg === 'function' ? pitchDeg() : NaN,
      bankDeg: typeof bankAngle === 'function' ? deg(bankAngle()) : NaN,
      headingDeg: typeof headingDeg === 'function' ? headingDeg() : NaN,
      rpm: P.rpm, throttle: P.thr, fuelPct: P.fuel * 100,
      nz: P.nz, nzAero: P.nzAero, qbar, sigma,
      windKt: window.DFS_ATM ? Math.hypot(DFS_ATM.wind.x || 0, DFS_ATM.wind.z || 0) * KT : NaN,
      qnh,
      massKg: P.mass, cgNorm: P.cgNorm, wbOK: P.wb ? (P.wb.within ? 1 : 0) : 1, maxMassKg: P.wb ? P.wb.maxMass : NaN,
      flapDeg: P.flapDeg, engine: P.engine,
      stallSig: P.stallSig, stallDepth: P.stallDepth, buffet: P.buffet, wingDrop: P.wingDrop, spinState: P.spinState || 0, alphaLDeg: P.aero ? deg(P.aero.alphaL || 0) : NaN, alphaRDeg: P.aero ? deg(P.aero.alphaR || 0) : NaN, CLL: P.aero ? P.aero.CLL : 0, CLR: P.aero ? P.aero.CLR : 0, stallL: P.aero ? P.aero.stallL : 0, stallR: P.aero ? P.aero.stallR : 0,
      controlEffectiveness: P.aero ? P.aero.controlEffectiveness : 1,
      liftN: P.aero ? P.aero.lift : 0, dragN: P.aero ? P.aero.drag : 0,
      onGround: P.onGround ? 1 : 0,
    };
  }

  function reset() { state.t = 0; state.sampleT = 0; state.samples.length = 0; state.last = null; state.msg = 'registro zerado'; }
  function toggle() { state.on = !state.on; panel.style.display = state.on ? 'block' : 'none'; if (state.on) reset(); }
  function recordToggle() { if (!state.recording) { state.recording = true; state.samples.length = 0; state.sampleT = 0; state.msg = 'GRAVANDO'; } else { state.recording = false; state.msg = `amostras: ${state.samples.length}`; } }

  function csv() {
    if (!state.samples.length) return '';
    const keys = Object.keys(state.samples[0]);
    return [keys.join(','), ...state.samples.map(s => keys.map(k => Number.isFinite(s[k]) ? s[k] : s[k]).join(','))].join('\n');
  }

  function downloadCSV() {
    const data = csv(); if (!data) return;
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([data], { type: 'text/csv;charset=utf-8' }));
    a.download = `dfs-flight-test-${new Date().toISOString().replace(/[:.]/g, '-')}.csv`;
    a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    state.msg = `CSV salvo: ${state.samples.length} amostras`;
  }

  function update(dt) {
    if (!state.on) return;
    state.t += dt;
    const s = snapshot(); state.last = s;
    if (state.recording && (state.sampleT += dt) >= 0.1) { state.sampleT = 0; state.samples.push(s); }
    const stall = P.stalled ? 'STALL' : 'normal';
    panel.textContent = [
      'DFS FLIGHT TEST BENCH  [F8]',
      `status: ${state.recording ? '● GRAVANDO' : 'monitor'} · ${state.msg}`,
      '',
      `POS   X ${fmt(s.x,0)}  Y ${fmt(s.y,1)}  Z ${fmt(s.z,0)}  AGL ${fmt(s.agl,1)} m`,
      `VEL   IAS ${fmt(s.iasKt,1)} kt  TAS ${fmt(s.tasKt,1)} kt  ROC ${fmt(s.rocFpm,0)} ft/min`,
      `ATT   HDG ${fmt(s.headingDeg,1)}°  PITCH ${fmt(s.pitchDeg,1)}°  BANK ${fmt(s.bankDeg,1)}°`,
      `AERO  α ${fmt(s.alphaDeg,2)}°  β ${fmt(s.betaDeg,2)}°  n ${fmt(s.nz,2)} G  ${stall}`,
      `STALL σ ${fmt(s.stallSig,2)} depth ${fmt(s.stallDepth,2)} buffet ${fmt(s.buffet,2)} drop ${fmt(s.wingDrop,3)} spin ${fmt(s.spinState,2)}`,
      `WING  αL ${fmt(s.alphaLDeg,2)}° αR ${fmt(s.alphaRDeg,2)}° CL-L ${fmt(s.CLL,2)} CL-R ${fmt(s.CLR,2)} stL ${fmt(s.stallL,2)} stR ${fmt(s.stallR,2)}`, 
      `CTRL  effectiveness ${fmt(s.controlEffectiveness,2)}  L ${fmt(s.liftN,0)} N  D ${fmt(s.dragN,0)} N`,
      `ENG   ${s.engine}  RPM ${fmt(s.rpm,0)}  THR ${fmt(s.throttle*100,0)}%  FUEL ${fmt(s.fuelPct,1)}%`,
      `WB    MASS ${fmt(s.massKg,1)}/${fmt(s.maxMassKg,0)} kg  CG ${fmt(s.cgNorm,3)} c  ${s.wbOK ? 'OK' : 'OUT OF LIMITS'}`,
      `ATM   WIND ${fmt(s.windKt,1)} kt  QNH ${fmt(s.qnh,1)} hPa  σ ${fmt(s.sigma,3)}  q ${fmt(s.qbar,0)} Pa`,
      `CONF  FLAPS ${fmt(s.flapDeg,0)}°  GEAR ${s.onGround ? 'GROUND' : 'AIR'}`,
      '',
      'F9: iniciar/parar gravação · Shift+F9: exportar CSV · F8: fechar',
    ].join('\n');
  }

  window.addEventListener('keydown', e => {
    if (e.key === 'F8') { e.preventDefault(); toggle(); }
    else if (e.key === 'F9' && state.on) { e.preventDefault(); recordToggle(); }
    else if (e.key === 'F9' && e.shiftKey) { e.preventDefault(); downloadCSV(); }
  });

  return { update, toggle, reset, recordToggle, downloadCSV, snapshot, get state() { return state; } };
})();
window.DFS_FTB = DFS_FTB;
