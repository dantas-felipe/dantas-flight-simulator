'use strict';
/* =========================================================================
   INSTRUMENTOS 2D (HUD) E DO PAINEL 3D
   ========================================================================= */
function setupCanvas(cv, w, h) {
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  cv.width = w * dpr; cv.height = h * dpr; cv.style.width = w + 'px'; cv.style.height = h + 'px';
  const ctx = cv.getContext('2d'); ctx.setTransform(dpr, 0, 0, dpr, 0, 0); return ctx;
}
const PW = 560, PH = 190, CW = 440, CHh = 50, MM = 210;
const pctx = setupCanvas($('instruments'), PW, PH), cctx = setupCanvas($('compass'), CW, CHh), mctx = setupCanvas($('minimap'), MM, MM);
const FONT = '"Segoe UI", system-ui, Arial, sans-serif';
function rr(c, x, y, w, h, r) { c.beginPath(); c.moveTo(x + r, y); c.arcTo(x + w, y, x + w, y + h, r); c.arcTo(x + w, y + h, x, y + h, r); c.arcTo(x, y + h, x, y, r); c.arcTo(x, y, x + w, y, r); c.closePath(); }
function dial(c, x, y, r) {
  c.beginPath(); c.arc(x, y, r, 0, Math.PI * 2);
  const g = c.createRadialGradient(x, y - r * 0.4, r * 0.1, x, y, r); g.addColorStop(0, '#232b36'); g.addColorStop(1, '#0a0d12');
  c.fillStyle = g; c.fill(); c.lineWidth = r * 0.04; c.strokeStyle = '#3a4250'; c.stroke();
}
function tick(c, x, y, a, r0, r1, w = 1.5, col = '#dfe8f5') { c.beginPath(); c.moveTo(x + Math.cos(a) * r0, y + Math.sin(a) * r0); c.lineTo(x + Math.cos(a) * r1, y + Math.sin(a) * r1); c.lineWidth = w; c.strokeStyle = col; c.stroke(); }
function needle(c, x, y, a, len, w, col, tail = 0.16) {
  c.save(); c.translate(x, y); c.rotate(a);
  c.beginPath(); c.moveTo(-len * tail, -w / 2); c.lineTo(len, 0); c.lineTo(-len * tail, w / 2); c.closePath();
  c.fillStyle = col; c.shadowColor = 'rgba(0,0,0,.6)'; c.shadowBlur = 3; c.fill(); c.restore();
}
function hub(c, x, y, r = 4.5) { c.beginPath(); c.arc(x, y, r, 0, Math.PI * 2); c.fillStyle = '#c9d3e0'; c.fill(); }
function label(c, txt, x, y, size = 10, col = '#9fb0c8', weight = 600, align = 'center') { c.font = `${weight} ${size}px ${FONT}`; c.fillStyle = col; c.textAlign = align; c.textBaseline = 'middle'; c.fillText(DFS_SAFE.text(txt), x, y); }   // V12.0: nunca desenha NaN/Infinity/undefined
function digital(c, x, y, main, sub, s = 1) {
  c.font = `700 ${14 * s}px ${FONT}`; const w = Math.max(c.measureText(main).width + 14 * s, 54 * s);
  rr(c, x - w / 2, y - 11 * s, w, 21 * s, 5 * s); c.fillStyle = '#05070a'; c.fill(); c.lineWidth = 1; c.strokeStyle = '#3a4250'; c.stroke();
  label(c, main, x, y, 14 * s, '#e9f2ff', 700); if (sub) label(c, sub, x, y + 19 * s, 10 * s, '#9fb0c8', 600);
}
// ---- desenhos de instrumentos parametrizados (usados no HUD e no painel 3D) ----
function drawASI(c, x, y, r, kt, sub, s = 1) {
  dial(c, x, y, r);
  const MAX = 180, A = (v) => (135 + (clamp(v, 0, MAX) / MAX) * 270) * DEG;
  const arc = (a, b, rad, w, col) => { c.beginPath(); c.arc(x, y, rad, A(a), A(b)); c.lineWidth = w; c.strokeStyle = col; c.stroke(); };
  arc(33, 85, r * 0.83, r * 0.045, '#f4f4f4'); arc(44, 129, r * 0.91, r * 0.07, '#2fcf5a'); arc(129, 163, r * 0.91, r * 0.07, '#ffcf4a'); arc(163, 166, r * 0.91, r * 0.09, '#ff4d4d');
  for (let v = 0; v <= MAX; v += 10) tick(c, x, y, A(v), r * 0.96, r * (v % 20 ? 0.88 : 0.8), v % 20 ? r * 0.015 : r * 0.026);
  for (let v = 40; v <= MAX; v += 20) label(c, String(v), x + Math.cos(A(v)) * r * 0.66, y + Math.sin(A(v)) * r * 0.66, r * 0.14, '#dfe8f5');
  label(c, 'NÓS', x, y - r * 0.32, r * 0.12);
  if (sub !== undefined) digital(c, x, y + r * 0.42, `${Math.round(kt)} kt`, sub, s);
  needle(c, x, y, A(kt), r * 0.86, r * 0.07, '#ffffff'); hub(c, x, y, r * 0.06);
}
function drawAttitude(c, x, y, r, pitch, bank) {
  c.save(); c.beginPath(); c.arc(x, y, r * 0.97, 0, Math.PI * 2); c.clip();
  c.translate(x, y); c.rotate(-bank);
  const k = r / 32, off = clamp(pitch, -80, 80) * k;
  c.fillStyle = '#3b7fd1'; c.fillRect(-r * 2, -r * 4 + off, r * 4, r * 4);
  c.fillStyle = '#7a4f2a'; c.fillRect(-r * 2, off, r * 4, r * 4);
  c.strokeStyle = '#fff'; c.lineWidth = r * 0.03; c.beginPath(); c.moveTo(-r * 2, off); c.lineTo(r * 2, off); c.stroke();
  c.lineWidth = r * 0.018;
  for (let p = -40; p <= 40; p += 5) {
    if (!p) continue; const yy = off - p * k, w = p % 10 === 0 ? r * 0.3 : r * 0.14;
    c.beginPath(); c.moveTo(-w, yy); c.lineTo(w, yy); c.stroke();
    if (p % 10 === 0) { label(c, String(Math.abs(p)), -w - r * 0.14, yy, r * 0.12, '#fff'); label(c, String(Math.abs(p)), w + r * 0.14, yy, r * 0.12, '#fff'); }
  }
  c.fillStyle = '#fff'; c.beginPath(); c.moveTo(0, -r * 0.8); c.lineTo(-r * 0.08, -r * 0.66); c.lineTo(r * 0.08, -r * 0.66); c.closePath(); c.fill();
  c.restore();
  c.save(); c.translate(x, y);
  for (const b of [-60, -45, -30, -20, -10, 0, 10, 20, 30, 45, 60]) tick(c, 0, 0, (b - 90) * DEG, r * 0.96, r * (b % 30 === 0 ? 0.8 : 0.87), r * 0.022, '#fff');
  c.strokeStyle = '#ffcf4a'; c.lineWidth = r * 0.055; c.lineCap = 'round';
  c.beginPath(); c.moveTo(-r * 0.52, 0); c.lineTo(-r * 0.18, 0); c.lineTo(-r * 0.1, r * 0.1); c.moveTo(r * 0.52, 0); c.lineTo(r * 0.18, 0); c.lineTo(r * 0.1, r * 0.1); c.stroke();
  c.beginPath(); c.arc(0, 0, r * 0.035, 0, Math.PI * 2); c.fillStyle = '#ffcf4a'; c.fill();
  c.restore();
  c.beginPath(); c.arc(x, y, r * 0.985, 0, Math.PI * 2); c.lineWidth = r * 0.04; c.strokeStyle = '#3a4250'; c.stroke();
}
function drawAltimeter(c, x, y, r, ft, sub, s = 1) {
  dial(c, x, y, r);
  for (let i = 0; i < 50; i++) tick(c, x, y, (i / 50) * Math.PI * 2 - Math.PI / 2, r * 0.96, r * (i % 5 ? 0.9 : 0.82), i % 5 ? r * 0.014 : r * 0.026);
  for (let i = 0; i < 10; i++) { const a = (i / 10) * Math.PI * 2 - Math.PI / 2; label(c, String(i), x + Math.cos(a) * r * 0.68, y + Math.sin(a) * r * 0.68, r * 0.17, '#dfe8f5', 700); }
  label(c, 'ALT ×100 FT', x, y - r * 0.32, r * 0.11);
  if (sub !== undefined) digital(c, x, y + r * 0.42, `${Math.round(ft)} ft`, sub, s);
  needle(c, x, y, (ft / 100000) * Math.PI * 2 - Math.PI / 2, r * 0.9, r * 0.025, '#dfe8f5', 0);
  needle(c, x, y, (ft / 10000) * Math.PI * 2 - Math.PI / 2, r * 0.5, r * 0.11, '#ffcf4a');
  needle(c, x, y, ((ft % 1000) / 1000) * Math.PI * 2 - Math.PI / 2, r * 0.86, r * 0.06, '#ffffff');
  hub(c, x, y, r * 0.06);
}
function drawVSI(c, x, y, r, fpm) {
  dial(c, x, y, r);
  const A = (v) => Math.PI + clamp(v / 2000, -1, 1) * 160 * DEG;
  for (let v = -2000; v <= 2000; v += 250) tick(c, x, y, A(v), r * 0.95, r * (v % 1000 ? 0.88 : 0.79), v % 1000 ? r * 0.016 : r * 0.03);
  for (const v of [0, 500, 1000, 1500, 2000, -500, -1000, -1500, -2000]) label(c, String(Math.abs(v) / 100), x + Math.cos(A(v)) * r * 0.64, y + Math.sin(A(v)) * r * 0.64, r * 0.14, '#dfe8f5');
  label(c, '▲ SOBE', x + r * 0.24, y - r * 0.34, r * 0.12); label(c, '▼ DESCE', x + r * 0.24, y + r * 0.34, r * 0.12);
  label(c, 'V/S ×100 FT/MIN', x, y + r * 0.66, r * 0.1);
  needle(c, x, y, A(fpm), r * 0.85, r * 0.065, '#ffffff'); hub(c, x, y, r * 0.06);
}
function drawTurnCoord(c, x, y, r, turnRate, slip) {
  dial(c, x, y, r);
  label(c, 'COORDENADOR DE CURVA', x, y - r * 0.55, r * 0.085);
  for (const a of [0, -20, 20]) { tick(c, x, y, (a + 180) * DEG, r * 0.95, r * 0.8, r * 0.035); tick(c, x, y, a * DEG, r * 0.95, r * 0.8, r * 0.035); }
  label(c, 'E', x - r * 0.75, y + r * 0.3, r * 0.14, '#fff', 700); label(c, 'D', x + r * 0.75, y + r * 0.3, r * 0.14, '#fff', 700);
  label(c, '2 MIN', x, y + r * 0.62, r * 0.1);
  const tilt = clamp(turnRate / (3 * DEG), -1.6, 1.6) * 20 * DEG;
  c.save(); c.translate(x, y); c.rotate(tilt);
  c.strokeStyle = '#fff'; c.lineWidth = r * 0.07; c.lineCap = 'round';
  c.beginPath(); c.moveTo(-r * 0.62, 0); c.lineTo(r * 0.62, 0); c.moveTo(0, -r * 0.18); c.lineTo(0, 0); c.moveTo(-r * 0.15, -r * 0.16); c.lineTo(r * 0.15, -r * 0.16); c.stroke();
  c.beginPath(); c.arc(0, 0, r * 0.09, 0, Math.PI * 2); c.fillStyle = '#fff'; c.fill(); c.restore();
  // inclinômetro (bola)
  rr(c, x - r * 0.42, y + r * 0.22, r * 0.84, r * 0.2, r * 0.1); c.fillStyle = '#c9b77c'; c.fill();
  c.strokeStyle = '#111'; c.lineWidth = r * 0.02; c.beginPath(); c.moveTo(x - r * 0.1, y + r * 0.22); c.lineTo(x - r * 0.1, y + r * 0.42); c.moveTo(x + r * 0.1, y + r * 0.22); c.lineTo(x + r * 0.1, y + r * 0.42); c.stroke();
  c.beginPath(); c.arc(x + clamp(-slip * 3.2, -1, 1) * r * 0.3, y + r * 0.32, r * 0.085, 0, Math.PI * 2); c.fillStyle = '#111'; c.fill();
}
function drawHeading(c, x, y, r, hdg, bug) {
  dial(c, x, y, r);
  c.save(); c.translate(x, y); c.rotate(-hdg * DEG);
  for (let d = 0; d < 360; d += 5) { const a = d * DEG - Math.PI / 2; tick(c, 0, 0, a, r * 0.95, r * (d % 10 ? 0.88 : 0.8), d % 10 ? r * 0.015 : r * 0.026); }
  for (let d = 0; d < 360; d += 30) {
    const a = d * DEG; c.save(); c.rotate(a);
    const t = { 0: 'N', 90: 'L', 180: 'S', 270: 'O' }[d] || String(d / 10);
    label(c, t, 0, -r * 0.64, r * (t.length === 1 && isNaN(t) ? 0.2 : 0.15), isNaN(t) ? '#ffcf4a' : '#fff', 700); c.restore();
  }
  if (bug !== undefined) { c.save(); c.rotate(bug * DEG); c.fillStyle = '#ff8a3a'; c.fillRect(-r * 0.07, -r * 0.98, r * 0.14, r * 0.1); c.restore(); }
  c.restore();
  c.save(); c.translate(x, y); c.fillStyle = '#ff8a3a'; c.beginPath(); c.moveTo(0, -r * 0.78); c.lineTo(-r * 0.07, -r * 0.94); c.lineTo(r * 0.07, -r * 0.94); c.closePath(); c.fill();
  c.strokeStyle = '#ffcf4a'; c.lineWidth = r * 0.05; c.lineCap = 'round';
  c.beginPath(); c.moveTo(0, -r * 0.35); c.lineTo(0, r * 0.3); c.moveTo(-r * 0.3, -r * 0.05); c.lineTo(r * 0.3, -r * 0.05); c.moveTo(-r * 0.13, r * 0.25); c.lineTo(r * 0.13, r * 0.25); c.stroke(); c.restore();
}
function drawRPM(c, x, y, r, rpm) {
  dial(c, x, y, r);
  const MAX = 3500, A = (v) => (150 + (clamp(v, 0, MAX) / MAX) * 240) * DEG;
  c.beginPath(); c.arc(x, y, r * 0.9, A(2100), A(2700)); c.lineWidth = r * 0.08; c.strokeStyle = '#2fcf5a'; c.stroke();
  c.beginPath(); c.arc(x, y, r * 0.9, A(2700), A(2740)); c.strokeStyle = '#ff4d4d'; c.lineWidth = r * 0.1; c.stroke();
  for (let v = 0; v <= MAX; v += 100) tick(c, x, y, A(v), r * 0.96, r * (v % 500 ? 0.88 : 0.8), v % 500 ? r * 0.015 : r * 0.03);
  for (let v = 0; v <= MAX; v += 500) label(c, String(v / 100), x + Math.cos(A(v)) * r * 0.64, y + Math.sin(A(v)) * r * 0.64, r * 0.16, '#dfe8f5', 700);
  label(c, 'RPM ×100', x, y + r * 0.35, r * 0.12);
  label(c, String(Math.round(rpm)).padStart(4, '0'), x, y + r * 0.6, r * 0.14, '#9fb0c8', 700);
  needle(c, x, y, A(rpm), r * 0.85, r * 0.07, '#ffffff'); hub(c, x, y, r * 0.07);
}
function drawSmallGauge(c, x, y, r, title, vals) {
  dial(c, x, y, r);
  label(c, title, x, y + r * 0.45, r * 0.18, '#9fb0c8', 700);
  vals.forEach(([v, lab, side]) => {
    const a0 = side < 0 ? Math.PI * 1.1 : -Math.PI * 0.1, a1 = side < 0 ? Math.PI * 0.6 : Math.PI * 0.4;
    for (let i = 0; i <= 4; i++) tick(c, x, y, lerp(a0, a1, i / 4), r * 0.95, r * 0.8, r * 0.04);
    label(c, lab, x + side * r * 0.45, y - r * 0.15, r * 0.2, '#fff', 700);
    needle(c, x, y, lerp(a0, a1, clamp(v, 0, 1)), r * 0.85, r * 0.09, '#ffffff');
  });
  hub(c, x, y, r * 0.1);
}
function drawADF(c, x, y, r, rel, distNm, code) {
  dial(c, x, y, r);
  for (let d = 0; d < 360; d += 30) { const a = d * DEG - Math.PI / 2; tick(c, x, y, a, r * 0.95, r * 0.8, r * 0.03); }
  label(c, 'GPS', x, y - r * 0.5, r * 0.16, '#47e08a', 700);
  label(c, code, x, y + r * 0.28, r * 0.18, '#ffcf4a', 700);
  label(c, distNm, x, y + r * 0.52, r * 0.16, '#fff', 700);
  c.save(); c.translate(x, y); c.rotate(rel * DEG);
  c.fillStyle = '#47e08a'; c.beginPath(); c.moveTo(0, -r * 0.85); c.lineTo(-r * 0.12, -r * 0.55); c.lineTo(-r * 0.03, -r * 0.55); c.lineTo(-r * 0.03, r * 0.7); c.lineTo(r * 0.03, r * 0.7); c.lineTo(r * 0.03, -r * 0.55); c.lineTo(r * 0.12, -r * 0.55); c.closePath(); c.fill();
  c.restore(); hub(c, x, y, r * 0.07);
}
function drawCDI(c, x, y, r, nav) {
  dial(c, x, y, r);
  label(c, nav.source || 'GPS', x, y - r * 0.52, r * 0.15, '#47e08a', 700);
  label(c, nav.ident || '---', x, y + r * 0.5, r * 0.16, '#ffcf4a', 700);
  label(c, nav.toFrom || '---', x, y - r * 0.28, r * 0.11, '#dfe8f5', 700);
  c.strokeStyle = '#dfe8f5'; c.lineWidth = r * 0.018;
  c.beginPath(); c.moveTo(x, y - r * 0.72); c.lineTo(x, y + r * 0.72); c.stroke();
  for (let i = -2; i <= 2; i++) { c.beginPath(); c.moveTo(x + i * r * 0.22, y - r * 0.13); c.lineTo(x + i * r * 0.22, y + r * 0.13); c.stroke(); }
  const dev = clamp(nav.cdi || 0, -1, 1) * r * 0.44; c.strokeStyle = '#ffcf4a'; c.lineWidth = r * 0.045; c.beginPath(); c.moveTo(x + dev, y - r * 0.68); c.lineTo(x + dev, y + r * 0.68); c.stroke();
  c.strokeStyle = '#ff8a3a'; c.lineWidth = r * 0.04; c.beginPath(); c.moveTo(x, y - r * 0.86); c.lineTo(x - r * 0.08, y - r * 0.68); c.lineTo(x + r * 0.08, y - r * 0.68); c.closePath(); c.stroke();
  label(c, `${Math.abs(nav.crossTrackNm).toFixed(2)} NM`, x, y + r * 0.76, r * 0.11, '#9fb0c8', 600);
}
function drawPower(c) {
  const x = 18, y = 30, w = 28, h = 112;
  label(c, 'POT.', x + w / 2, 17, 10);
  rr(c, x, y, w, h, 6); c.fillStyle = '#05070a'; c.fill(); c.strokeStyle = '#3a4250'; c.lineWidth = 1; c.stroke();
  const fh = (h - 6) * P.thr;
  if (fh > 0.5) { const g = c.createLinearGradient(0, y + h, 0, y); g.addColorStop(0, '#2fcf6a'); g.addColorStop(0.65, '#ffcf4a'); g.addColorStop(1, '#ff7b3a'); rr(c, x + 3, y + h - 3 - fh, w - 6, fh, 3); c.fillStyle = g; c.fill(); }
  label(c, `${Math.round(P.thr * 100)}%`, x + w / 2, y + h + 14, 13, '#e9f2ff', 700);
  const lx = 64;
  const lamp = (yy, text, col, on) => { c.beginPath(); c.arc(lx, yy, 6, 0, Math.PI * 2); c.fillStyle = on ? col : '#2b3442'; c.fill(); if (on) { c.shadowColor = col; c.shadowBlur = 10; c.fill(); c.shadowBlur = 0; } label(c, text, lx + 12, yy, 10.5, on ? '#e9f2ff' : '#7f8ea4', 600, 'left'); };
  lamp(30, P.engine === 'starting' ? 'PARTIDA' : 'MOTOR', P.engine === 'on' ? '#47e08a' : '#ffcf4a', P.engine !== 'off');
  lamp(54, `FLAPS ${Math.round(P.flapDeg)}°`, '#5ab4ff', P.flapDeg > 0.5);
  lamp(78, P.parking ? 'FREIO EST.' : 'FREIO', '#ff5a4e', P.brake > 0 && P.onGround);
  lamp(102, 'ESTOL', '#ff5a4e', P.stallSig > 0.15 && !P.onGround);
  lamp(126, `TRIM ${P.trim >= 0 ? '▲' : '▼'}${Math.abs(Math.round(P.trim * 100))}`, '#c9a0ff', Math.abs(P.trim) > 0.02);
  label(c, `${Math.round(P.rpm)} RPM`, lx - 6, 150, 10.5, '#9fb0c8', 600, 'left');
}
// fita vertical (velocidade / altitude): bandas coloridas, marcas, leitura central
function tapeV(c, x, y, w, h, val, step, ppu, every, side, bands, txt) {
  c.save(); rr(c, x, y, w, h, 6); c.fillStyle = 'rgba(6,10,16,.88)'; c.fill(); c.strokeStyle = 'rgba(255,255,255,.16)'; c.lineWidth = 1; c.stroke(); c.clip();
  const mid = y + h / 2, half = h / 2 / ppu, ex = side > 0 ? x + w : x;
  for (const [a, b, col, xo, bw] of bands || []) { c.fillStyle = col; c.fillRect(side > 0 ? ex - xo - bw : ex + xo, mid - (b - val) * ppu, bw, (b - a) * ppu); }
  for (let v = Math.ceil((val - half) / step) * step; v <= val + half; v += step) {
    if (v < 0) continue; const yy = mid - (v - val) * ppu, big = Math.round(v / step) % every === 0, L = big ? 9 : 5;
    c.fillStyle = '#dfe8f5'; c.fillRect(side > 0 ? ex - 8 - L : ex + 8, yy - 0.5, L, 1);
    if (big) label(c, String(v), side > 0 ? ex - 22 : ex + 22, yy, 11, '#e9f2ff', 600, side > 0 ? 'right' : 'left');
  }
  c.restore();
  rr(c, x + 3, mid - 12, w - 6, 24, 5); c.fillStyle = '#000'; c.fill(); c.strokeStyle = '#ffcf4a'; c.lineWidth = 1.2; c.stroke();
  label(c, txt, x + w / 2, mid, 15, '#fff', 800);
}
function vsiBar(c, x, y, w, h, fpm) {
  rr(c, x, y, w, h, 6); c.fillStyle = 'rgba(6,10,16,.88)'; c.fill(); c.strokeStyle = 'rgba(255,255,255,.16)'; c.lineWidth = 1; c.stroke();
  const mid = y + h / 2, k = (h / 2 - 8) / 2000, v = clamp(fpm, -2000, 2000);
  for (const t of [-2000, -1000, 0, 1000, 2000]) { const yy = mid - t * k; c.fillStyle = '#9fb0c8'; c.fillRect(x + 5, yy - 0.5, 8, 1); if (t) label(c, String(Math.abs(t) / 1000), x + w - 9, yy, 9, '#9fb0c8', 600); }
  c.fillStyle = v >= 0 ? '#47e08a' : '#ffb24a'; c.fillRect(x + 16, Math.min(mid, mid - v * k), 8, Math.max(1.5, Math.abs(v * k)));
  label(c, String(Math.round(fpm / 10) * 10), x + w / 2, y + h + 12, 10, '#e9f2ff', 700);
}
function drawHUDPanel() {
  const c = pctx; c.clearRect(0, 0, PW, PH);
  rr(c, 0.5, 0.5, PW - 1, PH - 1, 14); c.fillStyle = 'rgba(9,14,22,0.74)'; c.fill(); c.strokeStyle = 'rgba(255,255,255,0.14)'; c.lineWidth = 1; c.stroke();
  drawPower(c); c.fillStyle = 'rgba(255,255,255,.12)'; c.fillRect(156, 16, 1, PH - 32);
  const av = window.DFS_AV?.state || P, kt = av.ias ?? P.ias * KT, ft = av.alt ?? P.pos.y * FT;
  label(c, 'IAS KT', 192, 10, 9); label(c, 'ALT FT', 460, 10, 9); label(c, 'V/S FPM', 524, 10, 9);
  tapeV(c, 160, 18, 64, 150, kt, 5, 2.2, 2, 1, [[44, 129, '#2fcf5a', 0, 5], [33, 85, '#f4f4f4', 6, 2], [129, 163, '#ffcf4a', 0, 5], [163, 220, '#ff4d4d', 0, 5]], String(Math.round(kt)));
  drawAttitude(c, 326, 94, 84, pitchDeg(), bankAngle());
  label(c, `G ${P.nz.toFixed(1)}`, 326 + 80, 94 + 78, 10, P.overstress ? '#ff5a4e' : '#e9f2ff', 700, 'right');
  tapeV(c, 424, 18, 72, 150, ft, 20, 0.28, 5, -1, null, String(Math.round(ft)));
  vsiBar(c, 502, 18, 50, 150, P.vel.y * FPM);
  label(c, `GS ${Math.round(P.vel.length() * KT)} kt`, 192, 181, 10, '#9fb0c8', 600); label(c, `${Math.round(P.pos.y)} m`, 460, 181, 10, '#9fb0c8', 600);
}
/* ---- telas G1000 do Meridian (PFD e MFD) ---- */
function pfdTape(c, x, y, w, h, val, ppu, step, lab, ticksRight, bands) {
  c.save(); c.beginPath(); c.rect(x, y, w, h); c.clip();
  c.fillStyle = 'rgba(14,18,28,0.85)'; c.fillRect(x, y, w, h);
  const mid = y + h / 2, lo = val - h / 2 / ppu, hi = val + h / 2 / ppu;
  if (bands) for (const [a, b, col] of bands) { const y1 = mid - (b - val) * ppu, y2 = mid - (a - val) * ppu; c.fillStyle = col; c.fillRect(ticksRight ? x + w - 7 : x, y1, 7, y2 - y1); }
  c.strokeStyle = '#fff'; c.lineWidth = 1.6;
  for (let v = Math.ceil(lo / step) * step; v <= hi; v += step) {
    const yy = mid - (v - val) * ppu, major = Math.abs(v % lab) < 1e-6, tl = major ? 11 : 6;
    c.beginPath(); if (ticksRight) { c.moveTo(x + w, yy); c.lineTo(x + w - tl, yy); } else { c.moveTo(x, yy); c.lineTo(x + tl, yy); } c.stroke();
    if (major && v >= 0) label(c, String(Math.round(v)), ticksRight ? x + w - 16 : x + 16, yy, 15, '#fff', 600, ticksRight ? 'right' : 'left');
  }
  c.restore();
  c.strokeStyle = 'rgba(255,255,255,.55)'; c.lineWidth = 1; c.strokeRect(x + 0.5, y + 0.5, w - 1, h - 1);
}
function pfdReadout(c, x, y, w, h, txt, size) {
  c.fillStyle = '#000'; c.fillRect(x, y, w, h); c.strokeStyle = '#fff'; c.lineWidth = 1.5; c.strokeRect(x + 0.5, y + 0.5, w - 1, h - 1);
  label(c, txt, x + w / 2, y + h / 2 + 1, size, '#fff', 700);
}
function drawPFD(c, W, H, tg) {
  const av = window.DFS_AV?.state || {}; const pitch = av.pitch ?? pitchDeg(), bank = av.bank ?? bankAngle(), kt = av.ias ?? P.ias * KT, ft = av.alt ?? P.pos.y * FT, vs = av.vsi ?? P.vel.y * FPM, hdg = av.hdg ?? headingMag();
  const aH = H * 0.84, cx = W / 2, cy = aH * 0.5, k = aH / 46;   // px por grau de arfagem
  c.fillStyle = '#000'; c.fillRect(0, 0, W, H);
  // horizonte artificial
  c.save(); c.beginPath(); c.rect(0, 0, W, aH); c.clip(); c.translate(cx, cy); c.rotate(-bank);
  const off = clamp(pitch, -85, 85) * k, R = aH * 0.62;
  let g = c.createLinearGradient(0, -aH * 3 + off, 0, off); g.addColorStop(0, '#1b5cb8'); g.addColorStop(1, '#4aa3ee');
  c.fillStyle = g; c.fillRect(-W * 2, -aH * 3 + off, W * 4, aH * 3);
  g = c.createLinearGradient(0, off, 0, off + aH * 3); g.addColorStop(0, '#8a5a2a'); g.addColorStop(1, '#4b2f14');
  c.fillStyle = g; c.fillRect(-W * 2, off, W * 4, aH * 3);
  c.strokeStyle = '#fff'; c.lineWidth = 2; c.beginPath(); c.moveTo(-W * 2, off); c.lineTo(W * 2, off); c.stroke();
  c.lineWidth = 1.6;
  for (let p = -30; p <= 30; p += 2.5) {
    if (!p) continue; const yy = off - p * k, big = p % 10 === 0, mid = p % 5 === 0, w = big ? 46 : mid ? 28 : 14;
    if (Math.abs(yy) > aH * 0.55) continue;
    c.beginPath(); c.moveTo(-w, yy); c.lineTo(w, yy); c.stroke();
    if (big) { label(c, String(Math.abs(p)), -w - 14, yy, 13, '#fff'); label(c, String(Math.abs(p)), w + 14, yy, 13, '#fff'); }
  }
  for (const b of [-60, -45, -30, -20, -10, 0, 10, 20, 30, 45, 60]) tick(c, 0, 0, (b - 90) * DEG, R, R - (b % 30 === 0 ? 14 : 8), 2, '#fff');
  c.restore();
  c.fillStyle = '#fff'; c.beginPath(); c.moveTo(cx, cy - R + 1); c.lineTo(cx - 8, cy - R + 15); c.lineTo(cx + 8, cy - R + 15); c.closePath(); c.fill();
  // símbolo da aeronave
  c.strokeStyle = '#ffd400'; c.lineWidth = 4; c.lineJoin = 'miter';
  c.beginPath(); c.moveTo(cx - 78, cy + 2); c.lineTo(cx - 28, cy + 2); c.lineTo(cx - 8, cy + 22); c.moveTo(cx + 78, cy + 2); c.lineTo(cx + 28, cy + 2); c.lineTo(cx + 8, cy + 22); c.stroke();
  c.fillStyle = '#ffd400'; c.fillRect(cx - 3, cy - 1, 6, 6);
  // fita de velocidade (esquerda)
  const ty = aH * 0.1, th = aH * 0.8, vne = AC.vne;
  pfdTape(c, 4, ty, 64, th, kt, 3.6, 10, 20, true, [[AC.vfe2 * 0 + 61, vne * 0.8, '#2fcf5a'], [vne * 0.8, vne, '#ffd400'], [vne, vne + 40, '#ff3b30']]);
  pfdReadout(c, 8, ty + th / 2 - 15, 58, 30, String(Math.round(kt)), 20);
  label(c, 'IAS KT', 36, ty - 9, 11, '#cfe3ff'); label(c, `TAS ${Math.round(av.tas ?? P.tas * KT)}`, 36, ty + th + 11, 11, '#fff');
  // fita de altitude (direita) + VSI
  pfdTape(c, W - 74, ty, 70, th, ft, 0.36, 20, 100, false, null);
  pfdReadout(c, W - 82, ty + th / 2 - 15, 76, 30, String(Math.round(ft / 20) * 20), 18);
  label(c, 'ALT FT', W - 39, ty - 9, 11, '#cfe3ff'); label(c, `BARO ${(av.qnh ?? 1013.25).toFixed(0)}`, W - 39, ty + th + 11, 11, '#9bf0ff');
  const vx = W - 100, vy = ty + th * 0.1, vh = th * 0.8;
  c.fillStyle = 'rgba(14,18,28,0.85)'; c.fillRect(vx, vy, 16, vh); c.strokeStyle = 'rgba(255,255,255,.55)'; c.strokeRect(vx + .5, vy + .5, 15, vh - 1);
  for (const v of [-2000, -1000, 0, 1000, 2000]) { const yy = vy + vh / 2 - (v / 2000) * (vh / 2 - 6); c.fillStyle = '#fff'; c.fillRect(vx, yy - 1, v ? 7 : 11, 2); if (v) label(c, String(Math.abs(v) / 1000), vx - 7, yy, 10, '#fff'); }
  const vy2 = vy + vh / 2 - clamp(vs / 2000, -1.05, 1.05) * (vh / 2 - 6);
  c.fillStyle = '#ff5cf0'; c.beginPath(); c.moveTo(vx + 16, vy2); c.lineTo(vx + 4, vy2 - 5); c.lineTo(vx + 4, vy2 + 5); c.closePath(); c.fill();
  if (Math.abs(vs) > 100) label(c, String(Math.round(vs / 50) * 50), vx + 8, vy - 8, 10, '#ff9cf5', 700);
  // faixa de proa
  const hy = aH, hh = H - aH, ppd = 3.4;
  c.fillStyle = '#0a0e16'; c.fillRect(0, hy, W, hh); c.save(); c.beginPath(); c.rect(0, hy, W, hh); c.clip();
  for (let d = Math.floor((hdg - 80) / 5) * 5; d <= hdg + 80; d += 5) {
    const x = cx + (d - hdg) * ppd, dn = ((d % 360) + 360) % 360, major = dn % 10 === 0;
    c.fillStyle = '#fff'; c.fillRect(x - 0.7, hy + 2, 1.4, major ? 12 : 6);
    if (dn % 30 === 0) label(c, { 0: 'N', 90: 'E', 180: 'S', 270: 'W' }[dn] || String(dn / 10), x, hy + 26, 14, { 0: '#ffd400' }[dn] || '#fff', 700);
  }
  if (tg) { const diff = wrapDeg(tg.brg - hdg); if (Math.abs(diff) < 70) { const x = cx + diff * ppd; c.fillStyle = '#ff5cf0'; c.beginPath(); c.moveTo(x, hy + 3); c.lineTo(x - 6, hy + 11); c.lineTo(x, hy + 19); c.lineTo(x + 6, hy + 11); c.closePath(); c.fill(); } }
  c.restore();
  pfdReadout(c, cx - 30, hy - 15, 60, 22, pad3(hdg) + '°', 15);
  c.fillStyle = '#ffd400'; c.beginPath(); c.moveTo(cx, hy + 1); c.lineTo(cx - 6, hy - 5); c.lineTo(cx + 6, hy - 5); c.closePath(); c.fill();
  // dados de navegação
  label(c, `GS ${Math.round((av.gs ?? P.vel.length() * KT))}KT`, 76, 14, 12, '#fff', 700, 'left');
  if (tg) label(c, `${tg.code}  ${pad3(tg.brg)}°  ${tg.nm.toFixed(1)}NM`, W - 106, 14, 12, '#ff9cf5', 700, 'right');
  label(c, `${pitch >= 0 ? '+' : ''}${pitch.toFixed(0)}°`, cx, 14, 12, '#cfe3ff', 600);
  if (P.stalled || P.stallSig > 0.15) { c.fillStyle = 'rgba(255,40,30,.9)'; c.fillRect(cx - 52, aH * 0.72, 104, 22); label(c, 'STALL', cx, aH * 0.72 + 12, 15, '#fff', 800); }
}
function drawMFD(c, W, H, tg, tgt) {
  c.fillStyle = '#04070d'; c.fillRect(0, 0, W, H);
  const lw = W * 0.38, on = P.engine === 'on', pf = on ? P.pf : 0, thr = on ? 0.18 + 0.82 * pf : 0;
  // coluna do motor
  c.fillStyle = '#0b1220'; c.fillRect(0, 0, lw, H); c.fillStyle = 'rgba(255,255,255,.18)'; c.fillRect(lw, 0, 1.5, H);
  label(c, 'ENGINE', lw / 2, 16, 14, '#9bf0ff', 700);
  const bars = [
    ['TRQ', thr * 100, 100, 100, `${Math.round(thr * 100)}`, '%'], ['PROP', P.rpm, 2000, 1900, `${Math.round(Math.min(P.rpm, 2200) / 10) * 10}`, 'RPM'],
    ['ITT', on ? 420 + 420 * pf : 60, 1000, 800, `${Math.round(on ? 420 + 420 * pf : 60)}`, '°C'], ['NG', on ? 52 + 46 * pf : (P.engine === 'starting' ? 10 + 25 * Math.min(1, P.starter / 1.8) : 0), 105, 100, '', '%'],
    ['OIL P', on ? 70 + 25 * pf : 0, 120, 105, `${Math.round(on ? 70 + 25 * pf : 0)}`, 'PSI'], ['OIL T', on ? 60 + 35 * pf : 25, 140, 110, `${Math.round(on ? 60 + 35 * pf : 25)}`, '°C'],
  ];
  bars[3][4] = String(Math.round(bars[3][1]));
  let y = 38;
  for (const [nm, v, mx, red, txt, unit] of bars) {
    label(c, nm, 8, y, 12, '#cfe3ff', 700, 'left'); label(c, `${txt}`, lw - 38, y, 13, v > red ? '#ff5a4e' : '#fff', 700, 'right'); label(c, unit, lw - 8, y, 9, '#8fa0b8', 600, 'right');
    const bx = 8, bw = lw - 16, by = y + 11; c.fillStyle = '#1b2638'; c.fillRect(bx, by, bw, 9);
    c.fillStyle = v > red ? '#ff3b30' : v > red * 0.9 ? '#ffd400' : '#2fcf5a'; c.fillRect(bx, by, bw * clamp(v / mx, 0, 1), 9);
    c.fillStyle = '#ff3b30'; c.fillRect(bx + bw * red / mx - 1, by - 2, 2, 13);
    y += 46;
  }
  const gal = P.fuel * 100, ff = on ? 8 + 32 * pf : 0;
  label(c, 'FUEL QTY GAL', 8, y + 2, 11, '#cfe3ff', 700, 'left'); label(c, gal.toFixed(0), lw - 8, y + 2, 14, gal < 15 ? '#ff5a4e' : '#fff', 700, 'right');
  c.fillStyle = '#1b2638'; c.fillRect(8, y + 12, lw - 16, 9); c.fillStyle = gal < 15 ? '#ff3b30' : '#2fcf5a'; c.fillRect(8, y + 12, (lw - 16) * P.fuel, 9);
  label(c, 'FF GPH', 8, y + 36, 11, '#cfe3ff', 700, 'left'); label(c, ff.toFixed(0), lw - 8, y + 36, 14, '#fff', 700, 'right');
  label(c, `${P.engine === 'on' ? 'ENG ON' : P.engine === 'starting' ? 'STARTING' : 'ENG OFF'}`, lw / 2, H - 14, 12, on ? '#47e08a' : '#ffcf4a', 700);
  // mapa (proa para cima)
  const mx0 = lw + 2, mw = W - mx0, mcx = mx0 + mw / 2, mcy = H * 0.64, rangeNm = 12, ppm = (mw * 0.46) / (rangeNm * 1852);
  c.save(); c.beginPath(); c.rect(mx0, 0, mw, H); c.clip();
  const g = c.createLinearGradient(0, 0, 0, H); g.addColorStop(0, '#0b2a3d'); g.addColorStop(1, '#0a3a2c'); c.fillStyle = g; c.fillRect(mx0, 0, mw, H);
  c.strokeStyle = 'rgba(160,220,255,.28)'; c.lineWidth = 1; c.fillStyle = 'rgba(190,230,255,.7)';
  for (const nm of [4, 8, 12]) { c.beginPath(); c.arc(mcx, mcy, nm * 1852 * ppm, 0, Math.PI * 2); c.stroke(); label(c, String(nm), mcx + nm * 1852 * ppm * 0.71 + 6, mcy - nm * 1852 * ppm * 0.71, 10, '#9fd8ff'); }
  const h = headingDeg() * DEG, fx = Math.sin(h), fz = -Math.cos(h), rx = Math.cos(h), rz = Math.sin(h);
  const toScr = (x, z) => { const dx = x - P.pos.x, dz = z - P.pos.z; return [mcx + (dx * rx + dz * rz) * ppm, mcy - (dx * fx + dz * fz) * ppm]; };
  if (tgt) { const [tx, ty] = toScr(tgt.x, tgt.z); c.strokeStyle = '#ff5cf0'; c.lineWidth = 2; c.beginPath(); c.moveTo(mcx, mcy); c.lineTo(tx, ty); c.stroke(); }
  for (const a of airports) {
    const [ax, ay] = toScr(a.x, a.z), rel = a.h - h, half = Math.max(5, a.len / 2 * ppm), dx = Math.sin(rel) * half, dy = -Math.cos(rel) * half;
    c.strokeStyle = a === tgt ? '#ff9cf5' : '#e9f2ff'; c.lineWidth = 3; c.beginPath(); c.moveTo(ax - dx, ay - dy); c.lineTo(ax + dx, ay + dy); c.stroke();
    if (ax > mx0 - 20 && ax < W + 20 && ay > -20 && ay < H + 20) label(c, a.code, ax, ay + 14, 11, a === tgt ? '#ff9cf5' : '#fff', 700);
  }
  c.restore();
  c.fillStyle = '#fff'; c.beginPath(); c.moveTo(mcx, mcy - 11); c.lineTo(mcx - 8, mcy + 9); c.lineTo(mcx, mcy + 4); c.lineTo(mcx + 8, mcy + 9); c.closePath(); c.fill();
  label(c, 'MAP  HDG UP', mx0 + 8, 14, 11, '#9bf0ff', 700, 'left'); label(c, `${pad3(headingMag())}°`, W - 8, 14, 12, '#fff', 700, 'right');
  if (tg) label(c, `→ ${tg.code}  ${tg.nm.toFixed(1)} NM`, mcx, H - 14, 13, '#ff9cf5', 700);
}
// painel 3D
function gaugeCanvas(key, fn) {   // g.k > 1: a tela é desenhada em resolução k vezes maior; as funções de desenho continuam usando o tamanho lógico (S, H)
  const g = AV.gauges[key]; if (!g) return; const c = g.ctx, k = g.k || 1;
  c.setTransform(1, 0, 0, 1, 0, 0); c.clearRect(0, 0, g.cv.width, g.cv.height); c.setTransform(k, 0, 0, k, 0, 0);
  fn(c, g.cv.width / k, g.cv.height / k); c.setTransform(1, 0, 0, 1, 0, 0); g.tex.needsUpdate = true;
}
function updateCockpitGauges(tgt) {
  const kt = P.ias * KT, hdg = headingMag();
  const av = window.DFS_AV?.state || P;   // V12.0: referência que faltava (o altímetro, o variômetro e os demais mostradores do Cessna paravam de atualizar)
  if (curAc === 'pa46') {   // painel G1000 do Meridian
    const tg = tgt ? { code: tgt.code, brg: bearingTo(tgt), nm: Math.hypot(tgt.x - P.pos.x, tgt.z - P.pos.z) / 1852 } : null;
    gaugeCanvas('pfd_L', (c, S, H) => drawPFD(c, S, H, tg)); gaugeCanvas('pfd_R', (c, S, H) => drawPFD(c, S, H, tg));
    gaugeCanvas('mfd', (c, S, H) => drawMFD(c, S, H, tg, tgt));
    return;
  }
  gaugeCanvas('gauge_asi', (c, S) => drawASI(c, S / 2, S / 2, S * 0.48, kt));
  gaugeCanvas('gauge_ai', (c, S) => { c.fillStyle = '#0a0d12'; c.fillRect(0, 0, S, S); drawAttitude(c, S / 2, S / 2, S * 0.48, pitchDeg(), bankAngle()); });
  gaugeCanvas('gauge_alt', (c, S) => drawAltimeter(c, S / 2, S / 2, S * 0.48, av.alt ?? P.pos.y * FT, `QNH ${(av.qnh ?? 1013.25).toFixed(0)}`));
  gaugeCanvas('gauge_vsi', (c, S) => drawVSI(c, S / 2, S / 2, S * 0.48, av.vsi ?? P.vel.y * FPM));
  gaugeCanvas('gauge_tc', (c, S) => drawTurnCoord(c, S / 2, S / 2, S * 0.48, P.turnRate, P.ay));
  const brg = tgt ? bearingTo(tgt) : 0;
  gaugeCanvas('gauge_hdg', (c, S) => drawHeading(c, S / 2, S / 2, S * 0.48, hdg, brg));
  gaugeCanvas('gauge_rpm', (c, S) => drawRPM(c, S / 2, S / 2, S * 0.48, P.rpm));
  gaugeCanvas('gauge_fuel', (c, S) => drawSmallGauge(c, S / 2, S / 2, S * 0.48, 'COMB.', [[P.fuel * 0.98, 'E', -1], [P.fuel, 'D', 1]]));
  const oilT = P.engine === 'on' ? 0.45 + 0.25 * P.pf : 0.1;
  gaugeCanvas('gauge_oil', (c, S) => drawSmallGauge(c, S / 2, S / 2, S * 0.48, 'ÓLEO', [[oilT, 'T', -1], [P.engine === 'on' ? 0.55 + 0.2 * P.pf : 0, 'P', 1]]));
  const nav = window.DFS_NAVSYS ? window.DFS_NAVSYS.update() : null;
  if (nav && nav.valid) {
    gaugeCanvas('gauge_vor', (c, S) => drawCDI(c, S / 2, S / 2, S * 0.48, nav));
  } else if (tgt) {
    const d = Math.hypot(tgt.x - P.pos.x, tgt.z - P.pos.z) / 1852;
    gaugeCanvas('gauge_vor', (c, S) => drawADF(c, S / 2, S / 2, S * 0.48, wrapDeg(brg - hdg), `${d.toFixed(1)} NM`, tgt.code));
  }
  const lines = [
    ['COM1', '122.800', '121.500'], ['NAV1', '113.30', '110.50'],
    ['GPS', nav && nav.valid ? `${nav.ident} ${pad3(nav.desiredTrack)}°` : '---', nav && nav.valid ? `${nav.distanceNm.toFixed(1)} NM ${nav.crossTrackNm >= 0 ? 'R' : 'L'}` : ''],
    ['XPDR', '7000', P.onGround ? 'STBY' : 'ALT'],
  ];
  lines.forEach(([a, b, d], i) => gaugeCanvas('radio_display_' + i, (c, S) => {
    const H = 128; c.fillStyle = '#020604'; c.fillRect(0, 0, S, H);
    c.font = `700 30px "Consolas", "Courier New", monospace`; c.textBaseline = 'middle';
    c.fillStyle = '#8fff9f'; c.textAlign = 'left'; c.fillText(a, 18, H / 2);
    c.fillStyle = '#5dff7a'; c.textAlign = 'center'; c.fillText(b, S * 0.52, H / 2);
    c.fillStyle = '#3fd060'; c.textAlign = 'right'; c.fillText(d, S - 16, H / 2);
  }));
}

const bearingTo = (ap) => ((Math.atan2(ap.x - P.pos.x, -(ap.z - P.pos.z)) / DEG) + 360 + MAGVAR) % 360;   // rumo magnético
function targetAirport() {
  let best = null, bd = Infinity; const pending = airports.some((a) => !a.visited);
  for (const a of airports) { if (pending && a.visited) continue; const d = Math.hypot(a.x - P.pos.x, a.z - P.pos.z); if (d < bd) { bd = d; best = a; } }
  return best;
}
function drawCompass(hdg, tgt) {
  const c = cctx, Wd = CW, H = CHh; c.clearRect(0, 0, Wd, H);
  rr(c, 0.5, 0.5, Wd - 1, H - 1, 10); c.fillStyle = 'rgba(9,14,22,0.7)'; c.fill(); c.strokeStyle = 'rgba(255,255,255,0.14)'; c.lineWidth = 1; c.stroke();
  c.save(); rr(c, 0.5, 0.5, Wd - 1, H - 1, 10); c.clip();
  const ppd = 3.0;
  for (let d = Math.floor((hdg - 76) / 5) * 5; d <= hdg + 76; d += 5) {
    const x = Wd / 2 + (d - hdg) * ppd, dn = ((d % 360) + 360) % 360, major = dn % 10 === 0;
    c.fillStyle = 'rgba(233,242,255,0.75)'; c.fillRect(x - 0.5, H - (major ? 13 : 7), 1, major ? 13 : 7);
    if (dn % 30 === 0 && Math.abs(x - Wd / 2) > 30) { const card = { 0: 'N', 90: 'L', 180: 'S', 270: 'O' }[dn]; label(c, card || String(dn / 10), x, 25, card ? 14 : 12, card ? '#ffcf4a' : '#e9f2ff', 700); }
  }
  for (const ap of airports) {
    const diff = wrapDeg(bearingTo(ap) - hdg), isT = ap === tgt, col = ap.visited ? '#47e08a' : '#ffcf4a';
    if (Math.abs(diff) < 72) { const x = Wd / 2 + diff * ppd; c.fillStyle = col; c.beginPath(); c.moveTo(x, 31); c.lineTo(x - 5, 39); c.lineTo(x + 5, 39); c.closePath(); c.fill(); if (isT) label(c, ap.code, x, 13, 10, col, 700); }
    else if (isT) label(c, diff < 0 ? `◀ ${ap.code}` : `${ap.code} ▶`, diff < 0 ? 14 : Wd - 14, 13, 10, col, 700, diff < 0 ? 'left' : 'right');
  }
  c.restore();
  rr(c, Wd / 2 - 25, 3, 50, 20, 5); c.fillStyle = '#05070a'; c.fill(); c.strokeStyle = '#ffcf4a'; c.stroke();
  label(c, `${pad3(hdg)}°`, Wd / 2, 13.5, 13, '#ffffff', 700);
  c.fillStyle = '#ffcf4a'; c.beginPath(); c.moveTo(Wd / 2, H - 14); c.lineTo(Wd / 2 - 5, H - 2); c.lineTo(Wd / 2 + 5, H - 2); c.closePath(); c.fill();
}
let mapImg = null;
function drawMinimap(hdg, tgt) {
  const c = mctx, R = MM / 2, view = MAP_RANGES[mapZoom], s = (R - 6) / view, hr = hdg * DEG;
  c.clearRect(0, 0, MM, MM); c.save(); c.beginPath(); c.arc(R, R, R - 1, 0, Math.PI * 2); c.clip();
  c.fillStyle = '#143f5f'; c.fillRect(0, 0, MM, MM);
  c.translate(R, R); c.rotate(-hr);
  if (mapImg) c.drawImage(mapImg, (-HALF - P.pos.x) * s, (-HALF - P.pos.z) * s, W.size * s, W.size * s);
  for (const ap of airports) {
    const x = (ap.x - P.pos.x) * s, y = (ap.z - P.pos.z) * s, col = ap.visited ? '#47e08a' : '#ffcf4a';
    if (Math.hypot(x, y) < R - 12) {
      c.save(); c.translate(x, y); c.rotate(ap.h); const L = Math.max(ap.len * s, 8);
      c.fillStyle = '#111'; c.fillRect(-3, -L / 2 - 1, 6, L + 2); c.fillStyle = col; c.fillRect(-2, -L / 2, 4, L); c.restore();
      c.save(); c.translate(x, y); c.rotate(hr); c.font = `700 10px ${FONT}`; c.textAlign = 'center'; c.lineWidth = 3; c.strokeStyle = 'rgba(0,0,0,.75)';
      c.strokeText(ap.code, 0, -12); c.fillStyle = col; c.fillText(ap.code, 0, -12); c.restore();
    } else {
      const a = Math.atan2(y, x); c.save(); c.translate(Math.cos(a) * (R - 11), Math.sin(a) * (R - 11)); c.rotate(a);
      c.beginPath(); c.moveTo(7, 0); c.lineTo(-5, -6); c.lineTo(-5, 6); c.closePath(); c.fillStyle = col; c.globalAlpha = ap === tgt ? 1 : 0.6; c.fill(); c.globalAlpha = 1; c.restore();
    }
  }
  c.save(); c.translate(0, -(R - 13)); c.rotate(hr); label(c, 'N', 0, 0, 12, '#ff6b5e', 800); c.restore();
  c.restore();
  c.save(); c.translate(R, R); c.beginPath(); c.moveTo(0, -9); c.lineTo(7, 6); c.lineTo(0, 3); c.lineTo(-7, 6); c.closePath();
  c.fillStyle = '#ffffff'; c.strokeStyle = '#000'; c.lineWidth = 1.5; c.fill(); c.stroke(); c.restore();
  c.beginPath(); c.arc(R, R, R - 1.5, 0, Math.PI * 2); c.lineWidth = 3; c.strokeStyle = 'rgba(9,14,22,.9)'; c.stroke();
}
let toastT = 0, msgT = 0;
function toast(text, dur = 2.8) { const el = $('toast'); el.textContent = text; el.style.opacity = 1; toastT = dur; }
function showMsg(big, sub, sub2, dur) { const el = $('msg'); el.querySelector('.big').textContent = big; el.querySelector('.sub').textContent = sub; el.querySelector('.sub2').textContent = sub2 || ''; el.style.opacity = 1; msgT = dur; }
function hideMsg() { $('msg').style.opacity = 0; msgT = 0; }
let fps = 60;
window.DFS_UI = () => ({ engine: P.engine !== 'off', land: landLightOn, rud: autoRudder, pitchAssist, park: P.parking, map: mapOn, hud: hudOn, mouse: mouseFly, snd: Sound.on, dbg: dbgOn, cam: camMode,
  fl: P.flapDeg > 0.5 ? Math.round(P.flapDeg) + '°' : 'UP', trim: (P.trim >= 0 ? '▲' : '▼') + Math.abs(Math.round(P.trim * 100)), trimV: P.trim, q: QUAL[qual].name, zoom: (MAP_RANGES[mapZoom] / 1852).toFixed(1) + ' NM', flapSel: P.flapSel,
  camN: { cockpit: 'COCKPIT', chase: 'PERSEG.', tail: 'TRASEIRA', side: 'LATERAL', orbit: 'LIVRE' }[camMode], fuelS: { idle: 'CHAMAR', coming: 'A CAMINHO', ready: 'ABRIR', fueling: 'ABASTECENDO', returning: 'RETORNANDO' }[FUEL.state] });
window.DFS_STAT = () => ({ ias: P.ias * KT, agl: Math.max(0, P.pos.y - 1.4 - surfaceAt(P.pos.x, P.pos.z)) * FT, msl: P.pos.y * FT, hdg: headingMag(), fps, pwr: P.thr, comb: fKg(P.fuel),
  aut: P.fuel / ((P.engine === 'on' && P.engineData && P.engineData.propModel && P.engineData.fuelFlow > 1e-6) ? P.engineData.fuelFlow / AC.mf : (AC.burn0 + AC.burn1 * (P.engine === 'on' ? P.pf : 0.6))),   // C172 realista: consumo instantâneo do motor
  ete: (() => { const g = Math.hypot(P.vel.x, P.vel.z), tg = targetAirport(); return g > 10 ? Math.hypot(tg.x - P.pos.x, tg.z - P.pos.z) / g : -1; })() });
function updateInfo() {
  const visited = airports.filter((a) => a.visited).length, tgt = targetAirport();
  const d = Math.hypot(tgt.x - P.pos.x, tgt.z - P.pos.z), gsMs = Math.hypot(P.vel.x, P.vel.z), agl = Math.max(0, P.pos.y - 1.4 - surfaceAt(P.pos.x, P.pos.z));
  const ete = gsMs > 10 ? `${Math.floor(d / gsMs / 60)}:${String(Math.floor(d / gsMs) % 60).padStart(2, '0')} min` : '--';
  const col = tgt.visited ? 'var(--ok)' : 'var(--accent)', R = (k, v) => `<div class="row"><span class="k">${k}</span><span class="v">${v}</span></div>`;
  const wa = window.DFS_ATM && DFS_ATM.windInfoAt ? DFS_ATM.windInfoAt(P.pos.y, P.pos.x, P.pos.z) : null;
  const waTxt = wa ? `${pad3((wa.dir + MAGVAR) % 360)}° / ${Math.round(wa.kt)} kt` : '—';   // vento médio na altitude atual
  const ed = P.engineData, onC172 = !!(ed && ed.propModel && window.DFS_CURRENT_AIRCRAFT !== 'pa46'), F = (c) => Math.round(c * 1.8 + 32);
  const engHtml = onC172 ? `<div class="sec"><div class="st">MOTOR</div>${R('RPM', Math.round(P.rpm))}${R('MAP', (ed.map * 0.2953).toFixed(1) + ' inHg')}${R('Consumo', P.engine === 'on' ? Math.round(ed.fuelFlow * 3600 / 0.72) + ' L/h · ' + (ed.fuelFlow * 3600 / 0.72 / 3.785).toFixed(1) + ' gph' : '—')}${R('EGT · CHT', P.engine === 'on' || ed.egt > 150 ? F(ed.egt) + ' · ' + F(ed.cht) + ' °F' : '—')}${R('Mistura · magnetos', (P.mix >= 0.995 ? 'RICH' : P.mix <= 0.02 ? 'CUT' : Math.round(P.mix * 100) + '%') + ' · ' + ({ off: 'OFF', r: 'R', l: 'L', both: 'BOTH' }[P.mag] || 'BOTH'))}</div>` : '';
  $('info').innerHTML = `
    <div class="sec"><div class="st">VOO</div>${R('Velocidade solo', Math.round(P.vel.length() * KT) + ' kt')}${R('Altura (AGL)', Math.round(agl * FT) + ' ft')}${R('Altitude (MSL)', Math.round(P.pos.y * FT) + ' ft')}${R('Fator de carga', P.nz.toFixed(1) + ' G')}</div>
    ${engHtml}
    <div class="sec"><div class="st">${tgt.visited ? 'AERÓDROMO MAIS PRÓXIMO' : 'PRÓXIMO A DESCOBRIR'}</div><div class="dest"><b style="color:${col}">${tgt.code}</b><span>${tgt.name}</span></div>
      ${R('Distância · rumo', `${(d / 1852).toFixed(1)} NM · ${pad3(bearingTo(tgt))}°`)}${R('Tempo estimado', ete)}${R('Pista · elevação', `${tgt.numA}/${tgt.numB} · ${Math.round(tgt.elev * FT)} ft`)}</div>
    <div class="sec env"><div class="st">AMBIENTE</div>${R('Tempo', `${WX[wxKey].name} · ${wx.vis >= 20000 ? '>20' : (wx.vis / 1000).toFixed(1)} km`)}${R('Vento', `${pad3((windDir + MAGVAR) % 360)}° / ${Math.round(windKt)} kt`)}${R('Vento (alt.)', waTxt)}${R('Hora', fmtTime(timeOfDay))}</div>
    <div class="sec prog"><div class="st">PROGRESSO</div>${R('Aeródromos', `${visited}/${airports.length}`)}${R('Pontos', score)}</div>`;
  const pill = (t, on) => `<span class="pill${on ? ' on' : ''}">${t}</span>`;
  $('tr').innerHTML = pill({ cockpit: 'COCKPIT', chase: 'PERSEGUIÇÃO', tail: 'TRASEIRA', side: 'LATERAL', orbit: 'LIVRE' }[camMode], 1) + pill('MOUSE', mouseFly) + pill('SOM', Sound.on) + pill(fps + ' FPS', 0);
  $('mapLabel').textContent = `raio ${(MAP_RANGES[mapZoom] / 1852).toFixed(1)} NM · N`;
}
