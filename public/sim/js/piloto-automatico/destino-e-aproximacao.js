'use strict';
/* destino do plano de voo e aeroporto de aproximação */
function navDest() {
  const N = window.DFS_NAV; if (!N) return null; let best = null, bd = 6000;
  for (const a of airports) { const d = Math.hypot(a.x - N.x, a.z - N.z); if (d < bd) { bd = d; best = a; } }
  return best ? { ap: best, N } : null;
}
/* APROXIMAÇÃO — procedimento em T (padrão RNAV/GNSS) com rampa de 3° até a zona de toque:
   IAF (3 NM ao lado) → perna base → IF → final no localizador → FAF (interceptação da rampa por baixo) → mínimos (200 ft) → cabeceira.
   Referencial: s = distância antes da cabeceira (m, + = na final), x = desvio do eixo (m, + = direita de quem pousa). */
const NM = 1852;
/* PARÂMETROS DO PROCEDIMENTO (ajuste aqui). Entre parênteses, o valor antigo. */
const APPR_AGL = 1300;       // altura da plataforma (IAF/IF) sobre a cabeceira, em ft (1600). Menor = final mais curta
const APPR_INT = 2 * NM;     // segmento intermediário IF→FAF (3 NM)
const APPR_OFF = 2.5 * NM;   // afastamento lateral do IAF (3 NM)
const APPR_ICPT = 30;        // ângulo máximo de interceptação do eixo da final, em graus (45)
const APPR_RATE = 3;         // taxa de curva na aproximação, °/s: curva-padrão "rate 1" (antes: inclinação máxima do AP)
const APPR_WIND_W = 2.5;     // km "equivalentes" por nó de vento de proa ao escolher a cabeceira (8)
const APPR_SPD = { c172: { ini: 90, fin: 70 }, pa46: { ini: 120, fin: 85 } };   // final ≈ 1,3 × Vs0 (Vs0 ≈ 63 kt no modelo, ~61 KIAS no POH)
const apprAim = (ap) => Math.min(300, ap.len * 0.3);   // ponto de visada = posição do PAPI
const apprXZ = (ap, dir, s, x) => { const u = dir * (-ap.len / 2 - s), v = dir * x; return [ap.x + ap.fx * u + ap.rx * v, ap.z + ap.fz * u + ap.rz * v]; };
const apprCrs = (ap, dir) => ((Math.atan2(dir * ap.fx, -dir * ap.fz) / DEG) + 360 + MAGVAR) % 360;
const apprGsAlt = (ap, s) => (ap.elev + (s + apprAim(ap)) * TAN3) * FT;
function terrMax(x0, z0, x1, z1, half) {   // ponto mais alto (ft) num corredor entre dois pontos
  const dx = x1 - x0, dz = z1 - z0, L = Math.hypot(dx, dz), n = Math.max(1, Math.ceil(L / 250)), nx = -dz / (L || 1), nz = dx / (L || 1);
  let m = -1e9;
  for (let i = 0; i <= n; i++) for (const o of [-half, -half / 2, 0, half / 2, half]) m = Math.max(m, surfaceAt(x0 + dx * i / n + nx * o, z0 + dz * i / n + nz * o));
  return m * FT;
}
function apprPlan(ap, dir) {   // altitude de plataforma e posições do FAF / IF para uma cabeceira
  const elevFt = ap.elev * FT;
  let plat = Math.ceil((elevFt + APPR_AGL) / 100) * 100, sFaf = 5 * NM, sIf = 8 * NM;
  for (let k = 0; k < 3; k++) {   // garante 1000 ft sobre o relevo nos segmentos inicial e intermediário
    sFaf = Math.max(4 * NM, (plat / FT - ap.elev) / TAN3 - apprAim(ap)); sIf = sFaf + APPR_INT;
    const a = apprXZ(ap, dir, sIf, -APPR_OFF), b = apprXZ(ap, dir, sIf, APPR_OFF), i = apprXZ(ap, dir, sIf, 0), f = apprXZ(ap, dir, sFaf, 0);
    const need = Math.ceil((Math.max(terrMax(...a, ...b, 900), terrMax(...i, ...f, 900)) + 1000) / 100) * 100;
    if (need <= plat) break;
    plat = need;
  }
  let clear = 1e9;   // folga da rampa sobre o relevo na final (ft)
  for (let s = 600; s <= sFaf; s += 250) { const [x, z] = apprXZ(ap, dir, s, 0); clear = Math.min(clear, apprGsAlt(ap, s) - surfaceAt(x, z) * FT); }
  return { plat, sFaf, sIf, clear };
}
/* Por onde entrar no procedimento, a partir da posição atual (s = distância antes da cabeceira, x = desvio do eixo, altFt = altitude):
   FINAL = intercepta o eixo direto (avião dentro da cunha de APPR_ICPT° atrás do IF); BASE = pula o IAF e vai direto à perna base;
   IAF   = procedimento completo (avião atrás/ao lado da pista, alto demais, ou com relevo no caminho). */
function apprEntryPhase(ap, dir, plan, s, x, altFt) {
  if (altFt > plan.plat + Math.max(0, s - plan.sFaf) * FT * TAN3 + 300) return 'IAF';   // acima da linha de descida de 3° até o FAF
  const kind = s - Math.abs(x) / Math.tan(APPR_ICPT * DEG) >= plan.sIf ? 'FINAL' : s >= plan.sIf + 1500 ? 'BASE' : 'IAF';
  if (kind === 'IAF') return kind;
  const [ix, iz] = apprXZ(ap, dir, plan.sIf, 0);
  if (terrMax(P.pos.x, P.pos.z, ix, iz, 900) + 1000 > plan.plat) return 'IAF';   // relevo no caminho até o IF
  return kind;
}
function apprPick(dest) {
  const D = navDest(); let ap = dest || (D && D.ap);
  if (!ap) { let bd = 40000; for (const a of airports) { const d = Math.hypot(a.x - P.pos.x, a.z - P.pos.z); if (d < bd) { bd = d; ap = a; } } }
  if (!ap) { toast('APPR: nenhum aeroporto por perto (40 km)'); return false; }
  // cabeceira em uso: contra o vento e com a final livre de relevo; com vento calmo, a que exige menos voo
  const want = D && D.ap === ap && D.N.rwy ? (D.N.rwy === ap.numA ? 1 : D.N.rwy === ap.numB ? -1 : 0) : 0;   // cabeceira escolhida no plano de voo
  const opt = [1, -1].map((dir) => {
    const plan = apprPlan(ap, dir), head = -(wind.x * ap.fx + wind.z * ap.fz) * dir * KT;
    const [u, v] = localUV(ap, P.pos.x, P.pos.z), s = -ap.len / 2 - dir * u, x = dir * v;
    const est = Math.abs(wrapDeg(trackMag() - apprCrs(ap, dir))) < 45 && s > 3000 && Math.abs(x) < 400 + s * 0.12;   // já estabilizado nesta final
    const entry = apprEntryPhase(ap, dir, plan, s, x, apAlt());
    let score = (entry === 'IAF' ? Math.hypot(Math.abs(x) - APPR_OFF, s - plan.sIf) + APPR_OFF : Math.hypot(s - plan.sIf, x)) / 1000;   // km até entrar na final
    if (head < -5) score += 1000 - head;                    // vento de cauda acima de 5 kt: evitar
    else if (Math.abs(head) >= 3) score -= head * APPR_WIND_W;
    if (plan.clear < 150) score += 500;                     // relevo próximo demais da rampa
    if (want && dir !== want) score += 1e6;                 // a pista do plano de voo manda (a decisão sobre vento de cauda é do piloto)
    if (est && head >= -5 && plan.clear >= 150) score -= 300;
    return { dir, plan, score, s, x, est, entry };
  }).sort((a, b) => a.score - b.score)[0];
  const { dir, plan, s, x, est, entry } = opt;
  AP.apprAp = ap; AP.apprDir = dir; AP.gsCap = false; AP.apprAlt = plan.plat; AP.apprPlan = plan; AP.apprSide = x >= 0 ? 1 : -1; AP.apprMin = false; AP.apprVsI = 0; AP.apprSafe = null; AP.apprT = 0; AP.apprTgt = null; AP.apprEntry = Math.round(apAlt() / 100) * 100; AP.apprRwy = apprRw();
  if (want) { const hw = -(wind.x * ap.fx + wind.z * ap.fz) * dir * KT; if (hw < -8) toast(`APPR: pista ${apprRw()} do plano com vento de cauda de ${Math.round(-hw)} kt`, 6); }
  const direct = est && apAlt() <= apprGsAlt(ap, s) + 300;
  AP.apprPh = direct ? 'FINAL' : entry; AP.apprEt = 0; AP.apprFlyBy = false;
  if (plan.clear < 150) toast('APPR: atenção, relevo alto próximo da rampa', 5);
  return true;
}
function apprGeo() {   // d = distância até a cabeceira (m), xte = desvio do eixo da pista (m, + = direita), crs = rumo magnético da final
  const ap = AP.apprAp; if (!ap) return null;
  const [u, v] = localUV(ap, P.pos.x, P.pos.z), dir = AP.apprDir;
  return { ap, d: -ap.len / 2 - dir * u, xte: dir * v, crs: apprCrs(ap, dir), elevFt: ap.elev * FT };
}
const apprRw = () => AP.apprDir > 0 ? AP.apprAp.numA : AP.apprAp.numB;
function apprSpeed(kt) { const S = apSpec(); if (AP.apprSpd && AP.apprTgt !== kt) { AP.apprTgt = kt; AP.iasSel = clamp(kt, S.spdMin, S.spdMax); } }
function apGoAround(why) {   // arremetida: potência máxima, sobe no rumo da pista até a plataforma e repete o procedimento
  AP.apprPh = 'GA'; AP.gsCap = false; AP.apprMin = false; AP.apprVsI = 0; AP.spd = false; AP.apprSpd = false; P.thr = 1; P.flapSel = Math.min(P.flapSel, 1);
  toast(`ARREMETIDA: ${why}`, 5);
}
function apprFly(dt, A) {   // sequencia os segmentos e devolve rolamento e razão vertical desejados
  const S = apSpec(), V = APPR_SPD[curAc] || APPR_SPD.c172, plan = AP.apprPlan, ap = A.ap, dir = AP.apprDir;
  const alt = apAlt(), agl = alt - A.elevFt, armed = AP.appr, managed = armed || AP.vert === 'VNAV', gsMs = Math.max(20, Math.hypot(P.vel.x, P.vel.z));
  const bkLim = clamp(Math.atan(gsMs * APPR_RATE * DEG / G) / DEG, 10, S.bank);   // curva-padrão: C172 ≈ 14°, Meridian ≈ 18°
  const bankTo = (course) => clamp(wrapDeg(course - trackMag()) * 1.5, -bkLim, bkLim);
  const flyBy = (dl) => gsMs / (APPR_RATE * DEG) * Math.tan(Math.min(dl, 120) * DEG / 2) + gsMs * 2;   // antecipação de curva fly-by: R·tan(Δ/2) + 2 s de atraso
  const brgTo = (x, z) => ((Math.atan2(x - P.pos.x, -(z - P.pos.z)) / DEG) + 360 + MAGVAR) % 360;
  const levelVs = (tgt) => clamp((tgt - alt) * 4, -S.vsAlt, S.vsAlt);
  let bkT = 0, vsT = 0;
  if (AP.apprPh === 'IAF' && !AP.apprOrbit && (AP.apprEt = (AP.apprEt || 0) - dt) <= 0) {   // 1×/s: se já dá para entrar direto, pula o IAF
    AP.apprEt = 1;
    const e = apprEntryPhase(ap, dir, plan, A.d, A.xte, alt);
    if (e !== 'IAF') {
      AP.apprPh = e; AP.apprSide = A.xte >= 0 ? 1 : -1; AP.apprSafe = null; AP.apprFlyBy = false;
      if (e === 'BASE' && managed) P.flapSel = Math.max(P.flapSel, 1);
      toast(e === 'FINAL' ? `APPR: interceptando a final direto · pista ${apprRw()}` : `APPR: entrada direta na perna base · pista ${apprRw()}`, 4);
    }
  }
  if (AP.apprPh === 'IAF' || AP.apprPh === 'BASE') {
    const iaf = AP.apprPh === 'IAF', [wx_, wz_] = apprXZ(ap, dir, plan.sIf, iaf ? AP.apprSide * APPR_OFF : 0), dist = Math.hypot(wx_ - P.pos.x, wz_ - P.pos.z);
    if (AP.apprSafe === null || (AP.apprT -= dt) <= 0) { AP.apprT = 1; const k = Math.min(1, 20000 / (dist || 1)); AP.apprSafe = Math.ceil((terrMax(P.pos.x, P.pos.z, P.pos.x + (wx_ - P.pos.x) * k, P.pos.z + (wz_ - P.pos.z) * k, 600) + 1000) / 100) * 100; }
    const far = dist > 25000, tgt = Math.max(plan.plat, AP.apprSafe, far ? AP.apprEntry : 0), high = managed && alt > plan.plat + 300;
    if (iaf) {
      if (high && dist < 2500) {   // alto demais: órbita de descida sobre o IAF
        if (!AP.apprOrbit) { AP.apprOrbit = true; toast(`APPR: descendo em órbita no IAF até ${plan.plat} ft`, 4); }
      }
      if (AP.apprOrbit) {
        const R = 1400, radial = brgTo(wx_, wz_) + 180, turn = AP.apprSide;
        bkT = bankTo(radial + turn * (90 + clamp((dist - R) / 12, -60, 80)));
        if (!high) AP.apprOrbit = false;
      } else bkT = bankTo(brgTo(wx_, wz_));
      if (!AP.apprOrbit && !high && dist < Math.max(900, flyBy(Math.abs(wrapDeg(apprCrs(ap, dir) - AP.apprSide * 90 - trackMag()))))) { AP.apprPh = 'BASE'; AP.apprSafe = null; if (managed) P.flapSel = Math.max(P.flapSel, 1); toast(`APPR: IAF · perna base · flaps ${AC.FLAPS[1]}°`, 4); }
    } else {
      const lead = flyBy(Math.abs(wrapDeg(A.crs - trackMag())));   // início da curva fly-by para a final
      bkT = bankTo(apprCrs(ap, dir) - AP.apprSide * 90 + clamp((A.d - plan.sIf) / 25, -35, 35) * AP.apprSide);
      if (Math.abs(A.xte) < lead) { AP.apprPh = 'FINAL'; AP.apprFlyBy = true; toast(`APPR: curva para a final · pista ${apprRw()}`, 4); }
    }
    if (!far) apprSpeed(V.ini);   // longe do aeródromo mantém velocidade e altitude de cruzeiro
    let tA = AP.apprOrbit || AP.apprPh === 'IAF' ? tgt : Math.max(plan.plat, AP.apprSafe || 0);
    if (iaf && !AP.apprOrbit) { const base = Math.max(plan.plat, AP.apprSafe), pathA = base + Math.max(0, dist - 2500) * FT * TAN3; tA = Math.max(base, Math.min(Math.max(base, AP.apprEntry), pathA)); }   // descida em rampa de 3° até a plataforma no IAF (início da descida calculado, como no VNAV)
    vsT = alt > tA + 100 && !AP.apprOrbit ? clamp(-gsMs * TAN3 * FPM + (tA - alt) * 1.5, -S.vs, 0) : levelVs(tA);
  } else if (AP.apprPh === 'FINAL') {
    // interceptação: no máximo APPR_ICPT°, com antecipação de 2 s; logo após a perna base (fly-by) deixa a curva fechar até o eixo
    const sg = A.xte >= 0 ? 1 : -1, close = sg * wrapDeg(A.crs - trackMag());   // close = ângulo (°) já fechando para o eixo
    if (AP.apprFlyBy && close < APPR_ICPT + 5) AP.apprFlyBy = false;
    const lagM = gsMs * Math.sin(clamp(close, 0, 90) * DEG) * 2;
    const icpt = clamp(Math.atan2(Math.max(0, Math.abs(A.xte) - lagM), clamp(gsMs * 12, 350, 900)) / DEG, 0, AP.apprFlyBy ? 90 : APPR_ICPT);
    bkT = bankTo(A.crs - sg * icpt);
    const gsAlt = apprGsAlt(ap, A.d), err = gsAlt - alt;
    if (managed && !AP.gsCap && Math.abs(A.xte) < 500 && err <= 60 && err > -300 && A.d > 1500) { AP.gsCap = true; apprSpeed(A.d < plan.sFaf ? V.fin : V.ini); toast('Rampa 3° capturada', 4); }
    if (managed && AP.gsCap) {   // configuração por distância na rampa: flaps intermediários ~1 NM antes do FAF, final no FAF
      if (A.d < plan.sFaf + 3 * NM && window.DFS_GEAR && DFS_GEAR.available() && DFS_GEAR.pos() < 0.98 && DFS_GEAR.sel() === false && P.ias * KT <= AC.gearRetract.vlo) DFS_GEAR.set(true);   // V12.2: trem na aproximação
      if (A.d < plan.sFaf + NM && P.flapSel < 1) { P.flapSel = 1; toast(`Flaps ${AC.FLAPS[1]}°`, 3); }
      if (A.d < plan.sFaf) { apprSpeed(V.fin); if (P.flapSel < 2) { P.flapSel = 2; toast(`Flaps ${AC.FLAPS[2]}° · velocidade de final ${V.fin} kt`, 3); } } else apprSpeed(V.ini);
    }
    if (AP.gsCap) {
      AP.apprVsI = clamp(AP.apprVsI + err * 0.3 * dt, -250, 250);
      vsT = clamp(-gsMs * TAN3 * FPM + err * 5 + AP.apprVsI, -1200, 300);
    } else {
      vsT = levelVs(A.d > 25000 ? Math.max(plan.plat, AP.apprEntry) : Math.min(plan.plat, Math.max(gsAlt, A.elevFt + 1000)));
      if (A.d < 25000) apprSpeed(A.d < plan.sFaf + NM ? V.fin + 10 : V.ini);
      if (!managed) {
        vsT = levelVs(A.d > 25000 ? Math.max(plan.plat, AP.apprEntry) : plan.plat);   // sem APPR/VNAV não desce abaixo da plataforma
        if (A.d < plan.sFaf + NM && !AP.apprFafMsg) { AP.apprFafMsg = true; toast('Chegando ao FAF: ligue VNAV ou APPR para descer até a cabeceira', 8); }
      } else if (err < -300 && A.d < plan.sFaf) apGoAround('alto demais para a rampa');
    }
    if (!AP.apprMin && AP.gsCap && agl <= 200) {   // mínimos: só continua se estiver estabilizado
      AP.apprMin = true;
      if (Math.abs(A.xte) > ap.wid || Math.abs(err) > 80) apGoAround('não estabilizado nos mínimos');
      else toast('MÍNIMOS · pista à vista, prepare o arredondamento', 3);
    }
    if (managed && A.d < 1500 && !AP.gsCap && AP.apprPh === 'FINAL') apGoAround('rampa não capturada');
  } else {   // GA: arremetida
    const [u] = localUV(ap, P.pos.x, P.pos.z);
    bkT = agl < 400 ? 0 : bankTo(A.crs);
    vsT = levelVs(plan.plat);
    if (alt > plan.plat - 150 && dir * u > ap.len / 2 + 1500) {
      AP.apprPh = 'IAF'; AP.apprSide = A.xte >= 0 ? 1 : -1; AP.apprSafe = null; AP.apprSpd = true; AP.apprTgt = null; AP.spd = true; AP.at = null; apprSpeed(V.ini); toast('APPR: retornando ao IAF para nova aproximação', 4);
    }
  }
  return { bkT, vsT };
}
/* LNAV: perto do destino a rota passa a seguir o procedimento (IAF → IF → FAF → cabeceira), como num GPS com aproximação carregada */
function lnavProc() {
  const N = window.DFS_NAV; if (!N) { AP.proc = false; return false; }
  const D = navDest();
  if (AP.proc) {
    if (D && D.ap === AP.apprAp) {
      const want = N.rwy ? (N.rwy === D.ap.numA ? 1 : N.rwy === D.ap.numB ? -1 : 0) : 0;   // cabeceira mudada no plano de voo: refaz o procedimento (se ainda não está na final)
      if (want && want !== AP.apprDir && AP.apprPh !== 'FINAL' && AP.apprPh !== 'GA' && apprPick(D.ap)) { AP.apprSpd = !!AP.spd; AP.apprOrbit = false; AP.apprFafMsg = false; toast(`LNAV: procedimento refeito para a pista ${apprRw()}`, 5); }
      return true;
    }
    AP.proc = false;
  }
  if (Math.hypot(N.x - P.pos.x, N.z - P.pos.z) > 40000) return false;
  if (!D) { if (AP.noRw !== N.name) { AP.noRw = N.name; toast('LNAV: destino sem pista carregada, sem procedimento de aproximação', 6); } return false; }
  if (!apprPick(D.ap)) return false;
  AP.proc = true; AP.apprSpd = !!AP.spd; AP.apprOrbit = false; AP.apprFafMsg = false;
  toast(`LNAV: aproximação ${D.ap.code} pista ${apprRw()} carregada · ${AP.apprPlan.plat} ft`, 6); return true;
}
function apDropAppr() { if (!AP.appr) return; AP.appr = false; AP.gsCap = false; AP.apprOrbit = false; AP.apprSpd = false; AP.lat = AP.proc ? 'LNAV' : 'ROL'; AP.vert = 'VS'; AP.vsSel = Math.round(apVS() / 100) * 100; }
