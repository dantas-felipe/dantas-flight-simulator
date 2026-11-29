'use strict';
/* =========================================================================
   AVIONICS / SENSORS — pitot-static + AHRS
   Os instrumentos não leem mais diretamente o estado perfeito da física.
   Eles recebem uma estimativa filtrada, como uma aeronave real.
   ========================================================================= */
const DFS_AV = (() => {
  const S = {
    ias: 0, tas: 0, alt: 0, vsi: 0, pitch: 0, bank: 0, hdg: 0,
    aoa: 0, beta: 0, gs: 0, qnh: 1013.25, pStatic: 1013.25, pPitot: 1013.25,
    valid: false, fail: { pitot: false, static: false, ahars: false }
  };
  let vsiRaw = 0, lastAlt = 0, initialized = false;
  const qnh = () => clamp(Number(window.DFS_ATM?.qnhPa) || 1013.25, 950, 1050);
  const lp = (old, target, tau, dt) => old + (target - old) * (1 - Math.exp(-dt / Math.max(0.01, tau)));
  const wrap = a => ((a % 360) + 360) % 360;
  const angLP = (old, target, tau, dt) => { let d = wrap(target - old + 180) - 180; return wrap(old + d * (1 - Math.exp(-dt / Math.max(0.01, tau)))); };

  function update(dt) {
    if (typeof P === 'undefined' || typeof AC === 'undefined') return S;   // P/AC são const globais: não existem em window
    const rho = Number.isFinite(window.DFS_ATM?.densityAt?.(P.pos.y)) ? DFS_ATM.densityAt(P.pos.y) : 1.225;
    const tasMs = Math.max(0, Number(P.tas) || P.vel.length());
    const qPa = 0.5 * rho * tasMs * tasMs;
    const pPa = Number(window.DFS_ATM?.pressureAt?.(P.pos.y)) || 101325;
    const indicatedMs = Math.sqrt(Math.max(0, 2 * qPa / 1.225));
    const altIndM = Number(window.DFS_ATM?.indicatedAltitude?.(P.pos.y));   // indicatedAltitude() devolve METROS
    const altFt = (Number.isFinite(altIndM) ? altIndM : P.pos.y) * FT;
    const gsMs = Math.hypot(P.vel.x, P.vel.z);
    const hdg = typeof headingMag === 'function' ? headingMag() : 0;
    const pitch = typeof pitchDeg === 'function' ? pitchDeg() : 0;
    const bank = typeof bankAngle === 'function' ? bankAngle() : 0;

    if (!initialized) { S.ias = indicatedMs * KT; S.tas = tasMs * KT; S.alt = altFt; S.vsi = P.vel.y * FPM; S.pitch = pitch; S.bank = bank; S.hdg = hdg; lastAlt = altFt; vsiRaw = P.vel.y * FPM; initialized = true; }
    const d = Math.max(0.001, dt);
    const altRate = (altFt - lastAlt) / d * 60;   // ft/s -> ft/min
    lastAlt = altFt;
    vsiRaw = lp(vsiRaw, altRate, 0.65, d);

    S.qnh = qnh(); S.pStatic = pPa / 100; S.pPitot = (pPa + qPa) / 100;
    S.ias = lp(S.ias, indicatedMs * KT, 0.20, d);
    S.tas = lp(S.tas, tasMs * KT, 0.25, d);
    S.alt = lp(S.alt, altFt, 0.55, d);
    S.vsi = lp(S.vsi, clamp(vsiRaw, -6000, 6000), 0.45, d);
    S.pitch = lp(S.pitch, pitch, 0.12, d);
    S.bank = lp(S.bank, bank, 0.10, d);
    S.hdg = angLP(S.hdg, hdg, 0.16, d);
    S.aoa = lp(S.aoa, Number(P.alpha) || 0, 0.08, d);
    S.beta = lp(S.beta, Number(P.beta) || 0, 0.10, d);
    S.gs = lp(S.gs, gsMs * KT, 0.20, d);
    S.valid = true;
    return S;
  }
  function setQNH(v) { if (window.DFS_ATM) DFS_ATM.qnhPa = clamp(Number(v) || 1013.25, 950, 1050); S.qnh = qnh(); }
  function reset() { initialized = false; S.valid = false; lastAlt = 0; }
  return { state: S, update, setQNH, reset };
})();
window.DFS_AV = DFS_AV;
