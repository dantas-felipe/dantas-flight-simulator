/* ============================================================
   DFS — Sistema de Progressão (pontos e níveis)
   Arquivo independente. Ganha/perde pontos por:
     + pouso (conforme a qualidade do toque)
     + voo completo (pátio de um aeroporto -> pátio de outro)
     + cada hora voada
     - decolagem fora dos procedimentos
     - queda
   Ligação com o jogo: ver DFSXP.conectar() no final do arquivo.
   ============================================================ */
(function (global) {
  'use strict';

  /* ---------------- CONFIGURAÇÃO (ajuste à vontade) ---------------- */
  const CFG = {
    chave: 'dfs_progressao_v1',
    nivelMax: 50,

    // Pouso: faixas pela razão de descida no toque (fpm = pés/min)
    pouso: [
      { ate: 100,      nome: 'Pouso perfeito (manteiga)', pts: 100 },
      { ate: 200,      nome: 'Pouso suave',               pts: 70  },
      { ate: 300,      nome: 'Pouso bom',                 pts: 50  },
      { ate: 450,      nome: 'Pouso normal',              pts: 30  },
      { ate: 600,      nome: 'Pouso duro',                pts: 10  },
      { ate: 900,      nome: 'Pouso muito duro',          pts: -10 },
      { ate: Infinity, nome: 'Pouso brusco',              pts: -30 }
    ],
    penaQuique: 10,          // por quique (só reduz pontos positivos)
    fatorToqueArremetida: 0.5,
    velConfirmaPouso: 30,    // kt: abaixo disso no solo o pouso é "bem sucedido"

    // Voo completo
    vooBase: 150,
    vooPorKm: 0.8,
    vooMaxKmPts: 400,        // teto dos pontos por distância
    vooMinKm: 10,            // distância mínima entre origem e destino

    // Horas
    porHora: 60,

    // Penalidades
    queda: 100,
    decolagemTeto: 100,      // perda máxima por uma decolagem irregular
    proteger: false          // true = penalidade nunca derruba o nível atual
  };

  // Procedimentos de decolagem. Campo ausente no estado = verificação ignorada.
  const PROC = {
    flapsMaxGraus: 10,       // Cessna 172: flaps 0–10° na decolagem
    aceleracaoMin: 0.9,      // 90% de potência (0..1)
    rotacaoMinFator: 0.85    // não sair do chão abaixo de 85% de Vr
  };
  const def = v => v !== undefined && v !== null;
  const CHECKS = [
    { pen: 50, msg: 'fora da pista',            falha: g => def(g.naPista) && !g.naPista },
    { pen: 20, msg: 'freio de estacionamento',  falha: g => g.freioEstac === true },
    { pen: 15, msg: 'flaps incorretos',         falha: g => def(g.flapsGraus) && g.flapsGraus > PROC.flapsMaxGraus },
    { pen: 10, msg: 'potência insuficiente',    falha: g => def(g.aceleracao) && g.aceleracao < PROC.aceleracaoMin },
    { pen: 15, msg: 'rotação antes de Vr',      falha: g => def(g.vrKt) && (def(g.iasKt) || def(g.velKt)) && (def(g.iasKt) ? g.iasKt : g.velKt) < g.vrKt * PROC.rotacaoMinFator }
  ];

  /* ---------------- NÍVEIS ---------------- */
  const ptsParaNivel = n => n <= 1 ? 0 : Math.round(100 * Math.pow(n - 1, 1.7) / 10) * 10;
  function nivelDe(pts) {
    let n = 1;
    while (n < CFG.nivelMax && pts >= ptsParaNivel(n + 1)) n++;
    return n;
  }

  /* ---------------- ESTADO PERSISTIDO ---------------- */
  const padrao = () => ({ pts: 0, segVoo: 0, horasPagas: 0, pousos: 0, voos: 0, quedas: 0, hist: [] });
  let S = padrao();
  try {
    const raw = global.localStorage && global.localStorage.getItem(CFG.chave);
    if (raw) S = Object.assign(padrao(), JSON.parse(raw));
  } catch (e) {}
  function salvar() {
    try { global.localStorage && global.localStorage.setItem(CFG.chave, JSON.stringify(S)); } catch (e) {}
  }

  /* ---------------- INTERFACE ---------------- */
  const doc = global.document;
  const fila = []; let mostrando = false, elToast = null;
  function criarToast() {
    if (elToast || !doc || !doc.body) return;
    const st = doc.createElement('style');
    st.textContent =
      '#dfsxp{position:fixed;top:max(14px,env(safe-area-inset-top));left:50%;transform:translate(-50%,-12px);z-index:9999;' +
      'pointer-events:none;opacity:0;transition:opacity .25s,transform .25s;padding:10px 18px;border-radius:12px;' +
      'background:rgba(11,16,32,.86);backdrop-filter:blur(8px);border:1px solid rgba(255,255,255,.14);color:#e8eefc;' +
      'font:600 14px system-ui,sans-serif;text-align:center;max-width:92vw}' +
      '#dfsxp.on{opacity:1;transform:translate(-50%,0)}#dfsxp b{font-size:18px;margin-right:8px}' +
      '#dfsxp.up b{color:#4ade80}#dfsxp.dn b{color:#f87171}#dfsxp.lv{border-color:#fbbf24}#dfsxp.lv b{color:#fbbf24}';
    doc.head.appendChild(st);
    elToast = doc.createElement('div'); elToast.id = 'dfsxp'; doc.body.appendChild(elToast);
  }
  function proximoToast() {
    if (!fila.length) { mostrando = false; return; }
    criarToast(); if (!elToast) { fila.length = 0; mostrando = false; return; }
    mostrando = true;
    const t = fila.shift();
    elToast.className = t.cls;
    elToast.innerHTML = '<b>' + t.titulo + '</b>' + t.texto;
    requestAnimationFrame(() => elToast.classList.add('on'));
    setTimeout(() => { elToast.classList.remove('on'); setTimeout(proximoToast, 300); }, t.ms || 3200);
  }
  function toast(titulo, texto, cls, ms) {
    if (!doc || typeof requestAnimationFrame === 'undefined') return;
    fila.push({ titulo, texto, cls: cls || '', ms });
    if (!mostrando) proximoToast();
  }
  const setTxt = (id, v) => { const el = doc && doc.getElementById(id); if (el && el.textContent !== v) el.textContent = v; };
  function atualizarUI() {
    if (!doc) return;
    const n = nivelDe(S.pts), a = ptsParaNivel(n), b = ptsParaNivel(n + 1);
    const pct = n >= CFG.nivelMax ? 100 : Math.max(0, Math.min(100, (S.pts - a) / (b - a) * 100));
    setTxt('hmLevel', 'NVL ' + n);
    const bar = doc.getElementById('hmBar'); if (bar) bar.style.width = pct.toFixed(1) + '%';
    const nx = doc.getElementById('hmNext');
    if (nx) { nx.hidden = false; setTxt('hmNext', n >= CFG.nivelMax ? S.pts + ' pts · nível máximo' : S.pts + ' / ' + b + ' pts'); }
    setTxt('hmHours', (S.segVoo / 3600).toFixed(1).replace('.', ',') + 'h');
  }

  /* ---------------- PONTUAR ---------------- */
  function ganhar(pts, tipo, msg) {
    const nAntes = nivelDe(S.pts);
    let novo = Math.max(0, S.pts + pts);
    if (CFG.proteger && pts < 0) novo = Math.max(novo, ptsParaNivel(nAntes));
    S.pts = Math.round(novo);
    S.hist.push({ t: Date.now(), tipo, pts, msg });
    if (S.hist.length > 50) S.hist.shift();
    salvar(); atualizarUI();
    if (pts !== 0) toast((pts > 0 ? '+' : '−') + Math.abs(pts), msg, pts > 0 ? 'up' : 'dn');
    const nDepois = nivelDe(S.pts);
    if (nDepois > nAntes) toast('NÍVEL ' + nDepois, 'Você subiu de nível!', 'lv', 4200);
    if (nDepois < nAntes) toast('NÍVEL ' + nDepois, 'Você desceu de nível.', 'dn', 3600);
    try { global.dispatchEvent(new CustomEvent('dfsxp:evento', { detail: { tipo, pts, msg, total: S.pts, nivel: nDepois } })); } catch (e) {}
  }

  function pontuarPouso(vsFpm, quiques, noAeroporto, naPista, toqueArremetida) {
    const vs = Math.abs(vsFpm || 0);
    if (!noAeroporto) return { pts: 0, nome: 'Pouso fora de aeródromo (sem pontos)', valido: false };
    if (naPista === false) return { pts: 0, nome: 'Pouso fora da pista (sem pontos)', valido: false };
    const f = CFG.pouso.find(x => vs <= x.ate);
    let pts = f.pts;
    if (pts > 0) pts = Math.max(0, pts - CFG.penaQuique * (quiques || 0));
    if (toqueArremetida && pts > 0) pts = Math.round(pts * CFG.fatorToqueArremetida);
    let nome = f.nome + ' (' + Math.round(vs) + ' fpm)';
    if (quiques) nome += ' · ' + quiques + ' quique' + (quiques > 1 ? 's' : '');
    if (toqueArremetida) nome += ' · toque e arremetida';
    return { pts, nome, valido: true };
  }

  function haversineKm(la1, lo1, la2, lo2) {
    const R = 6371, r = Math.PI / 180, dLa = (la2 - la1) * r, dLo = (lo2 - lo1) * r;
    const a = Math.sin(dLa / 2) ** 2 + Math.cos(la1 * r) * Math.cos(la2 * r) * Math.sin(dLo / 2) ** 2;
    return 2 * R * Math.asin(Math.sqrt(a));
  }

  /* ---------------- MÁQUINA DE ESTADOS DO VOO ---------------- */
  const M = { prevAr: null, vsAr: 0, g: null, pend: null, voo: null, origem: null,
              relogio: 0, parado: 0, caiuFlag: false, ultSalvar: 0, tempoAr: 0, tAvaliou: -999 };

  function quedaEvento(motivo) {
    S.quedas++;
    ganhar(-CFG.queda, 'queda', 'Queda' + (motivo ? ': ' + motivo : ''));
    M.voo = null; M.pend = null; M.origem = null; M.parado = 0;
  }

  function confirmarPouso(toqueArremetida) {
    const p = M.pend; M.pend = null; if (!p) return;
    const r = pontuarPouso(p.vs, p.quiques, p.aeroporto, p.naPista, toqueArremetida);
    if (r.valido) S.pousos++;
    ganhar(r.pts, 'pouso', r.nome);
    if (M.voo && !toqueArremetida) M.voo.pousou = true;
  }

  function aoTocar(e) {
    const vs = Math.abs(def(e.vsToque) ? e.vsToque : M.vsAr);
    if (M.pend && M.pend.tAr !== null && M.relogio - M.pend.tAr <= 6) {   // quique
      M.pend.quiques++; M.pend.tAr = null; M.pend.vs = Math.max(M.pend.vs, vs); return;
    }
    if (M.tempoAr < 5) return;                                       // pulinho/oscilação do trem, não é pouso
    M.pend = { vs, aeroporto: e.aeroporto || null, naPista: e.naPista, quiques: 0, tAr: null };
  }

  function aoDecolar(e) {
    M.tempoAr = 0;
    if (M.pend) { M.pend.tAr = M.relogio; return; }      // quique ou toque e arremetida
    const g = M.g || {};
    if ((g.velKt || 0) < 20) return;
    if (M.relogio - M.tAvaliou < 30) return;              // oscilação do trem durante a corrida: já avaliada
    M.tAvaliou = M.relogio;
    const falhas = CHECKS.filter(c => c.falha(g));
    if (falhas.length) {
      const total = Math.min(CFG.decolagemTeto, falhas.reduce((s, c) => s + c.pen, 0));
      ganhar(-total, 'decolagem', 'Decolagem irregular: ' + falhas.map(c => c.msg).join(', '));
    }
    M.voo = M.origem ? { origem: M.origem, pousou: false } : null;
    M.origem = null; M.parado = 0;
  }

  function fimDeVoo(e) {
    const v = M.voo; M.voo = null; if (!v) return;
    const o = v.origem;
    let dist = null;
    if (def(o.lat) && def(o.lon) && def(e.lat) && def(e.lon)) dist = haversineKm(o.lat, o.lon, e.lat, e.lon);
    else if (def(o.x) && def(o.z) && def(e.x) && def(e.z)) dist = Math.hypot(e.x - o.x, e.z - o.z) / 1000;   // mundo em metros
    if (e.aeroporto === o.id || (dist !== null && dist < CFG.vooMinKm)) {
      toast('•', 'Voo encerrado sem pontos de voo completo (mesmo aeroporto / distância curta)', '', 3600);
      return;
    }
    const extra = dist === null ? 0 : Math.min(CFG.vooMaxKmPts, dist * CFG.vooPorKm);
    S.voos++;
    ganhar(Math.round(CFG.vooBase + extra), 'voo',
      'Voo completo ' + o.id + ' → ' + e.aeroporto + (dist !== null ? ' (' + Math.round(dist) + ' km)' : ''));
  }

  function tick(e, dt) {
    if (!e || e.pausado) return;
    dt = Math.min(Math.max(dt || 0, 0), 0.5);
    M.relogio += dt;

    if (e.caiu && !M.caiuFlag) { M.caiuFlag = true; quedaEvento(e.motivoQueda); }
    if (!e.caiu) M.caiuFlag = false;
    if (e.caiu) { M.prevAr = null; return; }

    const noAr = !!e.noAr;
    if (M.prevAr === true && !noAr) aoTocar(e);
    if (M.prevAr === false && noAr) aoDecolar(e);
    M.prevAr = noAr;

    if (noAr) {
      if (def(e.vsFpm)) M.vsAr = e.vsFpm;
      S.segVoo += dt; M.tempoAr += dt;
      while (Math.floor(S.segVoo / 3600) > S.horasPagas) { S.horasPagas++; ganhar(CFG.porHora, 'hora', S.horasPagas + 'h de voo acumulada' + (S.horasPagas > 1 ? 's' : '')); }
      if (M.pend && M.pend.tAr !== null && M.relogio - M.pend.tAr > 6) confirmarPouso(true);  // toque e arremetida
    } else {
      M.g = e;
      const vel = e.velKt || 0;
      if (e.noPatio && e.aeroporto && !M.voo) M.origem = { id: e.aeroporto, lat: e.lat, lon: e.lon, x: e.x, z: e.z };
      if (M.pend && vel < CFG.velConfirmaPouso) confirmarPouso(false);
      if (M.voo && M.voo.pousou && e.noPatio && e.aeroporto && vel < 2) {
        M.parado += dt; if (M.parado >= 3) { fimDeVoo(e); M.parado = 0; }
      } else M.parado = 0;
    }
    if (M.relogio - M.ultSalvar > 10) { M.ultSalvar = M.relogio; salvar(); atualizarUI(); }
  }

  /* ---------------- API PÚBLICA ---------------- */
  let adaptador = null, ultT = 0, loopOn = false;
  function loop(now) {
    requestAnimationFrame(loop);
    const dt = (now - ultT) / 1000; ultT = now;
    if (!adaptador) return;
    let e = null; try { e = adaptador(); } catch (err) { console.warn('[DFSXP] adaptador falhou', err); adaptador = null; return; }
    tick(e, dt);
  }

  global.DFSXP = {
    config: CFG, procedimentos: PROC,
    conectar(fn) {
      adaptador = fn;
      if (!loopOn && typeof requestAnimationFrame !== 'undefined') { loopOn = true; ultT = performance.now(); requestAnimationFrame(loop); }
    },
    resumo: () => ({ pontos: S.pts, nivel: nivelDe(S.pts), proximoNivelEm: ptsParaNivel(nivelDe(S.pts) + 1), horas: S.segVoo / 3600,
                     pousos: S.pousos, voos: S.voos, quedas: S.quedas, historico: S.hist.slice() }),
    novaSessao() { M.voo = null; M.pend = null; M.origem = null; M.prevAr = null; M.parado = 0; M.tempoAr = 0; },
    reset() { S = padrao(); salvar(); atualizarUI(); },
    // chamadas manuais (alternativa ao adaptador)
    registrarPouso(vsFpm, o) { o = o || {}; M.pend = { vs: Math.abs(vsFpm), aeroporto: o.aeroporto || 'X', naPista: o.naPista, quiques: o.quiques || 0, tAr: null }; confirmarPouso(false); },
    registrarVooCompleto(distKm) { S.voos++; ganhar(Math.round(CFG.vooBase + Math.min(CFG.vooMaxKmPts, (distKm || 0) * CFG.vooPorKm)), 'voo', 'Voo completo'); },
    registrarQueda: quedaEvento,
    registrarDecolagemIrregular(msgs, pen) { ganhar(-Math.min(CFG.decolagemTeto, pen || 30), 'decolagem', 'Decolagem irregular: ' + (msgs || []).join(', ')); },
    _tick: tick, _nivelDe: nivelDe, _ptsParaNivel: ptsParaNivel, _estado: () => S, _M: M
  };

  if (doc) {
    const ini = () => { atualizarUI(); setInterval(atualizarUI, 1500); };
    doc.readyState === 'loading' ? doc.addEventListener('DOMContentLoaded', ini) : ini();
  }

  /* ============================================================
     LIGAÇÃO COM O JOGO (lê P, paved e localUV do simulador)
     ============================================================ */
  const KT = 1.94384, FPM = 196.85;
  const ids = new WeakMap(); let idSeq = 0;
  const idDe = ap => ap.icao || ap.id || ap.code || ap.name || (ids.has(ap) ? ids.get(ap) : (ids.set(ap, 'AP' + (++idSeq)), ids.get(ap)));
  let cacheSolo = { ap: null, pista: false, patio: false }, cacheT = 0, estavaNoAr = true;

  // pista = retângulo da pista (+ margem); pátio = 1º pavimento registrado de cada aeroporto (ver addAirportDetails)
  function infoSolo(x, z) {
    const r = { ap: null, pista: false, patio: false };
    if (typeof paved === 'undefined' || typeof localUV !== 'function') return r;
    const primeiro = new Map();
    for (const p of paved) if (!primeiro.has(p.ap)) primeiro.set(p.ap, p);
    for (const ap of primeiro.keys()) {
      const uv = localUV(ap, x, z), u = uv[0], v = uv[1];
      if (Math.abs(u) < ap.len / 2 + 10 && Math.abs(v) < ap.wid / 2 + 3) { r.ap = ap; r.pista = true; return r; }
    }
    for (const p of paved) {
      const uv = localUV(p.ap, x, z);
      if (Math.abs(uv[0] - p.u) < p.hu && Math.abs(uv[1] - p.v) < p.hv) { r.ap = p.ap; r.patio = (p === primeiro.get(p.ap)); return r; }
    }
    return r;
  }

  function estadoDoJogo() {
    const P = global.DFS_P;
    if (!P || !P.pos) return null;
    const emJogo = (typeof state !== 'undefined') && state === 'play';
    if (typeof state !== 'undefined' && (state === 'menu' || state === 'loading')) global.DFSXP.novaSessao();
    const pausado = !emJogo || (typeof helpOpen !== 'undefined' && helpOpen);
    const noAr = !P.onGround;
    const agora = performance.now();
    if (!noAr && (estavaNoAr || agora - cacheT > 100)) { cacheSolo = infoSolo(P.pos.x, P.pos.z); cacheT = agora; }
    estavaNoAr = noAr;
    const solo = noAr ? { ap: null, pista: false, patio: false } : cacheSolo;
    let motivo; if (P.crashed) { const el = doc && doc.getElementById('crashReason'); motivo = el ? el.textContent.trim().slice(0, 60) : undefined; }
    return {
      pausado, noAr, caiu: !!P.crashed, motivoQueda: motivo,
      velKt: Math.hypot(P.vel.x, P.vel.z) * KT,
      iasKt: P.ias * KT,
      vsFpm: P.vel.y * FPM,
      x: P.pos.x, z: P.pos.z,
      aeroporto: solo.ap ? idDe(solo.ap) : null,
      naPista: solo.pista, noPatio: solo.patio,
      flapsGraus: P.flapDeg, aceleracao: P.thr, freioEstac: !!P.parking,
      vrKt: 55                      // Cessna 172
    };
  }
  global.DFSXP.conectar(estadoDoJogo);
})(window);
