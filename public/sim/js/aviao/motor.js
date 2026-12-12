'use strict';
/* ========================================================================
   PROPULSÃO V11.6.1 + MOTOR C172 REALISTA (V12.2)
   - C172: modelo novo (computeC172): IO-360-L2A com hélice de passo fixo. O RPM sai do equilíbrio de
     torque motor × hélice (varia com manete, velocidade e altitude), com mistura (relação ar/combustível),
     magnetos (OFF/R/L/BOTH), EGT/CHT, fluxo de combustível e empuxo coerentes com a mesma hélice.
     O modelo anterior (V11.5.3) continua disponível como computeC172Legacy: abra o jogo com ?motor=classico
     (ou DFS_ENGINE.setLegacy(true)) para compará-los.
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

  function computeC172Legacy(dt, P, AC, V, rho) {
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

  /* =====================================================================================
     C172 — MOTOR LYCOMING IO-360-L2A (180 hp @ 2700 rpm, injeção) + HÉLICE DE PASSO FIXO
     -------------------------------------------------------------------------------------
     • POTÊNCIA: P = Prated · rpm/2700 · ( 1,045·p_amb·abertura^1,2·dens·f_mistura·f_magneto − atrito ); abertura = MAP/p_amb.
       O MAP segue a pressão ambiente (cai com a altitude); a densidade do coletor cai com o calor.
     • MISTURA: relação combustível/ar φ (1,0 = estequiométrica). A cheia-rica dá φ≈1,18 ao nível do mar (potência máxima)
       e fica rica demais com a altitude (a injeção não compensa). f_mistura(φ) tem pico em 1,18, cai ~8% no pico de EGT
       (φ≈1,0) e o motor para abaixo de φ≈0,65 (pobre) ou acima de φ≈2,6 (rico). Alavanca em corte = motor para.
     • MAGNETOS: BOTH normal; R ou L = perda de ~4–10% (queda de ~60–110 rpm em 1800 rpm) e marcha irregular; OFF = para.
     • HÉLICE: coeficientes CT(J) e CP(J) com J = V/(nD). O RPM de equilíbrio sai de torque do motor = torque da hélice
       (inércia 1 kg·m²): ~2345 rpm estático, ~2420 na subida (75 kt), ~2600 no cruzeiro (117 kt); sobe em mergulho e
       cai ao puxar o nariz. Sem potência, a hélice "moinha" (≈880 rpm a 75 kt) e freia o avião.
     • O empuxo líquido (e o arrasto da hélice em moinho) são calculados aqui com a MESMA hélice e entregues a frota.js.
     Coeficientes ajustados por mínimos quadrados a: RPM estático 2345, subida 2430, cruzeiro 2570–2600, η ≤ 0,82,
     empuxo estático ≈ 2400 N, marcha lenta ≈ 700 rpm. Resultado no voo nivelado (nível do mar, 1043 kg):
     plena potência ≈ 128 kt / 2680 rpm; 70% de manete ≈ 106 kt / 2260 rpm; 50% ≈ 86 kt / 1920 rpm.
     ===================================================================================== */
  const MAGS = ['off', 'r', 'l', 'both'];
  const PROP172 = { CT0: 0.07601, J0: 0.87955, p: 3.30358, CP0: 0.04536, c1: -0.3907, c2: 1.4245, c3: -1.82906, CTmin: -0.05, Jmax: 1.25, CPmin: -0.16 };
  const ENG172 = { inertia: 1.0, fricBase: 0.045, fricPump: 0.15, indK: 1.045, mapExp: 1.2, idleMap: 0.29, mapSlope: 0.695,
    dispM3: 0.0059, etaVol: 0.88, stoich: 0.0668, phiBest: 1.18, phiAltExp: 0.75, starterRpm: 220, starterTorque: 150, starterRpmMax: 450, fireMin: 0.12 };
  const MIX_TABLE = [[0.60, 0], [0.70, 0.30], [0.85, 0.72], [1.00, 0.92], [1.18, 1.00], [1.40, 0.92], [1.70, 0.74], [2.00, 0.52], [2.40, 0.30], [2.80, 0]];
  const interp1 = (tb, x) => {
    if (x <= tb[0][0]) return tb[0][1];
    for (let i = 1; i < tb.length; i++) if (x <= tb[i][0]) { const a = tb[i - 1], b = tb[i]; return a[1] + (b[1] - a[1]) * (x - a[0]) / (b[0] - a[0]); }
    return tb[tb.length - 1][1];
  };
  const propCT = (J) => Math.max(PROP172.CT0 * (1 - Math.pow(Math.max(J, 0) / PROP172.J0, PROP172.p)), PROP172.CTmin);
  const propCPpoly = (j) => PROP172.CP0 * (1 + PROP172.c1 * j + PROP172.c2 * j * j + PROP172.c3 * j * j * j);
  const CP_AT_JMAX = propCPpoly(PROP172.Jmax), CP_SLOPE_JMAX = PROP172.CP0 * (PROP172.c1 + 2 * PROP172.c2 * PROP172.Jmax + 3 * PROP172.c3 * PROP172.Jmax * PROP172.Jmax);
  // acima de Jmax (hélice em moinho) o coeficiente segue em reta com a inclinação do ponto Jmax, com piso: a hélice continua freando o motor
  const propCP = (J) => { const j = Math.max(J, 0); return j <= PROP172.Jmax ? propCPpoly(j) : Math.max(CP_AT_JMAX + CP_SLOPE_JMAX * (j - PROP172.Jmax), PROP172.CPmin); };
  const fuelMeter = (m) => 0.28 + 0.72 * clamp01(m);                                              // alavanca (0–1) → vazão relativa de combustível
  const phiOf = (m, sigma) => ENG172.phiBest * fuelMeter(m) / Math.pow(Math.max(sigma, 0.2), ENG172.phiAltExp);
  const mixPowerFactor = (phi) => interp1(MIX_TABLE, phi);
  const magFactor = (mag, mf) => {
    if (mag === 'both') return 1;
    if (mag !== 'r' && mag !== 'l') return 0;
    const pen = (0.035 + 0.075 * (1 - mf)) * (mag === 'l' ? 1.2 : 1);                          // a ignição simples queima mais devagar (pior em baixa carga)
    return 1 - pen;
  };
  let legacy = false;
  try { legacy = /[?&]motor=(classico|clássico|legado|legacy)/i.test((window.location && window.location.search) || ''); } catch (e) { /* sem location */ }
  const say = (m) => { try { if (typeof toast === 'function') toast(m, 3.6); } catch (e) { /* sem HUD */ } };
  const whyNoFire = (P, phi) => P.fuel <= 0 ? 'sem combustível' : P.mag === 'off' ? 'magnetos em OFF' : P.mix < 0.08 ? 'mistura em corte (IDLE CUT-OFF)' : phi < 1 ? 'mistura pobre demais' : 'mistura rica demais para esta altitude';

  function computeC172New(dt, P, AC, V, rho) {
    const e = P.engineState || (P.engineState = {});
    const def = { rpm: 0, cht: 20, oilT: 20, oilP: 0, map: 0, ff: 0, power: 0, torque: 0, egt: 20, age: 0, rough: 0, clock: 0 };
    for (const k in def) if (!Number.isFinite(e[k])) e[k] = def[k];
    if (!Number.isFinite(P.mix)) P.mix = 1;
    if (MAGS.indexOf(P.mag) < 0) P.mag = 'both';
    P.mix = clamp01(P.mix);
    const PR = C172.ratedPowerW, D = AC.propD || 2.03;
    const running = P.engine === 'on', starting = P.engine === 'starting';
    // ar ambiente: pressão e temperatura vêm da atmosfera do jogo (a densidade já chega em rho)
    const atm = window.DFS_ATM, h = P.pos ? P.pos.y : 0;
    const T_K = atm && atm.temperatureAt ? atm.temperatureAt(h) : 288.15 - 0.0065 * Math.max(0, h);
    const sigma = clamp(rho / 1.225, 0.2, 1.1);
    const pr = clamp(rho * 287.05 * T_K / 101325, 0.2, 1.1), tf = clamp(288.15 / T_K, 0.8, 1.25);
    const thr = clamp01(P.thr);
    const tfrac = ENG172.idleMap + ENG172.mapSlope * thr;                                          // abertura da borboleta: MAP / pressão ambiente
    const mf = clamp(tfrac * pr, 0.04, 1.1);                                                      // MAP / 101,3 kPa
    const rf = e.rpm / 2700;
    // combustão: mistura × magnetos
    const phi = phiOf(P.mix, sigma);
    const fmix = P.fuel > 0 ? mixPowerFactor(phi) : 0, fmag = magFactor(P.mag, mf);
    const fire = running && fmix * fmag > ENG172.fireMin;
    // torque do motor × torque da hélice → aceleração angular
    const ind = fire ? ENG172.indK * pr * Math.pow(tfrac, ENG172.mapExp) * rf * tf * fmix * fmag : 0;   // ∝ pressão ambiente; a borboleta fechada perde mais que linear
    const fric = rf * (ENG172.fricBase + ENG172.fricPump * (1 - tfrac));                            // bombeamento: depende da borboleta, não da altitude
    const Pnet = PR * (ind - fric);
    const n = Math.max(e.rpm / 60, 0.3), J = V / (n * D);
    const Pprop = propCP(J) * rho * n * n * n * D ** 5;
    const thrustNet = propCT(J) * rho * n * n * D ** 4;                                          // pode ser negativo: hélice em moinho freia
    const w = Math.max(e.rpm * 2 * Math.PI / 60, 15);
    const Qstart = starting ? Math.max(0, ENG172.starterTorque * (1 - e.rpm / ENG172.starterRpmMax)) : 0;   // motor de partida: ~236 rpm de equilíbrio; cede acima de 450 rpm
    e.rpm += (((Pnet - Pprop) / w + Qstart) / ENG172.inertia) * (60 / (2 * Math.PI)) * dt;
    e.rpm = clamp(e.rpm, 0, 3400);
    // o motor para por falta de combustível/ignição/mistura (ou afogado em baixa rotação)
    if (running) {
      e.age += dt;
      let why = null;
      if (!fire) why = whyNoFire(P, phi);
      else if (e.age > 2.5 && e.rpm < 300) why = 'rotação muito baixa';
      if (why) { say((e.age < 0.4 ? 'O motor não pegou: ' : 'Motor parou: ') + why); P.engine = 'off'; P.starter = 0; }
    } else e.age = 0;
    const alive = P.engine === 'on' && fire;
    // consumo: vazão de ar (cilindrada × rpm × densidade no coletor) × φ × relação estequiométrica
    const air = rho * tfrac * ENG172.dispM3 * ENG172.etaVol * (e.rpm / 120);
    e.ff += ((alive ? air * phi * ENG172.stoich : 0) - e.ff) * Math.min(1, dt * 6);
    if (alive) P.fuel = Math.max(0, P.fuel - e.ff * dt / Math.max(AC.mf, 1));
    // temperaturas
    const load = alive ? clamp01(Pnet / PR) : 0;
    const bell = Math.exp(-Math.pow((phi - 0.98) / 0.30, 2));                                     // EGT: pico perto da mistura estequiométrica
    e.egt += ((alive ? 250 + 620 * bell * (0.35 + 0.65 * load) : 25) - e.egt) * Math.min(1, dt * (alive ? 0.45 : 0.08));
    const thermalLoad = alive ? 0.22 + 0.78 * load : 0;
    const leanHeat = alive ? clamp(ENG172.phiBest - phi, 0, 0.45) * 55 * load : 0;                // pobre + potência = cilindros mais quentes
    const slowHeat = alive ? 26 * load * (1 - clamp(V / 50, 0, 1)) : 0;                            // pouca ventilação com o avião parado
    e.cht += ((alive ? C172.chtMin + 95 * thermalLoad + leanHeat + slowHeat : 25) - e.cht) * Math.min(1, dt * (alive ? C172.warmRate : C172.coolRate));
    e.oilT += ((alive ? 55 + 55 * thermalLoad : 20) - e.oilT) * Math.min(1, dt * (alive ? C172.oilWarmRate : C172.oilCoolRate));
    e.oilP = alive ? clamp(0.35 + 0.65 * (e.rpm / C172.maxRpm) - 0.002 * Math.max(0, e.oilT - 100), 0.05, 1) : 0;
    e.map = mf * 101.325;
    e.power = alive ? clamp01(Pnet / PR) : 0;
    e.torque = alive ? Pnet / w : 0;
    // marcha irregular (magneto simples, mistura longe do ideal): só no RPM exibido/som, não realimenta a física
    e.clock += dt;
    e.rough = alive ? clamp01((P.mag !== 'both' ? 0.38 : 0) + Math.max(0, 0.93 - fmix) * 2.4 + (e.rpm < 560 ? 0.3 : 0)) : 0;
    const jit = e.rough * (16 * Math.sin(e.clock * 43.7) + 10 * Math.sin(e.clock * 29.3 + 1.1) + 7 * Math.sin(e.clock * 71.9 + 2.3));
    P.rpm = Math.max(0, e.rpm + jit);
    P.pf = alive ? e.power : starting ? 0.03 * clamp01(P.starter / 1.8) : 0;
    P.engineData = { type: 'piston', propModel: true, map: e.map, cht: e.cht, oilT: e.oilT, oilP: e.oilP, egt: e.egt, fuelFlow: e.ff, power: e.power,
      torque: e.torque, torqueNm: e.torque, thrust: Math.max(0, thrustNet), drag: Math.max(0, -thrustNet), mix: P.mix, mag: P.mag, phi, rough: e.rough, fire: alive };
    return e;
  }

  function computeC172(dt, P, AC, V, rho) { return legacy ? computeC172Legacy(dt, P, AC, V, rho) : computeC172New(dt, P, AC, V, rho); }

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
  return {
    compute,
    isLegacy: () => legacy,
    /** Motivo pelo qual a partida não vai pegar (ou null): usado para não anunciar "motor funcionando" à toa. */
    startBlocked: (P) => (legacy || (window.DFS_CURRENT_AIRCRAFT || 'c172') === 'pa46') ? null : (P.fuel <= 0 ? 'sem combustível' : P.mag === 'off' ? 'magnetos em OFF' : (Number.isFinite(P.mix) && P.mix < 0.08) ? 'mistura em corte' : null),
    setLegacy: (v) => { legacy = !!v; },
    // internos expostos para testes e ajustes finos
    c172: { PROP: PROP172, ENG: ENG172, MIX_TABLE, MAGS, propCT, propCP, phiOf, mixPowerFactor, magFactor, computeNew: computeC172New, computeLegacy: computeC172Legacy },
  };
})();
window.DFS_ENGINE = DFS_ENGINE;
