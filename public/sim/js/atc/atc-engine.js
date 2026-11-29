/* DFS ATC — motor local v2 (fraseologia, estados, readback, chamadas proativas).
   ATC de SIMULAÇÃO; não é serviço ATS real. */
(() => {
  'use strict';
  const cfg = window.DFS_ATC_CONFIG || {};
  const sectors = cfg.sectors || {};
  // Limites ajustáveis (confira com a aeronave usada; aqui: Cessna 172).
  const T = Object.assign({
    taxiGs: 8,            // nós: máx. velocidade no solo p/ autorizar decolagem
    unstableIas: 100,     // nós: acima disso abaixo de unstableAgl = arremeter
    unstableAgl: 300,     // pés
    towerCtrlAgl: 1500,   // pés: abaixo disso a Torre libera pouso
    handoffAgl: 400,      // pés: após decolar, manda p/ Aproximação
    readbackWait: 20000, readbackGive: 45000, clearanceTtl: 180000,
    trafficChance: 0.25, replyDelay: [900, 2300]
  }, cfg.atc || {});

  const state = {
    sector: 'ground', frequency: (sectors.ground || {}).frequency || '121.900',
    phase: 'cold', callsign: cfg.callsign || 'PT-DFS',
    lastReply: '', lastIntent: '', lastTelemetry: null, pending: null,
    runway: null, lastOnGround: null, wasPlaying: false, contacted: false,
    afterLanding: false, landingRequested: false, holdUntil: 0, trafficChecked: false,
    clr: { startup: false, taxi: false, takeoff: 0, landing: 0 },
    flags: {}
  };

  /* ---------- utilitários ---------- */
  const norm = s => String(s || '').toLocaleLowerCase('pt-BR').normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  const pad = (n, k = 3) => String(Math.round(n || 0)).padStart(k, '0');
  const pick = a => a[Math.floor(Math.random() * a.length)];
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  const secName = s => (sectors[s]?.name || s).replace(/^./, c => c.toUpperCase()).toLocaleLowerCase('pt-BR').replace(/^./, c => c.toUpperCase());
  const freqOf = s => (sectors[s]?.frequency || '').replace('.', ',');

  const W = { zero: 0, um: 1, uma: 1, dois: 2, duas: 2, tres: 3, quatro: 4, cinco: 5, seis: 6, meia: 6, sete: 7, oito: 8, nove: 9 };
  const TEEN = { dez: 10, onze: 11, doze: 12, treze: 13, catorze: 14, quatorze: 14, quinze: 15, dezesseis: 16, dezessete: 17, dezoito: 18, dezenove: 19 };
  const TENS = { vinte: 20, trinta: 30 };
  // "pista um dois" -> "pista 12"; "qnh um zero um tres" -> "qnh 1013"
  function numerize(s) {
    const tok = norm(s).split(/[^a-z0-9]+/).filter(Boolean), out = [];
    for (let i = 0; i < tok.length; i++) {
      const w = tok[i];
      if (/^\d+$/.test(w)) { out.push(w); continue; }
      if (w in TEEN) { out.push(String(TEEN[w])); continue; }
      if (w in TENS) {
        let v = TENS[w];
        if (tok[i + 1] === 'e' && tok[i + 2] in W) { v += W[tok[i + 2]]; i += 2; }
        out.push(String(v)); continue;
      }
      if (w in W) {
        let run = String(W[w]);
        while (tok[i + 1] in W) { run += W[tok[++i]]; }
        out.push(run); continue;
      }
      out.push(w);
    }
    return out.join(' ');
  }

  const NATO = { A:'Alfa',B:'Bravo',C:'Charlie',D:'Delta',E:'Echo',F:'Foxtrot',G:'Golf',H:'Hotel',I:'India',J:'Juliet',K:'Kilo',L:'Lima',M:'Mike',N:'November',O:'Oscar',P:'Papa',Q:'Quebec',R:'Romeo',S:'Sierra',T:'Tango',U:'Uniform',V:'Victor',W:'Whiskey',X:'X-ray',Y:'Yankee',Z:'Zulu' };
  function spokenCallsign(text) {
    const cs = state.callsign, raw = cs.replace(/[^A-Za-z0-9]/g, '').toUpperCase();
    const say = (str) => str.split('').map(c => NATO[c] || c).join(' ');
    const v = state.contacted && raw.length > 3 ? say(raw.slice(-3)) : say(raw);
    return text.split(cs).join(v);
  }

  /* ---------- dados do simulador ---------- */
  function airportName() {
    const wn = world().airport?.name;
    if (wn) return wn;
    const el = document.getElementById('apSel');
    const t = el?.selectedOptions?.[0]?.textContent?.trim();
    return (t ? t.replace(/^[A-Z]{4}\s*[-–—·:]?\s*/, '') : '') || cfg.airportFallback || 'Aeródromo DFS';
  }
  function telemetry() {
    const P = window.DFS_P || {};
    let st = {};
    try { st = window.DFS_STAT?.() || {}; } catch {}
    const gsMs = P.vel ? Math.hypot(P.vel.x || 0, P.vel.z || 0) : 0;
    return {
      playing: !!window.DFS_API?.playing, onGround: !!P.onGround, engine: P.engine || 'off',
      parking: !!P.parking, crashed: !!P.crashed, ias: Number(st.ias) || 0, gs: gsMs * 1.943844,
      agl: Number(st.agl) || 0, msl: Number(st.msl) || 0, heading: Number(st.hdg) || 0,
      throttle: Number(P.thr) || 0, position: P.pos ? { x: P.pos.x, y: P.pos.y, z: P.pos.z } : null
    };
  }
  // Ponte opcional: window.DFS_ATC_WORLD.get() -> {
  //   runways:[{ids:['12','30'], hdgs:[120,300], a:{x,z}, b:{x,z}, width:30}], wind:{dir:90,spd:8}, qnh:1013 }
  function world() { try { return window.DFS_ATC_WORLD?.get?.() || {}; } catch { return {}; } }
  const qnh = () => Math.round(world().qnh || 1013);
  function windText() {
    const w = world().wind;
    if (!w) return '';
    if ((w.spd || 0) < 2) return 'vento calmo';
    const g = (w.gust || 0) - w.spd >= 8 ? `, rajadas ${Math.round(w.gust)}` : '';
    return `vento ${pad(w.dir)} graus ${Math.round(w.spd)} nós${g}`;
  }
  const cot = what => ' ' + (what ? `Coteje ${what}.` : 'Coteje.');
  const withWind = () => { const w = windText(); return w ? `${w}, ` : ''; };

  function segDist(p, a, b) {
    const dx = b.x - a.x, dz = b.z - a.z, L2 = dx * dx + dz * dz || 1;
    let u = ((p.x - a.x) * dx + (p.z - a.z) * dz) / L2; const inside = u >= 0 && u <= 1;
    u = Math.max(0, Math.min(1, u));
    return { d: Math.hypot(p.x - (a.x + u * dx), p.z - (a.z + u * dz)), inside };
  }
  function onRunway(pos) {
    const rws = world().runways;
    if (!pos || !rws) return null;
    for (const r of rws) { const s = segDist(pos, r.a, r.b); if (s.inside && s.d < (r.width || 30) / 2 + 5) return r; }
    return false;
  }
  function pickRunway(t) {
    if (state.runway) return state.runway;
    const w = world(), rws = w.runways;
    let rw;
    if (rws?.length) {
      let best = rws[0];
      if (t.position) best = rws.reduce((m, r) => segDist(t.position, r.a, r.b).d < segDist(t.position, m.a, m.b).d ? r : m, rws[0]);
      const ref = w.wind && (w.wind.spd || 0) >= 2 ? w.wind.dir : t.heading;
      const score = h => Math.cos((ref - h) * Math.PI / 180);
      const i = score(best.hdgs[0]) >= score(best.hdgs[1]) ? 0 : 1;
      rw = best.ids[i];
    } else rw = pad(Math.round(t.heading / 10) || 36, 2); // sem dados de pista: pela proa atual
    return (state.runway = rw);
  }

  /* ---------- saída ---------- */
  let epoch = 0, chain = Promise.resolve();
  function pushLog(from, text, sector = state.sector) {
    const item = { from, text, sector, time: new Date().toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit', second: '2-digit' }) };
    window.dispatchEvent(new CustomEvent('dfs-atc-log', { detail: item }));
  }
  function say(text, opts = {}) {
    const sec = state.sector, my = epoch;
    state.lastReply = text;
    const [a, b] = T.replyDelay;
    chain = chain.then(() => sleep(opts.immediate ? 0 : a + Math.random() * (b - a))).then(() => {
      if (my !== epoch) return;
      pushLog(sectors[sec]?.name || sec.toUpperCase(), text, sec);
      const spoken = spokenCallsign(text);
      state.contacted = true;
      return window.DFS_ATC_VOICE?.speak(spoken, sec);
    }).catch(e => console.warn('[DFS ATC]', e));
    return chain;
  }
  const reply = (text, sector, speak = true) => { if (sector && sectors[sector]) {/* a frequência sintonizada não muda por fala do ATC */} return speak ? say(text) : (pushLog(sectors[state.sector]?.name || '', text), text); };
  function interrupt() { epoch++; chain = Promise.resolve(); window.DFS_ATC_VOICE?.cancel?.(); }
  function setPhase(p) { if (state.phase !== p) { state.phase = p; window.dispatchEvent(new CustomEvent('dfs-atc-phase', { detail: p })); } }
  function setSector(s) {
    if (!sectors[s]) return;
    state.sector = s; state.frequency = sectors[s].frequency;
    window.dispatchEvent(new CustomEvent('dfs-atc-sector', { detail: s }));
  }
  const cs = () => state.callsign;
  const head = () => `${cs()}, ${airportName()} ${secName(state.sector)}`;
  function expectReadback(kind, extra = {}) {
    state.pending = Object.assign({ kind, t: Date.now(), nagged: false }, extra);
  }

  /* ---------- interpretação ---------- */
  const RULES = [
    ['stop', /\b(encerrar|silencio|parar transmissao)\b/],
    ['repeat', /\b(repita|repetir|diga (de )?novamente|nao copiei|nao entendi)\b/],
    ['status', /\b(situacao|status|dados do voo|como estou)\b/],
    ['startup', /\b(acionamento|partida|ligar (o )?motor|dar partida)\b/],
    ['runway_clear', /\b(pista livre|livr(ei|ando|e) a pista|fora da pista)\b/],
    ['landing', /\b(pouso|pousar|final|reto e pouso)\b/],
    ['takeoff', /\b(decolagem|decolar|alinhar)\b/],
    ['taxi', /\b(taxi|taxiamento|taxiar)\b/],
    ['hold', /\b(ponto de espera|cabeceira)\b/],
    ['airborne', /\b(decolado|decolei|subindo)\b/],
    ['handoff', /\b(frequencia|mudar|deixando|contato)\b/],
    ['ack', /\b(recebido|ciente|copiado|obrigado|roger)\b/]
  ];
  function parse(text) {
    const s = norm(text), n = numerize(text);
    const m = s.match(/\b(torre|tower|solo|ground|aproximacao(?! final))\b/);
    const sector = m ? (/torre|tower/.test(m[1]) ? 'tower' : /solo|ground/.test(m[1]) ? 'ground' : 'approach') : null;
    const rest = s.replace(/\b(torre|tower|solo|ground|aproximacao(?! final))\b/g, ' ');
    let intent = 'unknown';
    for (const [name, re] of RULES) if (re.test(rest)) { intent = name; break; }
    const rwy = (n.match(/\bpista (\d{1,2})\b/) || [])[1] || null;
    const q = (n.match(/\bqnh (\d{4})\b/) || [])[1] || null;
    return { s, n, sector, intent, rwy: rwy && pad(rwy, 2), qnh: q, onlyCall: sector && intent === 'unknown' && rest.replace(/\b(pt|dfs|papa|tango|delta|fox\w*|sierra|prefixo|aqui)\b/g, '').trim().length < 3 };
  }
  const READBACK_RE = { taxi: /\b(taxi|espera)\b/, startup: /\b(partida|qnh|aprovad\w*)\b/, takeoff: /\b(decolagem|autorizad\w*)\b/, land: /\b(pouso|pousar|autorizad\w*)\b/, handoff: /torre|solo|aproxim|frequen|contato|\b1\d\d\b/ };
  function checkReadback(p) {
    const pd = state.pending;
    if (!pd) return false;
    if (Date.now() - pd.t > T.readbackGive) { state.pending = null; return false; }
    if (/\b(solicit\w*|pronto|permiss\w*|posso)\b/.test(p.s)) return false;
    if (pd.kind === 'handoff') {
      // chamada nova ao órgão seguinte com pedido = pilot já mudou; não é readback
      if (!['unknown', 'handoff', 'ack'].includes(p.intent)) { if (p.sector === pd.to) state.pending = null; return false; }
    }
    if (!(READBACK_RE[pd.kind] || /./).test(p.s)) return false;
    if (pd.runway && p.rwy && p.rwy !== pd.runway) { say(`${cs()}, negativo, pista ${pd.runway}. Coteje.`); return true; }
    if (pd.qnh && p.qnh && +p.qnh !== pd.qnh) { say(`${cs()}, negativo, QNH ${pd.qnh}. Coteje.`); return true; }
    // leitura incompleta: pede uma vez o que faltou; na segunda aceita (o reconhecimento de voz erra números)
    if (pd.runway && !p.rwy && !pd.askedRwy) { pd.askedRwy = true; say(`${cs()}, coteje a pista.`); return true; }
    if (pd.qnh && !p.qnh && !pd.askedQnh) { pd.askedQnh = true; say(`${cs()}, coteje o QNH.`); return true; }
    if (pd.kind === 'handoff' && pd.to && p.sector && p.sector !== pd.to && !/\b1\d\d\b/.test(p.n)) return false;
    state.pending = null;
    say(pick(['Correto.', `${cs()}, correto.`]));
    return true;
  }

  /* ---------- emissão de autorizações ---------- */
  function issueTakeoff(t) {
    const rw = pickRunway(t);
    state.clr.takeoff = Date.now(); state.trafficChecked = true; state.afterLanding = false;
    state.flags.goAround = false; setPhase('takeoff');
    expectReadback('takeoff', { runway: rw });
    return say(`${head()}, ${withWind()}pista ${rw}, autorizado decolagem.${cot('pista')}`);
  }
  function issueLanding(t) {
    const rw = pickRunway(t);
    state.clr.landing = Date.now(); state.flags.goAround = false; setPhase('final');
    expectReadback('land', { runway: rw });
    return say(`${head()}, ${withWind()}pista ${rw}, autorizado a pousar.${cot('pista')}`);
  }
  function handoffTo(to, why) {
    expectReadback('handoff', { to });
    const via = { tower: 'contate Torre', approach: 'contate Aproximação', ground: 'contate Solo' }[to];
    return say(`${cs()}, ${why ? why + ', ' : ''}${via} ${freqOf(to)}.`);
  }

  /* ---------- tratamento da fala do piloto ---------- */
  const ALLOWED = { startup: ['ground'], taxi: ['ground'], hold: ['ground', 'tower'], takeoff: ['tower'], landing: ['tower', 'approach'], airborne: ['tower', 'approach'], runway_clear: ['tower', 'ground'] };

  async function handle(text) {
    const t = telemetry();
    pushLog('PILOTO', text);
    if (!t.playing) return say(`${cs()}, frequência em espera. Inicie o voo para estabelecer contato.`, { immediate: true });
    if (t.crashed) return say(`${cs()}, ocorrência observada. Simulação interrompida.`, { immediate: true });
    interrupt(); // piloto transmitindo corta o ATC (rádio half-duplex)
    const p = parse(text);
    state.lastIntent = p.intent;

    if (checkReadback(p)) return;
    if (p.sector && p.sector !== state.sector) {
      if (cfg.strictFrequency === false) setSector(p.sector);
      else return say(`${cs()}, esta é a ${secName(state.sector)}. Para ${secName(p.sector)}, sintonize ${freqOf(p.sector)}.`);
    }
    if (p.onlyCall) return say(`${cs()}, ${secName(state.sector)}, prossiga.`);

    const ok = ALLOWED[p.intent];
    if (ok && !ok.includes(state.sector)) return handoffTo(ok[0]);

    switch (p.intent) {
      case 'startup': {
        if (!t.onGround) return say(`${cs()}, negativo, aeronave em voo.`);
        if (t.engine !== 'off') return say(`${cs()}, motor consta ligado.`);
        Object.assign(state.clr, { startup: true, taxi: false, takeoff: 0, landing: 0 });
        state.runway = null; state.afterLanding = false; state.trafficChecked = false; setPhase('startup');
        expectReadback('startup', { qnh: qnh() });
        return say(`${head()}, partida aprovada, ${withWind()}QNH ${qnh()}.${cot('QNH')} Informe pronto para táxi.`);
      }
      case 'taxi': {
        if (!t.onGround) return say(`${cs()}, negativo, aeronave não está no solo.`);
        if (t.engine !== 'on') return say(`${cs()}, aguarde, motor não consta ligado.`);
        if (state.afterLanding) {
          state.clr.taxi = false; setPhase('taxi');
          return say(`${head()}, táxi para o pátio.`);
        }
        const rw = pickRunway(t);
        state.clr.taxi = true; setPhase('taxi');
        expectReadback('taxi', { runway: rw, qnh: qnh() });
        return say(`${head()}, táxi para o ponto de espera pista ${rw}, QNH ${qnh()}.${cot('pista e QNH')}`);
      }
      case 'hold': {
        if (!t.onGround) return say(`${cs()}, informe posição.`);
        if (!state.clr.taxi) return say(`${cs()}, não consta táxi autorizado. Solicite táxi ao Solo.`);
        setPhase('hold');
        return state.sector === 'ground'
          ? handoffTo('tower', 'mantenha posição')
          : say(`${cs()}, pista ${pickRunway(t)}, mantenha posição.`);
      }
      case 'takeoff': {
        if (p.rwy && state.runway && p.rwy !== state.runway) return say(`${cs()}, pista ${state.runway} em uso.`);
        if (!t.onGround) return say(`${cs()}, negativo, aeronave já em voo.`);
        if (!state.clr.taxi) return handoffTo('ground', 'não consta táxi autorizado');
        if (t.engine !== 'on') return say(`${cs()}, negativo, motor não consta ligado.`);
        if (t.parking) return say(`${cs()}, negativo, freio de estacionamento aplicado.`);
        if (t.gs > T.taxiGs) return say(`${cs()}, mantenha posição.`);
        if (Date.now() < state.holdUntil) return say(`${cs()}, mantenha posição, aguarde tráfego.`);
        if (!state.trafficChecked && Math.random() < T.trafficChance) {
          state.trafficChecked = true;
          state.holdUntil = Date.now() + 25000 + Math.random() * 20000;
          return say(`${cs()}, mantenha posição, ${pick(['aeronave em final', 'tráfego pousando', 'tráfego na final'])} pista ${pickRunway(t)}.`);
        }
        return issueTakeoff(t);
      }
      case 'airborne': {
        if (t.onGround) return say(`${cs()}, telemetria indica aeronave no solo.`);
        return state.sector === 'tower' ? handoffTo('approach', 'radar identificado') : say(`${cs()}, radar identificado. Informe intenções.`);
      }
      case 'landing': {
        if (p.rwy && state.runway && p.rwy !== state.runway && !t.onGround) return say(`${cs()}, pista ${state.runway} em uso.`);
        if (t.onGround) return say(`${cs()}, consta no solo. Solicite táxi.`);
        state.landingRequested = true;
        if (state.sector === 'approach') {
          const rw = pickRunway(t);
          return t.agl > T.towerCtrlAgl
            ? say(`${head()}, pista ${rw} em uso, QNH ${qnh()}. Informe final.`)
            : handoffTo('tower', `pista ${rw}, prossiga para final`);
        }
        if (t.agl > T.towerCtrlAgl) return say(`${cs()}, número um, reporte final pista ${pickRunway(t)}.`);
        return issueLanding(t);
      }
      case 'runway_clear': {
        if (!t.onGround) return say(`${cs()}, recebido. Telemetria indica aeronave em voo.`);
        setPhase('taxi'); state.flags.rollout = false;
        return state.sector === 'tower' ? handoffTo('ground', 'pista livre') : say(`${head()}, táxi para o pátio.`);
      }
      case 'handoff': {
        const next = { ground: 'tower', tower: 'approach', approach: 'tower' }[state.sector];
        return handoffTo(next);
      }
      case 'status': {
        return say(`${cs()}, ${t.onGround ? 'no solo' : 'em voo'}, velocidade indicada ${Math.round(t.ias)} nós, proa ${pad(t.heading)} graus, altitude ${Math.round(t.msl)} pés.`);
      }
      case 'repeat': return say(state.lastReply || `${cs()}, sem transmissão anterior.`, { immediate: true });
      case 'stop': return;
      case 'ack': return;
      default: {
        if (window.DFS_ATC_ONLINE?.configured) {
          try { const o = await window.DFS_ATC_ONLINE.ask(text); if (o) return say(o); }
          catch (e) { console.warn('[DFS ATC] online:', e); }
        }
        return say(`${cs()}, ${secName(state.sector)}, não copiei. Repita.`);
      }
    }
  }

  /* ---------- chamadas proativas ---------- */
  function proactive(t, now) {
    const f = state.flags, c = state.clr;
    // decolagem
    if (state.lastOnGround === true && !t.onGround && c.takeoff) { setPhase('airborne'); c.takeoff = 0; f.dep = true; }
    if (f.dep && !t.onGround && t.agl > T.handoffAgl) {
      f.dep = false;
      if (state.sector === 'tower') handoffTo('approach');
    }
    // toque
    if (state.lastOnGround === false && t.onGround) {
      setPhase('landed'); c.landing = 0; state.landingRequested = false; state.afterLanding = true; f.rollout = true; f.dep = false;
    }
    if (f.rollout && t.onGround && state.sector === 'tower') {
      const on = onRunway(t.position);
      if ((on === false && t.gs < 40) || (on === null && t.gs < 15)) {
        f.rollout = false; state.runway = null; setPhase('taxi');
        handoffTo('ground', 'livre a pista');
      }
    }
    // aproximação instável
    if (c.landing && !t.onGround && !f.goAround && t.agl < T.unstableAgl && t.ias > T.unstableIas) {
      f.goAround = true; c.landing = 0; state.landingRequested = false; setPhase('goaround');
      say(`${cs()}, arremeta, arremeta. Aproximação instável.`, { immediate: true });
    }
    // readback não recebido
    const pd = state.pending;
    if (pd && !pd.nagged && now - pd.t > T.readbackWait) {
      pd.nagged = true;
      say(`${cs()}, coteje ${{ startup: 'a partida e o QNH', taxi: 'o táxi, pista e QNH', takeoff: 'a autorização de decolagem', land: 'a autorização de pouso', handoff: 'a frequência' }[pd.kind]}.`);
    }
    if (pd && now - pd.t > T.readbackGive) state.pending = null;
    // liberação após tráfego
    if (state.holdUntil && now > state.holdUntil && t.onGround && t.gs < T.taxiGs && state.sector === 'tower' && !c.takeoff) {
      state.holdUntil = 0; issueTakeoff(t);
    }
    // pouso liberado em final curta
    if (state.landingRequested && !c.landing && !t.onGround && t.agl < 800 && state.sector === 'tower') issueLanding(t);
    // incursão em pista
    const on = t.onGround ? onRunway(t.position) : null;
    if (on && !c.takeoff && !c.landing && !f.rollout && !f.incursion) {
      f.incursion = true;
      say(`${cs()}, você está na pista sem autorização. Livre a pista imediatamente.`, { immediate: true });
    } else if (!on) f.incursion = false;
    // validade da autorização
    if (c.takeoff && now - c.takeoff > T.clearanceTtl && t.onGround && t.gs < T.taxiGs) c.takeoff = 0;
  }

  function update() {
    const t = telemetry();
    if (t.playing && !state.wasPlaying) { state.contacted = false; state.flags = {}; }
    state.wasPlaying = t.playing;
    if (t.playing && !t.crashed) { try { proactive(t, Date.now()); } catch (e) { console.warn('[DFS ATC]', e); } }
    state.lastTelemetry = t; state.lastOnGround = t.onGround;
    window.dispatchEvent(new CustomEvent('dfs-atc-telemetry', { detail: t }));
  }

  window.DFS_ATC_CORE = {
    state, telemetry, handle, handleLocal: handle, parse, reply, say, pushLog, setSector, setPhase, interrupt, update,
    get airport() { return airportName(); },
    get sectors() { return sectors; }
  };
  setInterval(update, 1000);
})();
