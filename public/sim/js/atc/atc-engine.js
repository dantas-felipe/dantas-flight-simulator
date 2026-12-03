/* DFS ATC — motor local v3.
   Fraseologia no padrão DECEA/ICAO (ICA 100-12): primeiro contato com nome do órgão, indicativo abreviado depois,
   cotejamento (readback) obrigatório das autorizações, ATIS, alinhar e aguardar, circuito de tráfego (vento/base/final),
   toque e arremetida, tráfego simulado (sequenciamento), transferência com código transponder, emergência (MAYDAY/PAN-PAN).
   Aceita fala (reconhecimento de voz) e pedidos por botão (DFS_ATC_CORE.request). ATC de SIMULAÇÃO; não é serviço ATS real. */
(() => {
  'use strict';
  const cfg = window.DFS_ATC_CONFIG || {};
  const sectors = cfg.sectors || {};
  // Limites ajustáveis (confira com a aeronave usada; aqui: Cessna 172).
  const T = Object.assign({
    taxiGs: 8,             // nós: máx. velocidade no solo p/ autorizar decolagem
    unstableIas: 100,      // nós: acima disso abaixo de unstableAgl = arremeter
    unstableAgl: 300,      // pés
    towerCtrlAgl: 1500,    // pés: abaixo disso a Torre libera pouso em final
    handoffAgl: 400,       // pés: após decolar com saída, manda p/ Aproximação
    patternAgl: 500,       // pés: após decolar no circuito, Torre pede reporte de perna do vento
    approachHandoffNm: 7,  // milhas: Aproximação transfere à Torre
    towerFinalNm: 4,       // milhas: abaixo disso a Torre libera pouso em final reta
    holdMaxDist: 800,      // m: distância máx. da pista p/ considerar "no ponto de espera"
    readbackWait: 20000, readbackGive: 45000, clearanceTtl: 180000,
    trafficChance: 0.3, lineupChance: 0.35, replyDelay: [700, 1800]
  }, cfg.atc || {});

  const LETTERS = ['Alfa', 'Bravo', 'Charlie', 'Delta', 'Echo', 'Foxtrot', 'Golf', 'Hotel', 'India', 'Juliet', 'Kilo', 'Lima', 'Mike', 'November', 'Oscar', 'Papa', 'Quebec', 'Romeo', 'Sierra', 'Tango', 'Uniform', 'Victor', 'Whiskey', 'X-ray', 'Yankee', 'Zulu'];

  const state = {
    sector: 'ground', frequency: (sectors.ground || {}).frequency || '121.900',
    phase: 'cold', callsign: cfg.callsign || 'PT-DFS',
    lastReply: '', lastIntent: '', lastTelemetry: null, pending: null,
    runway: null, lastOnGround: null, wasPlaying: false, contacted: false,
    afterLanding: false, landingRequested: false, holdUntil: 0, trafficChecked: false,
    plan: 'depart',                     // depart = saída para navegação; pattern = permanece no circuito
    emergency: null,                    // null | 'mayday' | 'panpan'
    squawk: null, seq: 1, vt: null,     // vt = tráfego simulado { kind, cs, type, until }
    atis: { letter: LETTERS[Math.floor(Math.random() * 8)], key: '', heard: null, at: 0 },
    pilotContact: {},                   // órgãos já chamados (1º contato usa nome completo)
    autoTune: cfg.autoTune !== false, autoReadback: !!cfg.autoReadback, speakPilot: cfg.speakPilot !== false,
    clr: { startup: false, taxi: false, lineup: 0, takeoff: 0, landing: 0, touchgo: 0 },
    flags: {}
  };

  /* ---------- utilitários ---------- */
  const norm = s => String(s || '').toLocaleLowerCase('pt-BR').normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  const pad = (n, k = 3) => String(Math.round(n || 0)).padStart(k, '0');
  const pick = a => a[Math.floor(Math.random() * a.length)];
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  const cap = s => s.toLocaleLowerCase('pt-BR').replace(/^./, c => c.toLocaleUpperCase('pt-BR'));
  const secName = s => cap(sectors[s]?.name || s);
  const freqSay = s => { const f = (sectors[s]?.frequency || '').split('.'); return f.length === 2 ? `${f[0]},${f[1].replace(/0+$/, '') || '0'}` : (sectors[s]?.frequency || ''); };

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

  const NATO = { A: 'Alfa', B: 'Bravo', C: 'Charlie', D: 'Delta', E: 'Echo', F: 'Foxtrot', G: 'Golf', H: 'Hotel', I: 'India', J: 'Juliet', K: 'Kilo', L: 'Lima', M: 'Mike', N: 'November', O: 'Oscar', P: 'Papa', Q: 'Quebec', R: 'Romeo', S: 'Sierra', T: 'Tango', U: 'Uniform', V: 'Victor', W: 'Whiskey', X: 'X-ray', Y: 'Yankee', Z: 'Zulu' };
  function spokenCallsign(text) {
    const c = state.callsign, raw = c.replace(/[^A-Za-z0-9]/g, '').toUpperCase();
    const sayc = str => str.split('').map(ch => NATO[ch] || ch).join(' ');
    const v = state.contacted && raw.length > 3 ? sayc(raw.slice(-3)) : sayc(raw);
    return text.split(c).join(v);
  }

  /* ---------- dados do simulador ---------- */
  let wcache = { t: 0, v: {} };
  function world() {
    const now = Date.now();
    if (now - wcache.t < 400) return wcache.v;
    let v = {}; try { v = window.DFS_ATC_WORLD?.get?.() || {}; } catch { v = {}; }
    wcache = { t: now, v }; return v;
  }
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
    const pos = P.pos ? { x: P.pos.x, y: P.pos.y, z: P.pos.z } : null;
    const ap = world().airport;
    let dist = null, bearing = null;           // milhas e marcação (de aeródromo -> aeronave)
    if (pos && ap && ap.x != null) {
      const dx = pos.x - ap.x, dz = pos.z - ap.z;
      dist = Math.hypot(dx, dz) / 1852;
      bearing = ((Math.atan2(dx, -dz) * 180 / Math.PI) + 360) % 360;
    }
    return {
      playing: !!window.DFS_API?.playing, onGround: !!P.onGround, engine: P.engine || 'off',
      parking: !!P.parking, crashed: !!P.crashed, ias: Number(st.ias) || 0, gs: gsMs * 1.943844,
      agl: Number(st.agl) || 0, msl: Number(st.msl) || 0, heading: Number(st.hdg) || 0,
      throttle: Number(P.thr) || 0, position: pos, dist, bearing
    };
  }
  const qnh = () => Math.round(world().qnh || 1013);
  function windText() {
    const w = world().wind;
    if (!w) return '';
    if ((w.spd || 0) < 2) return 'vento calmo';
    const g = (w.gust || 0) - w.spd >= 8 ? `, rajadas ${Math.round(w.gust)}` : '';
    return `vento ${pad(w.dir)} graus ${Math.round(w.spd)} nós${g}`;
  }
  const withWind = () => { const w = windText(); return w ? `${w}, ` : ''; };
  const cot = () => '';   // o cotejamento é exigido pela regra de readback (sem "coteje" em toda chamada, como na vida real)

  const QUAD = ['norte', 'nordeste', 'leste', 'sudeste', 'sul', 'sudoeste', 'oeste', 'noroeste'];
  const quadrant = deg => QUAD[Math.round((((deg % 360) + 360) % 360) / 45) % 8];
  const round5 = v => Math.round(v / 100) * 100;
  const miles = n => { const k = Math.max(1, Math.round(n)); return `${k} ${k === 1 ? 'milha' : 'milhas'}`; };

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
  const distToRunway = pos => { const r = world().runways?.[0]; return pos && r ? segDist(pos, r.a, r.b).d : null; };
  function pickRunway(t) {
    const w = world(), rws = w.runways, apc = w.airport?.code || '';
    if (state.runwayAp !== apc) { state.runway = null; state.runwayAp = apc; }   // outro aeródromo = nova escolha de pista
    if (state.runway) return state.runway;
    let rw;
    if (rws?.length) {
      let best = rws[0];
      if (t.position) best = rws.reduce((m, r) => segDist(t.position, r.a, r.b).d < segDist(t.position, m.a, m.b).d ? r : m, rws[0]);
      const ref = w.wind && (w.wind.spd || 0) >= 2 ? w.wind.dir : t.heading;
      const score = h => Math.cos((ref - h) * Math.PI / 180);
      const i = score(best.hdgs[0]) >= score(best.hdgs[1]) ? 0 : 1;   // cabeceira com mais vento de proa
      rw = best.ids[i];
    } else rw = pad(Math.round(t.heading / 10) || 36, 2);             // sem dados de pista: pela proa atual
    return (state.runway = rw);
  }

  /* ---------- ATIS ---------- */
  function cloudText(wx) {
    if (!wx) return '';
    const c = wx.cover ?? 0;
    if (c < 0.15) return 'céu claro';
    if (c < 0.4) return 'nuvens poucas';
    if (c < 0.7) return 'nuvens esparsas';
    if (c < 0.9) return 'nublado';
    return 'encoberto';
  }
  function visText(wx) {
    if (!wx || wx.vis == null) return '';
    if (wx.vis >= 10000) return 'visibilidade mais de 10 km';
    return `visibilidade ${Math.max(1, Math.round(wx.vis / 1000))} km`;
  }
  function atisKey() { const w = world(); return `${qnh()}|${Math.round((w.wind?.dir || 0) / 20)}|${Math.round((w.wind?.spd || 0) / 4)}|${state.runway || ''}`; }
  function refreshAtis() {              // nova letra quando o tempo/pista mudam de verdade
    const k = atisKey();
    if (state.atis.key && state.atis.key !== k && Date.now() - state.atis.at > 60000) { state.atis.letter = LETTERS[(LETTERS.indexOf(state.atis.letter) + 1) % LETTERS.length]; state.atis.at = Date.now(); }
    if (!state.atis.key) state.atis.at = Date.now();
    state.atis.key = k;
  }
  function atisText(t) {
    refreshAtis();
    const w = world(), wx = w.wx, rw = pickRunway(t || telemetry());
    const now = new Date(), hhmm = String(now.getUTCHours()).padStart(2, '0') + String(now.getUTCMinutes()).padStart(2, '0');
    const wxn = wx && ((wx.precip > 0.05) || (wx.vis != null && wx.vis < 5000)) && wx.name ? `, ${wx.name.toLocaleLowerCase('pt-BR')}` : '';
    const cavok = wx && wx.vis >= 10000 && wx.cover < 0.3 && !(wx.precip > 0.05);
    const parts = [
      `${airportName()}, informação ${state.atis.letter}`, `hora ${hhmm} UTC`, `pista em uso ${rw}`,
      windText() || 'vento não disponível',
      cavok ? 'CAVOK' : [visText(wx), cloudText(wx)].filter(Boolean).join(', ') + wxn,
      wx && wx.temp != null && wx.dew != null ? `temperatura ${wx.temp}, ponto de orvalho ${wx.dew}` : '',
      `QNH ${qnh()}`,
      `informe ter recebido informação ${state.atis.letter}`
    ].filter(Boolean);
    return parts.join(', ') + '.';
  }
  const atisCurrent = () => { refreshAtis(); return state.atis.letter; };
  const infoTag = () => (state.atis.heard && state.atis.heard !== atisCurrent()) ? ` Informação ${atisCurrent()} corrente.` : '';

  /* ---------- tráfego simulado ---------- */
  const TYPES = ['Cessna 172', 'Cessna 182', 'Piper PA-28', 'Cirrus SR22', 'Baron', 'Cessna 152'];
  const rndCs = () => 'P' + pick(['T', 'R', 'P']) + '-' + Array.from({ length: 3 }, () => pick('ABCDEFGHJKLMNOPQRSTUVXZ'.split(''))).join('');
  function spawnTraffic(kind, secs) {
    state.vt = { kind, cs: rndCs(), type: pick(TYPES), until: Date.now() + secs * 1000 };
    return state.vt;
  }
  const vtActive = () => !!(state.vt && Date.now() < state.vt.until);

  /* ---------- saída (log, fala, fila) ---------- */
  let epoch = 0, chain = Promise.resolve(), reqToken = 0;
  function pushLog(from, text, sector = state.sector, extra = {}) {
    const item = Object.assign({ from, text, sector, time: new Date().toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit', second: '2-digit' }) }, extra);
    window.dispatchEvent(new CustomEvent('dfs-atc-log', { detail: item }));
  }
  function say(text, opts = {}) {
    const sec = opts.sector || state.sector, my = epoch;
    if (!opts.noRepeat) state.lastReply = text;
    const [a, b] = T.replyDelay;
    chain = chain.then(() => sleep(opts.immediate ? 0 : a + Math.random() * (b - a))).then(() => {
      if (my !== epoch) return;
      pushLog(opts.from || sectors[sec]?.name || sec.toUpperCase(), text, sec, { atc: true });
      const spoken = spokenCallsign(text);
      state.contacted = true;
      return window.DFS_ATC_VOICE?.speak(spoken, opts.role || sec, { urgent: !!opts.urgent });
    }).catch(e => console.warn('[DFS ATC]', e));
    return chain;
  }
  function interrupt() { epoch++; reqToken++; chain = Promise.resolve(); window.DFS_ATC_VOICE?.cancel?.(); }
  function setPhase(p) { if (state.phase !== p) { state.phase = p; window.dispatchEvent(new CustomEvent('dfs-atc-phase', { detail: p })); } }
  function setSector(s) {
    if (!sectors[s]) return;
    state.sector = s; state.frequency = sectors[s].frequency;
    if (state.pending && state.pending.kind === 'handoff' && state.pending.to === s) clearPending();   // o piloto já mudou de frequência
    window.dispatchEvent(new CustomEvent('dfs-atc-sector', { detail: s }));
  }
  const cs = () => state.callsign;
  // 1º contato com o órgão: "PT-DFS, Guarulhos Torre, ..."; depois só o indicativo
  const head = () => `${cs()}, ${airportName()} ${secName(state.sector)}`;
  const first = () => (state.flags['seen_' + state.sector] ? cs() : (state.flags['seen_' + state.sector] = true, head()));
  const fire = (name, detail) => window.dispatchEvent(new CustomEvent(name, { detail }));

  /* ---------- readback (cotejamento) ---------- */
  function expectReadback(kind, extra = {}) {
    state.pending = Object.assign({ kind, t: Date.now(), nagged: false }, extra);
    fire('dfs-atc-pending', readbackPhrase());
    const mine = state.pending;
    if (state.autoReadback) setTimeout(() => { if (state.pending === mine) autoReadback(); }, 1800 + Math.random() * 1200);
  }
  function clearPending() { state.pending = null; fire('dfs-atc-pending', null); }
  // frase que um piloto diria ao cotejar a autorização pendente
  function readbackPhrase() {
    const pd = state.pending; if (!pd) return null;
    const c = cs();
    switch (pd.kind) {
      case 'startup': return `Acionamento aprovado, QNH ${pd.qnh}, ${c}.`;
      case 'taxi': return `Táxi para o ponto de espera pista ${pd.runway}, QNH ${pd.qnh}, ${c}.`;
      case 'apron': return `Táxi para o pátio, ${c}.`;
      case 'hold': return `Mantenho posição, ${c}.`;
      case 'lineup': return `Alinhar e aguardar pista ${pd.runway}, ${c}.`;
      case 'takeoff': return `Pista ${pd.runway}, autorizado decolagem, ${c}.`;
      case 'land': return `Pista ${pd.runway}, autorizado pouso, ${c}.`;
      case 'touchgo': return `Pista ${pd.runway}, autorizado toque e arremetida, ${c}.`;
      case 'squawk': return `Código ${pd.squawk}, ${c}.`;
      case 'handoff': return `Contato ${secName(pd.to)} ${freqSay(pd.to)}${pd.squawk ? `, código ${pd.squawk}` : ''}, ${c}.`;
      case 'ack': return `Ciente, ${c}.`;
      default: return `Ciente, ${c}.`;
    }
  }
  function autoReadback() { const ph = readbackPhrase(); if (ph) pilotTransmit(ph, () => handleParsed(parse(ph), ph)); }

  const READBACK_RE = {
    startup: /\b(partida|acionamento|qnh|aprovad\w*|ciente)\b/, taxi: /\b(taxi|espera|qnh|pista)\b/, apron: /\b(taxi|patio)\b/,
    hold: /\b(mantenh\w*|posicao|espera|ciente)\b/, lineup: /\b(alinh\w*|aguard\w*)\b/, takeoff: /\b(decolagem|decolar|autorizad\w*)\b/,
    land: /\b(pouso|pousar|autorizad\w*)\b/, touchgo: /\b(toque|arremet\w*|autorizad\w*)\b/, squawk: /\b(codigo|\d{4})\b/,
    handoff: /torre|solo|aproxim|frequen|contat\w*|\b1\d\d\b/, ack: /./
  };
  function checkReadback(p) {
    const pd = state.pending;
    if (!pd) return false;
    if (Date.now() - pd.t > T.readbackGive) { clearPending(); return false; }
    if (/\b(solicit\w*|pronto|permiss\w*|posso|pedimos)\b/.test(p.s) || ['mayday', 'panpan', 'goaround'].includes(p.intent)) return false;
    if (pd.kind === 'handoff') {
      // chamada nova ao órgão seguinte com pedido = o piloto já mudou; não é readback
      if (!['unknown', 'handoff', 'ack'].includes(p.intent)) { if (p.sector === pd.to) clearPending(); return false; }
    }
    if (!(READBACK_RE[pd.kind] || /./).test(p.s)) return false;
    if (pd.runway && p.rwy && p.rwy.slice(0, 2) !== pd.runway.slice(0, 2)) { say(`${cs()}, negativo, pista ${pd.runway}. Repita.`); return true; }
    if (pd.qnh && p.qnh && +p.qnh !== pd.qnh) { say(`${cs()}, negativo, QNH ${pd.qnh}. Repita.`); return true; }
    if (pd.squawk && /\b[0-7]{4}\b/.test(p.n) && !p.n.includes(String(pd.squawk))) { say(`${cs()}, negativo, código ${pd.squawk}. Repita.`); return true; }
    // leitura incompleta: pede uma vez o que faltou; na segunda aceita (o reconhecimento de voz erra números)
    if (pd.runway && !p.rwy && ['taxi', 'lineup', 'takeoff', 'land', 'touchgo'].includes(pd.kind) && !pd.askedRwy) { pd.askedRwy = true; say(`${cs()}, coteje a pista.`); return true; }
    if (pd.qnh && !p.qnh && !pd.askedQnh && ['startup', 'taxi'].includes(pd.kind)) { pd.askedQnh = true; say(`${cs()}, coteje o QNH.`); return true; }
    if (pd.kind === 'handoff' && pd.to && p.sector && p.sector !== pd.to && !/\b1\d\d\b/.test(p.n)) return false;
    const done = pd; clearPending();
    fire('dfs-atc-readback', { ok: true, kind: done.kind });
    if (done.kind === 'handoff') {                       // como na vida real, o controlador não responde; o piloto muda de frequência
      if (state.autoTune && done.to) setTimeout(() => { setSector(done.to); state.flags.justTuned = done.to; }, 900);
      return true;
    }
    if (done.kind === 'startup' || done.kind === 'ack') return true;
    say(pick(['Correto.', `${cs()}, correto.`]));
    return true;
  }

  /* ---------- emissão de autorizações ---------- */
  function issueLineup(t) {
    const rw = pickRunway(t);
    state.clr.lineup = Date.now(); state.trafficChecked = true; setPhase('lineup');
    expectReadback('lineup', { runway: rw });
    return say(`${first()}, pista ${rw}, alinhe e aguarde.`);
  }
  function issueTakeoff(t) {
    const rw = pickRunway(t);
    state.clr.takeoff = Date.now(); state.clr.lineup = 0; state.trafficChecked = true; state.afterLanding = false;
    state.flags.goAround = false; setPhase('takeoff');
    expectReadback('takeoff', { runway: rw });
    const after = state.plan === 'pattern' ? ' Após a decolagem, circuito de tráfego pela esquerda.' : '';
    return say(`${first()}, ${withWind()}pista ${rw}, autorizado decolagem.${after}`);
  }
  function issueLanding(t, kind = 'land') {
    const rw = pickRunway(t);
    state.flags.goAround = false; setPhase('final'); state.landingRequested = false;
    if (kind === 'touchgo') { state.clr.touchgo = Date.now(); state.clr.landing = 0; } else { state.clr.landing = Date.now(); state.clr.touchgo = 0; }
    expectReadback(kind, { runway: rw });
    return say(`${first()}, ${withWind()}pista ${rw}, autorizado ${kind === 'touchgo' ? 'toque e arremetida' : 'pouso'}.`);
  }
  function handoffTo(to, why, extra = {}) {
    const via = { tower: 'contate Torre', approach: 'contate Aproximação', ground: 'contate Solo' }[to];
    expectReadback('handoff', Object.assign({ to }, extra));
    const code = extra.squawk ? `acione código ${extra.squawk}, ` : '';
    return say(`${cs()}, ${why ? why + ', ' : ''}${code}${via} ${freqSay(to)}.`);
  }
  function newSquawk() { const d = () => Math.floor(Math.random() * 8); let s; do { s = `${d()}${d()}${d()}${d()}`; } while (s === '7700' || s === '7600' || s === '7500' || s === '0000' || s[0] === '7'); return (state.squawk = s); }

  /* ---------- interpretação da fala ---------- */
  const RULES = [
    ['mayday', /\b(mayday|mei ?dei|emergencia)\b/],
    ['panpan', /\b(pan ?pan|pa pa|urgencia)\b/],
    ['cancel_emerg', /\b(cancel\w* (a )?(emergencia|urgencia)|emergencia cancelada)\b/],
    ['emerg_info', /\b(pessoas a bordo|pob|autonomia|natureza)\b/],
    ['radiocheck', /\b(como (me )?(copia|ouve|recebe)|teste de radio|verificacao de radio|checagem de radio)\b/],
    ['atis', /\b(atis|informacao (alfa|bravo|charlie|delta|echo|foxtrot|golf|hotel|india|juliet|kilo|lima|mike|november|oscar|papa)|condicoes meteorologicas|metar)\b/],
    ['repeat', /\b(repita|repetir|diga (de )?novamente|nao copiei|nao entendi|repete)\b/],
    ['unable', /\b(impossivel cumprir|nao posso cumprir|negativo cumprir|unable)\b/],
    ['status', /\b(situacao|status|dados do voo|como estou)\b/],
    ['shutdown', /\b(motor(es)? cortad\w*|cortei o motor|estacionad\w+ e|encerrando|corte de motor)\b/],
    ['startup', /\b(acionamento|partida|ligar (o )?motor|dar partida)\b/],
    ['runway_clear', /\b(pista livre|livr(ei|ando|e) a pista|fora da pista)\b/],
    ['goaround', /\b(arremetendo|arremeto|arremeter|arremeta)\b/],
    ['touchgo', /\b(toque e (arremet\w*|decol\w*|arremeta)|toca e arremete|toque e arremetida)\b/],
    ['downwind', /\b(perna do vento|vento pista|no vento)\b/],
    ['base', /\b(perna base|na base|base pista)\b/],
    ['final', /\b(final|curta final|longa final)\b(?!.*\b(solicit\w*|pouso completo)\b)/],
    ['landing', /\b(pouso|pousar|pouso completo|reto e pouso|chegada|para pouso)\b/],
    ['ready', /\b(pronto (para|pra) (saida|decolagem|decolar)|pronto para saida|ponto de espera.*pronto)\b/],
    ['lineup', /\b(alinhar( e aguardar)?|solicito alinhar)\b/],
    ['takeoff', /\b(decolagem|decolar)\b/],
    ['taxi_apron', /\b(taxi (para|ate) (o )?patio|retorno ao patio|voltar ao patio)\b/],
    ['taxi', /\b(taxi|taxiamento|taxiar)\b/],
    ['hold', /\b(ponto de espera|cabeceira|mantendo posicao)\b/],
    ['leaving', /\b(saindo|deixando) (da|do|a|o)? ?(zona|circuito|frequencia|area|ctr)|\b(navegacao|saida do circuito)\b/],
    ['inbound', /\b(ingresso|ingressar|inbound|solicito ingresso|entrada na ctr)\b/],
    ['checkin', /\b(decolado|decolei|apos (a )?decolagem|check ?in|checkin|subindo|radar)\b/],
    ['handoff', /\b(frequencia|mudar|contato)\b/],
    ['ack', /\b(recebido|ciente|copiado|obrigado|roger|afirmativo)\b/]
  ];
  function parse(text) {
    const s = norm(text), n = numerize(text);
    const m = s.match(/\b(torre|tower|solo|ground|aproximacao(?! final)|atis)\b/);
    const sector = m ? (/torre|tower/.test(m[1]) ? 'tower' : /solo|ground/.test(m[1]) ? 'ground' : /atis/.test(m[1]) ? 'atis' : 'approach') : null;
    const rest = s.replace(/\b(torre|tower|solo|ground|aproximacao(?! final))\b/g, ' ');
    let intent = 'unknown';
    for (const [name, re] of RULES) if (re.test(rest)) { intent = name; break; }
    const rwy = (n.match(/\bpista (\d{1,2})(?: ?(esquerda|direita|centro|l|r|c))?\b/) || []);
    const q = (n.match(/\bqnh (\d{4})\b/) || [])[1] || null;
    const plan = /\b(circuito|toque|treinamento|pattern)\b/.test(rest) ? 'pattern' : /\b(saida|navegacao|destino)\b/.test(rest) ? 'depart' : null;
    return {
      s, n, sector, intent, plan,
      rwy: rwy[1] ? pad(rwy[1], 2) : null,
      qnh: q,
      onlyCall: sector && intent === 'unknown' && rest.replace(/\b(pt|dfs|papa|tango|delta|fox\w*|sierra|prefixo|aqui)\b/g, '').trim().length < 3
    };
  }

  /* ---------- tratamento ---------- */
  const ALLOWED = {
    startup: ['ground'], taxi: ['ground'], taxi_apron: ['ground', 'tower'], shutdown: ['ground'],
    hold: ['ground', 'tower'], ready: ['tower'], lineup: ['tower'], takeoff: ['tower'], touchgo: ['tower'],
    downwind: ['tower'], base: ['tower'], final: ['tower'], landing: ['tower', 'approach'], goaround: ['tower', 'approach'],
    runway_clear: ['tower', 'ground'], checkin: ['approach', 'tower'], inbound: ['approach'], leaving: ['approach', 'tower']
  };

  async function handle(text) {
    const t = telemetry();
    if (!t.playing) { pushLog('PILOTO', text); return say(`${cs()}, frequência em espera. Inicie o voo para estabelecer contato.`, { immediate: true }); }
    interrupt(); // piloto transmitindo corta o ATC (rádio half-duplex)
    pushLog('PILOTO', text, state.sector, { pilot: true });
    return handleParsed(parse(text), text);
  }

  async function handleParsed(p, text, opts = {}) {
    const t = telemetry();
    if (!t.playing) return say(`${cs()}, frequência em espera. Inicie o voo para estabelecer contato.`, { immediate: true });
    if (t.crashed) return say(`${cs()}, ocorrência observada. Simulação interrompida.`, { immediate: true });
    state.lastIntent = p.intent;
    if (p.plan) state.plan = p.plan;
    if (p.sector && p.sector !== state.sector) state.pilotContact[p.sector] = true;

    if (!opts.noReadback && checkReadback(p)) return;
    if (p.sector === 'atis') return doAtis(t);
    if (p.sector && p.sector !== state.sector) {
      if (cfg.strictFrequency === false) setSector(p.sector);
      else return say(`${cs()}, esta é a ${secName(state.sector)}. Para ${secName(p.sector)}, sintonize ${freqSay(p.sector)}.`);
    }
    if (p.onlyCall) return say(`${cs()}, ${secName(state.sector)}, prossiga.`);

    const ok = ALLOWED[p.intent];
    if (ok && !ok.includes(state.sector) && !state.emergency) return handoffTo(ok[0], 'frequência incorreta');
    return act(p, t, text);
  }

  function doAtis(t) {
    state.atis.heard = atisCurrent();
    return say(atisText(t), { sector: 'atis', role: 'atis', from: 'ATIS', immediate: true, noRepeat: true });
  }

  // Pistas sempre cotejadas com designação completa; "tráfego" simulado para sequenciamento
  function act(p, t, text) {
    const sec = state.sector, c = state.clr, f = state.flags;
    switch (p.intent) {
      /* ----- gerais ----- */
      case 'radiocheck': return say(`${cs()}, ${secName(sec)}, copio cinco.`);
      case 'atis': return doAtis(t);
      case 'repeat': return say(state.lastReply || `${cs()}, sem transmissão anterior.`, { immediate: true });
      case 'unable': return say(`${cs()}, recebido. Informe intenções.`);
      case 'status': return say(`${cs()}, ${t.onGround ? 'no solo' : 'em voo'}, velocidade indicada ${Math.round(t.ias)} nós, proa ${pad(t.heading)} graus, altitude ${round5(t.msl)} pés.`);
      case 'stop': case 'ack': return;
      case 'mayday': case 'panpan': return doEmergency(p.intent, t);
      case 'emerg_info': return doEmergencyInfo(t);
      case 'cancel_emerg': return doCancelEmergency(t);

      /* ----- SOLO ----- */
      case 'startup': {
        if (!t.onGround) return say(`${cs()}, negativo, aeronave em voo.`);
        Object.assign(c, { startup: true, taxi: false, lineup: 0, takeoff: 0, landing: 0, touchgo: 0 });
        state.runway = null; state.afterLanding = false; state.trafficChecked = false; state.vt = null; state.emergency = null;
        setPhase('startup');
        const rw = pickRunway(t);
        expectReadback('startup', { qnh: qnh() });
        const wnd = windText();
        const info = state.atis.heard ? infoTag() : ` Pista em uso ${rw}${wnd ? ', ' + wnd : ''}.`;
        const run = t.engine !== 'off' ? 'ciente, ' : '';
        return say(`${first()}, ${run}acionamento aprovado, QNH ${qnh()}.${info} Informe pronto para táxi.`);
      }
      case 'taxi': {
        if (!t.onGround) return say(`${cs()}, negativo, aeronave não está no solo.`);
        if (t.engine !== 'on') return say(`${cs()}, aguarde, motor não consta ligado.`);
        if (state.afterLanding) { c.taxi = false; setPhase('taxi'); expectReadback('apron'); return say(`${first()}, táxi para o pátio.`); }
        const rw = pickRunway(t);
        c.taxi = true; setPhase('taxi');
        expectReadback('taxi', { runway: rw, qnh: qnh() });
        return say(`${first()}, táxi para o ponto de espera pista ${rw}, QNH ${qnh()}.${infoTag()} Mantenha fora da pista e informe no ponto de espera.`);
      }
      case 'taxi_apron': {
        if (!t.onGround) return say(`${cs()}, negativo, aeronave não está no solo.`);
        setPhase('taxi'); c.taxi = false; expectReadback('apron');
        return say(`${first()}, táxi para o pátio, via pista de táxi.`);
      }
      case 'shutdown': {
        if (!t.onGround) return say(`${cs()}, negativo, aeronave em voo.`);
        setPhase('cold'); Object.assign(c, { startup: false, taxi: false, lineup: 0, takeoff: 0, landing: 0, touchgo: 0 }); state.runway = null; state.afterLanding = false;
        return say(`${cs()}, recebido. Bom descanso.`);
      }
      case 'hold': {
        if (!t.onGround) return say(`${cs()}, informe posição.`);
        if (!c.taxi && !state.afterLanding) return say(`${cs()}, não consta táxi autorizado. Solicite táxi ao Solo.`);
        setPhase('hold');
        if (sec === 'ground') return handoffTo('tower', 'mantenha posição');
        expectReadback('hold');
        return say(`${first()}, pista ${pickRunway(t)}, mantenha posição.`);
      }

      /* ----- TORRE: saída ----- */
      case 'ready': case 'lineup': case 'takeoff': {
        if (p.rwy && state.runway && p.rwy !== state.runway.slice(0, 2)) return say(`${cs()}, pista ${state.runway} em uso.`);
        if (!t.onGround) return say(`${cs()}, negativo, aeronave já em voo.`);
        if (!c.taxi && !c.lineup) return handoffTo('ground', 'não consta táxi autorizado');
        if (t.engine !== 'on') return say(`${cs()}, negativo, motor não consta ligado.`);
        if (t.parking) return say(`${cs()}, negativo, freio de estacionamento aplicado.`);
        const dr = distToRunway(t.position);
        if (dr != null && dr > T.holdMaxDist && !onRunway(t.position)) return say(`${cs()}, informe quando no ponto de espera da pista ${pickRunway(t)}.`);
        if (p.intent === 'ready' || p.intent === 'lineup') setPhase('hold');
        if (!state.emergency) {
          if (state.holdUntil > Date.now()) return say(`${cs()}, mantenha posição, aguarde tráfego.`);
          if (vtActive() && state.vt.kind === 'arrival') return say(`${cs()}, mantenha posição, ${state.vt.type} em final pista ${pickRunway(t)}.`);
          if (!state.trafficChecked && Math.random() < T.trafficChance) {
            state.trafficChecked = true;
            const v = spawnTraffic('arrival', 30 + Math.random() * 20);
            state.holdUntil = v.until;
            return say(`${cs()}, mantenha posição, ${v.type} em final pista ${pickRunway(t)}.`);
          }
        }
        if (t.gs > T.taxiGs) return say(`${cs()}, mantenha posição.`);
        // "alinhar e aguardar" (mais comum com tráfego próximo) ou autorização direta
        if (p.intent !== 'takeoff' && !c.lineup && !state.emergency && Math.random() < T.lineupChance) { f.lineupAuto = true; return issueLineup(t); }
        return issueTakeoff(t);
      }
      case 'goaround': {
        if (t.onGround) return say(`${cs()}, consta no solo. Informe intenções.`);
        c.landing = 0; c.touchgo = 0; state.landingRequested = false; f.goAround = true; setPhase('goaround');
        return say(`${cs()}, recebido, arremeta. Suba para ${round5(t.msl - t.agl + 1000)} pés e mantenha circuito de tráfego. Reporte na perna do vento.`, { immediate: true });
      }
      case 'checkin': {
        if (t.onGround) return say(`${cs()}, telemetria indica aeronave no solo.`);
        if (sec === 'tower') return say(`${cs()}, recebido. Mantenha circuito de tráfego, reporte perna do vento.`);
        f.radarId = true; if (!state.squawk) newSquawk();
        return say(`${first()}, radar identificado${t.dist != null ? `, ${miles(t.dist)} ${quadrant(t.bearing)} do aeródromo` : ''}. Mantenha VFR, informe intenções.`);
      }
      case 'leaving': {
        if (t.onGround) return say(`${cs()}, telemetria indica aeronave no solo.`);
        setPhase('enroute'); state.plan = 'depart'; f.radarId = false;
        return say(`${cs()}, autorizado deixar a frequência. Mantenha VFR, bom voo.`);
      }
      case 'runway_clear': {
        if (!t.onGround) return say(`${cs()}, recebido. Telemetria indica aeronave em voo.`);
        setPhase('taxi'); f.rollout = false; state.runway = null;
        return sec === 'tower' ? handoffTo('ground', 'recebido') : say(`${first()}, táxi para o pátio.`);
      }

      /* ----- TORRE / APROXIMAÇÃO: chegada ----- */
      case 'inbound': case 'landing': case 'touchgo': case 'downwind': case 'base': case 'final': {
        if (t.onGround) return say(`${cs()}, consta no solo. Solicite táxi.`);
        const rw = pickRunway(t);
        if (p.rwy && p.rwy !== rw.slice(0, 2) && !state.emergency) return say(`${cs()}, pista ${rw} em uso.`);
        if (p.intent === 'touchgo') { state.plan = 'pattern'; f.tgoPlanned = true; } else if (p.intent === 'landing' || p.intent === 'inbound') f.tgoPlanned = false;
        if (p.intent === 'landing' && /pouso completo|full stop/.test(p.s)) f.tgoPlanned = false;
        if (sec === 'approach') {
          state.landingRequested = true; if (!state.squawk) newSquawk(); f.radarId = true;
          if (t.dist != null && t.dist > T.approachHandoffNm) {
            f.inbound = true; setPhase('inbound');
            return say(`${first()}, radar identificado, ${miles(t.dist)} ${quadrant(t.bearing)}. Pista ${rw} em uso, ${withWind()}QNH ${qnh()}.${infoTag()} Mantenha VFR, reporte a ${miles(T.approachHandoffNm)}.`);
          }
          return handoffTo('tower', `pista ${rw}, prossiga para a Torre`);
        }
        // Torre
        state.landingRequested = true;
        if (p.intent === 'downwind') { setPhase('pattern'); return say(`${first()}, ${withWind()}pista ${rw}, ${trafficSeq(t)}, reporte final.`); }
        if (p.intent === 'base') { setPhase('pattern'); return say(`${cs()}, recebido, reporte final.`); }
        if (p.intent === 'final' || p.intent === 'landing' || p.intent === 'touchgo') {
          const far = t.dist != null && t.dist > T.towerFinalNm && p.intent !== 'final';
          if (far && !state.emergency) return say(`${first()}, ${withWind()}pista ${rw} em uso, ${trafficSeq(t)}, reporte final.`);
          if (!state.emergency && !vtActive() && t.agl > 400 && Math.random() < 0.15) spawnTraffic('departure', 25);
          if (blockedByTraffic()) return say(`${cs()}, ${state.vt.type} decolando, aguarde autorização de pouso.`);
          return issueLanding(t, f.tgoPlanned || p.intent === 'touchgo' ? 'touchgo' : 'land');
        }
        return say(`${first()}, ${withWind()}pista ${rw}, reporte final.`);
      }

      case 'handoff': {
        const next = { ground: 'tower', tower: 'approach', approach: 'tower' }[sec];
        return handoffTo(next);
      }
      default: {
        if (window.DFS_ATC_ONLINE?.configured) {
          return window.DFS_ATC_ONLINE.ask(text).then(o => o && say(o)).catch(e => { console.warn('[DFS ATC] online:', e); }).then(r => r || say(`${cs()}, ${secName(sec)}, não copiei. Repita.`));
        }
        return say(`${cs()}, ${secName(sec)}, não copiei. Repita.`);
      }
    }
  }

  // sequenciamento simulado: "número um" ou "número dois, siga o Cessna 182 na final"
  function trafficSeq(t) {
    if (state.emergency) return 'número um';
    if (!vtActive() && Math.random() < T.trafficChance * 0.8) spawnTraffic('arrival', 35 + Math.random() * 25);
    if (vtActive() && state.vt.kind === 'arrival') { state.seq = 2; return `número dois, siga ${state.vt.type} na final`; }
    state.seq = 1; return 'número um';
  }
  const blockedByTraffic = () => !state.emergency && vtActive() && state.vt.kind === 'departure';

  /* ---------- emergência ---------- */
  function doEmergency(kind, t) {
    state.emergency = kind; setPhase('emergency'); state.holdUntil = 0; state.vt = null;
    const rw = pickRunway(t), tag = kind === 'mayday' ? 'MAYDAY' : 'PAN-PAN';
    fire('dfs-atc-emergency', kind);
    const where = t.onGround ? 'Mantenha posição, serviço de salvamento e combate a incêndio acionado.' : `Pista ${rw} disponível, ${withWind()}QNH ${qnh()}.`;
    return say(`${tag} recebido, ${cs()}. ${where} Informe natureza da emergência, pessoas a bordo e autonomia.`, { urgent: true, immediate: true });
  }
  function doEmergencyInfo(t) {
    if (!state.emergency) return say(`${cs()}, ${secName(state.sector)}, não consta emergência declarada. Informe intenções.`);
    state.flags.emergInfo = true;
    return say(`${cs()}, recebido. Serviços de emergência posicionados, tráfego instruído a manter fora. ${t.onGround ? 'Aguarde instruções.' : `Pista ${pickRunway(t)} livre para você, autorizado pouso quando pronto.`}`, { urgent: true });
  }
  function doCancelEmergency(t) {
    if (!state.emergency) return say(`${cs()}, ${secName(state.sector)}, recebido.`);
    state.emergency = null; setPhase(t.onGround ? 'taxi' : 'airborne'); fire('dfs-atc-emergency', null);
    return say(`${cs()}, recebido, emergência cancelada. Informe intenções.`);
  }

  /* ---------- chamadas proativas (o ATC age sem ser chamado) ---------- */
  function proactive(t, now) {
    const f = state.flags, c = state.clr;
    // decolou
    if (state.lastOnGround === true && !t.onGround) {
      if (c.takeoff) { setPhase('airborne'); c.takeoff = 0; f.dep = true; f.depAt = now; }
      else if (f.tgo) { f.tgo = false; setPhase('pattern'); state.landingRequested = false; say(`${cs()}, mantenha circuito de tráfego, reporte perna do vento.`); }
    }
    if (f.dep && !t.onGround) {
      if (state.plan === 'pattern' && t.agl > T.patternAgl && state.sector === 'tower') { f.dep = false; setPhase('pattern'); say(`${cs()}, reporte perna do vento.`); }
      else if (state.plan !== 'pattern' && t.agl > T.handoffAgl && state.sector === 'tower') { f.dep = false; handoffTo('approach', 'deixando a zona de tráfego', { squawk: newSquawk() }); }
    }
    // toque
    if (state.lastOnGround === false && t.onGround) {
      c.landing = 0; state.landingRequested = false; f.dep = false;
      if (c.touchgo) { c.touchgo = 0; f.tgo = true; setPhase('pattern'); }
      else { setPhase('landed'); state.afterLanding = true; f.rollout = true; }
    }
    if (f.rollout && t.onGround && state.sector === 'tower') {
      const on = onRunway(t.position);
      if ((on === false && t.gs < 40) || (on === null && t.gs < 15)) {
        f.rollout = false; state.runway = null; setPhase('taxi');
        handoffTo('ground', 'pista livre');
      }
    }
    // aproximação instável / pista ocupada
    if ((c.landing || c.touchgo) && !t.onGround && !f.goAround && t.agl < T.unstableAgl && t.ias > T.unstableIas) {
      f.goAround = true; c.landing = 0; c.touchgo = 0; state.landingRequested = false; setPhase('goaround');
      say(`${cs()}, arremeta, arremeta. Aproximação instável.`, { immediate: true, urgent: true });
    }
    // Aproximação -> Torre em curta distância
    if (f.inbound && state.sector === 'approach' && t.dist != null && t.dist <= T.approachHandoffNm && !t.onGround) {
      f.inbound = false; handoffTo('tower', `pista ${pickRunway(t)}`);
    }
    // readback não recebido
    const pd = state.pending;
    if (pd && !pd.nagged && now - pd.t > T.readbackWait) {
      pd.nagged = true;
      say(`${cs()}, coteje ${{ startup: 'a partida e o QNH', taxi: 'o táxi, pista e QNH', apron: 'o táxi', hold: 'a instrução', lineup: 'a autorização de alinhar', takeoff: 'a autorização de decolagem', land: 'a autorização de pouso', touchgo: 'a autorização de toque e arremetida', handoff: 'a frequência', squawk: 'o código' }[pd.kind] || 'a instrução'}.`);
    }
    if (pd && now - pd.t > T.readbackGive) clearPending();
    // liberação após tráfego em final (ou alinhado)
    if (state.holdUntil && now > state.holdUntil && t.onGround && t.gs < T.taxiGs && state.sector === 'tower' && !c.takeoff) {
      state.holdUntil = 0; issueTakeoff(t);
    }
    // alinhou e aguarda: após alguns segundos a Torre autoriza a decolagem
    if (c.lineup && !c.takeoff && t.onGround && state.sector === 'tower' && now - c.lineup > 7000 + (f.lineupJitter || (f.lineupJitter = Math.random() * 8000)) && !state.pending && onRunway(t.position) !== false) {
      f.lineupJitter = 0; issueTakeoff(t);
    }
    if (c.lineup && now - c.lineup > 120000) c.lineup = 0;
    // pouso liberado em final curta (ou reta, com distância)
    if (state.landingRequested && !c.landing && !c.touchgo && !t.onGround && state.sector === 'tower' && !state.pending) {
      const near = t.agl < 800 || (t.dist != null && t.dist < 2.5 && t.agl < T.towerCtrlAgl);
      if (near) { if (blockedByTraffic()) { if (!f.advised) { f.advised = true; say(`${cs()}, aguarde autorização de pouso, ${state.vt.type} decolando.`); } } else { f.advised = false; issueLanding(t, f.tgoPlanned ? 'touchgo' : 'land'); } }
    }
    // pista ocupada na curta final: arremeter
    if (state.landingRequested && !c.landing && !c.touchgo && !t.onGround && t.agl < 250 && blockedByTraffic() && !f.goAround) {
      f.goAround = true; state.landingRequested = false; setPhase('goaround');
      say(`${cs()}, arremeta, arremeta. Pista ocupada.`, { immediate: true, urgent: true });
    }
    // incursão em pista
    const on = t.onGround ? onRunway(t.position) : null;
    if (on && !c.takeoff && !c.landing && !c.touchgo && !c.lineup && !f.rollout && !f.tgo && !f.incursion) {
      f.incursion = true;
      say(`${cs()}, você está na pista sem autorização. Livre a pista imediatamente.`, { immediate: true, urgent: true });
    } else if (!on) f.incursion = false;
    // validade da autorização
    if (c.takeoff && now - c.takeoff > T.clearanceTtl && t.onGround && t.gs < T.taxiGs) c.takeoff = 0;
  }

  function update() {
    const t = telemetry();
    if (t.playing && !state.wasPlaying) {   // novo voo
      state.contacted = false; state.flags = {}; state.pilotContact = {}; state.vt = null; state.emergency = null;
      state.pending = null; state.runway = null; state.plan = 'depart'; state.squawk = null; state.afterLanding = false;
      Object.assign(state.clr, { startup: false, taxi: false, lineup: 0, takeoff: 0, landing: 0, touchgo: 0 });
      state.atis.heard = null; setSector('ground'); setPhase(t.onGround ? 'cold' : 'airborne'); fire('dfs-atc-pending', null);
      if (!t.onGround) { setSector(t.dist != null && t.dist > 5 ? 'approach' : 'tower'); }
    }
    state.wasPlaying = t.playing;
    if (t.playing && !t.crashed) { try { proactive(t, Date.now()); } catch (e) { console.warn('[DFS ATC]', e); } }
    state.lastTelemetry = t; state.lastOnGround = t.onGround;
    fire('dfs-atc-telemetry', t);
  }

  /* ---------- botões: catálogo de pedidos ----------
     Cada pedido gera a chamada que um piloto faria (com nome do órgão no 1º contato), é transmitida (opcionalmente
     com voz de piloto) e processada pelo MESMO motor da fala. O painel mostra os pedidos do órgão sintonizado. */
  const fac = () => (state.pilotContact[state.sector] ? secName(state.sector) : `${airportName()} ${secName(state.sector)}`);
  const alt = t => `${round5(t.msl)} pés`;
  const posRep = t => (t.dist != null ? `${t.dist < 1 ? 'menos de 1 milha' : miles(t.dist)} ao ${quadrant(t.bearing)}` : '');
  const infoSay = () => (state.atis.heard ? `com informação ${state.atis.heard}, ` : '');
  const rwOf = t => pickRunway(t);

  const ACTIONS = [
    // GERAL
    { id: 'radiocheck', group: 'geral', sector: '*', label: 'Teste de rádio', intent: 'radiocheck', phrase: t => `${fac()}, ${cs()}, verificação de rádio, como me copia?` },
    { id: 'atis', group: 'geral', sector: '*', label: 'Ouvir ATIS', intent: 'atis', silent: true, rec: (s, t) => t.onGround && !s.atis.heard && s.phase === 'cold' },
    { id: 'repeat', group: 'geral', sector: '*', label: 'Repita', intent: 'repeat', phrase: () => `${cs()}, repita.` },
    { id: 'unable', group: 'geral', sector: '*', label: 'Impossível cumprir', intent: 'unable', phrase: () => `${cs()}, impossível cumprir.` },
    { id: 'mayday', group: 'emerg', sector: '*', label: 'MAYDAY', intent: 'mayday', phrase: () => `MAYDAY, MAYDAY, MAYDAY, ${fac()}, ${cs()}, ${cfg.aircraftType || 'Cessna 172'}, falha de motor, solicito pouso imediato.`, hidden: s => !!s.emergency },
    { id: 'panpan', group: 'emerg', sector: '*', label: 'PAN-PAN', intent: 'panpan', phrase: () => `PAN-PAN, PAN-PAN, PAN-PAN, ${fac()}, ${cs()}, problema técnico, solicito prioridade para pouso.`, hidden: s => !!s.emergency },
    { id: 'emerg_info', group: 'emerg', sector: '*', label: 'Informar dados', intent: 'emerg_info', phrase: () => `${cs()}, duas pessoas a bordo, autonomia uma hora, falha de motor.`, rec: s => !!s.emergency && !s.flags.emergInfo, shown: s => !!s.emergency },
    { id: 'cancel_emerg', group: 'emerg', sector: '*', label: 'Cancelar emergência', intent: 'cancel_emerg', phrase: () => `${cs()}, cancelo a emergência, condições normais.`, shown: s => !!s.emergency },

    // SOLO
    { id: 'startup', group: 'solo', sector: 'ground', label: 'Solicitar acionamento', intent: 'startup', phrase: t => `${fac()}, ${cs()}, ${t.onGround && t.engine === 'off' ? 'estacionado no pátio, ' : ''}${infoSay()}solicita acionamento.`, rec: (s, t) => t.onGround && !s.clr.startup && !s.clr.taxi && t.engine === 'off' },
    { id: 'taxi', group: 'solo', sector: 'ground', label: 'Solicitar táxi', intent: 'taxi', phrase: t => `${fac()}, ${cs()}, ${infoSay()}pronto para táxi.`, rec: (s, t) => t.onGround && t.engine === 'on' && !s.clr.taxi && !s.afterLanding && s.phase !== 'hold' },
    { id: 'hold', group: 'solo', sector: 'ground', label: 'No ponto de espera', intent: 'hold', phrase: t => `${fac()}, ${cs()}, no ponto de espera pista ${rwOf(t)}.`, rec: (s, t) => t.onGround && s.clr.taxi && !s.afterLanding },
    { id: 'taxi_apron', group: 'solo', sector: 'ground', label: 'Táxi para o pátio', intent: 'taxi_apron', phrase: t => `${fac()}, ${cs()}, pista ${rwOf(t)} livre, solicita táxi para o pátio.`, rec: (s, t) => t.onGround && s.afterLanding },
    { id: 'shutdown', group: 'solo', sector: 'ground', label: 'Estacionado / cortar motor', intent: 'shutdown', phrase: () => `${fac()}, ${cs()}, estacionado no pátio, encerrando.` },

    // TORRE — saída
    { id: 'ready_dep', group: 'torre', sector: 'tower', label: 'Pronto — saída', intent: 'ready', extra: { plan: 'depart' }, phrase: t => `${fac()}, ${cs()}, ponto de espera pista ${rwOf(t)}, pronto para saída.`, rec: (s, t) => t.onGround && s.clr.taxi && !s.clr.lineup && !s.clr.takeoff && !s.afterLanding },
    { id: 'ready_pat', group: 'torre', sector: 'tower', label: 'Pronto — circuito', intent: 'ready', extra: { plan: 'pattern' }, phrase: t => `${fac()}, ${cs()}, ponto de espera pista ${rwOf(t)}, pronto para saída, permanecer no circuito de tráfego.`, rec: (s, t) => false },
    { id: 'takeoff', group: 'torre', sector: 'tower', label: 'Solicitar decolagem', intent: 'takeoff', phrase: t => `${cs()}, alinhado pista ${rwOf(t)}, solicita decolagem.`, rec: (s, t) => t.onGround && s.clr.lineup && !s.clr.takeoff },
    { id: 'runway_clear', group: 'torre', sector: 'tower', label: 'Pista livre', intent: 'runway_clear', phrase: t => `${cs()}, pista ${rwOf(t)} livre.`, rec: (s, t) => t.onGround && s.afterLanding },
    // TORRE — circuito e pouso
    { id: 'downwind', group: 'circuito', sector: 'tower', label: 'Perna do vento', intent: 'downwind', phrase: t => `${fac()}, ${cs()}, perna do vento pista ${rwOf(t)}.`, rec: (s, t) => !t.onGround && s.phase === 'pattern' },
    { id: 'base', group: 'circuito', sector: 'tower', label: 'Perna base', intent: 'base', phrase: t => `${cs()}, perna base pista ${rwOf(t)}.` },
    { id: 'final', group: 'circuito', sector: 'tower', label: 'Final', intent: 'final', phrase: t => `${cs()}, final pista ${rwOf(t)}${state.flags.tgoPlanned ? ', toque e arremetida' : ', para pouso completo'}.`, rec: (s, t) => !t.onGround && (s.phase === 'pattern' || s.phase === 'inbound' || s.landingRequested) && !s.clr.landing && !s.clr.touchgo },
    { id: 'land_req', group: 'circuito', sector: 'tower', label: 'Solicitar pouso', intent: 'landing', phrase: t => `${fac()}, ${cs()}, ${posRep(t) ? posRep(t) + ', ' : ''}${alt(t)}, ${infoSay()}para pouso completo.`, rec: (s, t) => !t.onGround && s.phase !== 'final' && !s.landingRequested && !s.clr.landing },
    { id: 'touchgo_req', group: 'circuito', sector: 'tower', label: 'Toque e arremetida', intent: 'touchgo', phrase: t => `${cs()}, solicita toque e arremetida pista ${rwOf(t)}.` },
    { id: 'goaround', group: 'circuito', sector: '*', label: 'Arremetendo', intent: 'goaround', phrase: () => `${cs()}, arremetendo.`, rec: (s, t) => !t.onGround && s.phase === 'goaround' },
    { id: 'leaving_t', group: 'circuito', sector: 'tower', label: 'Saindo da zona', intent: 'leaving', phrase: t => `${fac()}, ${cs()}, saindo da zona de tráfego, ${alt(t)}.` },

    // APROXIMAÇÃO
    { id: 'checkin', group: 'aprox', sector: 'approach', label: 'Check-in após decolagem', intent: 'checkin', phrase: t => `${fac()}, ${cs()}, após decolagem, ${alt(t)}, VFR.`, rec: (s, t) => !t.onGround && s.phase === 'airborne' && !s.flags.radarId },
    { id: 'inbound', group: 'aprox', sector: 'approach', label: 'Ingresso para pouso', intent: 'inbound', phrase: t => `${fac()}, ${cs()}, ${posRep(t) ? posRep(t) + ', ' : ''}${alt(t)}, ${infoSay()}VFR, solicita ingresso para pouso.`, rec: (s, t) => !t.onGround && !s.landingRequested && s.phase !== 'final' },
    { id: 'land_app', group: 'aprox', sector: 'approach', label: 'Solicitar pouso', intent: 'landing', phrase: t => `${fac()}, ${cs()}, ${posRep(t) ? posRep(t) + ', ' : ''}${alt(t)}, solicita pouso.` },
    { id: 'leaving_a', group: 'aprox', sector: 'approach', label: 'Deixando a frequência', intent: 'leaving', phrase: t => `${fac()}, ${cs()}, ${alt(t)}, deixando a zona de controle, solicita deixar a frequência.` }
  ];
  const BYID = Object.fromEntries(ACTIONS.map(a => [a.id, a]));

  function actions() {
    const t = state.lastTelemetry || telemetry();
    const AIR = new Set(['downwind', 'base', 'final', 'land_req', 'touchgo_req', 'leaving_t', 'goaround', 'checkin', 'inbound', 'land_app', 'leaving_a']);
    const GND = new Set(['startup', 'taxi', 'hold', 'taxi_apron', 'shutdown', 'ready_dep', 'ready_pat', 'takeoff', 'runway_clear']);
    return ACTIONS.filter(a => (a.shown ? a.shown(state, t) : true) && !(a.hidden && a.hidden(state, t)) && !(AIR.has(a.id) && t.onGround) && !(GND.has(a.id) && !t.onGround))
      .map(a => ({ id: a.id, label: a.label, group: a.group, sector: a.sector, recommended: !!(a.rec && safeRec(a, t)) }));
  }
  const safeRec = (a, t) => { try { return a.rec(state, t); } catch { return false; } };

  // transmite uma fala de piloto (log + voz opcional) e executa o callback depois dela
  function pilotTransmit(text, then) {
    const my = ++reqToken;
    interrupt(); reqToken = my;
    pushLog('PILOTO', text, state.sector, { pilot: true });
    state.pilotContact[state.sector] = true;
    const spoke = state.speakPilot && window.DFS_ATC_VOICE ? window.DFS_ATC_VOICE.speak(spokenCallsign(text), 'pilot', {}) : Promise.resolve();
    return Promise.resolve(spoke).then(() => { if (my === reqToken) return then(); });
  }

  function request(id) {
    const a = BYID[id], t = telemetry();
    if (!a) return;
    if (!t.playing) { pushLog('SISTEMA', 'Inicie o voo para usar o rádio.'); return; }
    if (t.crashed) return;
    if (a.silent) { interrupt(); return doAtis(t); }                      // ATIS: só escuta (frequência de gravação)
    if (a.sector !== '*' && a.sector !== state.sector) {                  // pedido de outro órgão: o piloto precisa sintonizar
      if (state.autoTune) setSector(a.sector);
      else return say(`Sintonize ${secName(a.sector)} ${freqSay(a.sector)}.`, { immediate: true, from: 'RÁDIO', noRepeat: true });
    }
    const text = a.phrase(t);
    const p = Object.assign(parse(text), { intent: a.intent }, a.extra || {});
    p.sector = null; p.onlyCall = false;
    if (a.extra?.plan) state.plan = a.extra.plan;
    return pilotTransmit(text, () => handleParsed(p, text, { noReadback: true }));
  }

  window.DFS_ATC_CORE = {
    state, telemetry, handle, handleLocal: handle, parse, say, pushLog, setSector, setPhase, interrupt, update,
    request, actions, readbackPhrase, autoReadback, atisText: () => atisText(telemetry()),
    setOption(k, v) { if (k in { autoTune: 1, autoReadback: 1, speakPilot: 1 }) state[k] = !!v; },
    get airport() { return airportName(); },
    get sectors() { return sectors; }
  };
  setInterval(update, 1000);
})();
