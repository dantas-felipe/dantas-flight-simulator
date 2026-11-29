'use strict';
/* =========================================================================
   DFS NAVIGATION COMPUTER v1
   GPS/LNAV state derived from the active flight-plan leg. This module does
   not invent radio beacons or procedures: it only exposes measurable
   guidance from the world/flight-plan data already loaded by the simulator.
   ========================================================================= */
(() => {
  const NM = 1852;
  const rad = Math.PI / 180;
  const norm = (d) => ((d % 360) + 360) % 360;
  const wrap = (d) => ((d + 180) % 360 + 360) % 360 - 180;
  const nav = {
    valid: false, source: 'GPS', ident: '', distanceNm: 0, bearingMag: 0,
    desiredTrack: 0, trackMag: 0, crossTrackNm: 0, cdi: 0, toFrom: 'TO',
    etaMin: Infinity, groundspeedKt: 0, legProgress: 0,
    approach: { active: false, ident: '', runway: '', localizerDeg: 0, glideDeg: 0, xteM: 0, altitudeErrorFt: 0 },
  };
  function update() {
    const N = window.DFS_NAV, p = window.DFS_P, A = window.DFS_API;
    if (!N || !p) { nav.valid = false; nav.ident = ''; return nav; }
    const mag = A && Number.isFinite(A.magvar) ? A.magvar : 22.4;
    const dx = N.x - p.pos.x, dz = N.z - p.pos.z, d = Math.hypot(dx, dz);
    const legDx = N.x - (Number.isFinite(N.x0) ? N.x0 : p.pos.x);
    const legDz = N.z - (Number.isFinite(N.z0) ? N.z0 : p.pos.z);
    const legL = Math.hypot(legDx, legDz) || 1;
    const ux = legDx / legL, uz = legDz / legL;
    const along = ((p.pos.x - (Number.isFinite(N.x0) ? N.x0 : p.pos.x)) * ux + (p.pos.z - (Number.isFinite(N.z0) ? N.z0 : p.pos.z)) * uz);
    const xt = ((p.pos.x - (Number.isFinite(N.x0) ? N.x0 : p.pos.x)) * (-uz) + (p.pos.z - (Number.isFinite(N.z0) ? N.z0 : p.pos.z)) * ux);
    const bearingTrue = norm(Math.atan2(dx, -dz) / rad);
    const desiredTrue = norm(Math.atan2(legDx, -legDz) / rad);
    const trackTrue = p.vel && Math.hypot(p.vel.x, p.vel.z) > 0.5 ? norm(Math.atan2(p.vel.x, -p.vel.z) / rad) : desiredTrue;
    const gs = p.vel ? Math.hypot(p.vel.x, p.vel.z) * 1.94384449 : 0;
    nav.valid = true; nav.source = 'GPS'; nav.ident = N.name || 'DEST'; nav.distanceNm = d / NM;
    nav.bearingMag = norm(bearingTrue + mag); nav.desiredTrack = norm(desiredTrue + mag); nav.trackMag = norm(trackTrue + mag);
    nav.crossTrackNm = xt / NM; nav.cdi = Math.max(-1, Math.min(1, nav.crossTrackNm / 2.5));
    nav.toFrom = along < legL ? 'TO' : 'FROM'; nav.groundspeedKt = gs;
    nav.etaMin = gs > 5 ? nav.distanceNm / gs * 60 : Infinity;
    nav.legProgress = Math.max(0, Math.min(1, along / legL));
    const AP = window.DFS_AP;   // AP é const global (não existe em window)
    if (AP && AP.appr && AP.apprAp) {
      const ap = AP.apprAp, dir = AP.apprDir || 1;
      const [u, v] = typeof localUV === 'function' ? localUV(ap, p.pos.x, p.pos.z) : [0, 0];
      const xte = dir * v;
      const finalTrue = norm(Math.atan2(dir * ap.fx, -dir * ap.fz) / rad);
      const rel = wrap(nav.trackMag - norm(finalTrue + mag));
      const dFinal = -ap.len / 2 - dir * u;
      const gsAlt = typeof apprGsAlt === 'function' ? apprGsAlt(ap, dFinal) : p.pos.y * 3.28084;
      const altFt = p.pos.y * 3.28084;
      nav.approach = { active: true, ident: ap.code || N.name || '', runway: dir > 0 ? ap.numA : ap.numB,
        localizerDeg: rel, glideDeg: Math.atan2(gsAlt - altFt, Math.max(300, dFinal)) / rad,
        xteM: xte, altitudeErrorFt: gsAlt - altFt };
    } else nav.approach = { active: false, ident: '', runway: '', localizerDeg: 0, glideDeg: 0, xteM: 0, altitudeErrorFt: 0 };
    return nav;
  }
  nav.update = update;
  nav.snapshot = () => ({ ...nav, approach: { ...nav.approach } });
  window.DFS_NAVSYS = nav;
})();
