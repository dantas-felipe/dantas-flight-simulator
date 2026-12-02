'use strict';
/* =========================================================================
   V12.0 — DFS_STATE: estado central da aeronave (leitura)
   A física continua escrevendo em P (modelo-de-voo.js / frota.js). Este módulo reúne
   num único objeto, já validado, o que os outros sistemas e o modo DEBUG precisam ler.
   Nenhum valor aqui fica NaN/Infinity/undefined/null: cada campo tem um valor inicial
   válido e, se a origem estiver inválida, mantém o valor seguro e registra a ocorrência.
   Carrega depois de frota.js (usa headingMag, pitchDeg, bankAngle, AIRCRAFT, curAc).
   ========================================================================= */
const DFS_STATE = (() => {
  const S = window.DFS_SAFE, T = 'Aircraft';
  const state = {
    aircraft: 'c172', aircraftName: 'Cessna 172 Skyhawk',
    position: { x: 0, y: 0, z: 0 },
    altitude: 0,          // m (MSL)
    altitudeFt: 0,        // ft (MSL)
    speed: 0,             // kt (IAS)
    groundSpeed: 0,       // kt
    verticalSpeed: 0,     // ft/min
    heading: 0,           // ° magnético
    pitch: 0, roll: 0,    // °
    yaw: 0,               // ° verdadeiro (rumo do nariz no mundo)
    yawRate: 0,           // rad/s
    throttle: 0,          // 0–1
    rpm: 0,
    fuel: 1,              // fração do tanque (0–1)
    fuelKg: 0,
    weight: 1043,         // kg
    engineOn: false, engineState: 'off',   // 'off' | 'starting' | 'on'
    flaps: 0, flapSel: 0, // ° e posição da alavanca
    gear: 'down',         // as duas aeronaves voam com o trem baixado no simulador
    onGround: true,
    controls: { pitch: 0, roll: 0, yaw: 0, elevator: 0, aileron: 0, rudder: 0, trim: 0.25, brake: 0, parking: true },
  };
  const defaults = JSON.parse(JSON.stringify(state));

  function update() {
    const def = AIRCRAFT.find((a) => a.id === curAc);
    state.aircraft = curAc || 'c172'; state.aircraftName = def ? def.name : '—';
    if (S.vecOk(P.pos)) { state.position.x = P.pos.x; state.position.y = P.pos.y; state.position.z = P.pos.z; } else S.invalid(T, 'position', P.pos);
    state.altitude = state.position.y; state.altitudeFt = state.position.y * FT;
    state.speed = S.num(P.ias * KT, state.speed, T, 'speed');
    state.groundSpeed = S.num(Math.hypot(P.vel.x, P.vel.z) * KT, state.groundSpeed, T, 'groundSpeed');
    state.verticalSpeed = S.num(P.vel.y * FPM, state.verticalSpeed, T, 'verticalSpeed');
    state.heading = S.num(headingMag(), state.heading, T, 'heading');
    state.yaw = S.num(headingDeg(), state.yaw, T, 'yaw');
    state.pitch = S.num(pitchDeg(), state.pitch, T, 'pitch');
    state.roll = S.num(bankAngle() / DEG, state.roll, T, 'roll');
    state.yawRate = S.num(P.w.z, 0, T, 'yawRate');
    state.throttle = clamp(S.num(P.thr, 0, T, 'throttle'), 0, 1);
    state.rpm = S.num(P.rpm, 0, 'Engine', 'rpm');
    state.fuel = clamp(S.num(P.fuel, state.fuel, T, 'fuel'), 0, 1);
    state.fuelKg = S.num(AC.mf * state.fuel, 0, T, 'fuelKg');
    state.weight = S.pos(AC.mass, state.weight, T, 'weight');
    state.engineState = ['off', 'starting', 'on'].includes(P.engine) ? P.engine : 'off'; state.engineOn = state.engineState === 'on';
    state.flaps = S.num(P.flapDeg, 0, T, 'flaps'); state.flapSel = Number.isInteger(P.flapSel) ? P.flapSel : 0;
    state.onGround = !!P.onGround;
    const c = state.controls, inp = P.inp || {};
    c.pitch = S.num(inp.pitch, 0, 'Input', 'pitch'); c.roll = S.num(inp.roll, 0, 'Input', 'roll'); c.yaw = S.num(inp.yaw, 0, 'Input', 'yaw');
    c.elevator = S.num(P.de, 0, T, 'elevator'); c.aileron = S.num(P.da, 0, T, 'aileron'); c.rudder = S.num(P.dr, 0, T, 'rudder');
    c.trim = S.num(P.trim, 0.25, T, 'trim'); c.brake = S.num(P.brake, 0, T, 'brake'); c.parking = !!P.parking;
    return state;
  }

  /* Confere a aeronave ativa: coeficientes de voo válidos e pontos do modelo 3D presentes.
     Coeficiente inválido volta ao valor-base (Cessna 172); ponto ausente é só registrado
     (a câmera e o trem têm proteção própria). Devolve a lista de problemas encontrados. */
  const AC_POSITIVE = ['m0', 'mf', 'mRef', 'S', 'b', 'c', 'Ixx', 'Iyy', 'Izz', 'Pmax', 'Tstatic', 'propD', 'vne'];
  function checkAircraft(where) {
    const problems = [];
    for (const k in AC_DEFAULT) {
      const v = AC[k], d = AC_DEFAULT[k];
      if (typeof d !== 'number') continue;
      if (!Number.isFinite(v) || (AC_POSITIVE.includes(k) && !(v > 0))) { S.invalid(T, 'AC.' + k, v); AC[k] = d; problems.push('AC.' + k); }
    }
    if (!Array.isArray(AC.FLAPS) || AC.FLAPS.length < 4) { S.invalid(T, 'AC.FLAPS', AC.FLAPS); AC.FLAPS = AC_DEFAULT.FLAPS.slice(); problems.push('AC.FLAPS'); }
    for (const k of ['eye', 'gearL', 'gearR', 'gearN']) if (!AV.pts || !S.vecOk(AV.pts[k])) problems.push('AV.pts.' + k);
    for (const k of ['L', 'R', 'N']) if (!AV.radius || !Number.isFinite(AV.radius[k])) problems.push('AV.radius.' + k);
    if (!AV.root) problems.push('AV.root');
    const missing = problems.filter((p) => p.startsWith('AV.'));
    if (missing.length) S.fail(T, new Error(`modelo "${curAc}" incompleto: faltam ${missing.join(', ')}`), where || 'checkAircraft');
    return problems;
  }
  /* Estado inicial (após posicionar a aeronave): tudo precisa estar válido antes de voar. */
  function checkInitial(where) {
    const ok = window.DFS_PHYSICS_GUARD ? DFS_PHYSICS_GUARD.state(P) : true;
    if (!ok) S.fail(T, new Error('estado inicial continha valores inválidos (corrigidos)'), where || 'respawn');
    update();
    return ok;
  }
  return { state, defaults, update, checkAircraft, checkInitial };
})();
window.DFS_STATE = DFS_STATE;
