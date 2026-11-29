'use strict';
function apCmd(c) {
  const S = apSpec();
  if (c === 'toggle') { AP.on ? apOff() : apEngage(); return; }
  if (c === 'disc') { apOff(); return; }
  if (c.startsWith('set:')) {   // ajuste direto (arrastar no painel): set:hdg|alt|vs|spd:valor
    const [, k0, raw] = c.split(':'), k = k0 === 'ias' ? 'spd' : k0, v = +raw; if (!isFinite(v)) return;
    if (k === 'hdg') AP.hdgSel = ((Math.round(v) % 360) + 360) % 360;
    else if (k === 'alt') { AP.altSel = clamp(Math.round(v / 100) * 100, 0, 25000); AP.altUser = true; }
    else if (k === 'vs') AP.vsSel = clamp(Math.round(v / 100) * 100, -S.vs, S.vs);
    else if (k === 'spd') { AP.iasSel = clamp(Math.round(v), S.spdMin, S.spdMax); if (!AP.spd) atEngage(true); }
    return;
  }
  if (c === 'spd') { if (AP.spd) { AP.spd = false; toast('SPD desligado'); } else atEngage(false); return; }
  if (c === 'yd') { autoRudder = !autoRudder; toast(autoRudder ? 'Amortecedor de guinada (YD) ligado' : 'YD desligado'); return; }
  if (!AP.on && !apEngage()) return;
  if (c === 'lnav' || c === 'nav' || c === 'vnav') apPlanAlt(true);   // ALT já vem do plano de voo
  if (c === 'appr') {
    if (AP.appr) { apDropAppr(); toast('APPR desligado'); return; }
    if (!AP.proc && !apprPick()) return;   // com o procedimento já carregado pelo LNAV, só arma a rampa
    AP.apprEntry = Math.round(apAlt() / 100) * 100; AP.apprTgt = null;
    AP.appr = true; AP.lat = 'LOC'; AP.apprOrbit = false;
    const V = APPR_SPD[curAc] || APPR_SPD.c172; AP.apprSpd = atEngage(true); if (Math.hypot(AP.apprAp.x - P.pos.x, AP.apprAp.z - P.pos.z) < 25000) apprSpeed(AP.apprPh === 'FINAL' ? V.fin + 10 : V.ini); else AP.iasSel = Math.round(P.ias * KT);   // SPD gerencia a potência na aproximação
    toast(`APPR ${AP.apprAp.code} pista ${apprRw()} · ${AP.apprPh === 'FINAL' ? 'direto na final' : 'indo ao IAF'} · ${AP.apprPlan.plat} ft`, 5); return;
  }
  if (AP.proc && AP.appr && (c === 'lnav' || c === 'nav')) { apDropAppr(); toast(`${S.name} · LNAV / ${AP.vert}`); return; }
  if (['hdg', 'nav', 'lnav'].includes(c)) { apDropAppr(); AP.proc = false; if (c === 'hdg' && AP.lat === 'LNAV') AP.lat = 'ROL'; }
  if (['alt', 'vs', 'vnav', 'flc'].includes(c)) apDropAppr();
  if (c === 'hdg') AP.lat = AP.lat === 'HDG' ? 'ROL' : 'HDG';
  else if (c === 'nav' || c === 'lnav') { if (!window.DFS_NAV) { toast('LNAV: defina um plano de voo com destino'); return; } AP.lat = AP.lat === 'LNAV' ? 'ROL' : 'LNAV'; }
  else if (c === 'alt') { AP.vert = AP.vert === 'ALT' ? 'VS' : 'ALT'; if (AP.vert === 'VS') AP.vsSel = Math.round(apVS() / 100) * 100; }
  else if (c === 'vs') { AP.vert = 'VS'; AP.vsSel = Math.round(apVS() / 100) * 100; }
  else if (c === 'vnav') { if (AP.vert === 'VNAV') { AP.vert = 'VS'; AP.vsSel = Math.round(apVS() / 100) * 100; } else { AP.vert = 'VNAV'; AP.vnPath = false; if (!AP.altSel) AP.altSel = Math.round(apAlt() / 100) * 100; } }
  else if (c === 'flc') { if (!S.flc) { toast(`${S.name} não tem FLC`); return; } AP.vert = 'FLC'; AP.iasSel = Math.round(P.ias * KT / 5) * 5; }
  toast(`${S.name} · ${AP.lat} / ${AP.vert}${AP.vert === 'ALT' || AP.vert === 'VNAV' ? ' ' + AP.altSel + ' ft' : ''}`);
}
function apStep(dt, inp, raw) {
  const S = apSpec(), th = pitchDeg(), bk = bankAngle() / DEG;
  if (P.onGround || P.crashed || P.engine !== 'on') { apOff('AP desligado'); return; }
  if (Math.abs(raw.pitch) > 0.6 || Math.abs(raw.roll) > 0.6) { apOff('AP desconectado pelo piloto'); return; }
  if (Math.abs(bk) > 60 || Math.abs(th) > 30) { apOff('AP desconectado: atitude excessiva'); return; }
  if (AP.lat === 'LNAV' || AP.vert === 'VNAV') apPlanAlt(false);
  const q = AP.prev ? (th - AP.prev.th) / dt : 0, pr = AP.prev ? (bk - AP.prev.bk) / dt : 0; AP.prev = { th, bk };
  const alt = apAlt(), vs = apVS(), ias = P.ias * KT, tas = Math.max(P.tas, 20), vel = Math.max(P.vel.length(), 1), gam = Math.asin(clamp(P.vel.y / vel, -1, 1)) / DEG, gsMs = Math.hypot(P.vel.x, P.vel.z);
  // aproximação (APPR): procedimento completo (IAF → IF → FAF → cabeceira)
  let A = null, F = null;
  if (AP.appr) {
    A = apprGeo();
    if (!A) AP.appr = false;
    else if (AP.apprPh === 'FINAL' && AP.gsCap && A.d < 600 && alt - A.elevFt <= 55) {   // sobre a cabeceira: entrega o avião para o arredondamento
      if (AP.apprSpd && raw.thrAbs === null) { AP.spd = false; P.thr = 0; }
      apOff(`Cabeceira ${apprRw()}: AP desligado. Potência reduzida, arredonde`); return;
    } else F = apprFly(dt, A);
  } else if (AP.lat === 'LNAV' && lnavProc()) {   // LNAV com o procedimento carregado (com VNAV: desce, captura a rampa e entrega na cabeceira)
    A = apprGeo();
    if (A && AP.apprPh === 'FINAL' && AP.gsCap && A.d < 600 && alt - A.elevFt <= 55) {
      if (AP.apprSpd && raw.thrAbs === null) { AP.spd = false; P.thr = 0; }
      apOff(`Cabeceira ${apprRw()}: AP desligado. Potência reduzida, arredonde`); return;
    }
    if (A) F = apprFly(dt, A);
  }
  // lateral → ângulo de rolamento desejado
  let bkT = 0;
  if (F) { if (AP.appr) AP.lat = 'LOC'; bkT = F.bkT; }
  else if (AP.lat === 'HDG') bkT = clamp(wrapDeg(AP.hdgSel - headingMag()), -S.bank, S.bank);
  else if (AP.lat === 'LNAV') {
    const N = window.DFS_NAV; if (!N) { AP.lat = 'ROL'; toast('LNAV perdido: sem plano de voo'); }
    else {
      const cx = N.x - N.x0, cz = N.z - N.z0, cl = Math.hypot(cx, cz) || 1, ux = cx / cl, uz = cz / cl, xte = (P.pos.x - N.x0) * -uz + (P.pos.z - N.z0) * ux;   // + = à direita da rota
      const crs = ((Math.atan2(ux, -uz) / DEG) + 360 + MAGVAR) % 360, brg = ((Math.atan2(N.x - P.pos.x, -(N.z - P.pos.z)) / DEG) + 360 + MAGVAR) % 360;
      const des = Math.hypot(N.x - P.pos.x, N.z - P.pos.z) < 1500 ? brg : crs - clamp(xte * 0.02, -35, 35);
      bkT = clamp(wrapDeg(des - trackMag()) * 1.2, -S.bank, S.bank);   // segue o rumo no solo: compensa o vento
    }
  }
  AP.bkT += clamp(bkT - AP.bkT, -6 * dt, 6 * dt);
  inp.roll = clamp(0.04 * (AP.bkT - bk) - 0.06 * pr, -0.7, 0.7);
  // vertical → atitude de arfagem desejada
  const err = AP.altSel - alt, near = Math.abs(err) < Math.max(80, Math.abs(vs) * 0.3);
  if (!AP.appr && AP.vert === 'VS' && AP.altSel && AP.vsSel * err > 0 && near) { AP.vert = 'ALT'; toast('ALT capturado ' + AP.altSel + ' ft'); }
  if (!AP.appr && AP.vert === 'FLC' && near) { AP.vert = 'ALT'; toast('ALT capturado ' + AP.altSel + ' ft'); }
  let thT;
  if (!AP.appr && AP.vert === 'FLC') thT = th + clamp(0.5 * (ias - AP.iasSel), -6, 6);
  else {
    let vsT;
    if (F && (AP.appr || AP.vert === 'VNAV')) {
      vsT = F.vsT;
    } else if (AP.vert === 'VNAV') {
      // sobe/desce até a altitude escolhida; com plano de voo, desce em rampa de 3° até 1500 ft acima do destino
      const D = navDest(), Nv = window.DFS_NAV, elevM = D ? D.ap.elev : (Nv && Number.isFinite(Nv.elev) ? Nv.elev : null); let tgt = AP.altSel, path = false;
      if (Nv && Nv.last !== false && elevM !== null) { const dn = Math.hypot(Nv.x - P.pos.x, Nv.z - P.pos.z), floor = elevM * FT + 1700, pa = floor + Math.max(0, dn - 15000) * FT * TAN3; if (pa < tgt) { tgt = Math.max(pa, floor); path = true; } }   // rampa de 3° que chega à plataforma do IAF (~15 km da cabeceira)
      if (path !== AP.vnPath) { AP.vnPath = path; if (path) toast('VNAV: iniciando a descida para ' + (Nv ? Nv.name : '')); }
      const e2 = tgt - alt;
      vsT = path ? clamp(-gsMs * TAN3 * FPM + e2 * 1.5, -S.vs, S.vs) : clamp(e2 * 4, -S.vsAlt, S.vsAlt);
    } else vsT = AP.vert === 'ALT' ? clamp(err * 4, -S.vsAlt, S.vsAlt) : clamp(AP.vsSel, -S.vs, S.vs);
    if (ias < S.vmin && vsT > 0) { vsT = 0; if (!AP._lo) { toast('AP: velocidade baixa, subida limitada'); AP._lo = true; } } else if (ias > S.vmin + 5) AP._lo = false;
    thT = th + clamp(1.4 * (Math.asin(clamp(vsT / FPM / Math.max(vel, 20), -0.3, 0.3)) / DEG - gam)   /* gam é inertial (vel de solo): dividir pela TAS errava o VS selecionado com vento */, -5, 5);
  }
  thT = clamp(thT, -10, 14);
  inp.pitch = clamp(0.05 * (thT - th) - 0.07 * q, -0.5, 0.5);
  P.trim = clamp(P.trim + clamp((thT - th) * 0.01 - q * 0.02, -0.05, 0.05) * dt, -1, 1);   // compensador automático segura a atitude
}
const apprLbl = () => ({ IAF: 'APPR IAF', BASE: 'APPR BASE', FINAL: AP.gsCap ? 'LOC GS' : 'LOC ALT', GA: 'ARREMETIDA' })[AP.apprPh];
const apUi = () => ({ apOn: AP.on, apSPD: AP.spd, apHDG: AP.on && !AP.appr && AP.lat === 'HDG', apLNAV: AP.on && !AP.appr && AP.lat === 'LNAV', apALT: AP.on && !AP.appr && AP.vert === 'ALT', apVS: AP.on && !AP.appr && AP.vert === 'VS', apVNAV: AP.on && !AP.appr && AP.vert === 'VNAV', apFLC: AP.on && AP.vert === 'FLC', apAPPR: AP.on && AP.appr, apYD: autoRudder,
  apR: AP.on ? (AP.appr ? apprLbl() : AP.lat + ' ' + AP.vert) : (AP.spd ? 'SPD' : 'OFF'),
  apS: (AP.on ? (AP.appr ? apprLbl() : AP.lat + ' ' + AP.vert) : 'OFF') + (AP.spd ? ' · SPD' : ''),
  apHdgSel: AP.hdgSel < 0 ? '---' : pad3(AP.hdgSel) + '°', apAltSel: (AP.altSel || '---') + (AP.altSel ? ' ft' : ''), apVsSel: (AP.vsSel > 0 ? '+' : '') + AP.vsSel + ' fpm',
  apSpdSel: (AP.spd ? AP.iasSel : Math.round(P.ias * KT)) + ' kt', apApprS: !(AP.on && AP.appr) ? 'OFF' : AP.gsCap ? 'GS' : { IAF: 'IAF', BASE: 'IF', FINAL: 'LOC', GA: 'G/A' }[AP.apprPh],
  apHdgV: AP.hdgSel < 0 ? Math.round(headingMag()) % 360 : AP.hdgSel, apAltV: AP.altSel || Math.round(apAlt() / 100) * 100, apVsV: AP.vsSel, apSpdV: AP.spd ? AP.iasSel : Math.round(P.ias * KT), apSpdMin: apSpec().spdMin, apSpdMax: apSpec().spdMax, apVsMax: apSpec().vs, acId: curAc });
{ const ui0 = window.DFS_UI; window.DFS_UI = () => Object.assign(ui0(), apUi()); }
window.DFS_ACT.ap = apCmd;
