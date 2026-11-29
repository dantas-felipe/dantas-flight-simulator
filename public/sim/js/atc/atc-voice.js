/* DFS ATC — voz: escolha da melhor voz, prosódia por frase, TTS opcional por servidor com filtro de rádio */
(() => {
  'use strict';
  const cfg = window.DFS_ATC_CONFIG || {};
  const synth = window.speechSynthesis;
  let voices = [], speaking = false, actx = null, curSrc = null;
  function loadVoices() { voices = synth ? synth.getVoices() : []; }
  if (synth) { loadVoices(); synth.addEventListener?.('voiceschanged', loadVoices); }

  /* ---------- escolha da voz (neurais/online primeiro) ---------- */
  function score(v) {
    const n = v.name; let s = 0;
    if (/natural|neural|online/i.test(n)) s += 100;
    if (/google/i.test(n)) s += 60;
    if (/microsoft.*(antonio|donato|francisca|thalita|brenda)/i.test(n)) s += 50;
    if (/premium|enhanced|siri|felipe|luciana/i.test(n)) s += 40;
    if (!v.localService) s += 10;
    if (/compact|e.?speak|default/i.test(n)) s -= 80;
    return s;
  }
  function chooseVoice() {
    if (cfg.voiceName) { const f = voices.find(v => v.name === cfg.voiceName); if (f) return f; }
    const pt = voices.filter(v => /^pt(-|_)?BR$/i.test(v.lang));
    const pool = pt.length ? pt : voices.filter(v => /^pt/i.test(v.lang));
    return pool.sort((a, b) => score(b) - score(a))[0] || null;
  }

  /* ---------- texto falado ---------- */
  const D = ['zero', 'um', 'dois', 'três', 'quatro', 'cinco', 'meia', 'sete', 'oito', 'nove'];
  const digits = s => String(s).split('').map(c => D[+c] ?? c).join(' ');
  function spoken(text) {
    return String(text)
      .replace(/\b(\d{3})[.,](\d{1,3})\b/g, (_, a, b) => `${digits(a)} decimal ${digits(b.replace(/0+$/, '') || '0')}`)
      .replace(/\bQNH\s*(\d{3,4})\b/gi, (_, a) => `QNH ${digits(a)}`)
      .replace(/\bpista\s+(\d{2})\b/gi, (_, a) => `pista ${digits(a)}`)
      .replace(/\b(\d{3})\s+graus\b/gi, (_, a) => `${digits(a)} graus`)
      .replace(/\bQNH\b/g, 'quê ene agá');
  }

  /* ---------- rádio: clique e filtro ---------- */
  function ensureAudio() {
    if (actx) return actx;
    const AC = window.AudioContext || window.webkitAudioContext;
    if (AC) actx = new AC();
    return actx;
  }
  function click(ms = 45, gain = 0.08) {
    if (cfg.radioClick === false) return;
    try {
      const ctx = ensureAudio(); if (!ctx) return;
      if (ctx.state === 'suspended') ctx.resume();
      const n = Math.floor(ctx.sampleRate * ms / 1000), buf = ctx.createBuffer(1, n, ctx.sampleRate), d = buf.getChannelData(0);
      for (let i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / n);
      const src = ctx.createBufferSource(), flt = ctx.createBiquadFilter(), g = ctx.createGain();
      flt.type = 'bandpass'; flt.frequency.value = 1800; g.gain.value = gain;
      src.buffer = buf; src.connect(flt); flt.connect(g); g.connect(ctx.destination); src.start();
    } catch (_) {}
  }
  function tx(active) {
    speaking = active;
    window.dispatchEvent(new CustomEvent('dfs-atc-tx', { detail: { active } }));
  }

  /* ---------- TTS por servidor (opcional): cfg.ttsEndpoint ----------
     POST { text, language } -> áudio (mp3/wav/ogg). Toca com filtro passa-banda de rádio. */
  async function speakRemote(text) {
    const ctx = ensureAudio(); if (!ctx) return false;
    const ac = new AbortController(), to = setTimeout(() => ac.abort(), cfg.requestTimeoutMs || 9000);
    try {
      const r = await fetch(cfg.ttsEndpoint, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ text, language: cfg.language || 'pt-BR' }), signal: ac.signal });
      if (!r.ok) throw new Error('HTTP ' + r.status);
      const buf = await ctx.decodeAudioData(await r.arrayBuffer());
      if (ctx.state === 'suspended') await ctx.resume();
      const src = ctx.createBufferSource(), hp = ctx.createBiquadFilter(), lp = ctx.createBiquadFilter(), comp = ctx.createDynamicsCompressor(), g = ctx.createGain();
      hp.type = 'highpass'; hp.frequency.value = 320; lp.type = 'lowpass'; lp.frequency.value = 3200; g.gain.value = 1.15;
      src.buffer = buf; src.connect(hp); hp.connect(lp); lp.connect(comp); comp.connect(g); g.connect(ctx.destination);
      tx(true); click(40);
      await new Promise(res => { curSrc = src; src.onended = res; src.start(); });
      curSrc = null; return true;
    } finally { clearTimeout(to); }
  }

  /* ---------- TTS do navegador, frase a frase ---------- */
  const rnd = (a, b) => a + Math.random() * (b - a);
  function speakLocal(text) {
    return new Promise(resolve => {
      if (!synth || !text) return resolve(false);
      const parts = text.match(/[^.,;!?]+[.,;!?]?/g)?.map(x => x.trim()).filter(Boolean) || [text];
      const voice = chooseVoice(), base = cfg.voiceRate || 1.02;
      let left = parts.length, done = false;
      const finish = () => { if (done) return; done = true; clearTimeout(guard); if (speaking) { tx(false); click(30); } resolve(true); };
      const guard = setTimeout(finish, 5000 + text.length * 120);
      tx(true); click(40);
      setTimeout(() => {
        if (done) return;
        parts.forEach((part, i) => {
          const u = new SpeechSynthesisUtterance(part), last = i === parts.length - 1, comma = /[,;]$/.test(part);
          u.lang = cfg.language || 'pt-BR'; if (voice) u.voice = voice;
          u.rate = base * rnd(0.97, 1.05);                       // cadência levemente irregular, como fala humana
          u.pitch = last ? 0.95 : comma ? rnd(1.0, 1.06) : rnd(0.98, 1.03); // final de frase desce, vírgula sustenta
          u.volume = 1;
          u.onend = u.onerror = () => { if (--left <= 0) finish(); };
          synth.speak(u);
        });
      }, 120);
    });
  }

  async function speak(text) {
    if (!text) return false;
    const t = spoken(text);
    if (cfg.ttsEndpoint) {
      try { if (await speakRemote(t)) { if (speaking) { tx(false); click(30); } return true; } }
      catch (e) { console.warn('[DFS ATC] TTS remoto falhou, usando voz do navegador:', e); if (speaking) tx(false); }
    }
    return speakLocal(t);
  }
  function cancel() {
    try { synth?.cancel(); } catch (_) {}
    try { curSrc?.stop(); } catch (_) {}
    if (speaking) tx(false);
  }

  function createRecognition(onText, onState) {
    const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SR) return null;
    const rec = new SR();
    rec.lang = cfg.recognitionLang || 'pt-BR';
    rec.continuous = false; rec.interimResults = false; rec.maxAlternatives = 3;
    rec.onstart = () => onState?.('listening');
    rec.onend = () => onState?.('idle');
    rec.onerror = e => onState?.(e.error === 'not-allowed' ? 'permission' : 'error', e.error);
    rec.onresult = e => {
      const alts = Array.from(e.results?.[0] || []).map(a => a.transcript).filter(Boolean);
      const t = alts.find(a => /\b(dfs|delta fox\w*)\b/i.test(a)) || alts[0];
      if (t) onText?.(t);
    };
    return rec;
  }
  window.DFS_ATC_VOICE = {
    speak, cancel, createRecognition, spoken, click, unlock: ensureAudio,
    listVoices: () => voices.filter(v => /^pt/i.test(v.lang)).map(v => `${v.name} (${v.lang})${v.localService ? '' : ' [online]'}`),
    get speaking() { return speaking; },
    get supported() { return !!(window.SpeechRecognition || window.webkitSpeechRecognition); }
  };
})();
