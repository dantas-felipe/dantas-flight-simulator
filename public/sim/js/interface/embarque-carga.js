'use strict';
/* =========================================================================
   EMBARQUE DE PASSAGEIROS (PAX) E CARGA
   Duas janelas no mesmo estilo da de abastecimento. Os limites vêm do peso e
   balanceamento (DFS_WB.profiles): passageiros = assento do copiloto + banco
   traseiro; carga = bagageiro. O peso entra direto no peso total e no CG.
   Exposto em window.DFS_GS: open(kind), busy(), reset(), label(kind).
   ========================================================================= */
(function () {
  const PAX_KG = 80;       // peso médio por passageiro (kg), já com bagagem de mão
  const PAX_SEC = 1.5;     // segundos para embarcar/desembarcar 1 passageiro
  const CARGO_KGS = 4;     // kg de carga movimentados por segundo
  const LB = 2.20462;      // kg -> lb
  const WB = () => window.DFS_WB;
  const prof = () => WB().profiles[window.DFS_CURRENT_AIRCRAFT || 'c172'] || WB().profiles.c172;
  const mmss = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;

  /* ---------- capacidade e estado atual (lidos do peso e balanceamento) ---------- */
  const paxMax = () => 1 + Math.floor(prof().stations.rear.max / PAX_KG);   // 1 no assento do copiloto + banco traseiro
  const paxNow = () => { const L = WB().load; return clamp(Math.round(((+L.copilot || 0) + (+L.rear || 0)) / PAX_KG), 0, paxMax()); };
  const setPax = (n) => {
    n = clamp(Math.round(n), 0, paxMax());
    WB().setLoad('copilot', n > 0 ? PAX_KG : 0); WB().setLoad('rear', Math.max(0, n - 1) * PAX_KG);
  };
  const cargoMax = () => prof().stations.baggage.max;
  const cargoNow = () => clamp(+WB().load.baggage || 0, 0, cargoMax());
  const setCargo = (kg) => WB().setLoad('baggage', clamp(kg, 0, cargoMax()));

  /* simula uma carga sem aplicá-la: devolve peso total e CG resultantes */
  function preview(apply) {
    const L = WB().load, save = Object.assign({}, L);
    try { apply(); return WB().compute(P.fuel, AC); } finally { Object.assign(L, save); }
  }

  /* ---------- configuração de cada janela ---------- */
  const G = { kind: null, target: 0, unit: 'kg', run: null };
  const toU = (kg) => (G.unit === 'lb' ? kg * LB : kg);
  const CFG = {
    pax: {
      id: 'paxDlg', p: 'px', title: 'PASSAGEIROS', sub: 'Embarque pela porta · escolha quantos passageiros',
      label: 'TOTAL APÓS EMBARCAR', now: paxNow, max: paxMax, apply: setPax, eps: 0.5,
      num: (v) => String(Math.round(v)), unitTxt: () => 'pax', fmt: (v) => Math.round(v) + ' pax', secs: (d) => d * PAX_SEC,
      addL: ['ADICIONAR', 'DESEMBARCAR'], legT: ['Vai embarcar', 'Vai desembarcar'], go: ['EMBARCAR →', 'DESEMBARCAR →'],
      none: 'ESCOLHA OUTRA QUANTIDADE', hintNo: 'Já há essa quantidade a bordo. Mova a barra ou use os atalhos.',
      tag: () => paxMax() + ' LUGARES', units: false, whom: 'embarcar passageiros',
      pre: [['-1', '-1'], ['+1', '+1'], ['0', 'VAZIO'], ['half', '1/2'], ['full', 'LOTADO'], ['cur', 'ATUAL']],
      step: () => 1, scale: () => { const a = []; for (let i = 0; i <= paxMax(); i++) a.push(i); return a.map(String); }
    },
    cargo: {
      id: 'cargoDlg', p: 'cg', title: 'CARGA', sub: 'Bagageiro · escolha o total de carga',
      label: 'TOTAL APÓS CARREGAR', now: cargoNow, max: cargoMax, apply: setCargo, eps: 0.5,
      num: (v) => String(Math.round(toU(v))), unitTxt: () => G.unit, fmt: (v) => Math.round(toU(v)) + ' ' + G.unit, secs: (d) => d / CARGO_KGS,
      addL: ['ADICIONAR', 'RETIRAR'], legT: ['Vai entrar', 'Vai sair'], go: ['CARREGAR →', 'DESCARREGAR →'],
      none: 'ESCOLHA OUTRO TOTAL', hintNo: 'O bagageiro já está com esse total. Mova a barra ou use os atalhos.',
      tag: () => 'BAGAGEIRO', units: true, whom: 'carregar a carga',
      pre: [['-5', '-5'], ['+5', '+5'], ['0', 'VAZIO'], ['half', '1/2'], ['full', 'CHEIO'], ['cur', 'ATUAL']],
      step: () => (G.unit === 'lb' ? 10 / LB : 5), scale: () => ['VAZIO', '1/4', '1/2', '3/4', 'CHEIO']
    }
  };

  /* ---------- montagem das janelas (mesmas classes .fd da de abastecimento) ---------- */
  function build(k) {
    const c = CFG[k], p = c.p, el = document.createElement('div');
    el.id = c.id; el.className = 'overlay dim hidden';
    el.innerHTML =
      '<div class="fd gs">' +
      '<div class="fd-h"><div><div class="fd-t">' + c.title + '</div><div class="fd-s">' + c.sub + '</div></div><span class="fd-tag" id="' + p + 'Tag"></span><button id="' + p + 'X" class="gs-x" type="button">×</button></div>' +
      '<div class="fd-l">' + c.label + '</div>' +
      '<div class="fd-row"><div class="fd-n"><b id="' + p + 'Tot">0</b><span id="' + p + 'U"></span></div>' +
      (c.units ? '<div class="fd-units" id="' + p + 'Units"><button type="button" data-u="kg" class="on">kg</button><button type="button" data-u="lb">lb</button></div>' : '') + '</div>' +
      '<input id="' + p + 'R" class="gs-r" type="range" min="0" max="1" step="1" value="0">' +
      '<div class="fd-sc" id="' + p + 'Sc"></div>' +
      '<div class="fd-leg"><i class="b"></i>A bordo<i class="y" id="' + p + 'LegI"></i><span id="' + p + 'LegT"></span></div>' +
      '<div class="fd-pre">' + c.pre.map(function (b) { return '<button type="button" data-p="' + b[0] + '">' + b[1] + '</button>'; }).join('') + '</div>' +
      '<div class="fd-st"><div>A BORDO<b id="' + p + 'Bord">-</b></div><div><span id="' + p + 'AddL">ADICIONAR</span><b class="y" id="' + p + 'Add">-</b></div><div>CAPACIDADE<b id="' + p + 'Cap">-</b></div><div>TEMPO<b id="' + p + 'Time">-</b></div><div>PESO TOTAL<b id="' + p + 'Peso">-</b></div></div>' +
      '<div class="fd-s gs-hint" id="' + p + 'Hint"></div>' +
      '<div class="fd-act"><button type="button" id="' + p + 'C">CANCELAR</button><button type="button" class="gs-go" id="' + p + 'Go"></button></div>' +
      '</div>';
    document.body.appendChild(el);
    const $p = (s) => document.getElementById(p + s);
    $p('R').addEventListener('input', () => { G.target = +$p('R').value; render(); });
    if (c.units) $p('Units').querySelectorAll('[data-u]').forEach((b) => b.addEventListener('click', () => { G.unit = b.dataset.u; render(); }));
    el.querySelectorAll('[data-p]').forEach((b) => b.addEventListener('click', () => {
      const q = b.dataset.p, mx = c.max(), st = k === 'pax' ? 1 : c.step();
      G.target = q === '-1' || q === '-5' ? G.target - st : q === '+1' || q === '+5' ? G.target + st : q === 'half' ? (k === 'pax' ? Math.round(mx / 2) : mx / 2) : q === 'full' ? mx : q === 'cur' ? c.now() : 0;
      render();
    }));
    $p('X').addEventListener('click', close); $p('C').addEventListener('click', close); $p('Go').addEventListener('click', start);
  }

  /* barra de progresso (mesmo visual da barra de combustível) */
  function buildBar() {
    const b = document.createElement('div'); b.id = 'gsBar';
    b.innerHTML = '<div id="gsT"></div><button id="gsBX" type="button" title="Cancelar">×</button><div class="gs-bk"><i id="gsF"></i></div>';
    $('hud').appendChild(b);
    document.getElementById('gsBX').addEventListener('click', () => stop('Operação cancelada'));
  }

  /* ---------- janela: abrir / desenhar / fechar ---------- */
  function gate(k) {
    if (typeof state !== 'undefined' && state !== 'play') return false;
    if (P.crashed) return false;
    if (G.run) { toast('Operação em andamento — toque no × da barra para cancelar'); return false; }
    if (typeof FUEL !== 'undefined' && FUEL.busy && FUEL.busy()) { toast('Aguarde o fim do abastecimento'); return false; }
    if (!P.onGround || Math.hypot(P.vel.x, P.vel.z) > 1.5) { toast('Pare o avião no solo para ' + CFG[k].whom); return false; }
    if (P.engine !== 'off') { toast('Corte o motor (I) para ' + CFG[k].whom); return false; }
    return true;
  }
  function open(k) {
    if (!CFG[k] || !window.DFS_WB || !gate(k)) return;
    const c = CFG[k], p = c.p, mx = c.max();
    G.kind = k; G.target = c.now();
    const r = document.getElementById(p + 'R'); r.max = String(mx);
    document.getElementById(p + 'Tag').textContent = c.tag();
    document.getElementById(p + 'Sc').innerHTML = c.scale().map((t) => '<span>' + t + '</span>').join('');
    if (typeof keys !== 'undefined') keys.clear();
    if (typeof FUEL !== 'undefined') FUEL.dlg = true;   // mesmo bloqueio de comandos da janela de abastecimento
    document.getElementById(c.id).classList.remove('hidden');
    render();
  }
  function close() {
    for (const k in CFG) document.getElementById(CFG[k].id).classList.add('hidden');
    if (typeof FUEL !== 'undefined') FUEL.dlg = false;
    G.kind = null;
  }
  function render() {
    const k = G.kind; if (!k) return;
    const c = CFG[k], p = c.p, $p = (s) => document.getElementById(p + s), cur = c.now(), mx = c.max(), v = clamp(G.target, 0, mx), add = v - cur;
    G.target = v;
    const lo = Math.min(cur, v) / mx * 100, hi = Math.max(cur, v) / mx * 100, mc = add >= 0 ? '#ffcf4a' : '#ff5a4e';
    $p('Tot').textContent = c.num(v); $p('U').textContent = c.unitTxt();
    const r = $p('R'); r.value = String(Math.round(v)); r.style.background = 'linear-gradient(90deg,#3fa4ff 0 ' + lo + '%,' + mc + ' ' + lo + '% ' + hi + '%,rgba(255,255,255,.1) ' + hi + '% 100%)';
    $p('Bord').textContent = c.fmt(cur); $p('AddL').textContent = add >= 0 ? c.addL[0] : c.addL[1];
    $p('Add').textContent = (add >= 0 ? '+' : '−') + c.fmt(Math.abs(add)); $p('Add').style.color = mc;
    $p('LegI').style.background = mc; $p('LegT').textContent = add >= 0 ? c.legT[0] : c.legT[1];
    $p('Cap').textContent = c.fmt(mx); $p('Time').textContent = mmss(c.secs(Math.abs(add)));
    if (c.units) $p('Units').querySelectorAll('[data-u]').forEach((b) => b.classList.toggle('on', b.dataset.u === G.unit));
    // peso total e CG com a carga escolhida (limites do perfil da aeronave)
    const w = preview(() => c.apply(v)), hint = $p('Hint'), pe = $p('Peso');
    pe.textContent = Math.round(w.mass) + ' kg'; pe.style.color = w.weightWithin ? '' : '#ff5a4e';
    if (!w.weightWithin) { hint.textContent = 'ACIMA DO PESO MÁXIMO: ' + Math.round(w.mass) + ' kg (limite ' + Math.round(w.maxMass) + ' kg). Reduza passageiros, carga ou combustível.'; hint.className = 'fd-s gs-hint gs-bad'; }
    else if (!w.cgWithin) { hint.textContent = 'CENTRO DE GRAVIDADE fora do limite com essa distribuição.'; hint.className = 'fd-s gs-hint gs-bad'; }
    else { hint.textContent = 'Peso máximo de decolagem: ' + Math.round(w.maxMass) + ' kg · dentro dos limites.'; hint.className = 'fd-s gs-hint'; }
    const no = Math.abs(add) < c.eps, go = $p('Go'); go.disabled = no; go.textContent = no ? c.none : add > 0 ? c.go[0] : c.go[1];
    if (no && !hint.classList.contains('gs-bad')) hint.textContent = c.hintNo;
  }

  /* ---------- execução: o embarque/carga acontece aos poucos ---------- */
  function start() {
    const k = G.kind; if (!k) return;
    const c = CFG[k], cur = c.now(), tgt = G.target; if (Math.abs(tgt - cur) < c.eps) return;
    close();
    if (!P.parking) P.parking = true;   // freio de estacionamento durante a operação
    G.run = { k: k, from: cur, cur: cur, tgt: tgt, dir: tgt > cur ? 1 : -1, acc: 0 };
    document.getElementById('gsBar').style.display = 'block'; barUpdate();
  }
  function barUpdate() {
    const r = G.run; if (!r) return; const c = CFG[r.k];
    const left = c.secs(Math.abs(r.tgt - r.cur)), verb = r.k === 'pax' ? (r.dir > 0 ? 'Embarcando' : 'Desembarcando') : (r.dir > 0 ? 'Carregando' : 'Descarregando');
    document.getElementById('gsT').textContent = verb + ' ' + c.fmt(r.cur) + ' / ' + c.fmt(r.tgt) + ' · falta ' + mmss(left);
    document.getElementById('gsF').style.width = (100 * Math.abs(r.cur - r.from) / Math.max(1e-6, Math.abs(r.tgt - r.from))) + '%';
  }
  function sync() {   // mantém os botões ON/OFF do jogo coerentes (evento 'dfs-sys')
    if (!window.DFS_SYS || !window.DFS_WB) return;
    window.DFS_SYS.set('pax', paxNow() > 0); window.DFS_SYS.set('cargo', cargoNow() > 0);
  }
  function stop(msg) {
    if (!G.run) return;
    G.run = null; document.getElementById('gsBar').style.display = 'none'; sync(); if (msg) toast(msg);
  }
  function tick(dt) {
    const r = G.run; if (!r) return;
    if (P.crashed || !P.onGround || Math.hypot(P.vel.x, P.vel.z) > 3 || P.engine !== 'off') return stop('Operação interrompida');
    if (r.k === 'pax') {
      r.acc += dt;
      while (r.acc >= PAX_SEC && r.cur !== r.tgt) { r.acc -= PAX_SEC; r.cur += r.dir; setPax(r.cur); }
    } else {
      r.cur += r.dir * CARGO_KGS * dt;
      if (r.dir > 0 ? r.cur >= r.tgt : r.cur <= r.tgt) r.cur = r.tgt;
      setCargo(Math.round(r.cur));
    }
    barUpdate();
    if (r.cur === r.tgt) {
      const k = r.k, c = CFG[k];
      stop((k === 'pax' ? 'Embarque concluído · ' : 'Carga concluída · ') + c.fmt(c.now()) + ' a bordo');
    }
  }
  let last = performance.now();
  setInterval(() => {
    const now = performance.now(), dt = Math.min(0.5, (now - last) / 1000); last = now;
    if (!G.run) return;
    if (typeof state !== 'undefined' && state !== 'play') return;   // pausado: não avança
    tick(dt);
  }, 100);

  /* ---------- API ---------- */
  function reset() {   // chamado em respawn(): fecha janelas, cancela operação e volta passageiros/carga ao padrão
    close(); G.run = null; document.getElementById('gsBar').style.display = 'none';
    if (window.DFS_WB) WB().reset(); sync();
  }
  window.DFS_GS = {
    open: open, close: close, busy: () => !!G.run, reset: reset,
    label: (k) => (!window.DFS_WB ? '' : k === 'pax' ? paxNow() + '/' + paxMax() : k === 'cargo' ? Math.round(cargoNow()) + ' kg' : '')
  };
  build('pax'); build('cargo'); buildBar();
})();
