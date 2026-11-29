'use strict';
/* =========================================================================
   METEOROLOGIA: tempo, visibilidade, chuva, relâmpagos (transições suaves)
   ========================================================================= */
const WX = {   // low/mid/high = cobertura de nuvens baixas/médias/altas (0–1)
  clear:  { name: 'Limpo',      cover: 0,    vis: 1e5,  rain: 0,   gust: 1,   turb: 1,   wind: 1,   clouds: 1, low: 0.08, mid: 0.05, high: 0.12 },
  cloudy: { name: 'Nublado',    cover: 0.6,  vis: 4e4,  rain: 0,   gust: 1.2, turb: 1.2, wind: 1.2, clouds: 1, low: 0.55, mid: 0.4,  high: 0.3 },
  fog:    { name: 'Neblina',    cover: 0.85, vis: 1000, rain: 0,   gust: 0.5, turb: 0.5, wind: 0.4, clouds: 0.7, low: 0.8, mid: 0.2, high: 0.1 },
  rain:   { name: 'Chuva',      cover: 0.8,  vis: 6000, rain: 0.6, gust: 1.5, turb: 1.6, wind: 1.8, clouds: 1, low: 0.9, mid: 0.7,  high: 0.4 },
  storm:  { name: 'Tempestade', cover: 1,    vis: 2800, rain: 1,   gust: 2.2, turb: 2.6, wind: 2.8, clouds: 1, low: 1,   mid: 0.9,  high: 0.6 },
  live:   { name: 'Tempo real', cover: 0,    vis: 1e5,  rain: 0,   gust: 1,   turb: 1,   wind: 1,   clouds: 1, low: 0,   mid: 0,    high: 0 },   // preenchido por DFS_WX_SET (Open-Meteo)
};
const WX_ORDER = ['clear', 'cloudy', 'fog', 'rain', 'storm'];
let wxKey = 'clear', flash = 0, nextFlash = 6;
const wx = Object.assign({}, WX.clear);
const wxGray = new THREE.Color();
function realHours() { try { if (sel.open) return 11.5; } catch (e) { /* tela de seleção ainda não criada */ } const d = new Date(); return d.getHours() + d.getMinutes() / 60 + d.getSeconds() / 3600; }   // hora local real do jogador
function wxWeights(h) {   // probabilidades realistas por horário (neblina de madrugada/manhã, pancadas à tarde)
  const dawn = h >= 3 && h < 10, pm = h >= 13 && h < 19, eve = h >= 19 && h < 23;
  return { clear: 0.40, cloudy: 0.28, fog: dawn ? 0.16 : 0, rain: 0.16 + (pm ? 0.06 : 0), storm: 0.03 + (pm ? 0.09 : eve ? 0.03 : 0) };
}
const WX_NEXT = { clear: ['clear', 'cloudy', 'fog'], cloudy: ['clear', 'cloudy', 'rain', 'fog'], fog: ['fog', 'clear', 'cloudy'], rain: ['cloudy', 'rain', 'storm'], storm: ['rain', 'cloudy', 'storm'] };
function pickWeather(h, from) {   // sorteio aleatório; a partir do tempo atual só há mudanças graduais
  const w = wxWeights(h), keys = from ? WX_NEXT[from] : WX_ORDER; let tot = 0; for (const k of keys) tot += w[k];
  let r = Math.random() * tot; for (const k of keys) if ((r -= w[k]) <= 0) return k;
  return keys[0];
}
let wxTimer = 600;
function setWeather(k) { if (!WX[k] || k === wxKey) return; wxKey = k; toast(`O tempo está mudando: ${WX[k].name}`); }
