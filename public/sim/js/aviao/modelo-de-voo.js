'use strict';
/* =========================================================================
   MODELO DE VOO (6 graus de liberdade, coeficientes de um Cessna 172)
   ========================================================================= */
const AC = {
  mass: 1043, S: 16.2, b: 11.0, c: 1.49, Ixx: 1285, Iyy: 1825, Izz: 2667,
  CL0: 0.31, CLa: 5.143, CLq: 3.9, CLde: 0.43, aStall: 0.27,
  CD0: 0.031, K: 0.0568, CYb: -0.393, CYdr: 0.187,
  Clb: -0.0923, Clp: -0.484, Clr: 0.0798, Clda: 0.20, Cldr: 0.0147,
  Cm0: 0.02, Cma: -0.89, Cmq: -12.4, Cmad: -5.2, Cmde: -1.28,
  Cnb: 0.0587, Cnp: -0.0278, Cnr: -0.0937, Cnda: -0.0216, Cndr: 0.0645,
  maxDe: 0.44, maxDa: 0.35, maxDr: 0.30, trimDe: 0.18,
  Tstatic: 2500, Vzero: 136, Pmax: 119000, propD: 2.03, propCt0: 0.082, propCtJ: 0.055, propJmax: 1.05,
  m0: 762, mf: 144, mRef: 1043, vne: 163, vfe1: 110, vfe2: 85, vfeA: 105, burn0: 0.0000083, burn1: 0.000045,   // massa vazia/combustível, VNE e VFE (kt), consumo (fração do tanque por segundo)
  FLAPS: [0, 10, 20, 30], dCL: [0, 0.18, 0.38, 0.52], dCD: [0, 0.006, 0.019, 0.036], dCm: [0, -0.012, -0.03, -0.045], dAs: [0, -0.01, -0.02, -0.035],
  mcrit: 0.68, waveK: 20,
  // Refinamento V11.5: eficiência de cauda e compressibilidade (valores preliminares).
  tailLiftCm: -0.62, tailQRatio: 0.90, downwash0: 0.28, downwashSlope: 0.32,
  machLiftStart: 0.30, machTuckStart: 0.48, machTuckK: 0.10,
  gear: { L: { k: 52000, c: 4300, maxc: 0.30 }, R: { k: 52000, c: 4300, maxc: 0.30 }, N: { k: 30000, c: 2300, maxc: 0.25 }, T: { k: 60000, c: 5000, maxc: 0.18 } },
};
const flapInterp = (arr, deg) => { const f = clamp(deg / 10, 0, 3), i = Math.min(2, Math.floor(f)); return lerp(arr[i], arr[i + 1], f - i); };
// Tabela aerodinâmica aproximada do C172: substitui a reta CL=CLa*alpha por
// uma curva contínua de pré-estol -> estol -> pós-estol. Os pontos são em graus.
const C172_POLAR = {
  alphaDeg: [-18,-15,-12,-10,-8,-5,0,5,8,10,12,14,16,18,20,24,30],
  CL:       [-0.72,-0.92,-0.86,-0.70,-0.48,-0.20,0.31,0.78,1.03,1.18,1.31,1.39,1.37,1.26,1.10,0.78,0.36],
  Cm:       [ 0.42, 0.34, 0.27, 0.22, 0.16, 0.09,0.02,-0.10,-0.15,-0.18,-0.21,-0.23,-0.22,-0.18,-0.13,-0.06,0.02]
};
const polarInterp = (xs, ys, x) => {
  const n = xs.length;
  if (x <= xs[0]) return ys[0] + (ys[1]-ys[0]) * (x-xs[0]) / (xs[1]-xs[0]);
  if (x >= xs[n-1]) return ys[n-1] + (ys[n-1]-ys[n-2]) * (x-xs[n-1]) / (xs[n-1]-xs[n-2]);
  let lo=0, hi=n-1;
  while (hi-lo>1) { const m=(lo+hi)>>1; if (xs[m] <= x) lo=m; else hi=m; }
  const t=(x-xs[lo])/(xs[hi]-xs[lo]);
  return ys[lo] + (ys[hi]-ys[lo])*t;
};
// Polar preliminar por aeronave. A do Meridian é uma estimativa de engenharia para
// comportamento coerente no simulador; deve ser substituída por dados de ensaio/POH
// quando houver curvas aerodinâmicas verificadas para essa variante.
const PA46_POLAR = {
  alphaDeg: [-18,-15,-12,-10,-8,-5,0,5,8,10,12,14,16,18,20,24,30],
  CL:       [-0.68,-0.90,-0.82,-0.65,-0.45,-0.18,0.28,0.74,1.00,1.18,1.34,1.48,1.52,1.43,1.25,0.88,0.42],
  Cm:       [ 0.38, 0.30, 0.22, 0.17, 0.12, 0.06,0.00,-0.08,-0.13,-0.17,-0.20,-0.22,-0.21,-0.16,-0.11,-0.04,0.03]
};
const aircraftPolar = () => window.DFS_CURRENT_AIRCRAFT === 'pa46' ? PA46_POLAR : C172_POLAR;
/* V12.1 — POLAR COMPLETA (−180° a +180°)
   A tabela só cobre −18° a +30°. Antes, fora dela o valor era extrapolado em reta (CL = −1,74 a +60°; +4,08 a −90°),
   o que fazia o avião girar sem controle depois do estol. Agora, fora da tabela os valores são mantidos nas pontas e
   misturados suavemente com o modelo de placa plana (asa totalmente separada): CL ≈ 0,95·sen 2α e arrasto ≈ 1,28·sen²α. */
const wrapAlpha = (a) => { a = (a + Math.PI) % (2 * Math.PI); if (a < 0) a += 2 * Math.PI; return a - Math.PI; };
const polarClamped = (xs, ys, x) => {
  const n = xs.length;
  if (x <= xs[0]) return ys[0];
  if (x >= xs[n - 1]) return ys[n - 1];
  return polarInterp(xs, ys, x);
};
const POST_STALL = { hiBlend: 25, loBlend: 22, clFlat: 0.95, cmFlat: -0.30, cdFlat: 1.28 };
const polarFull = (xs, ys, deg, flat) => {
  const lo = xs[0], hi = xs[xs.length - 1], base = polarClamped(xs, ys, deg);
  if (deg > hi) return lerp(base, flat, smooth(hi, hi + POST_STALL.hiBlend, deg));
  if (deg < lo) return lerp(base, flat, smooth(lo, lo - POST_STALL.loBlend, deg));
  return base;
};
const aircraftLiftAt = (alpha, flapDeg) => {
  const p = aircraftPolar(), a = wrapAlpha(alpha), deg = a / DEG;
  const flapFade = 1 - smooth(22, 45, Math.abs(deg));   // os flaps deixam de somar sustentação com a asa separada
  return polarFull(p.alphaDeg, p.CL, deg, POST_STALL.clFlat * Math.sin(2 * a)) + flapInterp(AC.dCL, flapDeg) * flapFade;
};
const aircraftMomentAt = (alpha, flapDeg) => {
  const p = aircraftPolar(), a = wrapAlpha(alpha), deg = a / DEG;
  const flapFade = 1 - smooth(22, 45, Math.abs(deg));
  return polarFull(p.alphaDeg, p.Cm, deg, POST_STALL.cmFlat * Math.sin(a)) + flapInterp(AC.dCm, flapDeg) * flapFade;   // pós-estol: momento que devolve o nariz para baixo
};
/* Arrasto de asa separada: some no voo normal e cresce com o estol (acima de ~14°) até o valor de placa plana. */
const aircraftSeparatedDrag = (alpha) => { const a = wrapAlpha(alpha), s = Math.sin(a); return POST_STALL.cdFlat * s * s * smooth(14 * DEG, 35 * DEG, Math.abs(a)); };
const isaRho = (h) => 1.225 * Math.pow(Math.max(0.2, 1 - 2.25577e-5 * Math.max(h, -500)), 4.2559);

const P = {
  pos: new THREE.Vector3(), vel: new THREE.Vector3(), q: new THREE.Quaternion(), w: new THREE.Vector3(),   // w = (p, q, r) eixos padrão
  fwd: new THREE.Vector3(), up: new THREE.Vector3(), right: new THREE.Vector3(),
  thr: 0, pf: 0, rpm: 0, engine: 'off', starter: 0, flapSel: 0, flapDeg: 0, trim: 0.25, brake: 0, parking: true,   // o avião começa com o freio de estacionamento ACIONADO
 
  de: 0, da: 0, dr: 0, steer: 0, alpha: 0, beta: 0, alphaPrev: 0, betaPrev: 0, alphaDot: 0, betaDot: 0, ias: 0, tas: 0, gs: 0, mach: 0, soundSpeed: 340.294, dynamicPressure: 0,
  airVelocity: new THREE.Vector3(), windVelocity: new THREE.Vector3(), airBody: new THREE.Vector3(), nz: 1, ay: 0, turnRate: 0,
  aero: { qbar: 0, CL: 0, CD: 0, CY: 0, lift: 0, drag: 0, sideForce: 0, Cl: 0, Cm: 0, Cn: 0, rollMoment: 0, pitchMoment: 0, yawMoment: 0, pHat: 0, qHat: 0, rHat: 0, buffet: 0, stallDepth: 0, controlEffectiveness: 1, wingDrop: 0, alphaDot: 0, betaDot: 0, tailEfficiency: 1, machCorrection: 1 },
  gear: { L: { comp: 0, prev: 0, spin: 0, contact: false }, R: { comp: 0, prev: 0, spin: 0, contact: false }, N: { comp: 0, prev: 0, spin: 0, contact: false }, T: { comp: 0, prev: 0, spin: 0, contact: false } },
  onGround: true, airT: 0, wasFlying: false, touch: null, crashed: false, stalled: false, stallSign: 1, stallSig: 0, stallState: 0, stallDepth: 0, buffet: 0, buffetT: 0, wingDrop: 0,
  inp: { pitch: 0, roll: 0, yaw: 0 }, fuel: 1, engineState: { rpm:0, cht:20, oilT:20, oilP:0, map:0, ff:0, power:0, torque:0 }, engineData: { map:0, cht:20, oilT:20, oilP:0, fuelFlow:0, power:0, torque:0 }, overstress: 0, vne: false, maxSink: 0,
};
window.DFS_P = P;
