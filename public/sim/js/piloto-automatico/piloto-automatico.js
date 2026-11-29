'use strict';
/* =========================================================================
   PILOTO AUTOMÁTICO por modelo: Cessna 172 = Bendix/King KAP 140 (2 eixos: ROL·HDG·NAV·ALT·VS);
   Meridian = Garmin GFC 700 (acrescenta FLC por velocidade e YD). Sem autothrottle: a potência é do piloto.
   ========================================================================= */
const AP_SPEC = {
  c172: { name: 'KAP 140', bank: 22, vs: 1000, vsAlt: 700, vmin: 62, flc: false, spdMin: 60, spdMax: 140 },
  pa46: { name: 'GFC 700', bank: 25, vs: 2000, vsAlt: 1200, vmin: 85, flc: true, spdMin: 85, spdMax: 188 },
};
const AP = { on: false, lat: 'ROL', vert: 'VS', hdgSel: -1, altSel: 0, vsSel: 0, iasSel: 120, spd: false, appr: false, gsCap: false, apprAp: null, apprDir: 1, apprAlt: 0, vnPath: false, at: null, prev: null, bkT: 0 };
const apSpec = () => AP_SPEC[curAc] || AP_SPEC.c172;
const apAlt = () => P.pos.y * FT, apVS = () => P.vel.y * FPM, TAN3 = Math.tan(3 * DEG);
const trackMag = () => ((Math.atan2(P.vel.x, -P.vel.z) / DEG) + 360 + MAGVAR) % 360;
function apOff(msg) { AP.appr = false; AP.gsCap = false; if (!AP.on) return; AP.on = false; AP.lat = 'ROL'; AP.proc = false; AP.prev = null; pitchAssistTarget = pitchDeg(); toast(msg || 'Piloto automático desligado'); }
function apEngage() {
  if (P.onGround || P.crashed || P.engine !== 'on') { toast('Piloto automático: só em voo, com o motor funcionando'); return false; }
  AP.on = true; AP.lat = 'ROL'; AP.vert = 'VS'; AP.vsSel = Math.round(apVS() / 100) * 100; AP.bkT = bankAngle() / DEG; AP.prev = null; AP.appr = false; AP.gsCap = false; AP.vnPath = false; AP.proc = false;
  if (!AP.altSel) { AP.altSel = Math.round(apAlt() / 100) * 100; AP.altUser = false; } if (AP.hdgSel < 0) AP.hdgSel = Math.round(headingMag()) % 360;
  toast(`${apSpec().name} · AP ligado · ROL / VS ${AP.vsSel} fpm`); return true;
}
/* SPD: auto-aceleração. Segura a velocidade indicada escolhida movendo a manete; qualquer toque do piloto na manete desliga. */
function atEngage(keep) {
  if (P.onGround || P.crashed || P.engine !== 'on') { toast('SPD: só em voo, com o motor funcionando'); return false; }
  const S = apSpec(); if (!keep) AP.iasSel = clamp(Math.round(P.ias * KT), S.spdMin, S.spdMax);
  AP.spd = true; AP.at = null; toast(`SPD ligado · ${AP.iasSel} kt`); return true;
}
function apThrottle(dt, raw) {
  if (P.onGround || P.crashed || P.engine !== 'on') { AP.spd = false; return; }
  if (raw.thrAbs !== null || Math.abs(raw.thr) > 0.01) { AP.spd = false; toast('SPD desconectado: manete movida pelo piloto'); return; }
  const ias = P.ias * KT, prev = AP.at, acc = prev ? prev.acc + ((ias - prev.ias) / dt - prev.acc) * Math.min(1, dt * 3) : 0;
  AP.at = { ias, acc };
  P.thr = clamp(P.thr + clamp(0.012 * (AP.iasSel - ias) - 0.09 * acc, -0.12, 0.12) * dt, 0, 1);
}
/* ALT selecionada = nível de cruzeiro do plano de voo, enquanto o piloto não escolher outra altitude */
function apPlanAlt(say) {
  const N = window.DFS_NAV; if (!N || !(N.cruise > 0) || AP.altUser) return;
  const t = clamp(Math.round(N.cruise / 100) * 100, 0, 25000);
  if (AP.altSel !== t) { AP.altSel = t; if (say) toast(`ALT ${t} ft · nível do plano de voo`, 4); }
}
window.DFS_AP = AP;
