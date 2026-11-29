'use strict';
/* =========================================================================
   CÉU ASTRONÔMICO — Lua, planetas, estrelas e Via Láctea em posições reais.
   Usa a data/hora do aparelho (a mesma que o Sol, via timeOfDay) e a latitude/longitude do avião (DFST.latlon).
   Mundo: +x leste, -z norte, +y cima.

   • Lua: elementos orbitais + 17 termos de perturbação (erro típico < 0,3°), paralaxe topocêntrica (até ~1°),
     fase pela geometria Sol–Lua–observador, face voltada para a Terra e eixo inclinado como no céu real.
   • Planetas (Mercúrio a Saturno): elementos orbitais com perturbações de Júpiter/Saturno, magnitude pela fase.
   • Estrelas: ~270 estrelas brilhantes reais (J2000, com precessão) + estrelas fracas geradas aleatoriamente
     (mais densas perto do plano galáctico). Via Láctea e Nuvens de Magalhães orientadas em coordenadas galácticas.
   Ajuste: window.DFS_SKY_CFG = { moonScale: 2, moonBrightness: 1 } antes deste script (moonScale 1 = diâmetro angular real de 0,52°).
   Console: DFS_SKY.info() mostra fase, altura e azimute da Lua para conferir com um planetário.
   ========================================================================= */
(function () {
  const PI = Math.PI, D2R = PI / 180, R2D = 180 / PI;
  const rev = (x) => x - 360 * Math.floor(x / 360);
  const sind = (x) => Math.sin(x * D2R), cosd = (x) => Math.cos(x * D2R);
  const cl = (v, a, b) => Math.min(b, Math.max(a, v));
  const sst = (a, b, x) => { const t = cl((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
  const AU_ER = 23454.78, ER_KM = 6378.14, MOON_R_KM = 1737.4;

  /* ------------------------------ ASTRONOMIA ------------------------------ */
  function kepler(M, e) {
    let E = M + R2D * e * sind(M) * (1 + e * cosd(M));
    for (let i = 0; i < 8; i++) { const dE = (E - R2D * e * sind(E) - M) / (1 - e * cosd(E)); E -= dE; if (Math.abs(dE) < 1e-7) break; }
    return E;
  }
  function sunEcl(d) {
    const w = 282.9404 + 4.70935e-5 * d, e = 0.016709 - 1.151e-9 * d, M = rev(356.0470 + 0.9856002585 * d);
    const E = kepler(M, e), xv = cosd(E) - e, yv = Math.sqrt(1 - e * e) * sind(E);
    return { lon: rev(Math.atan2(yv, xv) * R2D + w), r: Math.hypot(xv, yv), M, L: rev(M + w) };
  }
  function moonEcl(d, sun) {
    const N = rev(125.1228 - 0.0529538083 * d), inc = 5.1454, w = rev(318.0634 + 0.1643573223 * d), a = 60.2666, e = 0.054900, M = rev(115.3654 + 13.0649929509 * d);
    const E = kepler(M, e), xv = a * (cosd(E) - e), yv = a * Math.sqrt(1 - e * e) * sind(E);
    const vw = Math.atan2(yv, xv) * R2D + w, r = Math.hypot(xv, yv);
    const xh = r * (cosd(N) * cosd(vw) - sind(N) * sind(vw) * cosd(inc)), yh = r * (sind(N) * cosd(vw) + cosd(N) * sind(vw) * cosd(inc)), zh = r * sind(vw) * sind(inc);
    let lon = Math.atan2(yh, xh) * R2D, lat = Math.atan2(zh, Math.hypot(xh, yh)) * R2D, dist = Math.hypot(xh, yh, zh);
    const Ms = sun.M, Mm = M, Lm = rev(M + w + N), D = Lm - sun.L, F = Lm - N;
    lon += -1.274 * sind(Mm - 2 * D) + 0.658 * sind(2 * D) - 0.186 * sind(Ms) - 0.059 * sind(2 * Mm - 2 * D) - 0.057 * sind(Mm - 2 * D + Ms) + 0.053 * sind(Mm + 2 * D) + 0.046 * sind(2 * D - Ms) + 0.041 * sind(Mm - Ms) - 0.035 * sind(D) - 0.031 * sind(Mm + Ms) - 0.015 * sind(2 * F - 2 * D) + 0.011 * sind(Mm - 4 * D);
    lat += -0.173 * sind(F - 2 * D) - 0.055 * sind(Mm - F - 2 * D) - 0.046 * sind(Mm + F - 2 * D) + 0.033 * sind(F + 2 * D) + 0.017 * sind(2 * Mm + F);
    dist += -0.58 * cosd(Mm - 2 * D) - 0.46 * cosd(2 * D);
    return { lon: rev(lon), lat, r: dist };   // r em raios terrestres
  }
  const PL = {   // elementos orbitais: [valor em d=0, variação por dia]
    mercury: { N: [48.3313, 3.24587e-5], i: [7.0047, 5.00e-8], w: [29.1241, 1.01444e-5], a: 0.387098, e: [0.205635, 5.59e-10], M: [168.6562, 4.0923344368] },
    venus: { N: [76.6799, 2.46590e-5], i: [3.3946, 2.75e-8], w: [54.8910, 1.38374e-5], a: 0.723330, e: [0.006773, -1.302e-9], M: [48.0052, 1.6021302244] },
    mars: { N: [49.5574, 2.11081e-5], i: [1.8497, -1.78e-8], w: [286.5016, 2.92961e-5], a: 1.523688, e: [0.093405, 2.516e-9], M: [18.6021, 0.5240207766] },
    jupiter: { N: [100.4542, 2.76854e-5], i: [1.3030, -1.557e-7], w: [273.8777, 1.64505e-5], a: 5.20256, e: [0.048498, 4.469e-9], M: [19.8950, 0.0830853001] },
    saturn: { N: [113.6634, 2.38980e-5], i: [2.4886, -1.081e-7], w: [339.3939, 2.97661e-5], a: 9.55475, e: [0.055546, -9.499e-9], M: [316.9670, 0.0334442282] },
  };
  const PL_MAG = {
    mercury: (rs, fv) => -0.36 + 5 * Math.log10(rs) + 0.027 * fv + 2.2e-13 * Math.pow(fv, 6),
    venus: (rs, fv) => -4.34 + 5 * Math.log10(rs) + 0.013 * fv + 4.2e-7 * fv * fv * fv,
    mars: (rs, fv) => -1.51 + 5 * Math.log10(rs) + 0.016 * fv,
    jupiter: (rs, fv) => -9.25 + 5 * Math.log10(rs) + 0.014 * fv,
    saturn: (rs, fv) => -8.7 + 5 * Math.log10(rs) + 0.044 * fv,   // sem o efeito dos anéis
  };
  function planetHelio(k, d) {
    const p = PL[k], N = p.N[0] + p.N[1] * d, inc = p.i[0] + p.i[1] * d, w = p.w[0] + p.w[1] * d, e = p.e[0] + p.e[1] * d, M = rev(p.M[0] + p.M[1] * d);
    const E = kepler(M, e), xv = p.a * (cosd(E) - e), yv = p.a * Math.sqrt(1 - e * e) * sind(E);
    const vw = Math.atan2(yv, xv) * R2D + w, r = Math.hypot(xv, yv);
    const xh = r * (cosd(N) * cosd(vw) - sind(N) * sind(vw) * cosd(inc)), yh = r * (sind(N) * cosd(vw) + cosd(N) * sind(vw) * cosd(inc)), zh = r * sind(vw) * sind(inc);
    let lon = Math.atan2(yh, xh) * R2D, lat = Math.atan2(zh, Math.hypot(xh, yh)) * R2D;
    const Mj = rev(PL.jupiter.M[0] + PL.jupiter.M[1] * d), Ms = rev(PL.saturn.M[0] + PL.saturn.M[1] * d);
    if (k === 'jupiter') lon += -0.332 * sind(2 * Mj - 5 * Ms - 67.6) - 0.056 * sind(2 * Mj - 2 * Ms + 21) + 0.042 * sind(3 * Mj - 5 * Ms + 21) - 0.036 * sind(Mj - 2 * Ms) + 0.022 * cosd(Mj - Ms) + 0.023 * sind(2 * Mj - 3 * Ms + 52) - 0.016 * sind(Mj - 5 * Ms - 69);
    if (k === 'saturn') { lon += 0.812 * sind(2 * Mj - 5 * Ms - 67.6) - 0.229 * cosd(2 * Mj - 4 * Ms - 2) + 0.119 * sind(Mj - 2 * Ms - 3) + 0.046 * sind(2 * Mj - 6 * Ms - 69) + 0.014 * sind(Mj - 3 * Ms + 32); lat += -0.020 * cosd(2 * Mj - 4 * Ms - 2) + 0.018 * sind(2 * Mj - 6 * Ms - 49); }
    return { lon, lat, r };
  }
  const eclToEq = (x, y, z, ecl) => [x, y * cosd(ecl) - z * sind(ecl), y * sind(ecl) + z * cosd(ecl)];
  const norm = (v) => { const l = Math.hypot(v[0], v[1], v[2]) || 1; return [v[0] / l, v[1] / l, v[2] / l]; };
  const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const jdOf = (ms) => ms / 86400000 + 2440587.5;
  const gmst = (jd) => rev(280.46061837 + 360.98564736629 * (jd - 2451545.0));

  function ephemeris(jd) {
    const d = jd - 2451543.5, ecl = 23.4393 - 3.563e-7 * d, sun = sunEcl(d), moon = moonEcl(d, sun);
    const sx = sun.r * cosd(sun.lon), sy = sun.r * sind(sun.lon);
    const sunEq = eclToEq(sx, sy, 0, ecl);   // geocêntrico, em UA
    const mc = cosd(moon.lat), moonEq = eclToEq(moon.r * mc * cosd(moon.lon), moon.r * mc * sind(moon.lon), moon.r * sind(moon.lat), ecl);   // em raios terrestres
    const planets = {};
    for (const k in PL) {
      const h = planetHelio(k, d), hc = Math.cos(h.lat * D2R);
      const gx = h.r * hc * cosd(h.lon) + sx, gy = h.r * hc * sind(h.lon) + sy, gz = h.r * sind(h.lat);
      const s = Math.hypot(gx, gy, gz), fv = Math.acos(cl((h.r * h.r + s * s - sun.r * sun.r) / (2 * h.r * s), -1, 1)) * R2D;
      planets[k] = { eq: eclToEq(gx / s, gy / s, gz / s, ecl), dist: s, mag: PL_MAG[k](h.r * s, fv), lon: rev(Math.atan2(gy, gx) * R2D), lat: Math.asin(gz / s) * R2D };
    }
    return { d, ecl, sun, sunEq, moon, moonEq, planets };
  }
  /* equatorial (equinócio da data) -> mundo (leste, cima, -norte) */
  function eqToWorldRows(lstDeg, latDeg) {
    const sL = sind(lstDeg), cL = cosd(lstDeg), sp = sind(latDeg), cp = cosd(latDeg);
    return [[-sL, cL, 0], [cp * cL, cp * sL, sp], [sp * cL, sp * sL, -cp]];
  }
  const mulV = (M, v) => [dot(M[0], v), dot(M[1], v), dot(M[2], v)];
  function precession(T) {   // J2000 -> equinócio da data
    const z1 = (2306.2181 * T + 0.30188 * T * T + 0.017998 * T * T * T) / 3600, z2 = (2306.2181 * T + 1.09468 * T * T + 0.018203 * T * T * T) / 3600, th = (2004.3109 * T - 0.42665 * T * T - 0.041833 * T * T * T) / 3600;
    const cz = cosd(z1), sz = sind(z1), cZ = cosd(z2), sZ = sind(z2), ct = cosd(th), st = sind(th);
    return [[cz * ct * cZ - sz * sZ, -sz * ct * cZ - cz * sZ, -st * cZ], [cz * ct * sZ + sz * cZ, -sz * ct * sZ + cz * cZ, -st * sZ], [cz * st, -sz * st, ct]];
  }
  const mulM = (A, B) => A.map((r, i) => [0, 1, 2].map((j) => r[0] * B[0][j] + r[1] * B[1][j] + r[2] * B[2][j]));
  const altAz = (w) => ({ alt: Math.asin(cl(w[1], -1, 1)) * R2D, az: rev(Math.atan2(w[0], -w[2]) * R2D) });
  /* Lua (e Sol) para um instante e um lugar */
  function skyState(ms, lat, lon) {
    const jd = jdOf(ms), E = ephemeris(jd), lst = rev(gmst(jd) + lon), M = eqToWorldRows(lst, lat);
    const gc = lat - 0.1924 * sind(2 * lat), rho = 0.99833 + 0.00167 * cosd(2 * lat);
    const obs = [rho * cosd(gc) * cosd(lst), rho * cosd(gc) * sind(lst), rho * sind(gc)];
    const topo = [E.moonEq[0] - obs[0], E.moonEq[1] - obs[1], E.moonEq[2] - obs[2]];
    const moonW = norm(mulV(M, topo)), m2s = norm([E.sunEq[0] * AU_ER - E.moonEq[0], E.sunEq[1] * AU_ER - E.moonEq[1], E.sunEq[2] * AU_ER - E.moonEq[2]]);
    const cosI = dot(m2s, norm([-E.moonEq[0], -E.moonEq[1], -E.moonEq[2]])), k = (1 + cosI) / 2;
    const elong = rev(E.moon.lon - E.sun.lon), waxing = elong < 180;
    const polar = mulV(M, [0, -sind(E.ecl), cosd(E.ecl)]);   // polo norte da eclíptica ≈ polo norte lunar
    const planets = {}; for (const p in E.planets) planets[p] = { w: mulV(M, E.planets[p].eq), mag: E.planets[p].mag };
    return { jd, E, lst, M, moonW, sunToMoonW: mulV(M, m2s), sunW: mulV(M, norm(E.sunEq)), polarW: polar, k, elong, waxing, distKm: topo.map((v) => v * v).reduce((a, b) => a + b, 0) ** 0.5 * ER_KM, planets };
  }
  const phaseName = (k, waxing) => k < 0.03 ? 'Nova' : k > 0.97 ? 'Cheia' : Math.abs(k - 0.5) < 0.06 ? (waxing ? 'Quarto crescente' : 'Quarto minguante') : k < 0.5 ? (waxing ? 'Crescente' : 'Minguante') : (waxing ? 'Gibosa crescente' : 'Gibosa minguante');
  window.DFS_ASTRO = { jdOf, gmst, ephemeris, eqToWorldRows, precession, skyState, altAz, phaseName, mulV, mulM, norm, dot };

  /* ------------------------------ CATÁLOGO ------------------------------ */
  /* nome  AR(h min)  Dec(° ')  magnitude V  B-V   (J2000) */
  const CATALOG = `
Sirius 06 45.1 -16 43 -1.46 0.00
Canopus 06 24.0 -52 42 -0.74 0.15
RigilKent 14 39.6 -60 50 -0.27 0.71
Arcturus 14 15.7 +19 11 -0.05 1.23
Vega 18 36.9 +38 47 0.03 0.00
Capella 05 16.7 +45 59 0.08 0.80
Rigel 05 14.5 -08 12 0.13 -0.03
Procyon 07 39.3 +05 14 0.34 0.42
Achernar 01 37.7 -57 14 0.46 -0.16
Betelgeuse 05 55.2 +07 24 0.50 1.85
Hadar 14 03.8 -60 22 0.61 -0.23
Altair 19 50.8 +08 52 0.76 0.22
Acrux 12 26.6 -63 06 0.76 -0.24
Aldebaran 04 35.9 +16 31 0.86 1.54
Antares 16 29.4 -26 26 0.96 1.83
Spica 13 25.2 -11 10 0.97 -0.23
Pollux 07 45.3 +28 02 1.14 1.00
Fomalhaut 22 57.7 -29 37 1.16 0.09
Deneb 20 41.4 +45 17 1.25 0.09
Mimosa 12 47.7 -59 41 1.25 -0.23
Regulus 10 08.4 +11 58 1.35 -0.11
Adhara 06 58.6 -28 58 1.50 -0.21
Castor 07 34.6 +31 53 1.58 0.03
Gacrux 12 31.2 -57 07 1.59 1.60
Shaula 17 33.6 -37 06 1.62 -0.22
Bellatrix 05 25.1 +06 21 1.64 -0.22
Elnath 05 26.3 +28 36 1.65 -0.13
Miaplacidus 09 13.2 -69 43 1.67 0.00
Alnilam 05 36.2 -01 12 1.70 -0.18
Alnair 22 08.2 -46 58 1.74 -0.13
Alnitak 05 40.8 -01 57 1.77 -0.21
Regor 08 09.5 -47 20 1.78 -0.22
Alioth 12 54.0 +55 58 1.77 -0.02
Mirfak 03 24.3 +49 52 1.79 0.48
Dubhe 11 03.7 +61 45 1.79 1.07
Wezen 07 08.4 -26 24 1.84 0.67
Sargas 17 37.3 -43 00 1.86 0.41
KausAustralis 18 24.2 -34 23 1.85 -0.03
Avior 08 22.5 -59 31 1.86 1.20
Alkaid 13 47.5 +49 19 1.86 -0.19
Menkalinan 05 59.5 +44 57 1.90 0.03
Atria 16 48.7 -69 02 1.92 1.45
Alhena 06 37.7 +16 24 1.93 0.00
Peacock 20 25.6 -56 44 1.94 -0.12
Alsephina 08 44.7 -54 43 1.96 0.04
Mirzam 06 22.7 -17 57 1.98 -0.24
Alphard 09 27.6 -08 40 1.98 1.44
Polaris 02 31.8 +89 16 1.98 0.60
Hamal 02 07.2 +23 28 2.00 1.15
Diphda 00 43.6 -17 59 2.02 1.02
Nunki 18 55.3 -26 18 2.02 -0.13
Menkent 14 06.7 -36 22 2.06 1.01
Saiph 05 47.8 -09 40 2.06 -0.17
Alpheratz 00 08.4 +29 05 2.06 -0.11
Mirach 01 09.7 +35 37 2.06 1.58
Kochab 14 50.7 +74 09 2.08 1.47
Rasalhague 17 34.9 +12 34 2.08 0.15
Algol 03 08.2 +40 57 2.12 -0.05
Almach 02 03.9 +42 20 2.10 1.37
Denebola 11 49.1 +14 34 2.14 0.09
Muhlifain 12 41.5 -48 57 2.17 -0.01
Naos 08 03.6 -40 00 2.25 -0.27
Aspidiske 09 17.1 -59 16 2.25 0.18
Schedar 00 40.5 +56 32 2.24 1.17
Caph 00 09.2 +59 09 2.27 0.34
Mintaka 05 32.0 -00 18 2.23 -0.22
Alphecca 15 34.7 +26 43 2.23 -0.02
Eltanin 17 56.6 +51 29 2.23 1.52
Mizar 13 23.9 +54 56 2.23 0.02
Sadr 20 22.2 +40 16 2.23 0.67
Suhail 09 08.0 -43 26 2.21 1.66
Merak 11 01.8 +56 23 2.37 -0.02
GienahCyg 20 46.2 +33 58 2.48 1.03
Enif 21 44.2 +09 53 2.39 1.52
Ankaa 00 26.3 -42 18 2.39 1.09
Phecda 11 54.0 +53 42 2.44 0.04
Sabik 17 10.4 -15 43 2.43 0.06
Scheat 23 03.8 +28 05 2.42 1.67
Alderamin 21 18.6 +62 35 2.51 0.22
Markab 23 04.8 +15 12 2.49 -0.04
Arneb 05 32.7 -17 49 2.58 0.21
Dschubba 16 00.3 -22 37 2.32 -0.12
Larawag 16 50.2 -34 18 2.29 1.15
Lesath 17 30.8 -37 18 2.69 -0.22
Graffias 16 05.4 -19 48 2.62 -0.07
TauSco 16 35.9 -28 13 2.82 -0.21
PiSco 15 58.9 -26 07 2.89 -0.20
SigmaSco 16 21.2 -25 36 2.89 0.13
Mu1Sco 16 51.9 -38 03 3.04 -0.15
ZetaSco 16 54.6 -42 22 3.62 1.18
EtaSco 17 12.2 -43 14 3.33 0.41
Girtab 17 42.5 -39 02 2.41 -0.22
Iota1Sco 17 47.6 -40 08 3.03 0.50
BetaGru 22 42.7 -46 53 2.10 1.62
Menkar 03 02.3 +04 05 2.53 1.63
Zubeneschamali 15 17.0 -09 23 2.61 -0.11
Zubenelgenubi 14 50.9 -16 02 2.75 0.15
Imai 12 15.1 -58 45 2.80 -0.25
EpsCru 12 21.4 -60 24 3.59 1.40
EpsCen 13 39.9 -53 28 2.30 -0.22
ZetaCen 13 55.5 -47 17 2.55 -0.22
EtaCen 14 35.5 -42 09 2.31 -0.20
IotaCen 13 20.6 -36 43 2.75 0.04
DeltaCen 12 08.4 -50 43 2.60 -0.12
AlphaLup 14 41.9 -47 23 2.30 -0.20
BetaLup 14 58.5 -43 08 2.68 -0.22
GammaLup 15 35.1 -41 10 2.78 -0.20
DeltaLup 15 21.4 -40 39 3.22 -0.22
EpsLup 15 22.7 -44 41 3.37 -0.18
KappaCen 14 59.2 -42 06 3.13 -0.15
AlphaCir 14 42.5 -64 58 3.19 0.25
BetaTrA 15 55.1 -63 26 2.85 0.29
GammaTrA 15 18.9 -68 41 2.89 -0.01
AlphaMus 12 37.2 -69 08 2.69 -0.18
BetaMus 12 46.3 -68 06 3.05 -0.18
AlphaHyi 01 58.8 -61 34 2.86 0.29
BetaHyi 00 25.8 -77 15 2.82 0.62
AlphaTuc 22 18.5 -60 16 2.86 1.39
AlphaPic 06 48.2 -61 56 3.27 0.21
AlphaDor 04 33.9 -55 03 3.27 -0.10
AlphaRet 04 14.0 -62 28 3.35 0.91
BetaPav 20 44.5 -66 12 3.42 0.16
AlphaInd 20 37.6 -47 18 3.11 1.00
AlphaAra 17 31.1 -49 53 2.95 -0.17
BetaAra 17 25.3 -55 32 2.85 1.46
GammaAra 17 25.4 -56 23 3.34 -0.13
ZetaAra 16 58.6 -55 59 3.13 1.55
AlphaAps 14 47.9 -79 03 3.83 1.43
PiPup 07 17.1 -37 06 2.70 1.62
RhoPup 08 07.5 -24 18 2.81 0.43
KappaVel 09 22.1 -55 01 2.50 -0.18
ThetaCar 10 42.9 -64 24 2.76 -0.22
UpsCar 09 47.1 -65 04 3.01 0.26
OmegaCar 10 13.7 -70 02 3.29 -0.08
Aludra 07 24.1 -29 18 2.45 -0.08
Furud 06 20.3 -30 03 3.02 -0.19
Gomeisa 07 27.2 +08 17 2.89 -0.09
Mebsuda 06 43.9 +25 08 3.06 1.40
Tejat 06 22.9 +22 30 2.88 1.64
Wasat 07 20.1 +21 59 3.53 0.34
Meissa 05 35.1 +09 56 3.54 -0.18
Nihal 05 28.2 -20 46 2.84 1.14
Phact 05 39.6 -34 04 2.64 -0.12
Wazn 05 50.9 -35 46 3.12 1.16
Cursa 05 08.1 -05 05 2.79 0.13
Zaurak 03 58.0 -13 31 2.95 1.59
Acamar 02 58.3 -40 18 2.88 0.14
Sheratan 01 54.6 +20 48 2.64 0.13
Alcyone 03 47.5 +24 07 2.87 -0.09
Atlas 03 49.2 +24 03 3.63 -0.09
Electra 03 44.9 +24 07 3.70 -0.11
Maia 03 45.8 +24 22 3.87 -0.07
Merope 03 46.3 +23 57 4.18 -0.06
Taygeta 03 45.2 +24 28 4.30 -0.11
GammaTau 04 19.8 +15 38 3.65 1.00
Delta1Tau 04 22.9 +17 33 3.76 0.98
EpsTau 04 28.6 +19 11 3.53 1.01
Theta2Tau 04 28.7 +15 52 3.40 0.18
ZetaPer 03 54.1 +31 53 2.85 -0.20
EpsPer 03 57.9 +40 01 2.89 -0.17
IotaAur 04 57.0 +33 10 2.69 1.53
EpsAur 05 02.0 +43 49 3.00 0.54
ThetaAur 05 59.7 +37 13 2.65 -0.08
Algieba 10 20.0 +19 51 2.08 1.15
Zosma 11 14.1 +20 31 2.56 0.12
Chertan 11 14.2 +15 26 3.34 -0.01
Adhafera 10 16.7 +23 25 3.43 0.31
EtaLeo 10 07.3 +16 46 3.52 -0.03
EpsLeo 09 45.9 +23 46 2.98 0.80
Megrez 12 15.4 +57 02 3.31 0.08
CorCaroli 12 56.0 +38 19 2.90 -0.12
Izar 14 45.0 +27 04 2.70 0.97
Seginus 14 32.1 +38 18 3.03 0.19
Nekkar 15 01.9 +40 23 3.50 0.95
DeltaBoo 15 15.5 +33 19 3.47 0.96
Pherkad 15 20.7 +71 50 3.05 0.05
Thuban 14 04.4 +64 23 3.65 -0.05
Rastaban 17 30.4 +52 18 2.79 1.17
Kornephoros 16 30.2 +21 29 2.77 0.94
ZetaHer 16 41.3 +31 36 2.81 0.65
Rasalgethi 17 14.6 +14 23 3.00 1.16
PiHer 17 15.0 +36 49 3.16 1.44
DeltaHer 17 15.0 +24 50 3.14 0.08
Cebalrai 17 43.5 +04 34 2.77 1.17
YedPrior 16 14.3 -03 41 2.74 1.58
ZetaOph 16 37.2 -10 34 2.56 0.02
Gienah 12 15.8 -17 33 2.59 -0.11
Kraz 12 34.4 -23 24 2.65 0.89
Algorab 12 29.9 -16 31 2.95 -0.05
Minkar 12 10.1 -22 37 3.02 1.33
Vindemiatrix 13 02.2 +10 58 2.83 0.94
Porrima 12 41.7 -01 27 2.74 0.36
Auva 12 55.6 +03 23 3.38 1.57
Heze 13 34.7 -00 36 3.37 0.10
Zavijava 11 50.7 +01 46 3.61 0.55
BetaCrB 15 27.8 +29 06 3.68 0.29
GammaCrB 15 42.7 +26 18 3.84 -0.07
Albireo 19 30.7 +27 58 3.18 1.13
DeltaCyg 19 45.0 +45 08 2.87 -0.03
Sheliak 18 50.1 +33 22 3.45 0.00
Sulafat 18 58.9 +32 41 3.25 -0.05
Tarazed 19 46.3 +10 37 2.72 1.52
Alshain 19 55.3 +06 24 3.71 0.86
KausMedia 18 21.0 -29 50 2.70 1.38
KausBorealis 18 28.0 -25 25 2.81 1.00
Ascella 19 02.6 -29 53 2.60 0.08
TauSgr 19 06.9 -27 40 3.32 1.19
PhiSgr 18 45.7 -26 59 3.17 -0.11
Alnasl 18 05.8 -30 25 2.99 1.00
Sadalsuud 21 31.6 -05 34 2.91 0.83
Sadalmelik 22 05.8 -00 19 2.96 0.98
Skat 22 54.7 -15 49 3.27 0.07
DenebAlgedi 21 47.0 -16 08 2.87 0.29
Dabih 20 21.0 -14 47 3.05 0.79
Algedi 20 18.1 -12 33 3.57 0.94
Algenib 00 13.2 +15 11 2.84 -0.19
Homam 22 41.5 +10 50 3.40 -0.09
Matar 22 43.0 +30 13 2.94 0.86
Alfirk 21 28.7 +70 34 3.23 -0.22
Errai 23 39.3 +77 38 3.21 1.03
DeltaAnd 00 39.3 +30 52 3.27 1.28
Ruchbah 01 25.8 +60 14 2.68 0.13
Segin 01 54.4 +63 40 3.37 -0.15
Navi 00 56.7 +60 43 2.47 -0.15
Rotanev 20 37.5 +14 36 3.63 0.40
Sualocin 20 39.6 +15 55 3.77 -0.05
Altarf 08 16.5 +09 11 3.52 1.48
ZetaHya 08 55.4 +05 57 3.11 1.00
GammaHya 13 18.9 -23 10 3.00 0.92
PiHya 14 06.4 -26 41 3.27 1.00
NuHya 10 49.6 -16 11 3.11 1.20
`;
  const STARS = [];
  for (const line of CATALOG.split('\n')) {
    const t = line.trim().split(/\s+/); if (t.length < 7) continue;
    const n = t.length, bv = +t[n - 1], mag = +t[n - 2], dm = +t[n - 3], dstr = t[n - 4], hm = +t[n - 5], hh = +t[n - 6];
    const sign = dstr.startsWith('-') ? -1 : 1, ra = (hh + hm / 60) * 15, dec = sign * (Math.abs(+dstr) + dm / 60);
    STARS.push({ name: t.slice(0, n - 6).join(' '), ra, dec, mag, bv });
  }
  window.DFS_ASTRO.STARS = STARS;
  const GAL = [[-0.0548755604, -0.8734370902, -0.4838350155], [0.4941094279, -0.4448296300, 0.7469822445], [-0.8676661490, -0.1980763734, 0.4559837762]];   // equatorial J2000 -> galáctico
  window.DFS_ASTRO.GAL = GAL;

  if (typeof THREE === 'undefined' || typeof scene === 'undefined' || typeof stars === 'undefined' || typeof renderer === 'undefined') return;   // sem o jogo (testes em Node): só a astronomia

  /* ------------------------------ CENA ------------------------------ */
  const CFG = window.DFS_SKY_CFG || {};
  let MOON_SCALE = CFG.moonScale || 2.0;
  const MOON_GAIN = CFG.moonBrightness || 1;     // brilho da Lua (suba se a textura for escura)       // 1 = diâmetro angular real
  const SR = 41000;                               // raio da esfera celeste (câmera far = 70000)
  const root = stars;                             // já acompanha a câmera (updateWorldFollow)
  const CODE_VS = '#include <common>\n#include <logdepthbuf_pars_vertex>\n', CODE_VE = '#include <logdepthbuf_vertex>\n';
  const CODE_FS = '#include <logdepthbuf_pars_fragment>\n', CODE_FE = '#include <logdepthbuf_fragment>\n';

  function rng(seed) { let s = seed >>> 0; return () => { s = (s + 0x6D2B79F5) >>> 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
  function bvToRGB(bv) {   // B-V -> cor aproximada (corpo negro), dessaturada para parecer natural
    const T = 4600 * (1 / (0.92 * bv + 1.7) + 1 / (0.92 * bv + 0.62)), t = T / 100; let r, g, b;
    r = t <= 66 ? 255 : 329.698727446 * Math.pow(t - 60, -0.1332047592);
    g = t <= 66 ? 99.4708025861 * Math.log(t) - 161.1195681661 : 288.1221695283 * Math.pow(t - 60, -0.0755148492);
    b = t >= 66 ? 255 : t <= 19 ? 0 : 138.5177312231 * Math.log(t - 10) - 305.0447927307;
    const c = [r, g, b].map((v) => cl(v, 0, 255) / 255), m = (c[0] + c[1] + c[2]) / 3;
    return c.map((v) => m + (v - m) * 0.55 + 0.12);
  }
  const eqVec = (raDeg, decDeg) => [cosd(decDeg) * cosd(raDeg), cosd(decDeg) * sind(raDeg), sind(decDeg)];

  /* --- estrelas: catálogo real + fracas aleatórias (mais densas no plano galáctico) --- */
  const starMat = new THREE.ShaderMaterial({
    uniforms: { uTime: { value: 0 }, uPR: { value: 1 }, uLim: { value: -4 } },
    transparent: true, depthWrite: false, depthTest: true, blending: THREE.AdditiveBlending, fog: false, toneMapped: false,
    vertexShader: CODE_VS + `attribute float aMag; attribute vec3 aCol; uniform float uTime; uniform float uPR; uniform float uLim; varying vec3 vCol; varying float vA;
      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0); vec3 d = normalize(wp.xyz - cameraPosition); float alt = d.y;
        float air = clamp(1.0 / (max(alt, 0.0) + 0.04), 1.0, 14.0);
        float m = aMag + 0.22 * (air - 1.0);
        float h = fract(sin(dot(position.xy + position.z, vec2(12.9898, 78.233))) * 43758.5453);
        float tw = 1.0 + 0.10 * clamp(air - 1.0, 0.0, 4.0) * sin(uTime * (5.0 + 7.0 * h) + h * 60.0);
        float vis = clamp((uLim - m) * 0.9 + 0.4, 0.0, 1.0);
        float b = clamp(0.28 + (6.6 - m) * 0.16, 0.1, 1.0);
        vA = vis * b * tw * smoothstep(-0.015, 0.03, alt);
        vCol = mix(aCol, vec3(1.0, 0.62, 0.38), clamp((air - 2.0) * 0.08, 0.0, 0.5));
        gl_PointSize = clamp(1.0 + max(0.0, 5.4 - m) * 0.62, 1.0, 5.6) * uPR;
        gl_Position = projectionMatrix * viewMatrix * wp;
        ` + CODE_VE + `}`,
    fragmentShader: CODE_FS + `varying vec3 vCol; varying float vA;
      void main() {
        ` + CODE_FE + `
        float r = length(gl_PointCoord - 0.5) * 2.0; float a = smoothstep(1.0, 0.0, r); a *= a; a *= vA;
        if (a < 0.004) discard;
        gl_FragColor = vec4(vCol, a);
        #include <colorspace_fragment>
      }`,
  });
  function buildStarGeometry() {
    const rnd = rng(20260), pos = [], mag = [], col = [];
    const push = (v, m, bv) => { pos.push(v[0] * SR, v[1] * SR, v[2] * SR); mag.push(m); const c = bvToRGB(bv); col.push(c[0], c[1], c[2]); };
    for (const s of STARS) push(eqVec(s.ra, s.dec), s.mag, s.bv);
    const a = 0.45, lo = Math.pow(10, a * 3.7), hi = Math.pow(10, a * 6.5);
    for (let n = 0; n < 5200;) {
      const z = rnd() * 2 - 1, ph = rnd() * 2 * PI, rr = Math.sqrt(1 - z * z), v = [rr * Math.cos(ph), rr * Math.sin(ph), z];
      const bGal = Math.asin(cl(dot(GAL[2], v), -1, 1)) * R2D;
      if (rnd() > 0.32 + 0.68 * Math.exp(-Math.abs(bGal) / 16)) continue;
      const m = Math.log10(lo + rnd() * (hi - lo)) / a;
      push(v, m, cl(0.6 + (rnd() + rnd() + rnd() - 1.5) * 0.9, -0.2, 1.6)); n++;
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('aMag', new THREE.Float32BufferAttribute(mag, 1)); g.setAttribute('aCol', new THREE.Float32BufferAttribute(col, 3));
    return g;
  }
  const cel = new THREE.Group(); cel.matrixAutoUpdate = false; root.add(cel);   // equatorial J2000 -> mundo (girado a cada atualização)
  const starPts = new THREE.Points(buildStarGeometry(), starMat); starPts.frustumCulled = false; starPts.renderOrder = -1.4; cel.add(starPts);

  /* --- planetas: usam o mesmo material, posições calculadas direto no mundo --- */
  const PNAMES = ['mercury', 'venus', 'mars', 'jupiter', 'saturn'], PCOL = { mercury: [0.9, 0.88, 0.85], venus: [1, 0.97, 0.9], mars: [1, 0.55, 0.38], jupiter: [1, 0.93, 0.8], saturn: [1, 0.88, 0.62] };
  const pGeo = new THREE.BufferGeometry();
  pGeo.setAttribute('position', new THREE.Float32BufferAttribute(new Float32Array(15), 3));
  pGeo.setAttribute('aMag', new THREE.Float32BufferAttribute(new Float32Array(5), 1));
  pGeo.setAttribute('aCol', new THREE.Float32BufferAttribute(PNAMES.flatMap((n) => PCOL[n]), 3));
  root.geometry.dispose(); root.geometry = pGeo; root.material = starMat; root.renderOrder = -1.3; root.frustumCulled = false;

  /* --- Via Láctea + Nuvens de Magalhães: textura gerada em coordenadas galácticas --- */
  const mwTex = new THREE.DataTexture(new Uint8Array(4 * 4), 2, 2, THREE.RGBAFormat); mwTex.needsUpdate = true;
  const galM3 = new THREE.Matrix3(); galM3.set(GAL[0][0], GAL[0][1], GAL[0][2], GAL[1][0], GAL[1][1], GAL[1][2], GAL[2][0], GAL[2][1], GAL[2][2]);
  const mwMat = new THREE.ShaderMaterial({
    uniforms: { uTex: { value: mwTex }, uGal: { value: galM3 }, uVis: { value: 0 } },
    transparent: true, depthWrite: false, depthTest: true, blending: THREE.AdditiveBlending, side: THREE.BackSide, fog: false, toneMapped: false,
    vertexShader: CODE_VS + `varying vec3 vEq; varying float vAlt;
      void main() { vEq = normalize(position); vec4 wp = modelMatrix * vec4(position, 1.0); vAlt = normalize(wp.xyz - cameraPosition).y; gl_Position = projectionMatrix * viewMatrix * wp;
      ` + CODE_VE + `}`,
    fragmentShader: CODE_FS + `uniform sampler2D uTex; uniform mat3 uGal; uniform float uVis; varying vec3 vEq; varying float vAlt;
      void main() {
        ` + CODE_FE + `
        vec3 g = normalize(uGal * normalize(vEq)); float l = atan(g.y, g.x), b = asin(clamp(g.z, -1.0, 1.0));
        vec3 c = texture2D(uTex, vec2(l / 6.2831853 + 0.5, b / 3.1415927 + 0.5)).rgb;
        gl_FragColor = vec4(c, uVis * smoothstep(-0.02, 0.2, vAlt));
        #include <colorspace_fragment>
      }`,
  });
  const mwMesh = new THREE.Mesh(new THREE.SphereGeometry(SR * 1.05, 32, 16), mwMat); mwMesh.frustumCulled = false; mwMesh.renderOrder = -1.5; mwMesh.visible = false; cel.add(mwMesh);
  function hash3(x, y, z) { let h = Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(z, 1274126177); h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; }
  function vnoise(x, y, z) {
    const ix = Math.floor(x), iy = Math.floor(y), iz = Math.floor(z); let fx = x - ix, fy = y - iy, fz = z - iz;
    fx = fx * fx * (3 - 2 * fx); fy = fy * fy * (3 - 2 * fy); fz = fz * fz * (3 - 2 * fz);
    const L = (a, b, t) => a + (b - a) * t, h = (i, j, k) => hash3(ix + i, iy + j, iz + k);
    return L(L(L(h(0, 0, 0), h(1, 0, 0), fx), L(h(0, 1, 0), h(1, 1, 0), fx), fy), L(L(h(0, 0, 1), h(1, 0, 1), fx), L(h(0, 1, 1), h(1, 1, 1), fx), fy), fz);
  }
  const fbm = (x, y, z) => { let s = 0, a = 0.5; for (let i = 0; i < 5; i++) { s += a * vnoise(x, y, z); x *= 2.03; y *= 2.03; z *= 2.03; a *= 0.5; } return s; };
  function bakeMilkyWay() {
    const W = 512, H = 256, data = new Uint8Array(W * H * 4);
    const LMC = eqVecGal(280.47, -32.89), SMC = eqVecGal(302.8, -44.3);
    function eqVecGal(l, b) { return [cosd(b) * cosd(l), cosd(b) * sind(l), sind(b)]; }
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const l = ((x + 0.5) / W - 0.5) * 2 * PI, b = ((y + 0.5) / H - 0.5) * PI, cb = Math.cos(b), gx = cb * Math.cos(l), gy = cb * Math.sin(l), gz = Math.sin(b);
      const ab = Math.abs(b), disk = 0.62 * Math.exp(-ab / 0.10) + 0.38 * Math.exp(-ab / 0.38);
      const lonMod = 0.38 + 0.62 * Math.exp(-Math.pow(l / 0.9, 2)), bulge = 1.1 * Math.exp(-(l * l) / 0.10 - (b * b) / 0.045);
      const structure = 0.45 + 1.1 * fbm(gx * 5 + 3.1, gy * 5 + 3.1, gz * 5 + 3.1), fine = 0.7 + 0.6 * fbm(gx * 17, gy * 17, gz * 17);
      const bl = b - 0.03 * Math.sin(l * 2.2 + 1), lane = cl(Math.exp(-Math.pow(bl / 0.035, 2)) * Math.exp(-Math.pow(l / 1.2, 2)) * (0.5 + 0.9 * fbm(gx * 9 + 9.3, gy * 9 + 9.3, gz * 9 + 9.3)), 0, 0.95);
      let I = (disk * lonMod + bulge) * structure * fine * (1 - 0.85 * lane) * 0.14;
      const dl = Math.acos(cl(gx * LMC[0] + gy * LMC[1] + gz * LMC[2], -1, 1)) * R2D, ds = Math.acos(cl(gx * SMC[0] + gy * SMC[1] + gz * SMC[2], -1, 1)) * R2D;
      const mc = 0.15 * Math.exp(-dl * dl / (2 * 3.2 * 3.2)) + 0.11 * Math.exp(-ds * ds / (2 * 1.7 * 1.7)); I += mc;
      const warm = cl(lonMod * 0.9 - 0.25 + bulge * 0.4, 0, 1), i4 = (y * W + x) * 4;
      data[i4] = cl(I * (0.78 + 0.22 * warm) * 255 * 1.0, 0, 255); data[i4 + 1] = cl(I * (0.84 - 0.04 * warm) * 255, 0, 255); data[i4 + 2] = cl(I * (1.0 - 0.34 * warm) * 255, 0, 255); data[i4 + 3] = 255;
    }
    const t = new THREE.DataTexture(data, W, H, THREE.RGBAFormat); t.wrapS = THREE.RepeatWrapping; t.minFilter = t.magFilter = THREE.LinearFilter; t.generateMipmaps = false; t.needsUpdate = true;
    mwMat.uniforms.uTex.value = t; mwMesh.visible = true;
  }
  setTimeout(() => { try { bakeMilkyWay(); } catch (e) { console.warn('Via Láctea:', e); } }, 60);

  /* --- Lua --- */
  const MOON_URLS = ['assets/lua.jpg', 'https://unpkg.com/three@0.160.0/examples/textures/planets/moon_1024.jpg'];
  const moonMat = new THREE.ShaderMaterial({
    uniforms: { uMap: { value: null }, uSun: { value: new THREE.Vector3(1, 0, 0) }, uBright: { value: 3.2 }, uAlpha: { value: 1 }, uEarth: { value: 0 }, uTint: { value: new THREE.Color(1, 1, 1) } },
    transparent: true, depthWrite: false, depthTest: true, fog: false, toneMapped: false,
    vertexShader: CODE_VS + `varying vec3 vN; varying vec3 vW; varying vec2 vUv;
      void main() { vUv = uv; vN = normalize(mat3(modelMatrix) * normal); vec4 wp = modelMatrix * vec4(position, 1.0); vW = wp.xyz; gl_Position = projectionMatrix * viewMatrix * wp;
      ` + CODE_VE + `}`,
    fragmentShader: CODE_FS + `uniform sampler2D uMap; uniform vec3 uSun; uniform float uBright; uniform float uAlpha; uniform float uEarth; uniform vec3 uTint; varying vec3 vN; varying vec3 vW; varying vec2 vUv;
      void main() {
        ` + CODE_FE + `
        vec3 N = normalize(vN), V = normalize(cameraPosition - vW);
        float mu = max(dot(N, V), 0.0), mu0 = dot(N, normalize(uSun));
        float lit = max(mu0, 0.0) / (max(mu0, 0.0) + mu + 0.0005);      // Lommel-Seeliger: lua cheia plana, sem escurecimento no limbo
        lit *= 2.0 * smoothstep(-0.02, 0.07, mu0);
        vec3 alb = texture2D(uMap, vUv).rgb;
        vec3 col = alb * (lit * uBright + uEarth) * uTint;
        gl_FragColor = vec4(min(col, vec3(1.0)), uAlpha);
        #include <colorspace_fragment>
      }`,
  });
  const moonMesh = new THREE.Mesh(new THREE.SphereGeometry(1, 48, 32), moonMat); moonMesh.frustumCulled = false; moonMesh.renderOrder = -1.1; moonMesh.visible = false; root.add(moonMesh);
  const glowMat = new THREE.ShaderMaterial({
    uniforms: { uSize: { value: 100 }, uI: { value: 0 }, uCol: { value: new THREE.Color(0.75, 0.82, 1) } },
    transparent: true, depthWrite: false, depthTest: true, blending: THREE.AdditiveBlending, fog: false, toneMapped: false,
    vertexShader: CODE_VS + `uniform float uSize; varying vec2 vP;
      void main() { vP = position.xy; vec4 mv = modelViewMatrix * vec4(0.0, 0.0, 0.0, 1.0); mv.xy += position.xy * uSize; gl_Position = projectionMatrix * mv;
      ` + CODE_VE + `}`,
    fragmentShader: CODE_FS + `uniform float uI; uniform vec3 uCol; varying vec2 vP;
      void main() {
        ` + CODE_FE + `
        float d = length(vP); float g = (exp(-d * d * 16.0) * 0.6 + exp(-d * 4.5) * 0.28) * (1.0 - smoothstep(0.55, 1.0, d));
        gl_FragColor = vec4(uCol, g * uI);
        #include <colorspace_fragment>
      }`,
  });
  const glowMesh = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), glowMat); glowMesh.frustumCulled = false; glowMesh.renderOrder = -1.2; glowMesh.visible = false; root.add(glowMesh);

  function proceduralMoon() {   // textura de reserva (sem internet): mares e crateras principais em lat/lon seleneográficas
    const W = 1024, H = 512, cv = document.createElement('canvas'); cv.width = W; cv.height = H;
    const ctx = cv.getContext('2d'), img = ctx.createImageData(W, H), px = img.data;
    const MARIA = [[32.8, -15.6, 11, .55], [28.0, 17.5, 7.5, .5], [8.5, 31.4, 8.5, .5], [-7.8, 51.3, 7.5, .42], [17.0, 59.1, 5, .55], [-15.2, 35.5, 4.5, .4], [-21.3, -16.6, 7.5, .4], [-24.4, -38.6, 4.5, .5], [-10, -23, 4, .45], [18.4, -57.4, 20, .42], [13.3, 3.6, 4, .45], [56, -1.4, 6, .28], [2.5, 87, 2.5, .4], [7.5, -30.9, 4, .35], [-5.5, -68.3, 2.2, .45], [51.6, -9.3, 1.6, .35]];
    const BRIGHT = [[-43.3, -11.4, 1.8, .5], [9.6, -20.1, 1.3, .45], [8.1, -38, 1, .35], [23.7, -47.4, 1, .6], [16.1, 46.9, .7, .45], [-8.9, 61, .9, .3], [-29.4, -41.5, 1.2, .25]];
    for (let y = 0; y < H; y++) {
      const lat = 90 - (y + 0.5) / H * 180, cla = Math.max(0.05, cosd(lat));
      for (let x = 0; x < W; x++) {
        const lon = (x + 0.5) / W * 360 - 180;
        let v = 0.60 + 0.16 * (vnoise(lon * 0.25, lat * 0.25, 1.7) - 0.5) + 0.09 * (vnoise(lon * 1.3, lat * 1.3, 5.1) - 0.5) + 0.05 * (vnoise(lon * 4, lat * 4, 9.3) - 0.5);
        for (const m of MARIA) { let dl = lon - m[1]; if (dl > 180) dl -= 360; if (dl < -180) dl += 360; const ang = Math.hypot(dl * cla, lat - m[0]), r = m[2] * (1 + 0.35 * (vnoise(lon * 0.9, lat * 0.9, 3.3) - 0.5)); if (ang < r) v *= 1 - m[3] * (1 - sst(r * 0.7, r, ang)); }
        for (const m of BRIGHT) { let dl = lon - m[1]; if (dl > 180) dl -= 360; if (dl < -180) dl += 360; const ang = Math.hypot(dl * cla, lat - m[0]); if (ang < m[2] * 2.2) v += m[3] * (1 - sst(m[2] * 0.5, m[2] * 2.2, ang)); }
        { let dl = lon + 11.4; const dy = lat + 43.3, ang = Math.hypot(dl * cla, dy); if (ang < 40 && ang > 1.5) { const th = Math.atan2(dy, dl * cla); v += 0.16 * Math.pow(Math.max(0, Math.sin(th * 9 + 1.3 + 2 * vnoise(th * 3, 0, 1))), 10) * (1 - ang / 40); } }
        v = cl(v, 0.08, 1); const i4 = (y * W + x) * 4; px[i4] = v * 255; px[i4 + 1] = v * 250; px[i4 + 2] = v * 240; px[i4 + 3] = 255;
      }
    }
    ctx.putImageData(img, 0, 0);
    const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; return t;
  }
  function loadMoon(i) {
    if (i >= MOON_URLS.length) { try { moonMat.uniforms.uMap.value = proceduralMoon(); moonMesh.userData.ready = true; } catch (e) { console.warn('Lua:', e); } return; }
    const ld = new THREE.TextureLoader(); ld.setCrossOrigin('anonymous');
    ld.load(MOON_URLS[i], (t) => { t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; moonMat.uniforms.uMap.value = t; moonMesh.userData.ready = true; }, undefined, () => loadMoon(i + 1));
  }
  loadMoon(0);

  /* ------------------------------ ATUALIZAÇÃO ------------------------------ */
  const V3 = THREE.Vector3, STATE = { dir: new V3(0, -1, 0), sin: -1, light: 0, lightDir: new V3(0.25, 0.92, -0.3).normalize(), k: 0, skyLift: 0, ready: false };
  const FALLBACK_LIGHT = new V3(0.25, 0.92, -0.3).normalize();
  let cache = { ms: -1e12, lat: 999, lon: 999 }, S = null, T0 = performance.now();
  const _m4 = new THREE.Matrix4(), _x = new V3(), _y = new V3(), _z = new V3(), _sun = new V3();
  const LIM = [[-18, 6.6], [-15, 5.6], [-12, 4.2], [-9, 2.4], [-6, 0.6], [-3, -1.2], [0, -3.2], [10, -5]];
  const limMag = (altDeg) => { if (altDeg <= LIM[0][0]) return LIM[0][1]; for (let i = 1; i < LIM.length; i++) if (altDeg <= LIM[i][0]) { const a = LIM[i - 1], b = LIM[i]; return a[1] + (b[1] - a[1]) * (altDeg - a[0]) / (b[0] - a[0]); } return LIM[LIM.length - 1][1]; };

  function place(tod) {
    let lat = -15, lon = -47;   // sem coordenadas do mundo: centro do Brasil
    try { const ll = window.DFST && window.DFST.latlon ? window.DFST.latlon(P.pos.x, P.pos.z) : null; if (ll && Number.isFinite(ll[0]) && Number.isFinite(ll[1])) { lat = ll[0]; lon = ll[1]; } } catch (e) { /* mantém padrão */ }
    const n = new Date(), ms = new Date(n.getFullYear(), n.getMonth(), n.getDate()).getTime() + tod * 3600e3;   // data do aparelho + hora do relógio do jogo (igual ao Sol)
    if (S && Math.abs(ms - cache.ms) < 3000 && Math.abs(lat - cache.lat) < 0.01 && Math.abs(lon - cache.lon) < 0.01) return;
    cache = { ms, lat, lon }; S = skyState(ms, lat, lon);
    const A = window.DFS_ASTRO, Pm = A.precession((S.jd - 2451545) / 36525), MP = A.mulM(S.M, Pm);   // J2000 -> mundo
    cel.matrix.set(MP[0][0], MP[0][1], MP[0][2], 0, MP[1][0], MP[1][1], MP[1][2], 0, MP[2][0], MP[2][1], MP[2][2], 0, 0, 0, 0, 1); cel.matrixWorldNeedsUpdate = true;
    // planetas
    const pp = pGeo.attributes.position, pm = pGeo.attributes.aMag;
    PNAMES.forEach((n2, i) => { const p = S.planets[n2]; pp.setXYZ(i, p.w[0] * SR, p.w[1] * SR, p.w[2] * SR); pm.setX(i, p.mag); });
    pp.needsUpdate = true; pm.needsUpdate = true;
    // Lua: posição, tamanho e orientação (face voltada para a Terra, norte ≈ polo da eclíptica)
    const m = S.moonW, R = SR * 0.97, ang = Math.asin(MOON_R_KM / S.distKm), rad = R * Math.tan(ang) * MOON_SCALE;
    moonMesh.position.set(m[0] * R, m[1] * R, m[2] * R); moonMesh.scale.setScalar(rad);
    _x.set(-m[0], -m[1], -m[2]); _y.set(S.polarW[0], S.polarW[1], S.polarW[2]); _y.addScaledVector(_x, -_y.dot(_x)).normalize(); _z.crossVectors(_x, _y);
    _m4.makeBasis(_x, _y, _z); moonMesh.quaternion.setFromRotationMatrix(_m4);
    glowMesh.position.copy(moonMesh.position); glowMat.uniforms.uSize.value = R * Math.tan(ang) * MOON_SCALE * 15;
    moonMat.uniforms.uSun.value.set(S.sunToMoonW[0], S.sunToMoonW[1], S.sunToMoonW[2]);
    moonMat.uniforms.uEarth.value = 0.05 * (0.5 + 0.5 * Math.cos(S.elong * D2R));   // luz da Terra no lado escuro
    STATE.dir.set(m[0], m[1], m[2]); STATE.sin = m[1]; STATE.k = S.k;
    STATE.light = Math.pow(S.k, 2.5) * sst(-0.02, 0.30, m[1]);
    STATE.lightDir.copy(m[1] > -0.02 ? STATE.dir : FALLBACK_LIGHT);
  }
  function update(tod, e) {
    try {
      place(tod); if (!S) return null;
      const night = 1 - sst(-0.12, 0.06, e), cover = typeof wx !== 'undefined' ? cl(wx.cover || 0, 0, 1) : 0, moonUp = sst(0.0, 0.35, STATE.sin);
      let lim = limMag(Math.asin(cl(e, -1, 1)) * R2D) - 2.0 * STATE.k * moonUp - 5.5 * cover;
      starMat.uniforms.uLim.value = lim; starMat.uniforms.uTime.value = (performance.now() - T0) / 1000; starMat.uniforms.uPR.value = renderer.getPixelRatio();
      mwMat.uniforms.uVis.value = cl(Math.pow(night, 1.5) * (1 - 0.85 * STATE.k * moonUp) * (1 - cover), 0, 1);
      const above = STATE.sin > -0.02 && moonMesh.userData.ready;
      moonMesh.visible = above; glowMesh.visible = above;
      if (above) {
        const hor = sst(0.0, 0.35, STATE.sin), day = 1 - night;
        moonMat.uniforms.uBright.value = (3.2 - 0.7 * day) * (0.55 + 0.45 * hor) * MOON_GAIN;
        moonMat.uniforms.uTint.value.setRGB(1, 0.97 - 0.35 * (1 - hor), 0.92 - 0.57 * (1 - hor));
        moonMat.uniforms.uAlpha.value = (0.55 + 0.4 * night + 0.05) * (1 - 0.88 * cover) * sst(-0.02, 0.03, STATE.sin);
        glowMat.uniforms.uI.value = 0.55 * Math.pow(STATE.k, 1.6) * night * (0.4 + 0.6 * hor) * (1 - cover) * sst(-0.02, 0.05, STATE.sin);
        glowMat.uniforms.uCol.value.setRGB(0.75 + 0.25 * (1 - hor), 0.82 - 0.12 * (1 - hor), 1 - 0.4 * (1 - hor));
      }
      STATE.skyLift = STATE.light * night * (1 - 0.5 * cover);
      STATE.ready = true; return STATE;
    } catch (err) { if (!update.warned) { update.warned = true; console.warn('Céu astronômico:', err); } return null; }
  }
  function info() {
    if (!S) return null;
    const a = window.DFS_ASTRO.altAz(S.moonW), sun = window.DFS_ASTRO.altAz(S.sunW);
    return { fase: window.DFS_ASTRO.phaseName(S.k, S.waxing), iluminacao: Math.round(S.k * 100) + '%', luaAlturaGraus: +a.alt.toFixed(1), luaAzimuteGraus: +a.az.toFixed(1), distanciaKm: Math.round(S.distKm), solAlturaGraus: +sun.alt.toFixed(1), instante: new Date(cache.ms).toString(), lat: +cache.lat.toFixed(3), lon: +cache.lon.toFixed(3), planetas: Object.fromEntries(PNAMES.map((n) => { const q = window.DFS_ASTRO.altAz(S.planets[n].w); return [n, { alt: +q.alt.toFixed(1), az: +q.az.toFixed(1), mag: +S.planets[n].mag.toFixed(1) }]; })) };
  }
  window.DFS_SKY = { update, info, state: STATE, moonMesh, setMoonScale(s) { MOON_SCALE = +s || 1; cache.ms = -1e12; } };
})();
