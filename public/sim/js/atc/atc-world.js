/* DFS ATC — ponte com o mundo do simulador.
   Lê `airports` (aerodromos.js) e o último tempo real recebido por DFS_WX_SET (weather.js).
   Entrega ao motor: pista(s) do aeródromo mais próximo, vento e QNH. */
(() => {
  'use strict';
  let wx = null, wrapped = false;

  // Intercepta DFS_WX_SET só para guardar o último tempo (sem alterar o comportamento original).
  function hook() {
    if (wrapped || typeof window.DFS_WX_SET !== 'function') return;
    const orig = window.DFS_WX_SET;
    window.DFS_WX_SET = function (d, first) {
      try { if (d) wx = d; } catch (_) {}
      return orig.apply(this, arguments);
    };
    wrapped = true;
  }
  hook(); setInterval(hook, 1000);

  const two = v => String(v).replace(/\D/g, '').padStart(2, '0');

  function nearestAirport(pos) {
    const list = (typeof airports !== 'undefined' && Array.isArray(airports)) ? airports : [];
    if (!list.length) return null;
    if (!pos) return list[0];
    return list.reduce((m, a) => Math.hypot(a.x - pos.x, a.z - pos.z) < Math.hypot(m.x - pos.x, m.z - pos.z) ? a : m, list[0]);
  }

  // "São Paulo/Guarulhos — Gov. André F. Montoro" -> "Guarulhos"
  function shortName(n) {
    if (!n) return '';
    let s = String(n).split(/\s+[—–-]\s+/)[0];
    if (s.includes('/')) s = s.split('/').pop();
    return s.trim();
  }

  function get() {
    const out = {};
    const P = window.DFS_P;
    const ap = nearestAirport(P && P.pos);
    if (ap && ap.len && ap.wid) {
      const nA = ap.numA ?? (ap.hdg != null && typeof rwNum === 'function' ? rwNum(ap.hdg) : null);
      const nB = ap.numB ?? (ap.hdg != null && typeof rwNum === 'function' ? rwNum(ap.hdg + 180) : null);
      if (nA != null && nB != null) {
        const ids = [two(nA), two(nB)];
        // numA fica na cabeceira u = -len/2 (decolagem no sentido +u); numB em u = +len/2.
        const a = { x: ap.x - ap.fx * ap.len / 2, z: ap.z - ap.fz * ap.len / 2 };
        const b = { x: ap.x + ap.fx * ap.len / 2, z: ap.z + ap.fz * ap.len / 2 };
        out.runways = [{ ids, hdgs: [+ids[0] * 10, +ids[1] * 10], a, b, width: ap.wid }];
      }
      out.airport = { code: ap.code || '', name: shortName(ap.name) };
    }
    if (wx) {
      out.wind = { dir: Math.round(wx.windDir) || 0, spd: Math.round(wx.windKt) || 0, gust: Math.round(wx.gustKt) || 0 };
      if (wx.press > 850 && wx.press < 1100) out.qnh = Math.round(wx.press);
    }
    return out;
  }
  window.DFS_ATC_WORLD = { get };
})();
