'use strict';
/* =========================================================================
   PUSHBACK
   Tela no mesmo estilo das de abastecimento e embarque/carga (.fd). O jogador escolhe
   a distância para trás e o giro da cauda; um carrinho pequeno, empurrado por uma pessoa,
   vem até o trem do nariz, prende a barra de reboque e empurra o avião.

   Física: o avião é movido de forma cinemática (modelo de bicicleta em marcha à ré):
   o ponto médio do trem principal anda sempre na direção do eixo do avião e a roda do
   nariz, esterçada pelo carrinho, gira o avião ao redor dele. A manobra inteira é simulada
   antes de começar (pré-visualização + checagem de obstáculos) com a MESMA função que
   move o avião durante o pushback. O restante da física (suspensão, rodas, colisão)
   continua rodando normalmente: o módulo só corrige posição/rumo ao fim de cada passo.

   Não altera os arquivos originais: envolve (wrapper) physicsStep, fuelUpdate, respawn,
   toggleEngine, DFS_ACT.fuel, DFS_GS.open e DFS_UI, como já faz o partida-manual.js.
   Exposto em window.DFS_PUSH: open(), close(), busy(), cancel(), label(), reset().
   ========================================================================= */
(function () {
  const D2R = Math.PI / 180, PI = Math.PI;

  /* ---------- parâmetros da manobra ---------- */
  const VMAX = 1.8, VTURN = 0.9;          // velocidade do carrinho (m/s): reta ≈ 3,5 kt · curva ≈ 1,7 kt
  const AACC = 0.7, ADEC = 0.9;           // aceleração e frenagem (m/s²)
  const PHI_MAX = 30 * D2R, PHI_RATE = 0.5;   // esterçamento máximo da roda do nariz (rad) e velocidade de esterçar (rad/s)
  const BAR = 1.7;                        // comprimento da barra de reboque (m)
  const TUG_HL = 0.85, TUG_C = BAR + TUG_HL;   // meia-comprimento do carrinho e distância do centro dele ao trem do nariz
  const MAX_D = 100, MAX_T = 150;         // limites dos controles: distância (m) e giro da cauda (°)
  const FT = 3.28084, MARGIN = 1.5;       // m → ft · folga de segurança em volta do avião (m)
  const PHYS = 1 / 120;                   // mesmo passo da física do jogo

  /* ---------- utilidades ---------- */
  const el = (i) => document.getElementById(i);
  const cl = (v, a, b) => (v < a ? a : v > b ? b : v);
  const wrapPi = (a) => Math.atan2(Math.sin(a), Math.cos(a));
  const mmss = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
  const ease = (k) => k * k * (3 - 2 * k);
  const say = (t, d) => { if (typeof toast === 'function') toast(t, d); };
  const hdgTxt = (d) => String(Math.round(((d % 360) + 360) % 360) % 360).padStart(3, '0') + '°';

  const S = { phase: 'idle', t: 0, g: null, plan: null, sim: null, st: null, px: 0, pz: 0, U: { x: 0, z: 0, th: 0, v: 0 }, wp: 0, W: null, C: null, d0: 1, barAng: 0.45, walk: 0, abortMsg: '', hold: 0 };
  const U = { dist: 30, turn: 0, unit: 'm' };   // escolha do jogador: distância (m) · giro (°, negativo = cauda à esquerda)
  const busy = () => S.phase === 'approach' || S.phase === 'connect' || S.phase === 'push' || S.phase === 'release';

  /* =====================================================================
     GEOMETRIA DO AVIÃO (lida do modelo ativo: Cessna ou Meridian)
     ===================================================================== */
  const KEYS = ['wingL', 'wingR', 'fin', 'nose', 'tail', 'hub'];
  function measure() {
    const q = P.q, pt = AV.pts, v = (k) => new THREE.Vector3().copy(pt[k]).applyQuaternion(q);
    const gl = v('gearL'), gr = v('gearR'), gn = v('gearN'), mid = gl.clone().add(gr).multiplyScalar(0.5);
    const midM = new THREE.Vector3().copy(pt.gearL).add(pt.gearR).multiplyScalar(0.5);   // ponto médio do trem principal no referencial do modelo
    const f = new THREE.Vector3(0, 0, -1).applyQuaternion(q), psi0 = Math.atan2(f.x, -f.z);
    const fx = Math.sin(psi0), fz = -Math.cos(psi0), rx = Math.cos(psi0), rz = Math.sin(psi0);
    const R0 = { x: P.pos.x + mid.x, z: P.pos.z + mid.z };
    const L = Math.max(0.9, (gn.x - mid.x) * fx + (gn.z - mid.z) * fz);   // distância entre o trem principal e o do nariz
    const pts = KEYS.map((k) => { const o = v(k), dx = o.x - mid.x, dz = o.z - mid.z; return { k, a: dx * fx + dz * fz, b: dx * rx + dz * rz, y: P.pos.y + o.y }; });
    pts.push({ k: 'gN', a: L, b: 0, y: P.pos.y + gn.y }, { k: 'gM', a: 0, b: 0, y: P.pos.y + mid.y });
    for (const p of pts) { const r = Math.hypot(p.a, p.b), k = r > 0.3 ? (r + MARGIN) / r : 1; p.ia = p.a * k; p.ib = p.b * k; }   // pontos inflados pela folga
    const A = (k) => pts.find((p) => p.k === k);
    return { psi0, R0, L, midM, pts,
      nA: Math.max(1.5, A('nose').a), tB: Math.max(2, -A('tail').a), span: Math.max(3, Math.abs(A('wingL').b)),
      wA: (A('wingL').a + A('wingR').a) / 2, track: Math.max(0.6, Math.abs((gl.x - gr.x) * rx + (gl.z - gr.z) * rz) / 2) };
  }

  /* =====================================================================
     CINEMÁTICA DA MANOBRA (uma só função, usada na pré-visualização e na execução)
     st = { x, z, psi, phi, v, s, stage, t, done }
       x,z  = ponto médio do trem principal · psi = rumo (rad, horário, 0 = −Z)
       phi  = esterçamento da roda do nariz (rad, + = direita) · v = velocidade para trás (m/s)
       stage 0 = reta · 1 = giro · 2 = parar
     plan = { D (m de reta), delta (rad, + = nariz vira à direita = cauda à esquerda), psiT, abort }
     ===================================================================== */
  function adv(st, dt, plan, g) {
    let phiT = 0, vT = 0;
    if (plan.abort && st.stage < 2) st.stage = 2;
    if (st.stage === 0) {
      const rem = plan.D - st.s;
      if (rem <= 0.001) st.stage = plan.delta !== 0 ? 1 : 2;
      else vT = plan.delta !== 0 ? VMAX : Math.min(VMAX, Math.sqrt(2 * ADEC * 0.9 * rem) + 0.05);
    }
    if (st.stage === 1) {
      const e = plan.psiT - st.psi;
      if (Math.abs(e) < 0.01) st.stage = 2;
      else { phiT = -Math.sign(e) * PHI_MAX * cl(Math.abs(e) / 0.25, 0.10, 1); vT = VTURN; }
    }
    if (st.stage === 2) { phiT = 0; vT = 0; if (st.v < 0.02) { st.v = 0; st.done = true; return; } }
    st.v += cl(vT - st.v, -ADEC * dt, AACC * dt);
    st.phi += cl(phiT - st.phi, -PHI_RATE * dt, PHI_RATE * dt);
    const dpsi = -st.v * Math.tan(st.phi) / g.L * dt, pm = st.psi + dpsi / 2;   // em marcha à ré, roda do nariz à direita faz o nariz ir para a esquerda
    st.x += -Math.sin(pm) * st.v * dt; st.z += Math.cos(pm) * st.v * dt;
    st.psi += dpsi; st.s += st.v * dt; st.t += dt;
  }

  function nearby(plan, g) {
    const out = [], reach = plan.D + 40;
    if (typeof colliders === 'undefined') return out;
    for (const c of colliders) if (Math.hypot(c.x - g.R0.x, c.z - g.R0.z) < reach + Math.sqrt(c.r2)) out.push(c);
    return out;
  }
  function blockedAt(st, g, cand) {
    const fx = Math.sin(st.psi), fz = -Math.cos(st.psi), rx = Math.cos(st.psi), rz = Math.sin(st.psi);
    for (const p of g.pts) {
      const x = st.x + p.ia * fx + p.ib * rx, z = st.z + p.ia * fz + p.ib * rz;
      if (typeof waterAt === 'function' && waterAt(x, z, heightAt(x, z)) > -Infinity) return { x, z, name: 'a água' };
      for (const c of cand) if (hitCollider(c, { x, y: p.y, z })) return { x, z, name: c.name || 'um obstáculo' };
    }
    return null;
  }
  function simulate(plan, g) {
    const st = { x: g.R0.x, z: g.R0.z, psi: g.psi0, phi: 0, v: 0, s: 0, stage: 0, t: 0, done: false }, cand = nearby(plan, g);
    const path = [[st.x, st.z, st.psi]];
    let hit = blockedAt(st, g, cand), nxt = 0.2, n = 0;
    while (!st.done && n++ < 120 * 900) {
      adv(st, PHYS, plan, g);
      if (st.t >= nxt) { nxt += 0.2; path.push([st.x, st.z, st.psi]); if (!hit) hit = blockedAt(st, g, cand); }
    }
    path.push([st.x, st.z, st.psi]); if (!hit) hit = blockedAt(st, g, cand);
    return { path, T: st.t, dist: st.s, psiEnd: st.psi, hit, cand };
  }
  const mkPlan = (g) => { const delta = -U.turn * D2R; return { D: U.dist, delta, psiT: g.psi0 + delta, abort: false }; };

  /* =====================================================================
     MODELOS 3D: carrinho pequeno + pessoa que o empurra
     Eixo "para frente" do conjunto = −Z local (rotation.y = −rumo).
     ===================================================================== */
  let tug = null, bar = null, beacon = null, person = null, wheels = [], legs = [], upper = null, lampOn = null;
  const mat = (c, r = 0.7, o) => new THREE.MeshStandardMaterial(Object.assign({ color: c, roughness: r }, o || {}));
  function labelTexture() {
    const cv = document.createElement('canvas'); cv.width = 256; cv.height = 96; const c = cv.getContext('2d');
    c.fillStyle = '#ffc21a'; c.fillRect(0, 0, 256, 96); c.fillStyle = '#14181f'; c.font = '800 40px Arial, sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText('PUSHBACK', 128, 36);
    c.font = '700 24px Arial, sans-serif'; c.fillText('DFS · SOLO', 128, 72);
    const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; return t;
  }
  function buildActors() {
    const yel = mat(0xffc21a, 0.5), dark = mat(0x2b2f36, 0.8), blk = mat(0x14161a, 0.9), red = mat(0xd9352a, 0.6), gray = mat(0x8c9199, 0.5, { metalness: 0.3 });
    const box = (par, w, h, d, m, x, y, z) => { const o = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m); o.position.set(x, y, z); par.add(o); return o; };
    /* --- carrinho --- */
    tug = new THREE.Group();
    box(tug, 0.95, 0.14, 1.7, dark, 0, 0.30, 0);                    // plataforma
    box(tug, 0.84, 0.36, 0.92, yel, 0, 0.55, 0.25);                 // bloco de lastro
    box(tug, 0.70, 0.20, 0.50, dark, 0, 0.46, -0.55);               // bloco dianteiro
    box(tug, 1.0, 0.10, 0.07, red, 0, 0.30, -0.86);                 // para-choque
    const lab = new THREE.MeshStandardMaterial({ map: labelTexture(), roughness: 0.6 });
    for (const sx of [-1, 1]) { const l = new THREE.Mesh(new THREE.PlaneGeometry(0.88, 0.33), lab); l.position.set(sx * 0.425, 0.55, 0.25); l.rotation.y = sx * PI / 2; tug.add(l); }
    for (const sx of [-1, 1]) for (const z of [-0.6, 0.6]) {         // rodas
      const w = new THREE.Mesh(new THREE.CylinderGeometry(0.17, 0.17, 0.12, 14).rotateZ(PI / 2), blk); w.position.set(sx * 0.5, 0.17, z); tug.add(w); wheels.push(w);
    }
    for (const sx of [-1, 1]) {                                      // cabo de empurrar (na traseira)
      box(tug, 0.05, 0.64, 0.05, gray, sx * 0.34, 0.72, 0.85);
      const g = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, 0.2, 8).rotateZ(PI / 2), blk); g.position.set(sx * 0.24, 1.04, 0.85); tug.add(g);
    }
    { const t = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.022, 0.7, 8).rotateZ(PI / 2), gray); t.position.set(0, 1.04, 0.85); tug.add(t); }
    box(tug, 0.1, 0.1, 0.1, dark, 0.3, 0.76, -0.2);                  // base do giroflex
    beacon = new THREE.Mesh(new THREE.SphereGeometry(0.075, 10, 8), new THREE.MeshBasicMaterial({ color: 0xffb020 })); beacon.position.set(0.3, 0.86, -0.2); tug.add(beacon);
    lampOn = new THREE.MeshBasicMaterial({ color: 0xfff4c0 });
    for (const sx of [-1, 1]) box(tug, 0.16, 0.07, 0.04, lampOn, sx * 0.28, 0.5, -0.81);   // faróis
    /* --- barra de reboque (articulada na frente do carrinho; ao conectar, desce até a roda do nariz) --- */
    bar = new THREE.Group(); bar.position.set(0, 0.30, -0.85); tug.add(bar);
    box(bar, 0.06, 0.06, BAR, red, 0, 0, -BAR / 2);
    box(bar, 0.34, 0.05, 0.05, red, 0, 0, -BAR);
    for (const sx of [-1, 1]) { const f = box(bar, 0.04, 0.04, 0.36, red, sx * 0.1, 0, -BAR + 0.14); f.rotation.y = -sx * 0.4; }
    /* --- pessoa (pés na origem; olha para −Z; fica atrás do carrinho, com as mãos no cabo) --- */
    person = new THREE.Group();
    const pants = mat(0x24304a, 0.9), vest = mat(0xff7a00, 0.8), skin = mat(0xd9a47e, 0.8), hat = mat(0xffffff, 0.5), strip = mat(0xe8e8e8, 0.5);
    for (const sx of [-1, 1]) {                                      // pernas (pivô no quadril)
      const lg = new THREE.Group(); lg.position.set(sx * 0.1, 0.86, 0); person.add(lg); legs.push(lg);
      box(lg, 0.14, 0.82, 0.16, pants, 0, -0.41, 0); box(lg, 0.15, 0.09, 0.27, blk, 0, -0.78, -0.05);
    }
    upper = new THREE.Group(); upper.position.set(0, 0.86, 0); person.add(upper);
    box(upper, 0.40, 0.58, 0.22, vest, 0, 0.29, 0);
    box(upper, 0.41, 0.05, 0.23, strip, 0, 0.18, 0); box(upper, 0.41, 0.05, 0.23, strip, 0, 0.40, 0);
    { const h = new THREE.Mesh(new THREE.SphereGeometry(0.115, 12, 10), skin); h.position.set(0, 0.72, 0); upper.add(h); }
    { const c = new THREE.Mesh(new THREE.SphereGeometry(0.135, 12, 8, 0, PI * 2, 0, PI / 2), hat); c.position.set(0, 0.75, 0); upper.add(c); }
    for (const sx of [-1, 1]) {                                      // braços esticados até o cabo
      const a = new THREE.Group(); a.position.set(sx * 0.24, 0.52, 0); a.rotation.x = 1.12; upper.add(a);
      box(a, 0.09, 0.30, 0.09, vest, 0, -0.15, 0); box(a, 0.075, 0.30, 0.075, skin, 0, -0.45, 0);
      const hd = new THREE.Mesh(new THREE.SphereGeometry(0.05, 8, 6), skin); hd.position.set(0, -0.62, 0); a.add(hd);
    }
    upper.rotation.x = -0.16;                                        // inclinada para frente, empurrando
    person.position.set(0, 0, 1.47); tug.add(person);
    tug.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
    tug.visible = false; scene.add(tug);
  }
  function actorsShow(v) { if (v && !tug) buildActors(); if (tug) tug.visible = !!v; }

  const _t1 = new THREE.Vector3();
  function groundY() { _t1.copy(AV.pts.gearN).applyQuaternion(P.q); return P.pos.y + _t1.y - (AV.radius && AV.radius.N || 0.2); }
  function placeActors(t, dt) {
    if (!tug || !tug.visible) return;
    const U0 = S.U;
    tug.position.set(U0.x, groundY(), U0.z); tug.rotation.y = -U0.th;
    bar.rotation.x = S.barAng;
    beacon.visible = (t % 0.9) < 0.45;
    const sp = Math.abs(U0.v), amp = 0.5 * cl(sp / 1.2, 0, 1);       // passos e rodas acompanham a velocidade
    S.walk += PI * sp * dt / 0.7;
    legs[0].rotation.x = amp * Math.sin(S.walk); legs[1].rotation.x = -amp * Math.sin(S.walk);
    upper.rotation.x = -0.16 + 0.02 * amp * Math.sin(S.walk * 2); person.position.y = 0.02 * amp * Math.abs(Math.sin(S.walk));
    for (const w of wheels) w.rotation.x -= sp * dt / 0.17;
  }
  function drive(u, tx, tz, dt, spMax, finalHdg) {                   // leva o conjunto (carrinho + pessoa) até um ponto
    const dx = tx - u.x, dz = tz - u.z, d = Math.hypot(dx, dz);
    const want = finalHdg != null && d < 1.2 ? finalHdg : Math.atan2(dx, -dz), e = wrapPi(want - u.th);
    u.th += cl(e, -1.6 * dt, 1.6 * dt);
    const sp = Math.min(spMax, 0.5 + d * 0.9) * cl(1 - Math.abs(e) / 0.9, 0, 1), k = Math.min(d, sp * dt);
    if (d > 1e-6) { u.x += dx / d * k; u.z += dz / d * k; }
    u.v = dt > 0 ? k / dt : 0;
  }

  /* =====================================================================
     ESTADOS: approach → connect → push → release → leave → idle
     ===================================================================== */
  function sync() { if (window.DFS_SYS) DFS_SYS.set('push', busy()); }
  function setBar(txt, frac) {
    const b = el('pbBar'); if (!b) return;
    b.style.display = txt ? 'block' : 'none';
    if (txt) { if (el('pbT2').textContent !== txt) el('pbT2').textContent = txt; el('pbF').style.width = (100 * cl(frac, 0, 1)) + '%'; }
  }
  function start() {
    if (!gate(true)) return;
    let g; try { g = measure(); } catch (e) { return say('Pushback indisponível para esta aeronave'); }
    const plan = mkPlan(g), sim = simulate(plan, g);
    if (!(plan.D > 0.4 || Math.abs(U.turn) > 0.4)) return;
    if (sim.hit) return say('Obstáculo no caminho: ajuste a distância ou o giro');
    closeDlg();
    S.g = g; S.plan = plan; S.sim = sim; S.abortMsg = '';
    const fx = Math.sin(g.psi0), fz = -Math.cos(g.psi0), rx = Math.cos(g.psi0), rz = Math.sin(g.psi0);
    const Nx = g.R0.x + fx * g.L, Nz = g.R0.z + fz * g.L;
    S.C = { x: Nx + fx * TUG_C, z: Nz + fz * TUG_C };                // posição do carrinho já conectado (à frente do trem do nariz)
    S.W = { x: S.C.x + fx * 3.5, z: S.C.z + fz * 3.5 };              // ponto de alinhamento
    const sx = S.C.x + fx * 10 - rx * 8, sz = S.C.z + fz * 10 - rz * 8;   // vem de frente, pela esquerda
    S.U.x = sx; S.U.z = sz; S.U.th = Math.atan2(S.W.x - sx, -(S.W.z - sz)); S.U.v = 0;
    S.d0 = Math.hypot(S.W.x - sx, S.W.z - sz) + 3.5; S.wp = 0; S.t = 0; S.barAng = 0.45; S.walk = 0;
    if (!P.parking) P.parking = true;
    actorsShow(true); S.phase = 'approach'; sync();
    say('Carrinho de pushback a caminho…', 3.5);
  }
  function startPush() {
    S.st = { x: S.g.R0.x, z: S.g.R0.z, psi: S.g.psi0, phi: 0, v: 0, s: 0, stage: 0, t: 0, done: false };
    S.px = P.pos.x; S.pz = P.pos.z; S.phase = 'push'; S.t = 0;
    P.parking = false;                                               // freio solto durante a manobra
    say('Barra conectada · empurrando o avião (tecla 5: câmera livre)', 4);
  }
  function finishPush() {
    P.vel.x = 0; P.vel.z = 0; P.parking = true;
    const fin = ((typeof headingMag === 'function' ? headingMag() : 0));
    say((S.plan.abort ? (S.abortMsg || 'Pushback interrompido') : 'Pushback concluído') + ' · rumo ' + hdgTxt(fin) + ' · freio de estacionamento acionado', 4.5);
    S.phase = 'release'; S.t = 0;
  }
  function toLeave(msg) {
    if (msg) say(msg);
    const u = S.U, ang = S.st ? S.st.psi : S.g.psi0;                 // sai para a esquerda do avião
    S.leaveTo = { x: u.x - Math.cos(ang) * 60, z: u.z - Math.sin(ang) * 60 }; S.phase = 'leave'; S.t = 0; setBar(null); sync();
  }
  function cancel(msg) {
    if (S.phase === 'push') { S.plan.abort = true; S.abortMsg = msg || 'Pushback interrompido'; return; }
    if (S.phase === 'approach' || S.phase === 'connect') toLeave(msg || 'Pushback cancelado');
  }
  function reset() {                                                 // respawn, queda ou troca de tela: some com tudo na hora
    closeDlg(); S.phase = 'idle'; S.st = null; actorsShow(false); setBar(null); sync();
  }

  function frame(dt, t) {                                            // chamado a cada quadro em que o jogo está rodando
    if (S.phase === 'idle') return;
    if (P.crashed) return reset();
    const gs = Math.hypot(P.vel.x, P.vel.z);
    if ((S.phase === 'approach' || S.phase === 'connect') && (P.engine !== 'off' || !P.onGround || gs > 1.5)) return cancel('Pushback cancelado');
    const u = S.U;
    if (S.phase === 'approach') {
      S.t += dt;
      const tg = S.wp ? S.C : S.W;
      drive(u, tg.x, tg.z, dt, 3.0, S.wp ? S.g.psi0 + PI : null);
      if (!S.wp && Math.hypot(u.x - S.W.x, u.z - S.W.z) < 0.6) S.wp = 1;
      const aligned = S.wp && Math.hypot(u.x - S.C.x, u.z - S.C.z) < 0.12 && Math.abs(wrapPi(u.th - S.g.psi0 - PI)) < 0.06;
      if (aligned || S.t > 45) { u.x = S.C.x; u.z = S.C.z; u.th = S.g.psi0 + PI; u.v = 0; S.phase = 'connect'; S.t = 0; say('Conectando a barra de reboque…', 2.5); }
      setBar('Carrinho a caminho do trem do nariz…', 1 - Math.hypot(u.x - S.C.x, u.z - S.C.z) / S.d0);
    } else if (S.phase === 'connect') {
      S.t += dt; u.v = 0; S.barAng = 0.45 * (1 - ease(cl(S.t / 1.6, 0, 1)));
      setBar('Conectando a barra de reboque…', S.t / 1.6);
      if (S.t >= 1.6) startPush();
    } else if (S.phase === 'push') {
      const st = S.st, g = S.g, fx = Math.sin(st.psi), fz = -Math.cos(st.psi), w = st.psi + st.phi;
      u.x = st.x + fx * g.L + Math.sin(w) * TUG_C; u.z = st.z + fz * g.L - Math.cos(w) * TUG_C; u.th = w + PI; u.v = st.v; S.barAng = 0;
      const rem = Math.max(0, S.sim.T - st.t), un = U.unit, f = (m) => Math.round(un === 'ft' ? m * FT : m) + ' ' + un;
      setBar(S.plan.abort ? 'Parando o pushback…' : `Empurrando ${f(st.s)} / ${f(S.sim.dist)} · falta ${mmss(rem)}`, st.t / Math.max(0.1, S.sim.T));
    } else if (S.phase === 'release') {
      S.t += dt; u.v = 0; S.barAng = 0.45 * ease(cl(S.t / 1.2, 0, 1));
      setBar('Soltando a barra de reboque…', S.t / 1.2);
      if (S.t >= 1.2) toLeave();
    } else if (S.phase === 'leave') {
      S.t += dt; S.barAng = 0.45;
      drive(u, S.leaveTo.x, S.leaveTo.z, dt, 3.2, null);
      const ref = S.st ? S.st : { x: S.g.R0.x, z: S.g.R0.z };
      if (Math.hypot(u.x - ref.x, u.z - ref.z) > 24 || S.t > 20) { S.phase = 'idle'; actorsShow(false); sync(); return; }
    }
    placeActors(t, dt);
  }

  /* ---------- física: ao fim de cada passo do jogo, impõe a posição e o rumo da manobra ---------- */
  const UPV = new THREE.Vector3(0, 1, 0), _q = new THREE.Quaternion(), _qi = new THREE.Quaternion(), _o = new THREE.Vector3(), _w = new THREE.Vector3();
  function pushStep(dt) {
    if (P.crashed) return reset();
    if (!P.onGround) { S.plan.abort = true; S.abortMsg = 'Pushback interrompido'; }
    const st = S.st, g = S.g;
    adv(st, dt, S.plan, g);
    basis();
    const d = wrapPi(st.psi - Math.atan2(P.fwd.x, -P.fwd.z));        // corrige só o rumo (inclinação e arfagem ficam com a suspensão)
    if (d !== 0) { _q.setFromAxisAngle(UPV, -d); P.q.premultiply(_q).normalize(); basis(); }
    _o.copy(g.midM).applyQuaternion(P.q);                            // o trem principal fica exatamente em (st.x, st.z)
    P.pos.x = st.x - _o.x; P.pos.z = st.z - _o.z;
    P.vel.x = (P.pos.x - S.px) / dt; P.vel.z = (P.pos.z - S.pz) / dt; S.px = P.pos.x; S.pz = P.pos.z;
    wModel(_w).applyQuaternion(P.q); _w.y = 0;                       // zera só a rotação em torno da vertical
    _qi.copy(P.q).invert(); _w.applyQuaternion(_qi); P.w.set(-_w.z, _w.x, -_w.y);
    P.turnRate = 0; P.steer = st.phi;                                // a roda do nariz mostra o esterçamento do carrinho
    if (st.done) finishPush();
  }

  /* =====================================================================
     TELA (mesmas classes .fd da tela de abastecimento)
     ===================================================================== */
  function buildDlg() {
    const d = document.createElement('div'); d.id = 'pushDlg'; d.className = 'overlay dim hidden';
    d.innerHTML =
      '<div class="fd gs pb">' +
      '<div class="fd-h"><div><div class="fd-t">PUSHBACK</div><div class="fd-s">Carrinho com operador no solo · escolha a manobra</div></div><span class="fd-tag">BARRA DE REBOQUE</span><button id="pbX" class="gs-x" type="button">×</button></div>' +
      '<div class="pb-cols"><div>' +
        '<div class="fd-l pb-sec">DISTÂNCIA PARA TRÁS</div>' +
        '<div class="fd-row"><div class="fd-n"><b id="pbDist">0</b><span id="pbU">m</span></div><div class="fd-units" id="pbUnits"><button type="button" data-u="m" class="on">m</button><button type="button" data-u="ft">ft</button></div></div>' +
        '<input id="pbR" class="gs-r" type="range" min="0" max="' + MAX_D + '" step="1" value="30">' +
        '<div class="fd-sc" id="pbSc"></div>' +
        '<div class="fd-pre"><button type="button" data-d="-5">-5</button><button type="button" data-d="+5">+5</button><button type="button" data-d="15">15 m</button><button type="button" data-d="30">30 m</button><button type="button" data-d="50">50 m</button></div>' +
        '<div class="fd-l pb-sec">GIRO DA CAUDA</div>' +
        '<div class="fd-row"><div class="fd-n"><b id="pbTurn" class="pb-w">RETO</b><span id="pbTurnU"></span></div></div>' +
        '<input id="pbT" class="gs-r" type="range" min="-' + MAX_T + '" max="' + MAX_T + '" step="5" value="0">' +
        '<div class="fd-sc"><span>← CAUDA ESQ.</span><span>RETO</span><span>CAUDA DIR. →</span></div>' +
        '<div class="fd-pre"><button type="button" data-t="-90">← 90°</button><button type="button" data-t="-45">← 45°</button><button type="button" data-t="0">RETO</button><button type="button" data-t="45">45° →</button><button type="button" data-t="90">90° →</button></div>' +
      '</div><div class="pb-prev"><small>PRÉ-VISUALIZAÇÃO</small><canvas id="pbPrev"></canvas></div></div>' +
      '<div class="fd-st"><div>PERCURSO<b id="pbPerc">-</b></div><div>RUMO ATUAL<b id="pbH0">-</b></div><div>RUMO FINAL<b class="y" id="pbH1">-</b></div><div>TEMPO<b id="pbTime">-</b></div><div>CAMINHO<b id="pbPath">-</b></div></div>' +
      '<div class="fd-s gs-hint" id="pbHint"></div>' +
      '<div class="fd-act"><button type="button" id="pbC">CANCELAR</button><button type="button" class="gs-go" id="pbGo">INICIAR PUSHBACK →</button></div>' +
      '</div>';
    document.body.appendChild(d);
    el('pbR').addEventListener('input', () => { U.dist = +el('pbR').value; render(); });
    el('pbT').addEventListener('input', () => { U.turn = +el('pbT').value; render(); });
    el('pbUnits').querySelectorAll('[data-u]').forEach((b) => b.addEventListener('click', () => { U.unit = b.dataset.u; render(); }));
    d.querySelectorAll('[data-d]').forEach((b) => b.addEventListener('click', () => {
      const q = b.dataset.d, st = U.unit === 'ft' ? 15 / FT : 5;
      U.dist = cl(q === '-5' ? U.dist - st : q === '+5' ? U.dist + st : +q, 0, MAX_D); render();
    }));
    d.querySelectorAll('[data-t]').forEach((b) => b.addEventListener('click', () => { U.turn = +b.dataset.t; render(); }));
    el('pbX').addEventListener('click', closeDlg); el('pbC').addEventListener('click', closeDlg); el('pbGo').addEventListener('click', start);
    window.addEventListener('resize', () => { if (S.dlg) render(); });
  }
  function buildBar() {
    const b = document.createElement('div'); b.id = 'pbBar';
    b.innerHTML = '<div id="pbT2"></div><button id="pbBX" type="button" title="Cancelar">×</button><div class="pb-bk"><i id="pbF"></i></div>';
    el('hud').appendChild(b);
    el('pbBX').addEventListener('click', () => cancel('Pushback cancelado'));
  }

  function gate(silentBusy) {
    if (typeof state !== 'undefined' && state !== 'play') return false;
    if (P.crashed) return false;
    if (busy()) { if (!silentBusy) say('Pushback em andamento — toque no × da barra para cancelar'); return false; }
    if (S.phase === 'leave') { say('Aguarde o carrinho se afastar'); return false; }
    if (typeof FUEL !== 'undefined' && FUEL.busy && FUEL.busy()) { say('Aguarde o fim do abastecimento'); return false; }
    if (window.DFS_GS && DFS_GS.busy()) { say('Aguarde o fim do embarque'); return false; }
    if (!P.onGround || Math.hypot(P.vel.x, P.vel.z) > 1.0) { say('Pare o avião no solo para usar o pushback'); return false; }
    if (P.engine !== 'off') { say('Corte o motor (I) para usar o pushback'); return false; }
    if (typeof runwayAt === 'function' && runwayAt(P.pos.x, P.pos.z)) { say('Saia da pista para usar o pushback'); return false; }
    let near = Infinity; for (const a of airports) near = Math.min(near, Math.hypot(a.x - P.pos.x, a.z - P.pos.z));
    if (near > 1500) { say('Leve o avião a um aeródromo para usar o pushback'); return false; }
    return true;
  }
  function openDlg() {
    if (!gate(false)) return;
    try { S.g = measure(); } catch (e) { return say('Pushback indisponível para esta aeronave'); }
    S.dlg = true; if (typeof keys !== 'undefined') keys.clear();
    if (typeof FUEL !== 'undefined') FUEL.dlg = true;                // mesmo bloqueio de comandos das outras telas
    el('pushDlg').classList.remove('hidden'); render();
  }
  function closeDlg() {
    if (!S.dlg) return;
    S.dlg = false; el('pushDlg').classList.add('hidden');
    if (typeof FUEL !== 'undefined') FUEL.dlg = false;
  }

  function render() {
    const g = S.g; if (!g || !S.dlg) return;
    const un = U.unit, num = (m) => Math.round(un === 'ft' ? m * FT : m), has = U.dist > 0.4 || Math.abs(U.turn) > 0.4;
    const sim = has ? simulate(mkPlan(g), g) : null; S.sim = sim;
    // distância
    el('pbDist').textContent = num(U.dist); el('pbU').textContent = un;
    const rr = el('pbR'), pct = U.dist / MAX_D * 100; rr.value = String(U.dist);
    rr.style.background = 'linear-gradient(90deg,#ffcf4a 0 ' + pct + '%,rgba(255,255,255,.1) ' + pct + '% 100%)';
    el('pbSc').innerHTML = [0, 25, 50, 75, 100].map((v, i) => '<span>' + num(v) + (i === 4 ? ' ' + un : '') + '</span>').join('');
    el('pbUnits').querySelectorAll('[data-u]').forEach((b) => b.classList.toggle('on', b.dataset.u === un));
    // giro
    const tt = el('pbT'), p1 = (U.turn + MAX_T) / (2 * MAX_T) * 100, lo = Math.min(50, p1), hi = Math.max(50, p1); tt.value = String(U.turn);
    tt.style.background = 'linear-gradient(90deg,rgba(255,255,255,.1) 0 ' + lo + '%,#ffcf4a ' + lo + '% ' + hi + '%,rgba(255,255,255,.1) ' + hi + '% 100%)';
    el('pbTurn').textContent = U.turn === 0 ? 'RETO' : Math.abs(U.turn) + '°';
    el('pbTurnU').textContent = U.turn === 0 ? '' : U.turn < 0 ? 'cauda à esquerda' : 'cauda à direita';
    // estatísticas
    const h0 = typeof headingMag === 'function' ? headingMag() : 0, ok = !!sim && !sim.hit;
    el('pbPerc').textContent = sim ? num(sim.dist) + ' ' + un : '-';
    el('pbH0').textContent = hdgTxt(h0);
    el('pbH1').textContent = sim ? hdgTxt(h0 + (sim.psiEnd - g.psi0) / D2R) : '-';
    el('pbTime').textContent = sim ? mmss(sim.T) : '-';
    const pe = el('pbPath'); pe.textContent = !sim ? '-' : sim.hit ? 'BLOQUEADO' : 'LIVRE'; pe.className = !sim ? '' : sim.hit ? 'pb-no' : 'pb-ok';
    const hint = el('pbHint'), go = el('pbGo');
    if (!sim) { hint.textContent = 'Escolha a distância ou o giro da cauda para iniciar.'; hint.className = 'fd-s gs-hint'; }
    else if (sim.hit) { hint.textContent = 'OBSTÁCULO no caminho (' + sim.hit.name + '). Reduza a distância ou mude o giro.'; hint.className = 'fd-s gs-hint gs-bad'; }
    else { hint.textContent = 'O carrinho conecta a barra no trem do nariz e empurra o avião. Motor desligado; o freio é solto durante a manobra.'; hint.className = 'fd-s gs-hint'; }
    go.disabled = !ok; go.textContent = !sim ? 'ESCOLHA UMA MANOBRA' : sim.hit ? 'CAMINHO BLOQUEADO' : 'INICIAR PUSHBACK →';
    drawPrev(sim, g);
  }

  function drawPrev(sim, g) {
    const cv = el('pbPrev'), r = cv.getBoundingClientRect(); if (!r.width || !r.height) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2), W = r.width, H = r.height;
    if (cv.width !== Math.round(W * dpr) || cv.height !== Math.round(H * dpr)) { cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr); }
    const c = cv.getContext('2d'); c.setTransform(dpr, 0, 0, dpr, 0, 0); c.clearRect(0, 0, W, H);
    const fx = Math.sin(g.psi0), fz = -Math.cos(g.psi0), rx = Math.cos(g.psi0), rz = Math.sin(g.psi0);
    const uw = (x, z) => { const dx = x - g.R0.x, dz = z - g.R0.z; return [dx * rx + dz * rz, dx * fx + dz * fz]; };   // referencial do avião no início: u = direita, w = frente
    const pts = sim ? sim.path : [[g.R0.x, g.R0.z, g.psi0]];
    let u0 = 1e9, u1 = -1e9, w0 = 1e9, w1 = -1e9;
    for (const p of pts) { const [u, w] = uw(p[0], p[1]); u0 = Math.min(u0, u); u1 = Math.max(u1, u); w0 = Math.min(w0, w); w1 = Math.max(w1, w); }
    const M = Math.max(g.nA, g.tB, g.span) + 1.5; u0 -= M; u1 += M; w0 -= M; w1 += M;
    const k = Math.min(W / (u1 - u0), H / (w1 - w0), 16), cx = W / 2 - (u0 + u1) / 2 * k, cy = H / 2 + (w0 + w1) / 2 * k, X = (u) => cx + u * k, Y = (w) => cy - w * k;
    c.strokeStyle = 'rgba(255,255,255,.06)'; c.lineWidth = 1; c.beginPath();   // grade de 10 m
    for (let u = Math.ceil((-cx / k) / 10) * 10; X(u) < W; u += 10) { c.moveTo(X(u), 0); c.lineTo(X(u), H); }
    for (let w = Math.ceil(((cy - H) / k) / 10) * 10; Y(w) > 0; w += 10) { c.moveTo(0, Y(w)); c.lineTo(W, Y(w)); }
    c.stroke();
    if (sim) for (const o of sim.cand) {                                      // obstáculos próximos
      const q = [[1, 1], [1, -1], [-1, -1], [-1, 1]].map(([a, b]) => uw(o.x + o.fx * o.hu * a + o.rx * o.hv * b, o.z + o.fz * o.hu * a + o.rz * o.hv * b));
      c.beginPath(); q.forEach((p, i) => (i ? c.lineTo(X(p[0]), Y(p[1])) : c.moveTo(X(p[0]), Y(p[1])))); c.closePath();
      c.fillStyle = 'rgba(160,175,195,.22)'; c.fill(); c.strokeStyle = 'rgba(160,175,195,.5)'; c.stroke();
    }
    const plane = (x, z, psi, fill, al) => {                                  // silhueta do avião vista de cima, em metros
      const [u, w] = uw(x, z); c.save(); c.translate(X(u), Y(w)); c.rotate(psi - g.psi0); c.scale(k, k); c.globalAlpha = al; c.fillStyle = fill;
      c.beginPath(); [[0, g.nA], [0.5, g.nA - 1], [0.45, -g.tB + 1.4], [0.14, -g.tB], [-0.14, -g.tB], [-0.45, -g.tB + 1.4], [-0.5, g.nA - 1]].forEach(([b, a], i) => (i ? c.lineTo(b, -a) : c.moveTo(b, -a))); c.closePath(); c.fill();
      c.fillRect(-g.span, -(g.wA + 0.75), g.span * 2, 1.5); c.fillRect(-g.span * 0.3, -(-g.tB + 1.25), g.span * 0.6, 0.9);
      c.fillStyle = '#0b1222'; for (const sx of [-1, 1]) { c.beginPath(); c.arc(sx * g.track, 0, 0.18, 0, PI * 2); c.fill(); } c.beginPath(); c.arc(0, -g.L, 0.18, 0, PI * 2); c.fill();
      c.restore();
    };
    const last = pts[pts.length - 1];
    plane(pts[0][0], pts[0][1], pts[0][2], '#3fa4ff', 0.55);
    if (sim) {
      c.beginPath(); pts.forEach((p, i) => { const [u, w] = uw(p[0], p[1]); i ? c.lineTo(X(u), Y(w)) : c.moveTo(X(u), Y(w)); });
      c.setLineDash([5, 4]); c.strokeStyle = '#ffcf4a'; c.lineWidth = 2; c.stroke(); c.setLineDash([]);
      plane(last[0], last[1], last[2], sim.hit ? '#ff5a4e' : '#ffcf4a', 0.9);
      if (sim.hit) { const [u, w] = uw(sim.hit.x, sim.hit.z); c.strokeStyle = '#ff5a4e'; c.lineWidth = 2.5; c.beginPath(); c.arc(X(u), Y(w), 7, 0, PI * 2); c.moveTo(X(u) - 5, Y(w) - 5); c.lineTo(X(u) + 5, Y(w) + 5); c.moveTo(X(u) + 5, Y(w) - 5); c.lineTo(X(u) - 5, Y(w) + 5); c.stroke(); }
    }
  }

  /* =====================================================================
     LIGAÇÕES COM O RESTO DO JOGO (wrappers; nada nos arquivos originais é reescrito)
     ===================================================================== */
  function wrap(name, fn) {                                          // envolve função global do jogo (declarada com "function")
    const orig = window[name]; if (typeof orig !== 'function' || orig.__pb) return;
    const w = function () { return fn.call(this, orig, arguments); }; w.__pb = true; window[name] = w;
  }
  wrap('physicsStep', function (orig, a) {
    const r = orig.apply(this, a);
    if (S.phase === 'push') { try { pushStep(a[0]); } catch (e) { console.error('[pushback]', e); reset(); } }
    return r;
  });
  wrap('fuelUpdate', function (orig, a) {
    const r = orig.apply(this, a);
    try { frame(a[0], a[1]); } catch (e) { console.error('[pushback]', e); reset(); }
    return r;
  });
  wrap('respawn', function (orig, a) { reset(); return orig.apply(this, a); });
  wrap('toggleEngine', function (orig, a) { if (busy()) return say('Aguarde o fim do pushback'); return orig.apply(this, a); });
  if (window.DFS_ACT && typeof DFS_ACT.fuel === 'function') { const f0 = DFS_ACT.fuel; DFS_ACT.fuel = function () { if (busy()) return say('Aguarde o fim do pushback'); return f0.apply(this, arguments); }; }
  if (window.DFS_GS && typeof DFS_GS.open === 'function') { const o0 = DFS_GS.open; DFS_GS.open = function () { if (busy()) return say('Aguarde o fim do pushback'); return o0.apply(this, arguments); }; }
  if (typeof window.DFS_UI === 'function') { const u1 = window.DFS_UI; window.DFS_UI = () => Object.assign(u1(), { push: busy() }); }   // acende o botão PUSHBACK enquanto a manobra roda
  window.addEventListener('keydown', (e) => {                        // fase de captura: roda antes das teclas do jogo
    if (S.dlg && e.code === 'Escape') { e.stopImmediatePropagation(); e.preventDefault(); closeDlg(); return; }
    if (e.code === 'KeyB' && busy()) { e.stopImmediatePropagation(); say('Pushback em andamento — o freio é solto pelo carrinho'); }
  }, true);

  window.DFS_PUSH = {
    open: openDlg, close: closeDlg, busy, cancel, reset,
    label: () => (S.phase === 'push' && S.st ? Math.round(S.st.s) + ' m' : busy() ? 'ATIVO' : 'OFF'),
    _t: { adv, simulate, measure, S, U }   // uso interno (testes)
  };
  buildDlg(); buildBar();
})();
