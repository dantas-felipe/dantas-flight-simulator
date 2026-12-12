'use strict';
/* =========================================================================
   FROTA: aeronaves selecionáveis (cada uma com seu modelo 3D e seu perfil de voo)
   ========================================================================= */
const AC_DEFAULT = JSON.parse(JSON.stringify(AC));   // coeficientes do Cessna 172 = base; os perfis abaixo só sobrescrevem o que muda
const AIRCRAFT = [
  { id: 'c172', name: 'Cessna 172 Skyhawk', kind: 'Monomotor a pistão', file: window.DFS_ASSETS.cessna172, setup: setupAircraft, span: 11, profile: {
      // V11.12: trem triciclo do C172 calibrado separadamente do PA-46.
      gear: { L: { k: 50000, c: 5000, maxc: 0.30 }, R: { k: 50000, c: 5000, maxc: 0.30 }, N: { k: 28500, c: 3000, maxc: 0.23 }, T: { k: 60000, c: 5000, maxc: 0.18 } },
      landingDampFactor: 1.70, landingBounceScale: 0.38,
    },
    stats: [['Motor', '180 hp'], ['Lugares', '4'], ['VNE', '163 kt']] },
  { id: 'pa46', name: 'Piper PA-46 Meridian', kind: 'Monomotor turboélice', file: window.DFS_ASSETS.meridian, setup: setupMeridian, span: 13.1,
    stats: [['Motor', '500 shp'], ['Lugares', '6'], ['VMO', '188 kt']],
    profile: {
      m0: 1550, mf: 517, mRef: 1850, S: 17.0, b: 13.1, c: 1.5, Ixx: 3150, Iyy: 3850, Izz: 6000,
      aStall: 0.29, tailLiftCm: -0.68, tailQRatio: 0.92, downwash0: 0.30, downwashSlope: 0.30, machLiftStart: 0.30, machTuckStart: 0.46, machTuckK: 0.13, stallOnset: 0.045, stallFull: 0.13, buffetOnset: 0.035, buffetFull: 0.085, wingDropGain: 0.030, wingDropYawGain: 0.010,
      CD0: 0.024, K: 0.052, mcrit: 0.68, waveK: 20,
      // Derivadas preliminares do PA-46 Meridian; requerem calibração com dados validados.
      Clb: -0.082, Clp: -0.52, Clr: 0.10, Clda: 0.17, Cldr: 0.012,
      Cmq: -14.0, Cmad: -4.8, Cmde: -1.18,
      Cnb: 0.068, Cnp: -0.030, Cnr: -0.115, Cnda: -0.018, Cndr: 0.072,
      FLAPS: [0, 10, 20, 30], dCL: [0, 0.16, 0.34, 0.46], dCD: [0, 0.008, 0.022, 0.042], dCm: [0, -0.012, -0.028, -0.042], dAs: [0, -0.008, -0.018, -0.030],
      Pmax: 370000, Tstatic: 5400, propD: 2.0955, propCt0: 0.105, propCtJ: 0.070, propJmax: 1.15,
      vne: 188, vfe1: 168, vfe2: 118, vfeA: 135, burn0: 0.0000087, burn1: 0.0000435,   // VMO 188 KIAS; VFE 10°/20°/36° = 168/135/118; consumo em kg/h preservado (fração do tanque ajustada ao tanque real de 517 kg)
     
      gear: { L: { k: 92000, c: 7600, maxc: 0.30 }, R: { k: 92000, c: 7600, maxc: 0.30 }, N: { k: 53000, c: 4000, maxc: 0.25 }, T: { k: 106000, c: 8800, maxc: 0.18 },
        BF: { k: 120000, c: 11000, maxc: 0.34 }, BR: { k: 120000, c: 11000, maxc: 0.34 } },   // BF/BR = fuselagem (pouso de barriga)
      landingDampFactor: 1.90, landingBounceScale: 0.30,
      // V12.2 — trem retrátil: tempo de curso (s), VLO = limite p/ operar o trem, VLE = limite com o trem estendido (kt), alívio de arrasto com o trem recolhido (ΔCD)
      gearRetract: { time: 7, vlo: 129, vle: 165, dCD: 0.0045 },
    } },
];
const AV_KEYS = ['root', 'parts', 'base', 'pts', 'gauges', 'interior', 'exterior', 'radius', 'propR', 'lights', 'disc', 'livDims', 'livMeshes', 'gearRig'];
const acStore = {};   // id -> { gltf, fields } (modelos já montados, mantidos em memória)
let curAc = null;
const snapAV = () => { const f = {}; for (const k of AV_KEYS) f[k] = AV[k]; return f; };
function registerFirstAircraft(id, gltf) {   // o primeiro modelo é montado direto no AV inicial
  AIRCRAFT.find((a) => a.id === id).setup(gltf);
  acStore[id] = { gltf, fields: snapAV() }; curAc = id; window.DFS_CURRENT_AIRCRAFT = id;
  LIV.refresh();
}
async function ensureAircraft(id, onProgress) {   // baixa e monta um modelo sob demanda (o Meridian tem ~22 MB)
  if (acStore[id]) return acStore[id];
  const def = AIRCRAFT.find((a) => a.id === id);
  const gltf = await (() => { const l = new GLTFLoader(); if (window.MeshoptDecoder) l.setMeshoptDecoder(window.MeshoptDecoder); return l; })().loadAsync(def.file, (e) => { if (e.total && onProgress) onProgress(e.loaded / e.total); });
  const keep = snapAV();
  Object.assign(AV, { root: new THREE.Group(), parts: {}, base: {}, pts: {}, gauges: {}, interior: [], exterior: [], radius: null, propR: 1, lights: null, disc: null, livDims: null, livMeshes: null, gearRig: null });
  scene.add(AV.root);
  try { def.setup(gltf); } catch (err) { scene.remove(AV.root); Object.assign(AV, keep); throw err; }
  const entry = acStore[id] = { gltf, fields: snapAV() };
  entry.fields.root.visible = false;
  Object.assign(AV, keep);
  return entry;
}
function activateAircraft(id) {   // troca o modelo visível e os coeficientes de voo
  const e = acStore[id]; if (!e) return;
  if (curAc && acStore[curAc]) acStore[curAc].fields.root.visible = false;
  Object.assign(AV, e.fields); AV.root.visible = true;
  delete AC.speedBrake;   // só existe se o perfil da nova aeronave declarar (evita herdar do avião anterior)
  Object.assign(AC, JSON.parse(JSON.stringify(AC_DEFAULT)), JSON.parse(JSON.stringify(AIRCRAFT.find((a) => a.id === id).profile)));
  curAc = id;
  window.DFS_CURRENT_AIRCRAFT = id;
  if (window.DFS_STATE) DFS_STATE.checkAircraft('activateAircraft');   // V12.0: coeficientes e pontos do modelo válidos
  LIV.refresh();
}
/* SPEED BRAKE: botão SPD BRK do menu lateral. Fica ativo só nas aeronaves cujo perfil (AIRCRAFT[].profile) declara:
     speedBrake: { dCD: 0.05, dCL: 0.20, time: 1.5 }   // + arrasto (CD), perda de sustentação (fração do CL) e tempo de curso (s) */
window.DFS_SPEEDBRAKE = {
  available() { return !!AC.speedBrake; },
  sel() { return !!P.sbkSel; },       // posição comandada (alavanca)
  pos() { return P.sbk || 0; },        // posição real das superfícies (0 a 1)
  set(on) {
    if (!AC.speedBrake) { toast('Esta aeronave não possui speed brake'); return false; }
    P.sbkSel = on ? 1 : 0; toast('Speed brake ' + (P.sbkSel ? 'estendido' : 'recolhido')); return true;
  },
  toggle() { return this.set(!P.sbkSel); }
};
/* TREM RETRÁTIL (V12.2): botão TREM do menu lateral e tecla X. Só existe nas aeronaves cujo perfil declara
     gearRetract: { time: 7, vlo: 129, vle: 165, dCD: 0.0045 }   // curso (s), VLO/VLE (kt) e alívio de arrasto (ΔCD)
   Estados: P.gearSel (alavanca: 1 = baixo, 0 = cima) e P.gearPos (posição real 0–1; só há rodas no chão com 1). */
const gearDownLocked = () => P.gearPos === undefined || P.gearPos >= 0.98;
window.DFS_GEAR = {
  available() { return !!AC.gearRetract; },
  sel() { return P.gearSel !== 0; },
  pos() { return P.gearPos === undefined ? 1 : P.gearPos; },
  label() {
    if (!AC.gearRetract) return 'N/D';
    const p = this.pos();
    return p >= 0.98 ? 'DOWN' : p <= 0.02 ? 'UP' : (P.gearSel === 0 ? 'RECOLH.' : 'ESTEND.');
  },
  set(on) {
    const gr = AC.gearRetract;
    if (!gr) { toast('Esta aeronave tem trem de pouso fixo'); return false; }
    if (P.crashed) return false;
    const want = on ? 1 : 0;
    if ((P.gearSel !== 0 ? 1 : 0) === want) return true;
    if (!on && P.onGround) { toast('Não é possível recolher o trem com o avião no solo'); return false; }
    if (on && P.onGround && !gearDownLocked()) { toast('O trem não pode ser estendido no solo'); return false; }
    const kias = P.ias * KT;
    if (kias > gr.vlo) { toast(`Velocidade acima do limite de operação do trem (VLO ${gr.vlo} kt)`); return false; }
    P.gearSel = want; toast(on ? 'Trem de pouso: ESTENDENDO' : 'Trem de pouso: RECOLHENDO'); return true;
  },
  toggle() { return this.set(P.gearSel === 0); }
};
const wind = new THREE.Vector3();
let windDir = 120, windKt = 6, gustT = 0;
const _v1 = new THREE.Vector3(), _v2 = new THREE.Vector3(), _v3 = new THREE.Vector3(), _F = new THREE.Vector3(), _T = new THREE.Vector3(), _q = new THREE.Quaternion(), _qi = new THREE.Quaternion();
const _ro = new THREE.Vector3(), _vp = new THREE.Vector3(), _wW = new THREE.Vector3(), _wf = new THREE.Vector3(), _ws = new THREE.Vector3(), _air = new THREE.Vector3();
let mainAirport = null, lastAirport = null, score = 0;
const crashPos = new THREE.Vector3();

function basis() {
  P.fwd.set(0, 0, -1).applyQuaternion(P.q); P.up.set(0, 1, 0).applyQuaternion(P.q); P.right.set(1, 0, 0).applyQuaternion(P.q);
}
const bankAngle = () => Math.atan2(-P.right.y, P.up.y);
const headingDeg = () => ((Math.atan2(P.fwd.x, -P.fwd.z) / DEG) + 360) % 360;
let MAGVAR = 22.4;   // rumo magnético = rumo do mundo + MAGVAR. Valor inicial = Caruaru; mundo/magnetismo.js o recalcula pela posição (declinação WMM + convergência UTM)
const headingMag = () => (headingDeg() + MAGVAR) % 360;
const pitchDeg = () => Math.asin(clamp(P.fwd.y, -1, 1)) / DEG;

// vetor de velocidade angular no referencial do modelo (X direita, Y cima, Z trás) a partir de (p,q,r)
function wModel(out) { return out.set(P.w.y, -P.w.z, -P.w.x); }

function physicsStep(dt) {
  if (P.crashed) return;
  if (window.DFS_PHYSICS_GUARD) DFS_PHYSICS_GUARD.state(P);
  if (window.DFS_WB) DFS_WB.apply(AC, P);
  else AC.mass = AC.m0 + AC.mf * P.fuel;
  const raw = readInput();
  const ramp = (cur, tgt, up, back) => cur + clamp(tgt - cur, -(tgt ? up : back) * dt, (tgt ? up : back) * dt);
  if (raw.analog) P.inp = { pitch: raw.pitch, roll: raw.roll, yaw: raw.yaw };
  else P.inp = { pitch: ramp(P.inp.pitch, raw.pitch, 0.7, 2.5), roll: ramp(P.inp.roll, raw.roll, 1.8, 4), yaw: ramp(P.inp.yaw, raw.yaw, 2.2, 4) };
  const inp = P.inp;
  if (AP.on) apStep(dt, inp, raw);   // piloto automático: assume pitch/roll
  // Assistente longitudinal: acompanha o comando do piloto e segura a última atitude ao soltar o manche.
  if (pitchAssist && !P.onGround && !AP.on) {
    if (Math.abs(inp.pitch) > 0.08) pitchAssistTarget = pitchDeg();
    else {
      const pitchError = pitchAssistTarget - pitchDeg();
      const trimRate = clamp(pitchError * 0.008 - P.w.y * 0.6, -0.06, 0.06);
      P.trim = clamp(P.trim + trimRate * dt, -1, 1);
    }
  }
  // atuadores (servo com velocidade limitada)
  // leme automático (opcional): coordena as curvas anulando a derrapagem quando o piloto não usa os pedais
  let autoR = 0;
  if (autoRudder && !P.onGround && Math.abs(inp.yaw) < 0.05 && P.tas > 20) autoR = clamp(P.beta * 3.0, -0.6, 0.6);
  const deCmd = -inp.pitch * AC.maxDe - P.trim * AC.trimDe, daCmd = inp.roll * AC.maxDa, drCmd = (inp.yaw + autoR) * AC.maxDr;
  P.de += clamp(deCmd - P.de, -2.5 * dt, 2.5 * dt); P.da += clamp(daCmd - P.da, -2.5 * dt, 2.5 * dt); P.dr += clamp(drCmd - P.dr, -2.5 * dt, 2.5 * dt);
  P.thr = clamp(P.thr + raw.thr * 0.5 * dt, 0, 1);
  if (raw.thrAbs !== null) P.thr = raw.thrAbs;
  if (AP.spd) apThrottle(dt, raw);   // SPD: auto-aceleração segura a velocidade escolhida
  if (P.flapSel > 1 && P.ias * KT > AC.vfeA) { P.flapSel = 1; toast('Flaps recolhidos pela pressão do ar — VFE excedida'); }   // VFE: 110 kt (10°) / 85 kt (20–30°)
  P.flapDeg += clamp(AC.FLAPS[P.flapSel] - P.flapDeg, -5 * dt, 5 * dt);   // flaps elétricos: ~5°/s
  // speed brake: só age se o perfil da aeronave declarar AC.speedBrake; o curso leva AC.speedBrake.time s (padrão 1,5 s)
  const sbTgt = AC.speedBrake && P.sbkSel ? 1 : 0, sbStep = dt / ((AC.speedBrake && AC.speedBrake.time) || 1.5), sb0 = P.sbk || 0;
  P.sbk = clamp(sb0 + clamp(sbTgt - sb0, -sbStep, sbStep), 0, 1);
  // V12.2 — trem retrátil: curso de 7 s, alertas de trem recolhido na final e de velocidade acima do VLE
  if (AC.gearRetract) {
    const gr = AC.gearRetract, g0 = P.gearPos === undefined ? 1 : P.gearPos, gStep = dt / gr.time, gTgt = P.gearSel === 0 ? 0 : 1;
    P.gearPos = clamp(g0 + clamp(gTgt - g0, -gStep, gStep), 0, 1);
    P.gearWarnT = Math.max(0, (P.gearWarnT || 0) - dt); P.gearOvT = Math.max(0, (P.gearOvT || 0) - dt);
    if (P.gearPos < 0.98 && !P.onGround && P.gearWarnT <= 0) {
      const agl = P.pos.y - surfaceAt(P.pos.x, P.pos.z);
      if (agl < 150 && agl > 4 && P.vel.y < 0.5 && (P.thr < 0.3 || P.flapSel >= 2)) { toast('⚠ TREM RECOLHIDO — estenda o trem de pouso!', 3); P.gearWarnT = 6; }
    }
    if (P.gearPos > 0.02 && P.ias * KT > gr.vle && P.gearOvT <= 0) { toast(`⚠ Velocidade acima do limite com o trem estendido (VLE ${gr.vle} kt)`, 3); P.gearOvT = 10; }
  } else P.gearPos = 1;
  const gearLocked = P.gearPos >= 0.98;
  P.brake = raw.brake || (P.parking ? 1 : 0);
  // motor
  if (P.engine === 'starting') { P.starter += dt; if (P.starter > 1.8) { P.engine = 'on'; if (!(window.DFS_ENGINE && DFS_ENGINE.startBlocked && DFS_ENGINE.startBlocked(P))) toast('Motor funcionando — acelere com W'); } }
  basis();
  // Dados cinemáticos no referencial do ar: a atmosfera é a referência da aerodinâmica.
  const rho = window.DFS_ATM ? DFS_ATM.densityAt(P.pos.y) : isaRho(P.pos.y), sigma = rho / 1.225;
  if (window.DFS_ATM) DFS_ATM.windVectorAt(P.pos, wind);
  P.windVelocity.copy(wind);
  P.airVelocity.copy(P.vel).sub(P.windVelocity);
  _air.copy(P.airVelocity);
  const V = _air.length();
  const qAir = 0.5 * rho * V * V;
  const tempK = window.DFS_ATM ? DFS_ATM.temperatureAt(P.pos.y) : Math.max(180, 288.15 - 0.0065 * P.pos.y);
  const aSound = Math.sqrt(1.4 * 287.05287 * Math.max(180, tempK));
  P.tas = V;
  P.ias = Math.sqrt(Math.max(0, 2 * qAir / 1.225)); // EAS aproximada em m/s, equivalente à IAS no modelo pitot ideal
  P.gs = Math.hypot(P.vel.x, P.vel.z);
  P.mach = aSound > 1 ? V / aSound : 0;
  P.soundSpeed = aSound;
  P.dynamicPressure = qAir;
  P.airBody.set(_air.dot(P.right), _air.dot(P.up), -_air.dot(P.fwd));
  // Motor: RPM, potência, consumo e temperatura vêm do modelo de propulsão.
  if (window.DFS_ENGINE) DFS_ENGINE.compute(dt, P, AC, V, rho);
  else {
    const pfT = P.engine === 'on' && P.fuel > 0 ? 0.04 + 0.96 * Math.pow(P.thr, 1.15) : 0;
    P.pf += (pfT - P.pf) * Math.min(1, dt * 2.2);
  }
  // hélice de passo fixo: modelo por razão de avanço J = V/(nD).
  // Isso evita a antiga relação puramente artificial potência/velocidade e faz a
  // tração cair naturalmente com a velocidade e com a rotação.
  const pAlt = clamp(sigma, 0.15, 1.05);
  // Nunca permita que uma aeronave sem motor inicializado herde uma tração
  // antiga de outra aeronave selecionada.
  if (!P.engineData || typeof P.engineData !== 'object') P.engineData = { thrust:0, torqueNm:0, power:0 };
  const nRev = Math.max(1, P.rpm / 60), Dprop = AC.propD || 2.03;
  const J = V / Math.max(nRev * Dprop, 1);
  let T = 0;
  let Tdrag = 0;
  if (P.engineData && P.engineData.propModel) {
    // C172 (motor realista, motor.js): o próprio modelo do motor resolve a hélice (CT/CP por razão de avanço);
    // o empuxo líquido e o arrasto da hélice em moinho já vêm prontos (modo clássico: ?motor=classico usa o ramo abaixo).
    T = Math.max(0, P.engineData.thrust || 0); Tdrag = Math.max(0, P.engineData.drag || 0);
  } else if (window.DFS_CURRENT_AIRCRAFT === 'pa46' && P.engineData && Number.isFinite(P.engineData.thrust)) {
    // O turboprop já resolve o governador e a hélice constant-speed.
    T = Math.max(0, P.engineData.thrust);
    const windmill = (1 - P.pf) * rho * Math.min(0.060 * V * V, 0.16 * V * V);
    Tdrag = V > 7 ? windmill * (J > 0.8 ? 0.60 : 0.35) : 0;
  } else {
    const jn = clamp(J, 0, AC.propJmax || 1.05);
    const ct = Math.max(0, (AC.propCt0 || 0.064) - (AC.propCtJ || 0.055) * jn) * P.pf;
    const Tprop = ct * rho * nRev * nRev * Dprop ** 4;
    const TstaticCap = P.pf * pAlt * AC.Tstatic;
    T = Math.max(0, Math.min(Tprop, TstaticCap));
    const windmill = (1 - P.pf) * rho * Math.min(0.085 * V * V, 0.20 * V * V);
    Tdrag = V > 7 ? windmill * (J > 0.8 ? 0.55 : 0.35) : 0;
  }
  // aerodinâmica
  const qbar = P.dynamicPressure;
  _F.set(0, -AC.mass * G, 0);
  const tau = { L: 0, M: 0, N: 0 };
  P.alpha = 0; P.beta = 0;
  P.buffetT = Math.max(0, (P.buffetT || 0) - dt);
  P.landingDampT = Math.max(0, (P.landingDampT || 0) - dt);
  const flapDeg = P.flapDeg;
  if (V > 2) {
    const u = _air.dot(P.fwd), vs = _air.dot(P.right), wd = -_air.dot(P.up);
    const alpha = Math.atan2(wd, Math.max(u, 0.1)), beta = Math.asin(clamp(vs / V, -1, 1));
    const prevAlpha = Number.isFinite(P.alphaPrev) ? P.alphaPrev : alpha;
    const prevBeta = Number.isFinite(P.betaPrev) ? P.betaPrev : beta;
    const adotRaw = clamp((alpha - prevAlpha) / Math.max(dt, 1e-4), -3, 3);
    const bdotRaw = clamp((beta - prevBeta) / Math.max(dt, 1e-4), -3, 3);
    // Inicialização defensiva: estados ausentes/inválidos nunca podem contaminar a dinâmica com NaN.
    const alphaDotPrev = Number.isFinite(P.alphaDot) ? P.alphaDot : 0;
    const betaDotPrev = Number.isFinite(P.betaDot) ? P.betaDot : 0;
    P.alphaDot = alphaDotPrev + (adotRaw - alphaDotPrev) * Math.min(1, dt * 12);
    P.betaDot = betaDotPrev + (bdotRaw - betaDotPrev) * Math.min(1, dt * 10);
    P.alphaPrev = alpha; P.betaPrev = beta;
    const adot = P.alphaDot;
    P.alpha = alpha; P.beta = beta;
    const Vn = Math.max(V, 8);
    // Taxas angulares adimensionais no referencial do corpo.
    const ph = P.w.x * AC.b / (2 * Vn), qh = P.w.y * AC.c / (2 * Vn), rh = P.w.z * AC.b / (2 * Vn);
    const alphaDotHat = adot * AC.c / (2 * Vn);
    const betaDotHat = P.betaDot * AC.b / (2 * Vn);
    // V11.5: correção suave de compressibilidade. O objetivo é evitar que a
    // inclinação de sustentação permaneça rigidamente incompressível em Mach
    // crescente, sem transformar a aeronave em um modelo transônico.
    const machLift = 1 + 0.10 * smooth(AC.machLiftStart || 0.30, 0.62, P.mach);
    const machTuck = smooth(AC.machTuckStart || 0.48, 0.72, P.mach) * (AC.machTuckK || 0.10);
    const aS = AC.aStall + flapInterp(AC.dAs, flapDeg);
    const absA = Math.abs(alpha);
    const onset = aS - (AC.stallOnset || 0.04);
    const full = aS + (AC.stallFull || 0.12);
    const buffetOn = aS - (AC.buffetOnset || 0.03);
    const buffetFull = aS + (AC.buffetFull || 0.08);
    const sigTarget = smooth(onset, full, absA);
    // Histerese evita oscilação do estado de estol na fronteira.
    if (P.stallState < 0.5 && absA >= aS + 0.012) P.stallState = 1;
    else if (P.stallState > 0.5 && absA <= aS - 0.028) P.stallState = 0;
    P.stallSig += (sigTarget - P.stallSig) * Math.min(1, dt * 7.0);
    P.stallDepth = smooth(aS + 0.005, full, absA);
    P.buffet = smooth(buffetOn, buffetFull, absA) * (1 - 0.30 * Math.min(1, Math.abs(P.w.y) / 0.9));
    // V11.7: o modelo de semi-asas é aplicado primeiro ao C172.
    // O PA-46 permanece no modelo aerodinâmico V11.6.1 até que suas derivadas
    // laterais e sua polar específica sejam validadas; isso evita regressão entre
    // aeronaves durante a introdução do novo modelo.
    const isPA46 = window.DFS_CURRENT_AIRCRAFT === 'pa46';
    const controlStall = 1 - 0.66 * P.stallSig;
    let alphaL = alpha, alphaR = alpha, wingRawL = 0, wingRawR = 0, stallL = 0, stallR = 0, localLiftL = 0, localLiftR = 0, wingDiff = 0;
    if (!isPA46) {
      const asymAlpha = beta * 0.55 + ph * 0.12 + P.da * 0.075;
      alphaL = alpha + asymAlpha;
      alphaR = alpha - asymAlpha;
      wingRawL = aircraftLiftAt(alphaL, flapDeg) + (AC.CLq * qh + AC.CLde * P.de) * controlStall;
      wingRawR = aircraftLiftAt(alphaR, flapDeg) + (AC.CLq * qh + AC.CLde * P.de) * controlStall;
      stallL = smooth(aS - 0.018, aS + 0.060, Math.abs(alphaL));
      stallR = smooth(aS - 0.018, aS + 0.060, Math.abs(alphaR));
      localLiftL = wingRawL * (1 - 0.24 * stallL);
      localLiftR = wingRawR * (1 - 0.24 * stallR);
      wingDiff = 0.5 * (localLiftR - localLiftL) * machLift;
    } else {
      const CLbase = aircraftLiftAt(alpha, flapDeg);
      localLiftL = localLiftR = CLbase + (AC.CLq * qh + AC.CLde * P.de) * controlStall;
    }
    let CL = isPA46 ? localLiftL * machLift : 0.5 * (localLiftL + localLiftR) * machLift;
    // efeito solo: reduz o arrasto induzido e aumenta levemente a sustentação.
    const hw = Math.max(0.15, P.pos.y + 0.9 - surfaceAt(P.pos.x, P.pos.z));
    const geRatio = clamp(hw / AC.b, 0.03, 1.5);
    const ge = 1 / (1 + 16 * geRatio * geRatio);
    CL *= 1 + 0.10 * ge;
    if (AC.speedBrake) CL *= 1 - AC.speedBrake.dCL * (P.sbk || 0);   // speed brake destrói parte da sustentação
    const inducedK = AC.K * (1 - 0.55 * ge);
    const CDinduced = isPA46 ? inducedK * CL * CL : 0.5 * inducedK * (localLiftL * localLiftL + localLiftR * localLiftR);
    // Arrasto de onda depende do Mach, não do ângulo de ataque. Mantemos a
    // contribuição praticamente nula no envelope normal de pistão/turboélice.
    const machExcess = Math.max(0, P.mach - (AC.mcrit || 0.68));
    const CDwave = (AC.waveK || 20) * machExcess * machExcess;
    let CD = Math.max(0, AC.CD0 - (AC.gearRetract ? AC.gearRetract.dCD * (1 - P.gearPos) - 0.004 * 4 * P.gearPos * (1 - P.gearPos) : 0) + flapInterp(AC.dCD, flapDeg) + CDinduced + 0.10 * beta * beta + CDwave + aircraftSeparatedDrag(alpha) + 0.012 * Math.abs(P.de) + (AC.speedBrake ? AC.speedBrake.dCD * (P.sbk || 0) : 0));
    const CY = AC.CYb * beta - AC.CYdr * P.dr;
    // sopro da hélice aumenta a eficácia do leme e do profundor em baixa velocidade
    const qs = Math.max(qbar, 1);
    const ke = (qbar + 0.18 * T / 2.84) / qs, kr = (qbar + 0.45 * T / 2.84) / qs;   // profundor só parcialmente no sopro; leme bem dentro dele
    // O estol reduz amortecimento e autoridade sem inverter o sinal estabilizante.
    const rollDamping = 1 - 0.55 * P.stallSig;   // V12.1: antes 0,82 — o amortecimento de rolagem quase sumia e o parafuso disparava (500°/s)
    const yawDamping = 1 - 0.50 * P.stallSig;
    const aileronEffect = 1 - 0.68 * P.stallSig;
    const rudderEffect = 1 - 0.58 * P.stallSig;
    let Cl = AC.Clb * beta + AC.Clp * ph * rollDamping + AC.Clr * rh
      + AC.Clda * P.da * aileronEffect - AC.Cldr * P.dr * kr;
    // V11.5: a esteira de downwash reduz a variação efetiva de ângulo na cauda.
    // O termo incremental é aplicado à cauda/comando, sem substituir a polar principal.
    const downwash = clamp((AC.downwash0 || 0.28) + (AC.downwashSlope || 0.32) * alpha, -0.15, 0.75);
    const tailAlpha = alpha * (1 - downwash) + qh * 2.0;
    const tailEff = clamp((AC.tailQRatio || 0.90) * (1 - 0.10 * P.stallSig), 0.55, 1.0);
    let Cm = aircraftMomentAt(alpha, flapDeg) + AC.Cmq * qh
      + AC.Cmad * alphaDotHat + AC.Cmde * P.de * ke * tailEff * (1 - 0.50 * P.stallDepth);   // V12.1: cauda dentro da esteira da asa estolada perde eficácia — o manche todo atrás não segura mais α > 25°
    Cm += (AC.tailLiftCm || -0.62) * tailAlpha * 0.035 * tailEff;
    // Mach tuck: pequeno momento nariz-baixo que cresce apenas no envelope de alta velocidade.
    Cm -= machTuck * Math.max(0, P.mach - (AC.machTuckStart || 0.48));
    let Cn = AC.Cnb * beta + AC.Cnp * ph + AC.Cnr * rh * yawDamping
      + AC.Cnda * P.da + AC.Cndr * P.dr * kr * rudderEffect
      - 0.015 * betaDotHat * (1 - 0.35 * P.stallSig);
    Cl += (P.tl || 0); Cm += (P.tm || 0); Cn += (P.tn || 0);
    // O CG real entra no momento de arfagem: CG mais à ré reduz a tendência
    // de nariz-baixo e exige menos profundor para trimar a mesma sustentação.
    const cgShift = (Number.isFinite(P.cgNorm) ? P.cgNorm : 0) - (Number.isFinite(P.cgRefNorm) ? P.cgRefNorm : 0);
    Cm += CL * cgShift;
    // Pequena migração adicional durante a queima, mantendo o balanceamento como fonte principal.
    Cm += CL * 0.002 * (1 - P.fuel);
    // Pós-estol: perda progressiva de eficácia da cauda e tendência de nariz-baixo.
    Cm -= 2.5 * P.stallDepth * Math.max(0, Math.abs(alpha) - aS) * Math.sign(alpha);
    // Somente o C172 recebe nesta versão a nova assimetria/entrada em spin.
    // O Meridian será calibrado separadamente em uma etapa própria.
    if (!isPA46) {
      /* V12.1 — queda de asa e parafuso recalibrados (testados em ensaio sem interface):
         • o acoplamento da diferença de sustentação entre as semi-asas era forte demais e se realimentava
           (derrapagem → asa mais estolada → mais derrapagem), então o C172 saía do estol sozinho, sem pedal;
         • o parafuso aplicava momentos fixos com o amortecimento quase zerado (~500°/s); agora o momento é proporcional
           ao estol da asa, o amortecimento tem piso, e o arrasto de parafuso estabiliza a descida (~6.000 ft/min, ~57 kt);
         • o parafuso só entra com derrapagem/pedal deliberados e sai com pedal contrário + manche à frente. */
      const differentialRoll = wingDiff * 0.04;
      const differentialYaw = -wingDiff * 0.01;
      Cl += differentialRoll;
      Cn += differentialYaw;
      P.wingDrop = clamp(-differentialRoll * 4.05, -0.16, 0.16) * P.stallSig;   // mantém a mesma escala visual da V11.7
      if (P.stallState > 0.5 && Math.abs(wingDiff) > 0.004) P.stallSign = -Math.sign(wingDiff);
      const yawCue = beta + P.dr * 0.30 + P.w.z * 0.10;
      const spinDemand = smooth(0.08, 0.22, Math.abs(yawCue)) * smooth(0.055, 0.16, P.stallDepth);
      const sdirNow = P.spinDir || P.stallSign || 1;
      const recovering = (P.dr * sdirNow < -0.10 ? 0.5 : 0) + (inp.pitch < -0.05 ? 0.5 : 0);   // pedal contrário + manche à frente
      if (!P.onGround && P.stallState > 0.5 && spinDemand > 0.10 && recovering < 1) {
        if (P.spinState < 0.05) P.spinDir = Math.sign(yawCue) || P.stallSign || 1;
        P.spinEntry += (spinDemand - P.spinEntry) * Math.min(1, dt * 3.0);
        if (P.spinEntry > 0.32) P.spinState = clamp(P.spinState + dt * 0.65, 0, 1);
      } else {
        P.spinEntry += (0 - P.spinEntry) * Math.min(1, dt * 2.2);
        if (Math.abs(beta) < 0.05 && Math.abs(P.dr) < 0.10 && P.stallDepth < 0.035) P.spinState = Math.max(0, P.spinState - dt * 1.8);
        else if (recovering >= 1 || P.stallSig < 0.15) P.spinState = Math.max(0, P.spinState - dt * 0.6);   // sai do parafuso ao recuperar ou quando a asa deixa de estolar
      }
      if (P.spinState > 0.01) {
        const sd = P.spinDir || P.stallSign || 1, sw = P.spinState * P.stallSig;   // os momentos só existem enquanto a asa está estolada
        Cl += sd * 0.07 * sw;
        Cn += sd * 0.03 * sw;
        Cm -= 0.06 * sw * Math.sign(alpha || 1);
        CD += 1.0 * sw;   // arrasto de parafuso (asa separada + rotação + fuselagem de lado)
      }
    } else {
      P.wingDrop = 0; P.spinState = 0; P.spinEntry = 0; P.spinDir = 0;
    }
    const L = qbar * AC.S * CL, D = qbar * AC.S * CD, Y = qbar * AC.S * CY;
    const rollMoment = qbar * AC.S * AC.b * Cl;
    const pitchMoment = qbar * AC.S * AC.c * Cm;
    const yawMoment = qbar * AC.S * AC.b * Cn;
    P.aero.qbar = qbar; P.aero.CL = CL; P.aero.CD = CD; P.aero.CY = CY;
    P.aero.Cl = Cl; P.aero.Cm = Cm; P.aero.Cn = Cn;
    P.aero.rollMoment = rollMoment; P.aero.pitchMoment = pitchMoment; P.aero.yawMoment = yawMoment;
    P.aero.pHat = ph; P.aero.qHat = qh; P.aero.rHat = rh;
    P.aero.alphaDot = P.alphaDot; P.aero.betaDot = P.betaDot; P.aero.tailEfficiency = tailEff; P.aero.machCorrection = machLift;
    P.aero.buffet = P.buffet; P.aero.stallDepth = P.stallDepth;
    P.aero.controlEffectiveness = controlStall; P.aero.wingDrop = P.wingDrop; P.aero.alphaL = alphaL; P.aero.alphaR = alphaR; P.aero.CLL = localLiftL; P.aero.CLR = localLiftR; P.aero.stallL = stallL; P.aero.stallR = stallR; P.aero.spin = P.spinState;
    P.aero.lift = L; P.aero.drag = D; P.aero.sideForce = Y;
    _v1.copy(_air).divideScalar(V);
    _v2.crossVectors(P.right, _v1).normalize();
    _F.addScaledVector(_v2, L).addScaledVector(_v1, -D).addScaledVector(P.right, Y);
    tau.L += rollMoment; tau.M += pitchMoment; tau.N += yawMoment;
    P.stalled = P.stallState > 0.5 && !P.onGround;
  } else {
    P.stalled = false; P.stallSig = 0; P.stallState = 0; P.stallDepth = 0; P.buffet = 0; P.wingDrop = 0; P.spinState = 0; P.spinEntry = 0; P.spinDir = 0; P.alphaDot = 0; P.betaDot = 0; P.alphaPrev = 0; P.betaPrev = 0;
    P.aero.qbar = qbar; P.aero.CL = 0; P.aero.CD = 0; P.aero.CY = 0;
    P.aero.Cl = 0; P.aero.Cm = 0; P.aero.Cn = 0;
    P.aero.rollMoment = 0; P.aero.pitchMoment = 0; P.aero.yawMoment = 0;
    P.aero.pHat = 0; P.aero.qHat = 0; P.aero.rHat = 0; P.aero.alphaDot = 0; P.aero.betaDot = 0; P.aero.tailEfficiency = 1; P.aero.machCorrection = 1;
    P.aero.buffet = 0; P.aero.stallDepth = 0; P.aero.controlEffectiveness = 1; P.aero.wingDrop = 0; P.aero.alphaL = 0; P.aero.alphaR = 0; P.aero.CLL = 0; P.aero.CLR = 0; P.aero.stallL = 0; P.aero.stallR = 0; P.aero.spin = 0;
    P.aero.lift = 0; P.aero.drag = 0; P.aero.sideForce = 0;
  }
  // tração + efeitos do motor (fator-P / torque puxam para a esquerda)
  _F.addScaledVector(P.fwd, T - Tdrag);
  P.nzAero = (_F.dot(P.up) + AC.mass * G * UP.dot(P.up)) / (AC.mass * G);   // carga estrutural (sem o trem)
  /* torque + P-factor + espiral de slipstream: efeitos diminuem com a velocidade */
  const lowSpeed = 1 - smooth(12, 45, V);
  const engineTorque = Number.isFinite(P.engineData?.torqueNm) ? P.engineData.torqueNm : (Number.isFinite(P.engineData?.torque) ? P.engineData.torque : 0);
  const torqueScale = Math.min(1, Math.abs(engineTorque) / 900);
  const propwash = clamp(0.25 + 0.75 * lowSpeed, 0, 1);
  tau.N += -0.09 * T * lowSpeed * (window.DFS_CURRENT_AIRCRAFT === 'pa46' ? 0.65 : 1);
  tau.L += -0.02 * T * lowSpeed * (window.DFS_CURRENT_AIRCRAFT === 'pa46' ? 0.55 : 1);
  tau.N += -0.015 * engineTorque * propwash;
  // V11.10: direção de solo calculada antes do contato para que a força do
  // pneu use o comando do frame atual (sem o atraso de um frame da V11.9.2).
  // A autoridade é alta no taxi e cai de forma suave na corrida de decolagem.
  const gsKtsPre = Math.max(0, P.vel.length() * 1.943844);
  const steerAuthorityPre = 1 - 0.82 * smooth(10, 55, gsKtsPre);
  const maxSteerDegPre = window.DFS_CURRENT_AIRCRAFT === 'pa46' ? 24 : 28;
  P.steer = clamp(P.inp.yaw, -1, 1) * maxSteerDegPre * DEG * steerAuthorityPre;
  // trem de pouso
  const contactBefore = P.onGround;
  let anyContact = false;
  wModel(_wW).applyQuaternion(P.q);   // velocidade angular no mundo
  _T.set(0, 0, 0);
  // V12.2 — com o trem recolhido (ou em curso) não há rodas: o avião apoia na fuselagem (BF/BR) e no patim de cauda
  const gearIds = gearLocked ? ['L', 'R', 'N', 'T'] : ['BF', 'BR', 'T'];
  for (const k of ['L', 'R', 'N', 'BF', 'BR']) if (P.gear[k] && !gearIds.includes(k)) { P.gear[k].comp = 0; P.gear[k].prev = 0; P.gear[k].contact = false; }
  for (const id of gearIds) {
    const gs = P.gear[id], gp = id === 'L' ? AV.pts.gearL : id === 'R' ? AV.pts.gearR : id === 'N' ? AV.pts.gearN : id === 'BF' ? AV.pts.bellyF : id === 'BR' ? AV.pts.bellyR : AV.pts.tail, rad = AV.radius[id] || 0, spec = AC.gear[id];
    if (!gs || !gp || !spec) continue;
    const belly = id === 'BF' || id === 'BR';
    _ro.copy(gp).applyQuaternion(P.q);
    const ax = P.pos.x + _ro.x, ay = P.pos.y + _ro.y, az = P.pos.z + _ro.z;
    const hg = heightAt(ax, az), wl = waterAt(ax, az, hg);
    const ground = wl > hg ? wl : hg;
    const pen = ground + rad - ay;
    gs.prev = gs.comp; gs.comp = Math.max(0, pen); gs.contact = pen > 0;
    if (pen <= 0) { gs.spin *= 0.995; continue; }
    if (wl > hg && P.tas > 4) { crash(P.tas > 12 ? 'Pouso na água! O avião capotou.' : 'O avião entrou na água e afundou.'); return; }
    if (id === 'T') {   // patim de cauda: raspa, só quebra se bater forte
      if (!gs.warned) { toast('⚠ A cauda raspou no chão — nariz alto demais!'); gs.warned = true; }
      if (pen > spec.maxc) { crash('A cauda bateu forte no chão (nariz alto demais).'); return; }
    } else anyContact = true;
    if (belly && !gs.warned) { toast('⚠ POUSO DE BARRIGA — o trem estava recolhido!'); gs.warned = true; }
    if (pen > spec.maxc) { crash(belly ? 'Impacto forte com o trem recolhido (pouso de barriga).' : id === 'N' ? 'O trem do nariz quebrou — toque com as rodas principais primeiro.' : 'O trem de pouso quebrou com o impacto (pouso duro demais).'); return; }
    _vp.crossVectors(_wW, _ro).add(P.vel);
    // V12.1 — amortecedor óleo-pneumático: a compressão amortece mais quanto maior a velocidade (orifício do pino dosador)
    // e a extensão (recuo) é mais lenta que o rebote de uma mola simples. Isso substitui o antigo "amortecimento extra por
    // 0,28 s depois do toque" (landingDampT): o toque suave fica macio e o duro absorve mais energia, sem artifício de tempo.
    const vyc = _vp.y;
    const cEff = spec.c * (vyc < 0 ? 1 + 0.55 * Math.min(-vyc, 4) : 1.35);
    let N = spec.k * pen - cEff * vyc;
    if (N < 0) N = 0;
    // direção da roda (a do nariz esterça com os pedais)
    _wf.copy(P.fwd);
    if (id === 'N') _wf.applyAxisAngle(P.up, -P.steer);
    _wf.y = 0; _wf.normalize(); _ws.set(-_wf.z, 0, _wf.x);
    const vl = _vp.dot(_wf), vlat = _vp.dot(_ws);
    const onRw = !!runwayAt(ax, az) || pavedAt(ax, az);
    // V11.9: modelo combinado de pneu — rolamento, frenagem e derrapagem lateral.
    // O freio de estacionamento atua somente enquanto há contato com o solo.
    const parkBrake = P.parking ? 1 : 0;
    const serviceBrake = id !== 'N' && !belly ? clamp(Math.max(P.brake, parkBrake), 0, 1) : 0;
    const baseRollMu = belly ? (onRw ? 0.32 : 0.55) : id === 'T' ? 0.035 : (onRw ? 0.012 : 0.040);   // fuselagem raspando: atrito de deslizamento
    const brakeMu = onRw ? 0.72 : 0.42;
    const wetFactor = 1 - 0.35 * clamp(wx.rain || 0, 0, 1);
    const muLong = clamp(baseRollMu + serviceBrake * brakeMu * wetFactor, 0, 0.92);
    const muLat = belly ? baseRollMu : (onRw ? 0.88 : 0.65) * (1 - 0.20 * clamp(wx.rain || 0, 0, 1));
    // Saturação suave: evita que a roda gere forças infinitas em baixa velocidade
    // e permite uma transição progressiva de rolamento para escorregamento.
    const slipLong = Math.tanh(vl / 0.32);
    const slipLat = Math.tanh(vlat / 0.38);
    let Fl = -N * muLong * slipLong;
    let Fs = -N * muLat * slipLat;
    // V11.10: círculo de atrito. Um pneu que está freando forte não pode
    // simultaneamente gerar força lateral ilimitada. Isso deixa as curvas
    // de taxi mais naturais e produz a tendência correta de alargar a curva
    // quando há frenagem excessiva.
    const muCap = Math.max(muLong, muLat);
    const fMag = Math.hypot(Fl, Fs);
    const fCap = N * muCap;
    if (fMag > fCap && fMag > 1e-6) {
      const scale = fCap / fMag;
      Fl *= scale; Fs *= scale;
    }
    // Pequeno efeito de autoalinhamento/caster na roda do nariz: reduz a
    // sensação de que o nariz simplesmente "desliza" para o lado.
    if (id === 'N' && N > 1) {
      const align = clamp(Math.abs(vlat) / 6, 0, 1) * N * 0.055;
      Fs -= Math.sign(vlat) * align;
    }
    _v3.set(0, N, 0).addScaledVector(_wf, Fl).addScaledVector(_ws, Fs);
    _F.add(_v3);
    _v1.copy(_ro).add(_v2.set(0, -rad, 0));
    _T.add(_v2.crossVectors(_v1, _v3));
    if (rad > 0) gs.spin = vl / rad;
    if (!contactBefore && P.airT > 0.6) gs.touchV = -P.vel.y;
  }
  // V12.2 — hélice no chão com o trem recolhido (o disco passa abaixo da barriga): motor parado
  if (AC.gearRetract && !gearLocked && !P.propStrike && AV.pts.hub && AV.propR) {
    _ro.copy(AV.pts.hub).applyQuaternion(P.q);
    const tx = P.pos.x + _ro.x - P.up.x * AV.propR, ty = P.pos.y + _ro.y - P.up.y * AV.propR, tz = P.pos.z + _ro.z - P.up.z * AV.propR;
    if (ty < heightAt(tx, tz) + 0.02) {
      P.propStrike = true; P.engine = 'off'; P.starter = 0;
      toast('⚠ A hélice bateu no chão! Motor parado.', 5);
    }
  }
  // V11.10: P.steer já foi calculado antes do contato. Mantemos uma
  // atualização final apenas para garantir coerência visual no frame seguinte.
  const gsKts = Math.max(0, P.vel.length() * 1.943844);
  const steerAuthority = 1 - 0.82 * smooth(10, 55, gsKts);
  const maxSteerDeg = window.DFS_CURRENT_AIRCRAFT === 'pa46' ? 24 : 28;
  P.steer = clamp(P.inp.yaw, -1, 1) * maxSteerDeg * DEG * steerAuthority;
  // integra translação
  P.vel.addScaledVector(_F, dt / AC.mass);
  P.pos.addScaledVector(P.vel, dt);
  updateGroundGearVisuals(dt);
  // momentos do trem para eixos padrão do corpo
  _qi.copy(P.q).invert(); _T.applyQuaternion(_qi);
  tau.L += -_T.z; tau.M += _T.x; tau.N += -_T.y;
  // fator de carga (g) medido no eixo vertical do avião
  _v1.copy(_F).addScaledVector(UP, AC.mass * G);
  P.nz = _v1.dot(P.up) / (AC.mass * G);
  P.ay = _v1.dot(P.right) / (AC.mass * G);
  // integra rotação (equações de Euler)
  const p = P.w.x, q = P.w.y, r = P.w.z, km = P.inertiaScale || AC.mass / AC.mRef;
  P.w.x += (tau.L - (AC.Izz - AC.Iyy) * km * q * r) / (AC.Ixx * km) * dt;
  P.w.y += (tau.M - (AC.Ixx - AC.Izz) * km * p * r) / (AC.Iyy * km) * dt;
  P.w.z += (tau.N - (AC.Iyy - AC.Ixx) * km * p * q) / (AC.Izz * km) * dt;
  wModel(_v1);
  const wl = _v1.length();
  if (wl > 1e-7) { _q.setFromAxisAngle(_v1.divideScalar(wl), wl * dt); P.q.multiply(_q).normalize(); }
  P.turnRate = _wW.y;
  // estado em solo / em voo
  P.onGround = anyContact;
  if (anyContact) {
    if (P.airT > 0.6 && P.wasFlying) touchdown();
    P.airT = 0;
  } else {
    P.airT += dt;
    if (P.airT > 2) { P.gear.T.warned = false; if (P.gear.BF) P.gear.BF.warned = P.gear.BR.warned = false; }
    if (P.pos.y - 1.4 - surfaceAt(P.pos.x, P.pos.z) > 12 && P.airT > 2) P.wasFlying = true;
  }
  checkLimits();
  if (!P.crashed) checkCollisions();
  if (P.onGround && P.wasFlying && P.tas < 0.8 && P.touch && padAt(P.pos.x, P.pos.z) === P.touch.airport && P.touch.airport) landingComplete(P.touch.airport);
  if (P.onGround && !runwayAt(P.pos.x, P.pos.z) && P.vel.length() > 33) crash('Você saiu da pista em alta velocidade!');
  if (window.DFS_PHYSICS_GUARD) DFS_PHYSICS_GUARD.state(P);
  if (window.DFS_AV) DFS_AV.update(dt);
}

function touchdown() {
  const gk = ['L', 'R', 'N', 'BF', 'BR'].filter((k) => P.gear[k]);
  const sink = Math.max(...gk.map((k) => P.gear[k].touchV || 0));
  gk.forEach((k) => (P.gear[k].touchV = 0));
  const rw = runwayAt(P.pos.x, P.pos.z);
  const fpm = Math.round(sink * FPM);
  P.touch = { sink, airport: rw, hard: sink >= 2.6, belly: !gearDownLocked() };
  // Absorção transitória do trem após o primeiro contato: reduz quique
  // artificial sem alterar a dinâmica normal de voo ou taxi.
  const bounceScale = AC.landingBounceScale || 0.35;
  if (P.vel.y > 0) P.vel.y *= sink > 1.6 ? bounceScale * 0.58 : bounceScale;
  toast(`${sink < 0.8 ? 'Manteiga! Toque perfeito' : sink < 1.6 ? 'Toque suave' : sink < 2.6 ? 'Toque firme' : 'Toque duro'} — ${fpm} ft/min${rw ? '' : ' (fora da pista)'}`);
  Sound.thump(sink);
}
function landingComplete(ap) {
  P.wasFlying = false;
  if (P.touch && P.touch.belly) {   // V12.2: pouso com o trem recolhido não pontua
    showMsg('POUSO DE BARRIGA', `${ap.name} (${ap.code}) · trem recolhido — sem pontos`, 'Estenda o trem antes de pousar. (R para reiniciar)', 6);
    P.touch = null; return;
  }
  const isNew = !ap.visited; ap.visited = true; lastAirport = ap;
  const fpm = Math.round(P.touch.sink * FPM);
  const pts = 250 + (isNew ? 1000 : 0) + Math.max(0, 400 - Math.round(fpm * 0.8));
  score += pts;
  const n = airports.filter((a) => a.visited).length;
  showMsg('POUSO BEM-SUCEDIDO!', `${ap.name} (${ap.code}) · toque ${fpm} ft/min · +${pts} pts`,
    isNew ? (n === airports.length ? `🏆 Parabéns! Você visitou todos os ${n} aeródromos!` : `Novo aeródromo descoberto! ${n}/${airports.length}`) : 'Ponto de reinício atualizado', 6);
  updateBeaconColors(); Sound.chime(); P.touch = null;
}
function checkLimits() {
  const kias = P.ias * KT;
  P.vne = kias > AC.vne;
  if (kias > AC.vne + 37) return crash(`Falha estrutural: velocidade nunca exceder (VNE ${AC.vne} kt) foi muito ultrapassada.`);
  const nz = P.nzAero || 1;
  if (nz > 5.7 || nz < -3.0) return crash(`Falha estrutural: ${nz.toFixed(1)} G — a asa não aguentou.`);
  P.overstress = nz > 3.8 || nz < -1.52 ? 1 : 0;
}
const BODY_PTS = ['wingL', 'wingR', 'fin', 'nose'];
function hitCollider(c, p) {
  const dx = p.x - c.x, dz = p.z - c.z; if (dx * dx + dz * dz > c.r2) return false;
  const u = dx * c.fx + dz * c.fz, v = dx * c.rx + dz * c.rz;
  return Math.abs(u) < c.hu && Math.abs(v) < c.hv && p.y < c.top && p.y > c.base;
}
let colGrid = null, colGridN = -1;
const colKey = (ix, iz) => (ix + 1000) * 4096 + (iz + 1000);
function buildColGrid() {   // grade de 256 m: cada ponto só testa os obstáculos da sua célula
  colGrid = new Map(); colGridN = colliders.length;
  for (const c of colliders) {
    const r = Math.sqrt(c.r2);
    for (let ix = Math.floor((c.x - r + HALF) / 256); ix <= Math.floor((c.x + r + HALF) / 256); ix++)
      for (let iz = Math.floor((c.z - r + HALF) / 256); iz <= Math.floor((c.z + r + HALF) / 256); iz++) {
        const k = colKey(ix, iz); let a = colGrid.get(k); if (!a) colGrid.set(k, a = []); a.push(c);
      }
  }
}
function checkCollisions() {
  if (colGridN !== colliders.length) buildColGrid();
  for (const k of BODY_PTS) {
    _v1.copy(AV.pts[k]).applyQuaternion(P.q).add(P.pos);
    const s = surfaceAt(_v1.x, _v1.z);
    if (_v1.y < s - 0.03) {
      if (waterAt(_v1.x, _v1.z, heightAt(_v1.x, _v1.z)) > -Infinity) return crash('Você caiu na água!');
      return crash(k === 'wingL' || k === 'wingR' ? 'A ponta da asa bateu no chão!' : k === 'tail' ? 'A cauda bateu no chão (nariz alto demais).' : 'Colisão com o terreno!');
    }
    const cell = colGrid.get(colKey(Math.floor((_v1.x + HALF) / 256), Math.floor((_v1.z + HALF) / 256)));
    if (cell) for (const c of cell) if (hitCollider(c, _v1)) return crash(`Colisão com ${c.name}!`);
  }
  // ponta da hélice (pá virada para baixo)
  _v1.copy(AV.pts.hub).add(_v2.set(0, -0.95, 0)).applyQuaternion(P.q).add(P.pos);
  if (_v1.y < heightAt(_v1.x, _v1.z) - 0.02 && P.rpm > 100) return crash('A hélice bateu no chão!');
  // fuselagem
  _v1.set(0, -0.62, 0.3).applyQuaternion(P.q).add(P.pos);
  if (_v1.y < surfaceAt(_v1.x, _v1.z) - 0.05) return crash('A fuselagem bateu no chão!');
}
function crash(reason) {
  if (P.crashed) return;
  P.crashed = true; crashPos.copy(P.pos);
  AV.root.visible = false;
  FX.spawn(P.pos, waterAt(P.pos.x, P.pos.z, heightAt(P.pos.x, P.pos.z)) > -Infinity);
  Sound.crash();
  $('crashReason').textContent = reason;
  P.vel.set(0, 0, 0); P.w.set(0, 0, 0); P.stalled = false; P.stallState = 0; P.stallSig = 0; P.stallDepth = 0; P.buffet = 0; P.wingDrop = 0; P.spinState = 0; P.spinEntry = 0; P.spinDir = 0;
  setTimeout(() => { if (P.crashed) $('crash').classList.remove('hidden'); }, 1400);
}
function updateGroundGearVisuals(dt) {
  // Animação puramente visual: não participa da física.
  // Mantém as rodas acompanhando a velocidade de rotação calculada pelo modelo de contato.
  const wL = AV.parts?.wheel_L, wR = AV.parts?.wheel_R, wN = AV.parts?.wheel_N;
  if (wL) wL.rotation.x += (P.gear.L?.spin || 0) * dt;
  if (wR) wR.rotation.x += (P.gear.R?.spin || 0) * dt;
  if (wN) {
    wN.rotation.y = P.steer || 0;
    wN.rotation.x += (P.gear.N?.spin || 0) * dt;
  }
}
function placeOnGround() {
  // assenta o avião com o trem levemente comprimido
  let best = -1e9;
  for (const id of ['L', 'R', 'N']) {
    const gp = id === 'L' ? AV.pts.gearL : id === 'R' ? AV.pts.gearR : AV.pts.gearN;
    _ro.copy(gp).applyQuaternion(P.q);
    const need = heightAt(P.pos.x + _ro.x, P.pos.z + _ro.z) + AV.radius[id] - _ro.y - (id === 'N' ? 0.05 : 0.09);
    best = Math.max(best, need);
  }
  P.pos.y = best;
}
function respawn(ap = lastAirport) {
  fuelReset();
  if (window.DFS_GS) DFS_GS.reset();   // cancela embarque em andamento e volta passageiros/carga ao padrão
  // Para aeródromos com cabeceira deslocada, a posição inicial continua no pátio;
  // as distâncias declaradas são consumidas pelos módulos de navegação/teste.

  P.crashed = false; AV.root.visible = true; $('crash').classList.add('hidden');
  const bare = !ap.real && !(typeof osmHas === 'function' && osmHas(ap));   // sem traçado real: não há pátio, nasce na cabeceira
  const u = bare ? -ap.len / 2 + 20 : ap.apronU, v = bare ? 0 : ap.wid / 2 + ap.off + 0.5 + ap.apronD / 2;   // vaga no centro do pátio, nariz na direção da pista
  P.pos.set(ap.x + ap.fx * u + ap.rx * v, 0, ap.z + ap.fz * u + ap.rz * v);
  P.q.setFromAxisAngle(UP, -ap.h);
  { const sp = typeof osmSpawn === 'function' ? osmSpawn(ap) : null; if (sp) { P.pos.set(sp.x, 0, sp.z); P.q.setFromAxisAngle(UP, -sp.hdg * Math.PI / 180); } }   // vaga real (OSM)
  basis(); placeOnGround();
  P.vel.set(0, 0, 0); P.w.set(0, 0, 0);
  Object.assign(P, { thr: 0, pf: 0, rpm: 0, mix: 1, mag: 'both', engine: 'off', starter: 0, engineState: { rpm:0, cht:20, oilT:20, oilP:0, map:0, ff:0, power:0, torque:0 }, engineData: { map:0, cht:20, oilT:20, oilP:0, fuelFlow:0, power:0, torque:0 }, flapSel: 0, flapDeg: 0, sbkSel: 0, sbk: 0, gearSel: 1, gearPos: 1, gearWarnT: 0, gearOvT: 0, propStrike: false, trim: 0.25, de: 0, da: 0, dr: 0, steer: 0, brake: 0, parking: true,
    onGround: true, airT: 0, wasFlying: false, touch: null, stalled: false, fuel: 1, spinState: 0, spinDir: 0, spinEntry: 0, alphaPrev: 0, betaPrev: 0, alphaDot: 0, betaDot: 0, stallState: 0, stallSig: 0, stallDepth: 0, buffet: 0, wingDrop: 0, stallSign: 1, landingDampT: 0, inp: { pitch: 0, roll: 0, yaw: 0 } });
  for (const k of ['L', 'R', 'N', 'T', 'BF', 'BR']) P.gear[k] = Object.assign(P.gear[k] || {}, { comp: 0, prev: 0, spin: 0, contact: false, touchV: 0, warned: false });
  camDir.copy(P.fwd); look.yaw = 0; look.pitch = 0;
  if (window.DFS_AV) DFS_AV.reset();   // sensores reiniciam no novo ponto (evita pico de VSI após o teleporte)
  FX.clear(); hideMsg();
  if (window.DFS_STATE) DFS_STATE.checkInitial('respawn');   // V12.0: estado inicial válido
}
function toggleEngine() {
  if (FUEL.busy()) return toast('Aguarde o fim do abastecimento');
  if (window.DFS_GS && DFS_GS.busy()) return toast('Aguarde o fim do embarque');
  if (P.crashed) return;
  if (P.propStrike) return toast('Hélice danificada — reinicie o voo (R)');
  if (P.engine === 'off') { if (P.fuel <= 0) return toast('Sem combustível!'); P.engine = 'starting'; P.starter = 0; toast('Dando partida…'); Sound.starter(); }
  else { P.engine = 'off'; toast('Motor desligado (magnetos OFF)'); }
}
