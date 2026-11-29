'use strict';
/* =========================================================================
   SERVIÇO DE ABASTECIMENTO: caminhão, mangueira e tela de abastecimento
   ========================================================================= */
const FUEL = { get KGL() { return window.DFS_CURRENT_AIRCRAFT === 'pa46' ? 0.80 : 0.72; },   // kg/L: Jet A (Meridian) ≈ 0,80; Avgas (C172) ≈ 0,72
  get CAP() { return AC.mf / this.KGL; }, get RATE() { return this.CAP / 50; },   // capacidade (L) e vazão seguem a aeronave escolhida
  state: 'idle', ap: null, f0: 0, tgt: 1, frac: 1, unit: 'kg', hose: null, worker: null, plan: null, dlg: false };
FUEL.busy = () => FUEL.state === 'ready' || FUEL.state === 'fueling';
const uvDir = (ap, v) => { const u = v.x * ap.fx + v.z * ap.fz, w = v.x * ap.rx + v.z * ap.rz, l = Math.hypot(u, w) || 1; return [u / l, w / l]; };
const fKg = (f) => f * FUEL.CAP * FUEL.KGL;
const toU = (kg) => (FUEL.unit === 'kg' ? kg : FUEL.unit === 'L' ? kg / FUEL.KGL : kg / FUEL.KGL / 3.785);
const fromU = (v) => (FUEL.unit === 'kg' ? v : FUEL.unit === 'L' ? v * FUEL.KGL : v * 3.785 * FUEL.KGL);
const fU = (f) => Math.round(toU(fKg(f))) + ' ' + FUEL.unit;
const mmss = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
const autF = (f) => { const m = Math.round(f / ((AC.burn0 + AC.burn1 * 0.6) * 3600) * 60); return `${Math.floor(m / 60)}h${String(m % 60).padStart(2, '0')}`; };
function fuelRender() {
  const cur = P.fuel, v = clamp(FUEL.frac, 0, 1), add = v - cur, lo = Math.min(cur, v) * 100, hi = Math.max(cur, v) * 100, mc = add >= 0 ? '#ffcf4a' : '#ff5a4e'; FUEL.frac = v;
  $('fdTot').textContent = Math.round(toU(fKg(v))); $('fdU').textContent = FUEL.unit;
  const r = $('fdR'); r.value = Math.round(v * 1000); r.style.background = `linear-gradient(90deg,#3fa4ff 0 ${lo}%,${mc} ${lo}% ${hi}%,rgba(255,255,255,.1) ${hi}% 100%)`;
  $('fdBord').textContent = fU(cur); $('fdAddL').textContent = add >= 0 ? 'ADICIONAR' : 'RETIRAR'; $('fdAdd').textContent = (add >= 0 ? '+' : '−') + fU(Math.abs(add)); $('fdAdd').style.color = mc;
  $('fdLegI').style.background = mc; $('fdLegT').textContent = add >= 0 ? 'Vai entrar' : 'Vai sair';
  $('fdCap').textContent = fU(1); $('fdTime').textContent = mmss(Math.abs(add) * FUEL.CAP / FUEL.RATE); $('fdAut').textContent = autF(v);
  const no = Math.abs(add) < 0.004, go = $('fdGo'); go.disabled = no; go.textContent = no ? 'ESCOLHA OUTRO TOTAL' : add > 0 ? 'ABASTECER →' : 'DRENAR →';
  $('fdHint').textContent = no ? 'O tanque já está com esse total. Mova a barra ou use os atalhos para escolher outro.' : '';
  document.querySelectorAll('#fuelDlg [data-u]').forEach((b) => b.classList.toggle('on', b.dataset.u === FUEL.unit));
}
function fuelOpenDlg() { FUEL.dlg = true; FUEL.frac = P.fuel > 0.98 ? P.fuel : 1; keys.clear(); $('fuelDlg').classList.remove('hidden'); fuelRender(); }
function fuelCloseDlg() { FUEL.dlg = false; $('fuelDlg').classList.add('hidden'); }
function fuelClean() {
  if (FUEL.hose) { FUEL.hose.parent && FUEL.hose.parent.remove(FUEL.hose); FUEL.hose.geometry.dispose(); FUEL.hose = null; }
  if (FUEL.worker) FUEL.worker.visible = false;
  $('fuelBar').style.display = 'none';
}
function fuelReturn(msg) {
  const ap = FUEL.ap, T = ap && ap.truck; fuelCloseDlg(); fuelClean(); if (!T) { FUEL.state = 'idle'; return; }
  if (msg) toast(msg);
  const pl = FUEL.plan, near = pl && Math.hypot(T.u - pl.tu, T.v - pl.tv) < 3;
  T.path = near ? [[pl.tu - pl.fu * 14, pl.tv - pl.fv * 14], T.home.slice()] : [T.home.slice()]; T.fin = T.hth; FUEL.state = 'returning';
}
function fuelReset() {
  fuelCloseDlg(); fuelClean(); FUEL.state = 'idle';
  for (const a of airports) { const T = a.truck; if (!T) continue; T.u = T.home[0]; T.v = T.home[1]; T.th = T.hth; T.path = null; T.g.position.copy(a.L(T.u, T.v, 0)); T.g.rotation.y = T.th; T.beacon.visible = false; }
}
function makeWorker() {
  const g = new THREE.Group(), m = (c) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.8 }), add = (geo, c, y) => { const o = new THREE.Mesh(geo, m(c)); o.position.y = y; o.castShadow = true; g.add(o); };
  add(new THREE.BoxGeometry(0.34, 0.85, 0.22), 0x24304a, 0.43); add(new THREE.BoxGeometry(0.52, 0.62, 0.3), 0xff7a00, 1.15); add(new THREE.SphereGeometry(0.14, 10, 8), 0xd9a47e, 1.6); add(new THREE.SphereGeometry(0.16, 10, 6, 0, Math.PI * 2, 0, Math.PI / 2), 0xffffff, 1.64);
  g.visible = false; return g;
}
function fuelCall() {
  if (state !== 'play' || P.crashed) return;
  if (window.DFS_GS && DFS_GS.busy()) return toast('Aguarde o fim do embarque');
  if (FUEL.state === 'coming') return fuelReturn('Chamada do caminhão cancelada');
  if (FUEL.state === 'ready') return fuelOpenDlg();
  if (FUEL.state !== 'idle') return toast('Aguarde o caminhão terminar…');
  let ap = null, bd = Infinity; for (const a of airports) { if (!a.truck) continue; const d = Math.hypot(a.x - P.pos.x, a.z - P.pos.z); if (d < bd) { bd = d; ap = a; } }
  if (!ap) return;
  const gs = Math.hypot(P.vel.x, P.vel.z), [pu, pv] = localUV(ap, P.pos.x, P.pos.z);
  if (!P.onGround || gs > 1.5) return toast('Pare o avião no pátio para chamar o caminhão');
  if (!(typeof osmOnApron === 'function' && osmOnApron(ap, P.pos.x, P.pos.z)) && (typeof osmHas === 'function' && osmHas(ap) ||  Math.abs(pu - ap.apronU) > ap.apronL / 2 + 30 || pv < ap.wid / 2 + ap.off - ap.tw || pv > ap.wid / 2 + ap.off + ap.apronD + 12)) return toast('Leve o avião ao pátio do aeródromo para abastecer');
  if (P.engine !== 'off') return toast('Corte o motor (I) para abastecer');
  const T = ap.truck, [fu, fv] = uvDir(ap, P.fwd); let best = null;
  for (const s of [1, -1]) { const tu = pu - fv * 9 * s + fu * 0.5, tv = pv + fu * 9 * s + fv * 0.5, d = Math.hypot(tu - T.u, tv - T.v); if (!best || d < best.d) best = { tu, tv, d }; }
  FUEL.ap = ap; FUEL.plan = { tu: best.tu, tv: best.tv, pu, pv, fu, fv };
  T.path = [[best.tu - fu * 14, best.tv - fv * 14], [best.tu, best.tv]]; T.fin = Math.atan2(-fv, fu); FUEL.state = 'coming';
  if (!P.parking) P.parking = true; FUEL.wait = 0;
  toast('Caminhão de abastecimento a caminho…', 4);
}
function fuelStart() {
  const v = clamp(FUEL.frac, 0, 1); if (Math.abs(v - P.fuel) < 0.004) return;
  const ap = FUEL.ap, T = ap.truck, pl = FUEL.plan; fuelCloseDlg();
  FUEL.f0 = P.fuel; FUEL.tgt = v; FUEL.dir = v > P.fuel ? 1 : -1; FUEL.state = 'fueling';
  const d = [pl.pu - T.u, pl.pv - T.v], l = Math.hypot(d[0], d[1]) || 1, n = [d[0] / l, d[1] / l];
  const s0 = ap.L(T.u + n[0] * 1.3 + pl.fu, T.v + n[1] * 1.3 + pl.fv, 1.0), s1 = ap.L(pl.pu - n[0] * 3.5, pl.pv - n[1] * 3.5, 2.0), mid = s0.clone().lerp(s1, 0.5); mid.y = 0.12;
  const curve = new THREE.CatmullRomCurve3([s0, s0.clone().lerp(s1, 0.25).setY(0.35), mid, s0.clone().lerp(s1, 0.8).setY(0.9), s1]);
  FUEL.hose = new THREE.Mesh(new THREE.TubeGeometry(curve, 24, 0.045, 6), new THREE.MeshStandardMaterial({ color: 0x15181c, roughness: 0.6 })); ap.grp.add(FUEL.hose);
  if (!FUEL.worker) { FUEL.worker = makeWorker(); ap.grp.add(FUEL.worker); }
  FUEL.worker.position.copy(ap.L(pl.pu - n[0] * 5, pl.pv - n[1] * 5, 0)); FUEL.worker.rotation.y = Math.atan2(-n[1], n[0]); FUEL.worker.visible = true;
  $('fuelBar').style.display = 'block';
}
function fuelUpdate(dt, t) {
  const ap = FUEL.ap, T = ap && ap.truck; if (!T) return;
  if (FUEL.state === 'coming' || FUEL.state === 'ready' || FUEL.state === 'fueling') {
    if (P.crashed || !P.onGround || Math.hypot(P.vel.x, P.vel.z) > 3 || P.engine !== 'off') fuelReturn('Abastecimento interrompido');
  }
  if (FUEL.state === 'fueling') {
    const st = FUEL.RATE / FUEL.CAP * dt;
    P.fuel = FUEL.dir > 0 ? Math.min(FUEL.tgt, P.fuel + st) : Math.max(FUEL.tgt, P.fuel - st);
    $('fbT').textContent = `${FUEL.dir > 0 ? 'Abastecendo' : 'Drenando'} ${fU(P.fuel)} / ${fU(FUEL.tgt)} · falta ${mmss(Math.abs(FUEL.tgt - P.fuel) * FUEL.CAP / FUEL.RATE)}`;
    $('fbF').style.width = (100 * Math.abs(P.fuel - FUEL.f0) / Math.max(1e-6, Math.abs(FUEL.tgt - FUEL.f0))) + '%';
    if (Math.abs(P.fuel - FUEL.tgt) < 1e-6) fuelReturn((FUEL.dir > 0 ? 'Abastecimento concluído · ' : 'Combustível ajustado · ') + fU(P.fuel) + ' a bordo');
  }
  if (FUEL.state === 'coming' && (FUEL.wait = (FUEL.wait || 0) + dt) > 40 && FUEL.plan) { T.u = FUEL.plan.tu; T.v = FUEL.plan.tv; T.th = T.fin; T.path = null; FUEL.state = 'ready'; fuelOpenDlg(); }
  T.beacon.visible = FUEL.state !== 'idle' && (t % 0.9) < 0.45;
  const q = T.path && T.path[0];
  if (q) {
    const du = q[0] - T.u, dv = q[1] - T.v, d = Math.hypot(du, dv), last = T.path.length === 1;
    const hw = last && T.fin !== null && d < 4 ? T.fin : Math.atan2(-dv, du); let e = hw - T.th; e = Math.atan2(Math.sin(e), Math.cos(e));
    T.th += clamp(e, -1.3 * dt, 1.3 * dt);
    const sp = Math.min(5.5, 0.9 + d * 0.9) * clamp(1 - Math.abs(e) / 0.9, 0, 1), k = Math.min(d, sp * dt);
    if (d > 1e-6) { T.u += du / d * k; T.v += dv / d * k; }
    if (d < 0.35 && (!last || Math.abs(e) < 0.05)) T.path.shift();
    if (!T.path.length) {
      T.path = null;
      if (FUEL.state === 'coming') { FUEL.state = 'ready'; fuelOpenDlg(); toast('Caminhão ao lado do avião', 2.5); }
      else if (FUEL.state === 'returning') FUEL.state = 'idle';
    }
  }
  T.g.position.copy(ap.L(T.u, T.v, 0)); T.g.rotation.y = T.th;
}
$('fdR').addEventListener('input', () => { FUEL.frac = $('fdR').value / 1000; fuelRender(); });
document.querySelectorAll('#fuelDlg [data-u]').forEach((b) => b.addEventListener('click', () => { FUEL.unit = b.dataset.u; fuelRender(); }));
document.querySelectorAll('#fuelDlg [data-p]').forEach((b) => b.addEventListener('click', () => {
  const p = b.dataset.p, step = fromU(5) / (FUEL.CAP * FUEL.KGL);
  FUEL.frac = p === '-5' ? FUEL.frac - step : p === '+5' ? FUEL.frac + step : p === 'cur' ? P.fuel : +p; fuelRender();
}));
$('fdX').addEventListener('click', () => fuelReturn('Abastecimento cancelado')); $('fdC').addEventListener('click', () => fuelReturn('Abastecimento cancelado')); $('fdGo').addEventListener('click', fuelStart);
window.DFS_ACT = { fuel: fuelCall, trim(v) { P.trim = clamp(+v || 0, -1, 1); }, flap(i) { i = clamp(i, 0, 3); if (P.flapSel !== i) { P.flapSel = i; toast(`Flaps ${AC.FLAPS[i]}°`); } } };
