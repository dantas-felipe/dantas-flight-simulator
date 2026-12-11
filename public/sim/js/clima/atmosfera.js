'use strict';
/* =========================================================================
   ATMOSFERA FÍSICA DFS v2
   Converte meteorologia observada em um campo atmosférico local contínuo.
   A renderização pode usar wx; a física usa este módulo.
   ========================================================================= */
const DFS_ATM = {
  R: 287.05287, g: 9.80665, gamma: 1.4,
  qnhPa: 1013.25, seaTempC: 15, dewC: 10,
  surfaceWindKt: 0, surfaceWindDir: 0, gustKt: 0,
  lastWind: new THREE.Vector3(), turbulence: new THREE.Vector3(),
  // perfil vertical de vento (ver _buildProfile): atual, anterior (para suavizar a troca) e estado de mistura
  prof: null, profPrev: null, profBlend: 1, _wxRef: undefined, _synSig: null, _s0: [0, 0], _s1: [0, 0], _m: [0, 0],
  update(dt) {
    const w = window.wxLive;
    if (w) {
      this.qnhPa = clamp(Number(w.press) || 1013.25, 850, 1080);
      // temperature_2m é a temperatura NA ALTITUDE do ponto (ex.: Caruaru ≈ 550 m); o perfil abaixo parte do nível do mar,
      // então reduz-se pela atmosfera-padrão (6,5 °C/km). Antes o ar ficava ~3,5 °C frio demais em Caruaru.
      const t2m = Number.isFinite(Number(w.temp)) ? Number(w.temp) : 15, elev = Number.isFinite(Number(w.elev)) ? Math.max(0, Number(w.elev)) : 0;
      this.seaTempC = t2m + 0.0065 * elev;
      this.dewC = Number.isFinite(Number(w.dew)) ? Number(w.dew) : t2m;
      this.surfaceWindKt = Math.max(0, Number(w.windKt) || 0);
      this.surfaceWindDir = ((Number(w.windDir) || 0) + 360) % 360;
      this.gustKt = Math.max(this.surfaceWindKt, Number(w.gustKt) || this.surfaceWindKt);
    } else {
      this.surfaceWindKt = windKt || 0;
      this.surfaceWindDir = windDir || 0;
      this.gustKt = Math.max(this.surfaceWindKt, this.surfaceWindKt * wx.gust);
      this.qnhPa = 1013.25;
      this.seaTempC = 15;
      this.dewC = 10;
    }
    // perfil de vento: refeito quando chega clima novo (ou o vento do clima manual muda); a troca é suavizada em ~45 s
    const sig = w ? null : `${Math.round(this.surfaceWindKt * 2)}|${Math.round(this.surfaceWindDir)}`;
    if (!this.prof || w !== this._wxRef || (!w && sig !== this._synSig)) { this._synSig = sig; this._rebuildProfile(w); }
    if (this.profBlend < 1) { this.profBlend = Math.min(1, this.profBlend + dt / 45); if (this.profBlend >= 1) this.profPrev = null; }
    this.turbulence.set(
      noise(gustT * 1.35, 101.7),
      noise(gustT * 0.57, 207.3),
      noise(gustT * 0.93, 319.1)
    ).multiplyScalar(clamp(wx.turb, 0.2, 3));
  },
  pressureAt(h) {
    const z = Math.max(0, h);
    const T0 = this.seaTempC + 273.15;
    const lapse = 0.0065;
    if (T0 - lapse * z <= 180) return this.qnhPa * 100 * Math.exp(-this.g * z / (this.R * T0));
    return this.qnhPa * 100 * Math.pow((T0 - lapse * z) / T0, this.g / (this.R * lapse));
  },
  temperatureAt(h) {
    return this.seaTempC + 273.15 - 0.0065 * Math.max(0, h);
  },
  densityAt(h) {
    const T = this.temperatureAt(h);
    return this.pressureAt(h) / (this.R * Math.max(180, T));
  },
  /* =======================================================================
     VENTO EM ALTITUDE
     O vento médio vem de um perfil vertical, não mais só do vento de superfície:
     • Com clima ao vivo: nós em 10 m (vento de superfície), 80 m e 180 m acima do solo e nos níveis de pressão
       (1000…250 hPa, altura geopotencial real de cada um), todos da Open-Meteo no instante atual.
       Níveis abaixo de ~240 m acima do solo são extrapolação do modelo e ficam de fora.
       O perfil é fixado em altitude MSL (como o vento real aloft) e interpolado em ln(altura) perto do solo.
     • Sem dados de altitude (clima manual ou falha da API): perfil sintético a partir do vento de superfície —
       aumenta com a altura e gira com ela (ao contrário do relógio no hemisfério sul, a favor no norte),
       agora medido em altura REAL acima do solo (antes usava a altitude MSL como se fosse AGL).
     • Rajadas e turbulência continuam sobrepostas ao vento médio; a rajada diminui com a altura.
     ======================================================================= */
  _hemisphere() {
    try {
      const P = window.DFS_P, D = window.DFST, ll = P && D && D.latlon ? D.latlon(P.pos.x, P.pos.z) : null;
      if (ll && ll[0] > 0) return 1;
    } catch (e) { /* sem georreferência */ }
    return -1;   // Brasil: majoritariamente hemisfério sul
  },
  _buildProfile(w) {
    const toVec = (kt, dirDeg) => { const d = dirDeg * DEG, ms = kt / KT; return [-Math.sin(d) * ms, Math.cos(d) * ms]; };
    const surf = toVec(this.surfaceWindKt, this.surfaceWindDir);
    const al = w && w.aloft && Array.isArray(w.aloft.nodes) ? w.aloft.nodes : null;
    const elev = w && Number.isFinite(Number(w.elev)) ? Math.max(0, Number(w.elev)) : NaN;
    if (al && Number.isFinite(elev)) {
      const raw = [];
      for (const n of al) {
        const kt = Number(n.kt), dir = Number(n.dir);
        if (!(kt >= 0) || !Number.isFinite(dir)) continue;
        const a = Number.isFinite(n.a) ? n.a : Number(n.h) - elev;
        if (!Number.isFinite(a) || (!Number.isFinite(n.a) && a < 240)) continue;   // nível de pressão rente/abaixo do solo
        raw.push({ a, v: toVec(Math.min(kt, 250), dir) });
      }
      raw.sort((p, q) => p.a - q.a);
      const pts = [{ a: 10, x: surf[0], z: surf[1] }];
      for (const p of raw) if (p.a - pts[pts.length - 1].a >= 40) pts.push({ a: p.a, x: p.v[0], z: p.v[1] });
      if (pts.length >= 3) return { msl: true, elev, pts };
    }
    const hemi = this._hemisphere(), pts = [];
    for (const a of [10, 80, 180, 400, 800, 1500, 3000, 5000, 8000, 12000]) {
      const s = a <= 10 ? 1 : a <= 1000 ? 1 + 0.30 * Math.log(a / 10) / Math.log(100) : 1.30 + 0.25 * smooth(1000, 5000, a);
      const veer = hemi * (12 * smooth(10, 1000, a) + 8 * smooth(1000, 5000, a));
      const v = toVec(this.surfaceWindKt * s, this.surfaceWindDir + veer);
      pts.push({ a, x: v[0], z: v[1] });
    }
    return { msl: false, elev: 0, pts };
  },
  _rebuildProfile(w) {
    const prev = this.prof;
    this._wxRef = w;
    this.prof = this._buildProfile(w);
    this.profPrev = prev || null;
    this.profBlend = prev ? 0 : 1;
  },
  _coord(a) { return a < 400 ? Math.log(a + 10) : Math.log(410) + (a - 400) / 410; },   // ln(altura) perto do solo, linear acima (contínua em 400 m)
  _sample(prof, a, out) {
    const p = prof.pts, n = p.length;
    if (a <= p[0].a) { out[0] = p[0].x; out[1] = p[0].z; return out; }
    if (a >= p[n - 1].a) { out[0] = p[n - 1].x; out[1] = p[n - 1].z; return out; }
    let i = 1; while (p[i].a < a) i++;
    const c0 = this._coord(p[i - 1].a), t = (this._coord(a) - c0) / (this._coord(p[i].a) - c0);
    out[0] = p[i - 1].x + (p[i].x - p[i - 1].x) * t; out[1] = p[i - 1].z + (p[i].z - p[i - 1].z) * t;
    return out;
  },
  /** Vento médio (sem rajada) em m/s no referencial do mundo: out = [x, z]. h = altitude MSL, agl = altura sobre o solo local. */
  _mean(h, agl, out) {
    if (!this.prof) this._rebuildProfile(window.wxLive);
    const pr = this.prof, prev = this.profPrev;
    this._sample(pr, pr.msl ? h - pr.elev : agl, this._s0);
    let x = this._s0[0], z = this._s0[1];
    if (prev && this.profBlend < 1) {
      this._sample(prev, prev.msl ? h - prev.elev : agl, this._s1);
      const k = this.profBlend * this.profBlend * (3 - 2 * this.profBlend);
      x = this._s1[0] + (x - this._s1[0]) * k; z = this._s1[1] + (z - this._s1[1]) * k;
    }
    // rente ao solo o vento cai (perfil logarítmico, z0 = 0,1 m); a partir de 10 m acima do solo vale o perfil direto
    const ng = agl >= 10 ? 1 : Math.max(0.25, Math.log(Math.max(agl, 0.3) / 0.1) / Math.log(100));
    out[0] = x * ng; out[1] = z * ng;
    return out;
  },
  _aglAt(h, x, z) { return Math.max(0, typeof surfaceAt === 'function' ? h - surfaceAt(x, z) : h); },
  windAt(h, x, z, out = new THREE.Vector3()) {
    const agl = this._aglAt(h, x, z), m = this._mean(h, agl, this._m);
    const baseKt = Math.hypot(m[0], m[1]) * KT, baseDir = baseKt > 0.01 ? Math.atan2(-m[0], m[1]) / DEG : this.surfaceWindDir;
    // a rajada é um fenômeno da camada limite: perde força com a altura (100% rente ao solo → 40% acima de ~900 m)
    const gustAmpKt = Math.max(0, this.gustKt - this.surfaceWindKt) * (1 - 0.6 * smooth(60, 900, agl));
    const slow = noise(gustT * 0.11 + x * 0.00003, z * 0.00003 + 17.3);
    const fast = noise(gustT * 0.82 + x * 0.0002, z * 0.0002 + 91.7);
    const speedKt = Math.max(0, baseKt + gustAmpKt * (0.5 + 0.5 * slow) + fast * Math.min(3, gustAmpKt * 0.25));
    const dir = (baseDir + 2.5 * noise(x * 0.00008, z * 0.00008 + 41)) * DEG;
    const ms = speedKt / KT;
    out.set(-Math.sin(dir) * ms, 0, Math.cos(dir) * ms);
    /* componente vertical pequena, contínua e dependente de turbulência/chuva (agora medida em altura sobre o solo) */
    out.y = 0.18 * this.turbulence.y * clamp(wx.turb, 0, 3) * smooth(30, 900, agl);
    return out;
  },
  /** Vento médio na posição (sem rajada): { dir: ° no referencial do mundo, de onde sopra; kt }. Usado pelo HUD. */
  windInfoAt(h, x, z) {
    const m = this._mean(h, this._aglAt(h, x, z), this._m), kt = Math.hypot(m[0], m[1]) * KT;
    return { kt, dir: kt > 0.01 ? (Math.atan2(-m[0], m[1]) / DEG + 360) % 360 : this.surfaceWindDir };
  },
  /** Depuração: DFS_ATM.windProfile() → tabela com altura AGL/MSL, direção e velocidade dos nós do perfil atual. */
  windProfile() {
    if (!this.prof) this._rebuildProfile(window.wxLive);
    const pr = this.prof;
    return pr.pts.map((p) => ({ aglM: Math.round(p.a), mslM: Math.round(pr.msl ? p.a + pr.elev : p.a), dir: Math.round((Math.atan2(-p.x, p.z) / DEG + 360) % 360), kt: +(Math.hypot(p.x, p.z) * KT).toFixed(1) }));
  },
  windVectorAt(position, out = new THREE.Vector3()) { return this.windAt(position.y, position.x, position.z, out); },
  indicatedAltitude(geometricM) {
    /* altitude indicada aproximada pelo modelo barométrico local/QNH */
    const p = Math.max(10000, this.pressureAt(geometricM));
    const p0 = this.qnhPa * 100;
    return 145366.45 * (1 - Math.pow(p / p0, 0.190284)) * 0.3048;
  },
  agl(y, x, z) { return y - surfaceAt(x, z); },
};
window.DFS_ATM = DFS_ATM;
