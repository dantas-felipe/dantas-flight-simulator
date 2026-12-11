/* DFS · Meteorologia real — Open-Meteo (gratuito, sem chave, CORS liberado).
   Consulta a posição do avião a cada 10 min (ou ao se afastar 25 km) e entrega ao simulador via window.DFS_WX_SET(dados):
   cobertura de nuvens baixas/médias/altas, chuva, trovoada, neblina/visibilidade, vento, temperatura e ponto de orvalho.
   Desligar: ?weather=off · sem rede: o simulador continua com o tempo sorteado. */
(function () {
  'use strict';
  if (/[?&]weather=off/.test(location.search)) return;
  const cfg = { url: 'https://api.open-meteo.com/v1/forecast', every: 10 * 60e3, moveKm: 25 };
  const st = { last: null, busy: false, retryAt: 0 };
  const VARS = 'temperature_2m,dew_point_2m,pressure_msl,cloud_cover,cloud_cover_low,cloud_cover_mid,cloud_cover_high,precipitation,weather_code,visibility,wind_speed_10m,wind_direction_10m,wind_gusts_10m';
  const WMO = { 0: 'Céu limpo', 1: 'Predominantemente limpo', 2: 'Parcialmente nublado', 3: 'Encoberto', 45: 'Neblina', 48: 'Neblina com geada', 51: 'Garoa fraca', 53: 'Garoa', 55: 'Garoa forte', 56: 'Garoa congelante', 57: 'Garoa congelante',
    61: 'Chuva fraca', 63: 'Chuva', 65: 'Chuva forte', 66: 'Chuva congelante', 67: 'Chuva congelante', 71: 'Neve fraca', 73: 'Neve', 75: 'Neve forte', 77: 'Grãos de neve', 80: 'Pancadas fracas', 81: 'Pancadas de chuva', 82: 'Pancadas fortes', 85: 'Pancadas de neve', 86: 'Pancadas de neve', 95: 'Trovoada', 96: 'Trovoada com granizo', 99: 'Trovoada com granizo' };
  async function fetchWx(lat, lon) {
    const ac = new AbortController(), to = setTimeout(() => ac.abort(), 12000);
    try {
      const r = await fetch(`${cfg.url}?latitude=${lat.toFixed(3)}&longitude=${lon.toFixed(3)}&current=${VARS}&wind_speed_unit=kn&timezone=auto`, { signal: ac.signal });
      if (!r.ok) throw new Error('HTTP ' + r.status);
      const j = await r.json(), c = j.current; if (!c) throw new Error('sem dados');
      const n = (v, d) => (typeof v === 'number' && isFinite(v) ? v : d);
      return {
        cover: n(c.cloud_cover, 0) / 100, low: n(c.cloud_cover_low, 0) / 100, mid: n(c.cloud_cover_mid, 0) / 100, high: n(c.cloud_cover_high, 0) / 100,
        precip: n(c.precipitation, 0), code: n(c.weather_code, 0), vis: n(c.visibility, 24000), windDir: n(c.wind_direction_10m, 90), windKt: n(c.wind_speed_10m, 6), gustKt: n(c.wind_gusts_10m, 8),
        temp: n(c.temperature_2m, 25), dew: n(c.dew_point_2m, 18), press: n(c.pressure_msl, 1013), elev: n(j.elevation, NaN), name: WMO[c.weather_code] || 'Tempo real', time: c.time, lat, lon,
      };
    } finally { clearTimeout(to); }
  }
  function tick() {
    const P = window.DFS_P, D = window.DFST; if (!P || !D || !window.DFS_WX_SET || st.busy) return;
    const ll = D.latlon(P.pos.x, P.pos.z); if (!ll) return;
    const now = Date.now(), L = st.last;
    const km = L ? Math.hypot((ll[0] - L.lat) * 111.32, (ll[1] - L.lon) * 111.32 * Math.cos(ll[0] * Math.PI / 180)) : 1e9;
    if ((L && now - L.t < cfg.every && km < cfg.moveKm) || now < st.retryAt) return;
    st.busy = true;
    fetchWx(ll[0], ll[1]).then((d) => {
      // altitude do ponto: a temperatura de 2 m só vira temperatura ao nível do mar (atmosfera.js) com ela; sem o dado da API, usa o relevo do jogo
      if (!Number.isFinite(d.elev)) { try { d.elev = Math.max(0, heightAt(P.pos.x, P.pos.z)); } catch (e) { d.elev = 0; } }
      st.last = { lat: ll[0], lon: ll[1], t: now }; window.DFS_WX_SET(d, !L);
    })
      .catch(() => { st.retryAt = now + 20000; }).finally(() => { st.busy = false; });
  }
  setInterval(tick, 4000);
  window.DFSW = { refresh() { st.last = null; st.retryAt = 0; } };
})();
