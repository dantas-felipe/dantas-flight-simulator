'use strict';
/* =========================================================================
   ÁUDIO (sintetizado)
   ========================================================================= */
const Sound = {
  ctx: null, on: true,
  init() {
    if (this.ctx) { this.ctx.resume(); return; }
    const AC_ = window.AudioContext || window.webkitAudioContext; if (!AC_) return;
    const c = (this.ctx = new AC_());
    this.master = c.createGain(); this.master.gain.value = 0.5; this.master.connect(c.destination);
    this.loadStarterSample();
    this.o1 = c.createOscillator(); this.o1.type = 'sawtooth'; this.o2 = c.createOscillator(); this.o2.type = 'square'; this.o3 = c.createOscillator(); this.o3.type = 'triangle';
    this.lp = c.createBiquadFilter(); this.lp.type = 'lowpass'; this.lp.frequency.value = 500;
    this.eg = c.createGain(); this.eg.gain.value = 0;
    const g2 = c.createGain(), g3 = c.createGain(); g2.gain.value = 0.45; g3.gain.value = 0.3;
    this.o1.connect(this.lp); this.o2.connect(g2); g2.connect(this.lp); this.o3.connect(g3); g3.connect(this.lp); this.lp.connect(this.eg); this.eg.connect(this.master);
    this.o1.start(); this.o2.start(); this.o3.start();
    const buf = c.createBuffer(1, c.sampleRate * 2, c.sampleRate), d = buf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    this.noiseBuf = buf;
    const n = c.createBufferSource(); n.buffer = buf; n.loop = true;
    this.bp = c.createBiquadFilter(); this.bp.type = 'bandpass'; this.bp.frequency.value = 600; this.bp.Q.value = 0.7;
    this.wg = c.createGain(); this.wg.gain.value = 0; n.connect(this.bp); this.bp.connect(this.wg); this.wg.connect(this.master); n.start();
    const n2 = c.createBufferSource(); n2.buffer = buf; n2.loop = true;
    this.rf = c.createBiquadFilter(); this.rf.type = 'lowpass'; this.rf.frequency.value = 300;
    this.rg = c.createGain(); this.rg.gain.value = 0; n2.connect(this.rf); this.rf.connect(this.rg); this.rg.connect(this.master); n2.start();
    this.so = c.createOscillator(); this.so.type = 'sawtooth'; this.so.frequency.value = 1350;
    this.sg = c.createGain(); this.sg.gain.value = 0; this.so.connect(this.sg); this.sg.connect(this.master); this.so.start();
    const n3 = c.createBufferSource(); n3.buffer = buf; n3.loop = true; this.rfl = c.createBiquadFilter(); this.rfl.type = 'highpass'; this.rfl.frequency.value = 2500;
    this.pg = c.createGain(); this.pg.gain.value = 0; n3.connect(this.rfl); this.rfl.connect(this.pg); this.pg.connect(this.master); n3.start();
    const n4 = c.createBufferSource(); n4.buffer = buf; n4.loop = true;
    this.bf = c.createBiquadFilter(); this.bf.type = 'bandpass'; this.bf.frequency.value = 180; this.bf.Q.value = 1.1;
    this.bg = c.createGain(); this.bg.gain.value = 0; n4.connect(this.bf); this.bf.connect(this.bg); this.bg.connect(this.master); n4.start();
  },
  update(active, inside) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime, rpm = P.rpm, V = P.tas, live = active && !P.crashed;
    // Marcha lenta (mp3 em loop): domina em rpm baixo; o sintetizado assume ao acelerar.
    const idleOn = !!this.idleBuf && P.engine === 'on' && !P.crashed;
    const w = idleOn ? clamp(1 - (rpm - 700) / 1200, 0.3, 1) : 0;
    const synthK = this.idleBuf ? 1 - 0.75 * w : 1;
    if (idleOn && !this._idleSrc) this._startIdle();
    if (this._idleSrc) {
      const rate = 1 + 0.9 * clamp((rpm - this.IDLE_RPM) / 2050, 0, 1);
      this._idleSrc.playbackRate.setTargetAtTime(rate, t, 0.1);
      this._idleGain.gain.setTargetAtTime(idleOn ? this.IDLE_VOL * w * (inside ? 0.85 : 1) : 0, t, idleOn ? 0.5 : 0.2);
      if (!idleOn) { if (!this._idleStopAt) this._idleStopAt = t + 1.2; else if (t > this._idleStopAt) this._killIdle(); }
      else this._idleStopAt = 0;
    }
    const f = rpm / 60 * 2;   // 4 cilindros: 2 explosões por volta
    this.o1.frequency.setTargetAtTime(Math.max(f, 10), t, 0.04); this.o2.frequency.setTargetAtTime(Math.max(f / 2, 5), t, 0.04); this.o3.frequency.setTargetAtTime(Math.max(rpm / 60 * 2 * 2, 10), t, 0.04);
    this.lp.frequency.setTargetAtTime((inside ? 220 : 300) + rpm * (inside ? 0.45 : 0.7), t, 0.05);
    this.eg.gain.setTargetAtTime(live && rpm > 60 ? (0.05 + P.pf * 0.12) * (inside ? 1.1 : 0.8) * synthK : 0, t, 0.08);
    this.wg.gain.setTargetAtTime(live ? Math.min(0.2, V * V * 0.00004) : 0, t, 0.2);
    this.bp.frequency.setTargetAtTime(350 + V * 12, t, 0.2);
    const rolling = live && P.onGround ? Math.min(0.12, P.vel.length() * 0.006) : 0;
    this.rg.gain.setTargetAtTime(rolling, t, 0.05);
    const horn = live && !P.onGround && P.stallSig > 0.15;   // buzina de estol (dispara um pouco antes do estol)
    this.sg.gain.setTargetAtTime(horn ? 0.035 : 0, t, 0.03);
    this.pg.gain.setTargetAtTime(live ? 0.06 * wx.rain * (inside ? 0.6 : 1) : 0, t, 0.3);
    // Buffet pré-estol: ruído de baixa frequência crescente, sem substituir a buzina.
    const buffet = live && !P.onGround ? clamp(P.buffet || 0, 0, 1) : 0;
    this.bf.frequency.setTargetAtTime(140 + buffet * 180, t, 0.08);
    this.bg.gain.setTargetAtTime(buffet * 0.045, t, 0.06);
    this.master.gain.setTargetAtTime(this.on ? 0.5 : 0, t, 0.05);
  },
  burst(dur, freq, vol) {
    if (!this.ctx) return;
    const c = this.ctx, t = c.currentTime, s = c.createBufferSource(), f = c.createBiquadFilter(), g = c.createGain();
    s.buffer = this.noiseBuf; f.type = 'lowpass'; f.frequency.value = freq;
    g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    s.connect(f); f.connect(g); g.connect(this.master); s.start(t); s.stop(t + dur + 0.05);
  },
  tone(freq, start, dur, vol, type = 'sine') {
    if (!this.ctx) return;
    const c = this.ctx, t = c.currentTime + start, o = c.createOscillator(), g = c.createGain();
    o.type = type; o.frequency.value = freq; g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol, t + 0.02); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g); g.connect(this.master); o.start(t); o.stop(t + dur + 0.05);
  },
  crash() { this.burst(2.4, 900, 0.9); this.burst(0.6, 3000, 0.4); },
  thump(s) { this.burst(0.2, 240, clamp(s / 4, 0.1, 0.6)); this.burst(0.35, 2400, clamp(s / 10, 0.02, 0.12)); },
  chime() { this.tone(660, 0, 0.35, 0.18); this.tone(880, 0.15, 0.35, 0.18); this.tone(1320, 0.3, 0.6, 0.15); },
  /* ---- Som de partida (mp3 real) ------------------------------------
     Arquivo: assets/audio/motor-partida.mp3. Se não carregar (ex.: abrindo
     via file://), cai automaticamente no som sintetizado antigo.
     Ajuste aqui o volume e quando o som começa a sumir (crossfade com o
     motor sintetizado, que assume quando o motor pega).               */
  STARTER_SRC: 'assets/audio/motor-partida.mp3',
  STARTER_VOL: 1.0,
  STARTER_FADE_AT: 2.0,    // s após o início em que a partida começa a sumir
  STARTER_FADE_DUR: 1.3,   // duração do fade-out (s) — a marcha lenta assume
  /* Marcha lenta: trecho do MESMO mp3 repetido em loop enquanto o motor está
     ligado. Tempos em segundos dentro de motor-partida.mp3.             */
  IDLE_START: 1.3, IDLE_END: 3.3,  // trecho estável usado no loop
  IDLE_XFADE: 0.4,                 // emenda suave do loop (s)
  IDLE_VOL: 1.0,                   // volume da marcha lenta
  IDLE_RPM: 650,                   // rpm em que o som toca na velocidade normal
  idleBuf: null, _idleSrc: null, _idleGain: null, _idleStopAt: 0,
  starterBuf: null, _starterNode: null, _starterGain: null, _loadingStarter: false,
  loadStarterSample() {
    if (!this.ctx || this.starterBuf || this._loadingStarter) return;
    this._loadingStarter = true;
    fetch(this.STARTER_SRC)
      .then(r => { if (!r.ok) throw new Error('HTTP ' + r.status); return r.arrayBuffer(); })
      .then(ab => new Promise((ok, fail) => this.ctx.decodeAudioData(ab, ok, fail)))
      .then(buf => { this.starterBuf = buf; this.idleBuf = this._makeLoop(buf); })
      .catch(e => console.warn('[audio] partida mp3 indisponível, usando som sintetizado:', e))
      .then(() => { this._loadingStarter = false; });
  },
  // Recorta [IDLE_START, IDLE_END] e emenda o fim no começo (crossfade) p/ loop sem estalo.
  _makeLoop(buf) {
    try {
      const sr = buf.sampleRate, a = Math.floor(this.IDLE_START * sr);
      const b = Math.min(buf.length, Math.floor(this.IDLE_END * sr));
      const xf = Math.floor(this.IDLE_XFADE * sr), L = (b - a) - xf;
      if (L < sr * 0.5 || xf < 1) return null;
      const out = this.ctx.createBuffer(buf.numberOfChannels, L, sr);
      for (let ch = 0; ch < buf.numberOfChannels; ch++) {
        const src = buf.getChannelData(ch), dst = out.getChannelData(ch);
        for (let i = 0; i < L; i++) {
          if (i < xf) {
            const k = i / xf;   // potência constante
            dst[i] = src[a + i] * Math.sin(k * Math.PI / 2) + src[a + L + i] * Math.cos(k * Math.PI / 2);
          } else dst[i] = src[a + i];
        }
      }
      return out;
    } catch (e) { console.warn('[audio] falha ao criar loop de marcha lenta:', e); return null; }
  },
  _startIdle() {
    const c = this.ctx, s = c.createBufferSource(), g = c.createGain();
    s.buffer = this.idleBuf; s.loop = true; g.gain.value = 0;
    s.connect(g); g.connect(this.master); s.start();
    this._idleSrc = s; this._idleGain = g; this._idleStopAt = 0;
  },
  _killIdle() {
    try { this._idleSrc.stop(); } catch (e) {}
    this._idleSrc = this._idleGain = null; this._idleStopAt = 0;
  },
  stopStarter(fade = 0.15) {
    if (!this._starterNode || !this.ctx) return;
    const t = this.ctx.currentTime, n = this._starterNode, g = this._starterGain;
    try { g.gain.cancelScheduledValues(t); g.gain.setValueAtTime(g.gain.value, t); g.gain.linearRampToValueAtTime(0, t + fade); n.stop(t + fade + 0.02); } catch (e) {}
    this._starterNode = this._starterGain = null;
  },
  starter() {
    if (!this.ctx) return;
    if (!this.starterBuf) { this.loadStarterSample(); this.starterSynth(); return; }
    this.stopStarter(0.05);
    const c = this.ctx, t = c.currentTime, d = this.starterBuf.duration;
    const s = c.createBufferSource(), g = c.createGain();
    s.buffer = this.starterBuf;
    const fadeAt = Math.min(this.STARTER_FADE_AT, d - 0.1);
    const fadeDur = Math.min(this.STARTER_FADE_DUR, d - fadeAt);
    g.gain.setValueAtTime(this.STARTER_VOL, t);
    g.gain.setValueAtTime(this.STARTER_VOL, t + fadeAt);
    g.gain.linearRampToValueAtTime(0, t + fadeAt + fadeDur);
    s.connect(g); g.connect(this.master); s.start(t); s.stop(t + fadeAt + fadeDur + 0.05);
    s.onended = () => { if (this._starterNode === s) this._starterNode = this._starterGain = null; };
    this._starterNode = s; this._starterGain = g;
  },
  starterSynth() {
    if (!this.ctx) return;
    const c = this.ctx, t = c.currentTime, o = c.createOscillator(), g = c.createGain();
    o.type = 'sawtooth'; o.frequency.setValueAtTime(14, t); o.frequency.linearRampToValueAtTime(30, t + 1.7);
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.12, t + 0.2); g.gain.exponentialRampToValueAtTime(0.0001, t + 1.9);
    o.connect(g); g.connect(this.master); o.start(t); o.stop(t + 2);
  },
};
