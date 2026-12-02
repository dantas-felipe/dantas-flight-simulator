'use strict';
/* V11.6 Numerical safety: impede NaN/Infinity de contaminarem o estado físico.
   V12.0: em vez de zerar tudo em silêncio, cada valor inválido é registrado ([DFS][Physics],
   [DFS][Engine], [DFS][Instruments]) e substituído por um valor seguro. Posição, atitude e
   velocidade voltam ao ÚLTIMO ESTADO VÁLIDO (o avião não é mais jogado para a origem do mapa). */
const DFS_PHYSICS_GUARD = (() => {
  let faults = 0, last = null;
  const S = window.DFS_SAFE;
  const good = { has: false, pos: new THREE.Vector3(), vel: new THREE.Vector3(), q: new THREE.Quaternion(), fuel: 1 };
  const SCALARS = ['thr', 'pf', 'rpm', 'fuel', 'alpha', 'beta', 'alphaDot', 'betaDot', 'ias', 'tas', 'gs', 'mach', 'dynamicPressure', 'nz', 'ay',
    'de', 'da', 'dr', 'steer', 'trim', 'flapDeg', 'brake', 'starter', 'turnRate'];
  const SAFE = { nz: 1, trim: 0.25 };   // os demais voltam a 0; o combustível volta ao último valor válido
  const ENGINE_SAFE = { cht: 20, oilT: 20, itt: 20, propPitch: 8 };
  const ENGINE_STATES = ['off', 'starting', 'on'];
  const SENSORS = ['ias', 'tas', 'alt', 'vsi', 'pitch', 'bank', 'hdg', 'aoa', 'beta', 'gs'];
  const hit = (tag, name, value) => { faults++; last = name; S.invalid(tag, name, value); };
  function finite(x, fallback = 0) { return Number.isFinite(x) ? x : fallback; }
  function vec3(v, fallback = 0, name = 'vetor', safe = null) {
    if (S.vecOk(v)) return true;
    hit('Physics', name, v ? `${v.x},${v.y},${v.z}` : v);
    if (v) { if (safe) v.copy(safe); else v.set(fallback, fallback, fallback); }
    return false;
  }
  function state(P) {
    const before = faults;
    for (const k of SCALARS) if (!Number.isFinite(P[k])) { const bad = P[k]; P[k] = k === 'fuel' ? good.fuel : (SAFE[k] || 0); hit('Physics', k, bad); }
    if (!Number.isInteger(P.flapSel) || P.flapSel < 0 || P.flapSel > 3) { hit('Physics', 'flapSel', P.flapSel); P.flapSel = 0; }
    if (P.inp) for (const k of ['pitch', 'roll', 'yaw']) if (!Number.isFinite(P.inp[k])) { hit('Input', 'inp.' + k, P.inp[k]); P.inp[k] = 0; }
    vec3(P.pos, 0, 'pos', good.has ? good.pos : null); vec3(P.vel, 0, 'vel', good.has ? good.vel : null); vec3(P.w, 0, 'w');
    vec3(P.airVelocity, 0, 'airVelocity'); vec3(P.windVelocity, 0, 'windVelocity'); vec3(P.airBody, 0, 'airBody');
    if (!S.quatOk(P.q)) { hit('Physics', 'q', P.q ? `${P.q.x},${P.q.y},${P.q.z},${P.q.w}` : P.q); if (good.has) P.q.copy(good.q); else P.q.identity(); }
    if (P.gear) for (const id of ['L', 'R', 'N', 'T']) { const g = P.gear[id]; if (g) for (const k of ['comp', 'prev', 'spin']) if (!Number.isFinite(g[k])) { hit('Physics', `gear.${id}.${k}`, g[k]); g[k] = 0; } }
    // motor: estado ligado/desligado e grandezas internas sempre válidos
    if (!ENGINE_STATES.includes(P.engine)) { hit('Engine', 'engine', P.engine); P.engine = 'off'; }
    const e = P.engineState;
    if (e) for (const k in e) if (typeof e[k] === 'number' && !Number.isFinite(e[k])) { hit('Engine', 'engineState.' + k, e[k]); e[k] = ENGINE_SAFE[k] || 0; }
    // massa: divisor de todas as acelerações
    if (typeof AC !== 'undefined' && !(Number.isFinite(AC.mass) && AC.mass > 0)) { hit('Physics', 'mass', AC.mass); AC.mass = S.pos(AC.m0 + AC.mf * P.fuel, AC.mRef || 1000, 'Physics', 'mass(m0+mf)'); }
    // sensores (os filtros guardam o valor anterior: um NaN ali ficaria preso para sempre)
    const av = window.DFS_AV && window.DFS_AV.state;
    if (av) { let bad = false; for (const k of SENSORS) if (!Number.isFinite(av[k])) { hit('Instruments', 'sensor.' + k, av[k]); av[k] = 0; bad = true; } if (bad) window.DFS_AV.reset(); }
    const clean = faults === before;
    if (clean) { good.pos.copy(P.pos); good.vel.copy(P.vel); good.q.copy(P.q); good.fuel = P.fuel; good.has = true; }
    return clean;
  }
  function report() { return { faults, last }; }
  return { finite, vec3, state, report };
})();
window.DFS_PHYSICS_GUARD = DFS_PHYSICS_GUARD;
