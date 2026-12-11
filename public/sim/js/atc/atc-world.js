/* DFS ATC — ponte com o mundo do simulador.
   Lê `airports` (aerodromos.js), o último tempo real recebido por DFS_WX_SET (weather.js) e,
   na falta dele, o vento/tempo sorteado do próprio simulador (windDir, windKt, WX).
   Entrega ao motor: aeródromo mais próximo (posição, cota), pista(s) com sufixo L/R/C, vento, QNH, temperatura,
   visibilidade e tempo presente. */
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
  const safe = fn => { try { return fn(); } catch (_) { return undefined; } };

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

  // Sufixos L/R/C das cabeceiras ("09R/27L") vêm da tabela de aeroportos reais, quando existir.
  function suffixes(ap, nA, nB) {
    const out = ['', ''];
    const tab = safe(() => (typeof REAL_AIRPORTS !== 'undefined' ? REAL_AIRPORTS : null));
    const r = tab && tab.find(x => x.code === ap.code);
    const m = r && String(r.rwy || '').match(/^(\d{2})([LRC])?\/(\d{2})([LRC])?$/i);
    if (m) {
      if (m[1] === two(nA) && m[3] === two(nB)) { out[0] = (m[2] || '').toUpperCase(); out[1] = (m[4] || '').toUpperCase(); }
      else if (m[1] === two(nB) && m[3] === two(nA)) { out[0] = (m[4] || '').toUpperCase(); out[1] = (m[2] || '').toUpperCase(); }
    }
    return out;
  }

  // O vento do simulador está no referencial do mundo; torre/ATIS informam vento magnético e as pistas são numeradas em rumo magnético.
  function windMag(d) {
    const m = safe(() => (typeof MAGVAR === 'number' && isFinite(MAGVAR) ? MAGVAR : 0)) || 0;
    return Math.round((((Number(d) || 0) + m) % 360 + 360) % 360);
  }

  function get() {
    const out = {};
    const P = window.DFS_P;
    const ap = nearestAirport(P && P.pos);
    if (ap && ap.len && ap.wid) {
      const nA = ap.numA ?? (ap.hdg != null && typeof rwNum === 'function' ? rwNum(ap.hdg) : null);
      const nB = ap.numB ?? (ap.hdg != null && typeof rwNum === 'function' ? rwNum(ap.hdg + 180) : null);
      if (nA != null && nB != null) {
        const sfx = suffixes(ap, nA, nB);
        const ids = [two(nA) + sfx[0], two(nB) + sfx[1]];
        // numA fica na cabeceira u = -len/2 (decolagem no sentido +u); numB em u = +len/2.
        const a = { x: ap.x - ap.fx * ap.len / 2, z: ap.z - ap.fz * ap.len / 2 };
        const b = { x: ap.x + ap.fx * ap.len / 2, z: ap.z + ap.fz * ap.len / 2 };
        out.runways = [{ ids, hdgs: [+two(nA) * 10, +two(nB) * 10], a, b, width: ap.wid, length: ap.len }];
      }
      out.airport = { code: ap.code || '', name: shortName(ap.name), x: ap.x, z: ap.z, elev: Number(ap.elev) || 0 };
    }
    // Vento / QNH / tempo: tempo real se houver; senão, o que o simulador sorteou
    const man = safe(() => (window.DFS_SET && window.DFS_SET.atcWx && window.DFS_SET.atcWx()) || null);   // clima escolhido nas Configurações vale no rádio
    const src = man || wx;
    if (src) {
      out.wind = { dir: windMag(src.windDir), spd: Math.round(src.windKt) || 0, gust: Math.round(src.gustKt) || 0 };
      if (src.press > 850 && src.press < 1100) out.qnh = Math.round(src.press);
    }
    if (wx && !man) {
      out.wx = {
        temp: Math.round(wx.temp), dew: Math.round(wx.dew), vis: wx.vis, cover: wx.cover, precip: wx.precip, name: wx.name, live: true
      };
    } else {
      if (!src) {
        const wd = safe(() => (typeof windDir !== 'undefined' ? windDir : undefined));
        const wk = safe(() => (typeof windKt !== 'undefined' ? windKt : undefined));
        if (wd != null && wk != null) out.wind = { dir: windMag(wd), spd: Math.round(wk) || 0, gust: 0 };
      }
      const w = safe(() => (typeof WX !== 'undefined' && typeof wxKey !== 'undefined' ? WX[wxKey] : null));
      if (w) out.wx = { vis: w.vis, cover: w.cover, precip: w.rain, name: w.name, live: false };
    }
    return out;
  }
  window.DFS_ATC_WORLD = { get };
})();
