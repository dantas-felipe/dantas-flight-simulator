'use strict';
/* ========================================================================
   PROPULSÃO V11.6.1
   - C172: preserva o modelo de motor da V11.5.3 para evitar regressão.
   - PA-46 Meridian: modelo separado de turboprop PT6A-42A, com Ng/Np,
     torque, ITT, fuel-flow e hélice constant-speed simplificada.
   ======================================================================== */
const DFS_ENGINE = (() => {
  const C172 = {
    idleRpm: 650, maxRpm: 2700, starterRpm: 220,
    ratedPowerW: 134228,
    displacementL: 5.9,
    cylinders: 4,
    maxMAPkPa: 101.3,
    fuelFlowIdleKgS: 0.0000040,
    fuelFlowMaxKgS: 0.0000300,
    warmRate: 0.020, coolRate: 0.004,
    oilWarmRate: 0.012, oilCoolRate: 0.0025,
    chtMin: 120, chtMax: 230,
  };
  const PA46 = {
    ratedPowerW: 372850, ratedSHP: 500,
    idleNp: 700, maxNp: 2000,
    starterNg: 18, idleNg: 55, maxNg: 101,
    idleITT: 650, maxITT: 820,
    propD: 2.0955,
    minPitchDeg: 8, maxPitchDeg: 48,
    featherPitchDeg: 82, reversePitchDeg: -8,
    ffIdle: 0.0018, ffMax: 0.0200,
    staticThrustN: 5400,
  };
  const clamp01 = (x) => clamp(Number.isFinite(x) ? x : 0, 0, 1);
  const safe = (x, fallback = 0) => Number.isFinite(x) ? x : fallback;

  function computeC172(dt, P, AC, V, rho) {
    const e = P.engineState || (P.engineState = { rpm:0, cht:20, oilT:20, oilP:0, map:0, ff:0, power:0, torque:0 });
    const sigma = clamp(rho / 1.225, 0.25, 1.05);
    const running = P.engine === 'on';
    const starting = P.engine === 'starting';
    const throttle = clamp01(P.thr);
    const starter = clamp01(P.starter / 1.8);
    if (starting) {
      e.rpm += (C172.starterRpm - e.rpm) * Math.min(1, dt * 5);
      e.map = 25 + 20 * throttle;
      e.power = 0.02 * starter;
    } else if (!running) {
      const windRpm = Math.max(0, 7 * V - 120);
      e.rpm += (windRpm - e.rpm) * Math.min(1, dt * 2.5);
      e.map = 0; e.power = 0;
    } else {
      const rpmTarget = C172.idleRpm + (C172.maxRpm - C172.idleRpm) * (0.12 + 0.88 * throttle) * (0.82 + 0.18 * sigma);
      e.rpm += (rpmTarget - e.rpm) * Math.min(1, dt * (1.7 + 2.2 * throttle));
      e.rpm = clamp(e.rpm, C172.idleRpm * 0.78, C172.maxRpm * 1.04);
      e.map = 29 + (C172.maxMAPkPa - 29) * throttle * (0.75 + 0.25 * sigma);
      const rpmFrac = clamp(e.rpm / C172.maxRpm, 0, 1.08);
      e.power = clamp01((0.08 + 0.92 * throttle) * (0.55 + 0.45 * sigma) * (0.72 + 0.28 * rpmFrac));
    }
    const thermalLoad = running ? (0.22 + 0.78 * e.power) : 0;
    e.cht += ((running ? C172.chtMin + 95 * thermalLoad : 25) - e.cht) * Math.min(1, dt * (running ? C172.warmRate : C172.coolRate));
    e.oilT += ((running ? 55 + 55 * thermalLoad : 20) - e.oilT) * Math.min(1, dt * (running ? C172.oilWarmRate : C172.oilCoolRate));
    e.oilP = running ? clamp(0.35 + 0.65 * (e.rpm / C172.maxRpm) - 0.002 * Math.max(0, e.oilT - 100), 0.05, 1) : 0;
    e.ff = running ? (AC.burn0 + AC.burn1 * Math.pow(clamp01(e.power), 1.08)) * AC.mf : 0;
    e.torque = running ? (C172.ratedPowerW * e.power) / Math.max(2 * Math.PI * e.rpm / 60, 20) : 0;
    P.rpm = e.rpm;
    P.pf = running ? clamp01(e.power) : starting ? 0.03 * starter : 0;
    if (running) P.fuel = Math.max(0, P.fuel - e.ff * dt / Math.max(AC.mf, 1));
    if (P.fuel <= 0 && running) { P.engine = 'off'; P.pf = 0; }
    P.engineData = { type:'piston', map:e.map, cht:e.cht, oilT:e.oilT, oilP:e.oilP, fuelFlow:e.ff, power:e.power, torque:e.torque, torqueNm:e.torque, thrust:0 };
    return e;
  }

  function computePA46(dt, P, AC, V, rho) {
    const e = P.engineState || (P.engineState = {});
    const defaults = { ng:0, np:0, torque:0, oilT:20, oilP:0, map:0, ff:0, power:0, itt:20, propPitch:PA46.minPitchDeg, thrust:0, beta:0, feather:false, reverse:false, torqueNm:0 };
    for (const [k,v] of Object.entries(defaults)) if (!Number.isFinite(e[k])) e[k] = v;
    const running = P.engine === 'on';
    const starting = P.engine === 'starting';
    const powerLever = clamp01(P.thr);
    const starter = clamp01(P.starter / 1.8);
    const sigma = clamp(rho / 1.225, 0.20, 1.05);

    if (starting) {
      e.ng += (PA46.starterNg - e.ng) * Math.min(1, dt * 2.5);
      e.np += (250 - e.np) * Math.min(1, dt * 2.0);
      e.torque = 0; e.power = 0; e.itt = 250 + 420 * starter;
    } else if (!running) {
      e.ng += (0 - e.ng) * Math.min(1, dt * 1.5);
      e.np += (Math.max(0, V * 8) - e.np) * Math.min(1, dt * 1.8);
      e.torque = 0; e.power = 0;
      e.itt += (20 - e.itt) * Math.min(1, dt * 0.5);
    } else {
      const ngTarget = PA46.idleNg + (PA46.maxNg - PA46.idleNg) * Math.pow(powerLever, 0.72) * (0.82 + 0.18 * sigma);
      e.ng += (ngTarget - e.ng) * Math.min(1, dt * (1.4 + 2.2 * powerLever));
      const ngFrac = clamp((e.ng - PA46.idleNg) / (PA46.maxNg - PA46.idleNg), 0, 1.03);
      e.power = clamp01(ngFrac * (0.68 + 0.32 * sigma));
      e.torque = e.power;
      const targetITT = PA46.idleITT + 150 * Math.pow(e.power, 1.15) + 55 * Math.max(0, 0.82 - sigma);
      e.itt += (targetITT - e.itt) * Math.min(1, dt * 1.8);
      e.np += (PA46.maxNp - e.np) * Math.min(1, dt * 4.5);
    }

    const propD = AC.propD || PA46.propD;
    const n = Math.max(0.1, e.np / 60);
    const J = V / Math.max(n * propD, 1e-3);
    const pitchRad = e.propPitch * DEG;
    const beta = n * propD > 0 ? Math.atan2(V, Math.PI * n * propD) : 0;

    if (running) {
      // Governor simples: tenta manter Np em 2000 RPM e aumenta passo com avanço.
      const npError = PA46.maxNp - e.np;
      e.propPitch += clamp((-npError * 0.004 + (J - 0.35) * 7) * dt, -2 * dt, 2 * dt);
      e.propPitch += clamp((powerLever * 10 - e.propPitch) * 0.10 * dt, -1.5 * dt, 1.5 * dt);
      e.propPitch = clamp(e.propPitch, PA46.minPitchDeg, PA46.maxPitchDeg);
    } else if (!starting) {
      e.propPitch += (PA46.minPitchDeg - e.propPitch) * Math.min(1, dt * 2);
    }
    e.feather = false; e.reverse = false;

    // Curva de tração calibrada para que a aeronave tenha aproximadamente 5400 N
    // de empuxo estático a potência máxima. Depois a tração cai com J e é limitada
    // pela potência disponível na hélice.
    const pitchFrac = clamp((e.propPitch - PA46.minPitchDeg) / (PA46.maxPitchDeg - PA46.minPitchDeg), 0, 1);
    const pitchEff = clamp(1.00 + 0.18 * pitchFrac, 0.90, 1.18);
    const advanceEff = clamp(1 - 0.50 * Math.max(0, J), 0.38, 1.0);
    const staticThrust = PA46.staticThrustN * sigma * e.power * pitchEff;
    const propulsivePowerLimit = e.power > 0 ? PA46.ratedPowerW * e.power * 0.86 / Math.max(V, 12) : 0;
    e.thrust = Math.max(0, Math.min(staticThrust * advanceEff, propulsivePowerLimit > 0 ? propulsivePowerLimit : staticThrust * advanceEff));
    e.torqueNm = e.torque * PA46.ratedPowerW / Math.max(2 * Math.PI * PA46.maxNp / 60, 1);
    e.ff = running ? PA46.ffIdle + (PA46.ffMax - PA46.ffIdle) * Math.pow(e.power, 1.10) : 0;
    e.oilT += ((running ? 70 + 55 * e.power : 20) - e.oilT) * Math.min(1, dt * (running ? 0.008 : 0.002));
    e.oilP = running ? clamp(0.45 + 0.55 * e.power, 0.05, 1.2) : 0;
    if (running) P.fuel = Math.max(0, P.fuel - e.ff * dt / Math.max(AC.mf, 1));
    if (P.fuel <= 0 && running) { P.engine = 'off'; P.pf = 0; }
    P.rpm = safe(e.np);
    P.pf = running ? clamp01(e.power) : starting ? 0.02 * starter : 0;
    P.engineData = { type:'turboprop', map:e.ng, ng:e.ng, np:e.np, itt:e.itt, oilT:e.oilT, oilP:e.oilP, fuelFlow:e.ff, power:e.power, torque:e.torque, torqueNm:e.torqueNm, propPitch:e.propPitch, thrust:e.thrust, beta:beta, feather:e.feather, reverse:e.reverse, J:J, pitchRad:pitchRad };
    return e;
  }

  function compute(dt, P, AC, V, rho) {
    const id = window.DFS_CURRENT_AIRCRAFT || 'c172';
    return id === 'pa46' ? computePA46(dt, P, AC, V, rho) : computeC172(dt, P, AC, V, rho);
  }
  return { compute };
})();
window.DFS_ENGINE = DFS_ENGINE;
