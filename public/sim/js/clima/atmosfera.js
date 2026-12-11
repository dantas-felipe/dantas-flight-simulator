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
  windAt(h, x, z, out = new THREE.Vector3()) {
    const alt = Math.max(0, h);
    /* perfil logarítmico simplificado da camada limite + cisalhamento horizontal */
    const z0 = 0.8;
    const shear = clamp(Math.log((alt + z0) / z0) / Math.log(1200 / z0), 0, 1.35);
    const baseKt = this.surfaceWindKt * (0.62 + 0.38 * shear);
    const gustAmpKt = Math.max(0, this.gustKt - this.surfaceWindKt);
    const slow = noise(gustT * 0.11 + x * 0.00003, z * 0.00003 + 17.3);
    const fast = noise(gustT * 0.82 + x * 0.0002, z * 0.0002 + 91.7);
    const speedKt = Math.max(0, baseKt + gustAmpKt * (0.5 + 0.5 * slow) + fast * Math.min(3, gustAmpKt * 0.25));
    const dir = (this.surfaceWindDir + 7 * shear + 2.5 * noise(x * 0.00008, z * 0.00008 + 41)) * DEG;
    const ms = speedKt / KT;
    out.set(-Math.sin(dir) * ms, 0, Math.cos(dir) * ms);
    /* componente vertical pequena, contínua e dependente de turbulência/chuva */
    out.y = 0.18 * this.turbulence.y * clamp(wx.turb, 0, 3) * smooth(30, 900, alt);
    return out;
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
