/* DFS ATC — voz v3: vozes distintas por órgão, leitura de números em português, cadência humana com pausas,
   ruído/squelch de rádio, voz de piloto e TTS opcional por servidor com filtro de rádio. */
(() => {
  'use strict';
  const cfg = window.DFS_ATC_CONFIG || {};
  const synth = window.speechSynthesis;
  let voices = [], speaking = false, actx = null, curSrc = null, noiseSrc = null, noiseGain = null, runId = 0;
  const assigned = {};   // setor/papel -> SpeechSynthesisVoice
  const persona = {};    // setor/papel -> { pitch, rate } sorteado por sessão (cada controlador tem seu jeito)

  function loadVoices() { voices = synth ? synth.getVoices() : []; for (const k in assigned) delete assigned[k]; }
  if (synth) { loadVoices(); synth.addEventListener?.('voiceschanged', loadVoices); }

  /* ---------- escolha das vozes ---------- */
  function score(v) {
    const n = v.name; let s = 0;
    if (/natural|neural|online/i.test(n)) s += 100;
    if (/google/i.test(n)) s += 60;
    if (/microsoft.*(antonio|donato|humberto|francisca|thalita|brenda|giovanna|leila|valerio)/i.test(n)) s += 50;
    if (/premium|enhanced|siri|felipe|luciana|eddy|reed|flo|shelley/i.test(n)) s += 40;
    if (!v.localService) s += 10;
    if (/compact|e.?speak|default/i.test(n)) s -= 80;
    return s;
  }
  const isMale = v => /antonio|donato|humberto|valerio|felipe|daniel|jorge|ricardo|male|masculin/i.test(v.name);
  function ptPool() {
    const pt = voices.filter(v => /^pt(-|_)?BR$/i.test(v.lang));
    const pool = pt.length ? pt : voices.filter(v => /^pt/i.test(v.lang));
    return pool.slice().sort((a, b) => score(b) - score(a));
  }
  // Cada papel recebe, se houver, uma voz diferente (masculinas primeiro p/ controladores); com 1 voz só, varia tom/cadência.
  function voiceFor(role) {
    if (cfg.voiceName) { const f = voices.find(v => v.name === cfg.voiceName); if (f) return f; }
    if (assigned[role] !== undefined) return assigned[role];
    const pool = ptPool();
    if (!pool.length) return (assigned[role] = null);
    const order = ['ground', 'tower', 'approach', 'atis', 'pilot'];
    const males = pool.filter(isMale), females = pool.filter(v => !isMale(v));
    const ranked = role === 'atis' ? [...females, ...males] : role === 'pilot' ? [...males.slice(1), ...females, ...males] : [...males, ...females];
    const i = Math.max(0, order.indexOf(role));
    return (assigned[role] = ranked[i % ranked.length] || pool[0]);
  }
  function personaFor(role) {
    if (!persona[role]) persona[role] = { pitch: 1 + (Math.random() - 0.5) * 0.08, rate: 1 + (Math.random() - 0.5) * 0.06 };
    return persona[role];
  }

  /* ---------- texto falado (números por extenso, em português) ---------- */
  const D = ['zero', 'um', 'dois', 'três', 'quatro', 'cinco', 'seis', 'sete', 'oito', 'nove'];
  const U = ['zero', 'um', 'dois', 'três', 'quatro', 'cinco', 'seis', 'sete', 'oito', 'nove', 'dez', 'onze', 'doze', 'treze', 'quatorze', 'quinze', 'dezesseis', 'dezessete', 'dezoito', 'dezenove'];
  const TE = ['', '', 'vinte', 'trinta', 'quarenta', 'cinquenta', 'sessenta', 'setenta', 'oitenta', 'noventa'];
  const CE = ['', 'cento', 'duzentos', 'trezentos', 'quatrocentos', 'quinhentos', 'seiscentos', 'setecentos', 'oitocentos', 'novecentos'];
  const digits = s => String(s).split('').map(c => D[+c] ?? c).join(' ');
  function below1000(n) {
    if (n === 100) return 'cem';
    if (n < 20) return U[n];
    if (n < 100) return TE[Math.floor(n / 10)] + (n % 10 ? ' e ' + U[n % 10] : '');
    const r = n % 100;
    return CE[Math.floor(n / 100)] + (r ? ' e ' + below1000(r) : '');
  }
  function words(n) {            // 0..99999 (altitudes, distâncias, velocidades)
    n = Math.round(n);
    if (n < 0) return 'menos ' + words(-n);
    if (n < 1000) return below1000(n);
    const k = Math.floor(n / 1000), r = n % 1000;
    const head = k === 1 ? 'mil' : below1000(k) + ' mil';
    if (!r) return head;
    return head + (r < 100 || r % 100 === 0 ? ' e ' : ' ') + below1000(r);
  }
  const decimalWords = s => String(s).replace(/^(\d+)[.,](\d+)$/, (_, a, b) => `${words(+a)} vírgula ${digits(b)}`);

  const RWY_SFX = { L: 'esquerda', R: 'direita', C: 'centro' };
  function spoken(text) {
    let t = String(text);
    const P = (re, fn) => { t = t.replace(re, fn); };
    P(/\bQNH\s*(\d{3,4})\b/gi, (_, a) => `quê ene agá ${digits(a)}`);
    P(/\b(\d{3})[.,](\d{1,3})\b(?=\s*(?:MHz|mega)|[\s,.]|$)/g, (m, a, b) => `${digits(a)} decimal ${digits(b.replace(/0+$/, '') || '0')}`);
    P(/\b(?:pistas?|cabeceira)\s+(\d{2})([LRC])?\b/gi, (m, a, s) => `${/cabeceira/i.test(m) ? 'cabeceira' : 'pista'} ${digits(a)}${s ? ' ' + RWY_SFX[s.toUpperCase()] : ''}`);
    P(/\b(\d{2})([LRC])\b/g, (_, a, s) => `${digits(a)} ${RWY_SFX[s]}`);
    P(/\bvento\s+(\d{3})\s+graus,?\s+(\d{1,2})\s+n[óo]s/gi, (_, d, s) => `vento ${digits(d)} graus, ${digits(s)} nós`);
    P(/\brajadas?\s+(\d{1,2})\b/gi, (_, a) => `rajadas ${digits(a)}`);
    P(/\b(\d{3})\s+graus\b/gi, (_, a) => `${digits(a)} graus`);
    P(/\bc[óo]digo\s+(\d{4})\b/gi, (_, a) => `código ${digits(a)}`);
    P(/\bhora\s+(\d{4})\b/gi, (_, a) => `hora ${digits(a)}`);
    P(/\b(\d{1,2}[.]?\d{3}|\d{3,5})\s+p[ée]s\b/gi, (_, a) => `${words(+String(a).replace('.', ''))} pés`);
    P(/\b(\d+[.,]\d+|\d+)\s+(milhas?|km|quil[ôo]metros?)\b/gi, (_, a, u) => {
      const one = +String(a).replace(',', '.') === 1;
      if (/^m/i.test(u)) return `${/[.,]/.test(a) ? decimalWords(a) : one ? 'uma' : words(+a)} ${one ? 'milha' : 'milhas'}`;
      return `${/[.,]/.test(a) ? decimalWords(a) : words(+a)} ${one ? 'quilômetro' : 'quilômetros'}`;
    });
    P(/\b(\d{1,3})\s+n[óo]s\b/gi, (_, a) => `${words(+a)} nós`);
    P(/\b(\d{1,3})\s*(?:°\s*C|graus Celsius)\b/g, (_, a) => `${words(+a)} graus`);
    P(/\b(temperatura|ponto de orvalho)\s+(-?\d{1,2})\b/gi, (_, k, a) => `${k} ${words(+a)}`);
    P(/\b(\d+)\s+pessoas\b/gi, (_, a) => `${words(+a)} pessoas`);
    P(/\b(\d+)\s+(horas?|minutos?)\b/gi, (_, a, u) => {
      const fem = /^h/i.test(u), n = +a, w = n === 1 ? (fem ? 'uma' : 'um') : n === 2 && fem ? 'duas' : words(n);
      return `${w} ${n === 1 ? u.replace(/s$/i, '') : /s$/i.test(u) ? u : u + 's'}`;
    });
    P(/\b(\d+)\b/g, (_, a) => (a.length > 4 ? digits(a) : digits(a)));
    P(/\bhPa\b/g, 'hectopascais');
    P(/\bUTC\b/g, 'zulu');
    P(/\bATIS\b/g, 'áticis');
    P(/\bVFR\b/g, 'vê efe erre');
    P(/\bCTR\b/g, 'cê tê erre');
    P(/\bMAYDAY\b/gi, 'mêidei');
    P(/\bPAN-?\s?PAN\b/gi, 'pã pã');
    P(/\bQNH\b/g, 'quê ene agá');
    P(/\bPOB\b/g, 'pessoas a bordo');
    P(/\bNM\b/g, 'milhas');
    P(/\bCAVOK\b/g, 'cavoque');
    P(/[·•]/g, ',');
    return t.replace(/\s+/g, ' ').trim();
  }

  /* ---------- rádio: clique, ruído e squelch ---------- */
  function ensureAudio() {
    if (actx) return actx;
    const AC = window.AudioContext || window.webkitAudioContext;
    if (AC) actx = new AC();
    return actx;
  }
  function noiseBuffer(ctx, sec = 2) {
    const n = Math.floor(ctx.sampleRate * sec), buf = ctx.createBuffer(1, n, ctx.sampleRate), d = buf.getChannelData(0);
    let last = 0;
    for (let i = 0; i < n; i++) { const w = Math.random() * 2 - 1; last = (last + 0.02 * w) / 1.02; d[i] = (w * 0.6 + last * 3) * 0.7; }
    return buf;
  }
  function click(ms = 45, gain = 0.08) {
    if (cfg.radioClick === false) return;
    try {
      const ctx = ensureAudio(); if (!ctx) return;
      if (ctx.state === 'suspended') ctx.resume();
      const n = Math.floor(ctx.sampleRate * ms / 1000), buf = ctx.createBuffer(1, n, ctx.sampleRate), d = buf.getChannelData(0);
      for (let i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / n, 2);
      const src = ctx.createBufferSource(), flt = ctx.createBiquadFilter(), g = ctx.createGain();
      flt.type = 'bandpass'; flt.frequency.value = 1900; flt.Q.value = 0.8; g.gain.value = gain;
      src.buffer = buf; src.connect(flt); flt.connect(g); g.connect(ctx.destination); src.start();
    } catch (_) {}
  }
  // chiado contínuo de fundo enquanto a estação transmite (o TTS do navegador não passa pelo Web Audio)
  function noiseOn() {
    if (cfg.radioNoise === false || noiseSrc) return;
    try {
      const ctx = ensureAudio(); if (!ctx) return;
      if (ctx.state === 'suspended') ctx.resume();
      const src = ctx.createBufferSource(), bp = ctx.createBiquadFilter(), g = ctx.createGain();
      src.buffer = noiseBuffer(ctx); src.loop = true;
      bp.type = 'bandpass'; bp.frequency.value = 1700; bp.Q.value = 0.5;
      g.gain.setValueAtTime(0, ctx.currentTime);
      g.gain.linearRampToValueAtTime(Math.min(0.05, cfg.radioNoiseLevel ?? 0.012), ctx.currentTime + 0.08);
      src.connect(bp); bp.connect(g); g.connect(ctx.destination); src.start();
      noiseSrc = src; noiseGain = g;
    } catch (_) {}
  }
  function noiseOff() {
    try {
      if (!noiseSrc) return;
      const ctx = actx, s = noiseSrc, g = noiseGain; noiseSrc = noiseGain = null;
      g.gain.cancelScheduledValues(ctx.currentTime); g.gain.setValueAtTime(g.gain.value, ctx.currentTime);
      g.gain.linearRampToValueAtTime(0, ctx.currentTime + 0.06);
      setTimeout(() => { try { s.stop(); } catch (_) {} }, 120);
    } catch (_) {}
  }
  function tx(active, role) {
    speaking = active;
    if (active) noiseOn(); else noiseOff();
    window.dispatchEvent(new CustomEvent('dfs-atc-tx', { detail: { active, role } }));
  }

  /* ---------- TTS por servidor (opcional): cfg.ttsEndpoint ---------- */
  async function speakRemote(text, role) {
    const ctx = ensureAudio(); if (!ctx) return false;
    const ac = new AbortController(), to = setTimeout(() => ac.abort(), cfg.requestTimeoutMs || 9000);
    try {
      const r = await fetch(cfg.ttsEndpoint, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ text, language: cfg.language || 'pt-BR', role }), signal: ac.signal });
      if (!r.ok) throw new Error('HTTP ' + r.status);
      const buf = await ctx.decodeAudioData(await r.arrayBuffer());
      if (ctx.state === 'suspended') await ctx.resume();
      const src = ctx.createBufferSource(), hp = ctx.createBiquadFilter(), lp = ctx.createBiquadFilter(), comp = ctx.createDynamicsCompressor(), g = ctx.createGain();
      hp.type = 'highpass'; hp.frequency.value = 320; lp.type = 'lowpass'; lp.frequency.value = 3200; g.gain.value = 1.15;
      src.buffer = buf; src.connect(hp); hp.connect(lp); lp.connect(comp); comp.connect(g); g.connect(ctx.destination);
      tx(true, role); click(40);
      await new Promise(res => { curSrc = src; src.onended = res; src.start(); });
      curSrc = null; return true;
    } finally { clearTimeout(to); }
  }

  /* ---------- TTS do navegador: uma "frase de rádio" por vez, com pausas e prosódia ---------- */
  const rnd = (a, b) => a + Math.random() * (b - a);
  const sleep = ms => new Promise(r => setTimeout(r, ms));

  // Divide em trechos de fala: vírgula/ponto/ponto-e-vírgula viram micro-pausas, como um controlador faria.
  function chunks(text) {
    const raw = text.match(/[^.,;!?:]+[.,;!?:]?/g)?.map(x => x.trim()).filter(Boolean) || [text];
    const out = [];
    for (const r of raw) {                                   // junta trechos muito curtos ("Correto.", "um") ao vizinho
      if (out.length && (out[out.length - 1].length < 9) && !/[.!?]$/.test(out[out.length - 1])) out[out.length - 1] += ' ' + r;
      else out.push(r);
    }
    return out;
  }
  function utter(part, voice, role, sector, opts) {
    return new Promise(resolve => {
      const u = new SpeechSynthesisUtterance(part);
      const p = personaFor(role), s = (cfg.sectors || {})[role] || {};
      const end = /[.!?]$/.test(part), comma = /[,;:]$/.test(part);
      const hasNum = /\b(zero|um|dois|três|quatro|cinco|seis|sete|oito|nove|decimal)\b.*\b(zero|um|dois|três|quatro|cinco|seis|sete|oito|nove)\b/i.test(part);
      u.lang = cfg.language || 'pt-BR'; if (voice) u.voice = voice;
      let rate = (cfg.voiceRate || 1.05) * p.rate * rnd(0.97, 1.04) + (s.voiceRate || 0);
      if (hasNum) rate *= 0.93;                              // números e frequências são ditos com mais cuidado
      if (/^(correto|recebido|ciente|afirmativo|negativo)\b/i.test(part)) rate *= 1.06; // rotina sai mais rápida
      if (opts.urgent) rate *= 1.1;
      u.rate = Math.max(0.6, Math.min(1.6, rate));
      let pitch = (s.voicePitch || 1) * p.pitch;
      pitch *= end ? rnd(0.93, 0.97) : comma ? rnd(1.01, 1.05) : rnd(0.99, 1.03);   // cai no fim da frase, sustenta na vírgula
      if (opts.urgent) pitch *= 1.06;
      u.pitch = Math.max(0.5, Math.min(1.8, pitch));
      u.volume = 1;
      let done = false;
      const finish = () => { if (done) return; done = true; clearTimeout(guard); resolve(); };
      const guard = setTimeout(finish, 2500 + part.length * 160);
      u.onend = u.onerror = finish;
      try { synth.speak(u); } catch (_) { finish(); }
    });
  }
  async function speakLocal(text, role, opts) {
    if (!synth || !text) return false;
    const my = ++runId;
    const voice = voiceFor(role), parts = chunks(text);
    tx(true, role); click(40);
    try {
      await sleep(rnd(110, 200));                                           // tempo do PTT antes da primeira palavra
      for (let i = 0; i < parts.length; i++) {
        if (my !== runId) return true;                                      // cancelado (outro transmitiu por cima)
        await utter(parts[i], voice, role, role, opts);
        if (i < parts.length - 1) {
          const last = parts[i];
          await sleep(/[.!?]$/.test(last) ? rnd(260, 430) : rnd(90, 190));  // pausa de frase maior que pausa de vírgula
        }
      }
    } finally { if (my === runId && speaking) { tx(false, role); click(30, 0.06); } }
    return true;
  }

  /* ---------- API ---------- */
  async function speak(text, role = 'tower', opts = {}) {
    if (!text) return false;
    const t = spoken(text);
    if (cfg.ttsEndpoint) {
      try { if (await speakRemote(t, role)) { if (speaking) { tx(false, role); click(30, 0.06); } return true; } }
      catch (e) { console.warn('[DFS ATC] TTS remoto falhou, usando voz do navegador:', e); if (speaking) tx(false, role); }
    }
    return speakLocal(t, role, opts);
  }
  function cancel() {
    runId++;
    try { synth?.cancel(); } catch (_) {}
    try { curSrc?.stop(); } catch (_) {}
    if (speaking) tx(false);
  }

  function createRecognition(onText, onState) {
    const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SR) return null;
    const rec = new SR();
    rec.lang = cfg.recognitionLang || 'pt-BR';
    rec.continuous = false; rec.interimResults = false; rec.maxAlternatives = 5;
    rec.onstart = () => onState?.('listening');
    rec.onend = () => onState?.('idle');
    rec.onerror = e => onState?.(e.error === 'not-allowed' ? 'permission' : 'error', e.error);
    rec.onresult = e => {
      const alts = Array.from(e.results?.[0] || []).map(a => a.transcript).filter(Boolean);
      // prefere a alternativa que contém indicativo/órgão/pedido conhecido (reduz erro de reconhecimento)
      const known = /\b(dfs|delta fox\w*|torre|solo|aproxima\w+|mayday|pan.?pan|pista|decol\w+|pous\w+|t[aá]xi|partida|acionamento)\b/i;
      const t = alts.find(a => known.test(a)) || alts[0];
      if (t) onText?.(t);
    };
    return rec;
  }
  window.DFS_ATC_VOICE = {
    speak, cancel, createRecognition, spoken, click, unlock: ensureAudio,
    listVoices: () => voices.filter(v => /^pt/i.test(v.lang)).map(v => `${v.name} (${v.lang})${v.localService ? '' : ' [online]'}`),
    voiceFor: role => voiceFor(role)?.name || '(padrão)',
    get speaking() { return speaking; },
    get supported() { return !!(window.SpeechRecognition || window.webkitSpeechRecognition); }
  };
})();
