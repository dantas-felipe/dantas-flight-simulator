'use strict';
/* Ponte com brasil.js (destino, salto de região) */
window.DFS_API = {
  get playing() { return state === 'play'; },
  get magvar() { return MAGVAR; },
  async homeRegion() { const [a, b, c, d] = await Promise.all(['assets/world.json', 'assets/terrain.png', 'assets/water.png', 'assets/terrain_color.jpg'].map((u) => fetch(u).then((r) => { if (!r.ok) throw new Error(u + ' (' + r.status + ')'); return r.blob(); }))); return { origin: null, blobs: [a, b, c, d] }; },
  async swapWorld(reg, nx, nz) {   // troca o mundo em voo: decodifica tudo antes (segundo plano) e substitui num só quadro
    const [worldBlob, hBlob, wBlob, colorBlob] = reg.blobs;
    const wj = JSON.parse(await worldBlob.text()), hp = await decodePixels(hBlob), wp = await decodePixels(wBlob);
    const cb = await createImageBitmap(colorBlob, { imageOrientation: 'flipY' }), mi = await createImageBitmap(colorBlob, { resizeWidth: 1024, resizeHeight: 1024 });
    const dx = nx === undefined ? 0 : nx - P.pos.x, dz = nz === undefined ? 0 : nz - P.pos.z;
    for (const a of airports) if (a.grp) scene.remove(a.grp);
    for (const b of beacons) scene.remove(b.mesh);
    for (const o of worldObjs) scene.remove(o);
    for (const r of roads) { scene.remove(r.mesh); r.mesh.geometry.dispose(); }
    for (const g of treeCells.values()) scene.remove(g);
    for (const e of tCache.values()) e.mesh.geometry.dispose();
    colliders.length = 0; papis.length = 0; beacons.length = 0; towerBeacons.length = 0; windsocks.length = 0; worldObjs.length = 0; roads.length = 0; treeCells.clear(); tCache.clear(); tGroup.children.length = 0; airports.length = 0;
    delete W.utm; delete W.origin; Object.assign(W, wj); W.size = W.world; HALF = W.size / 2; CELL = W.size / (W.n - 1);
    W.H = new Float32Array(W.n * W.n); W.forest = new Uint8Array(W.n * W.n); const span = W.h1 - W.h0;
    for (let i = 0, n = W.n * W.n; i < n; i++) { const o = i * 4; W.H[i] = W.h0 + ((hp.data[o] << 8) | hp.data[o + 1]) / 65535 * span; W.forest[i] = hp.data[o + 2]; }
    W.wn = W.waterN; W.lake = new Float32Array(W.wn * W.wn); W.flat = new Uint8Array(W.wn * W.wn);
    for (let i = 0, n = W.wn * W.wn; i < n; i++) { const o = i * 4, q = (wp.data[o] << 8) | wp.data[o + 1]; W.lake[i] = q ? W.h0 + q / 65535 * span : -1e9; W.flat[i] = wp.data[o + 2]; }
    buildRiverIndex();
    const tex = new THREE.Texture(cb); tex.flipY = false; tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = MAX_ANISO; tex.minFilter = THREE.LinearMipmapLinearFilter; tex.generateMipmaps = true; tex.needsUpdate = true;
    if (terrainMat.map) terrainMat.map.dispose(); terrainMat.map = tex; terrainMat.needsUpdate = true; mapImg = mi;
    for (const a of W.airports) { const h = a.hdg * DEG; airports.push({ ...a, vExt: a.wid / 2 + a.off + 0.5 + a.apD + 70, h, fx: Math.sin(h), fz: -Math.cos(h), rx: Math.cos(h), rz: Math.sin(h), visited: !!a.main, numA: a.numA || rwNum(a.hdg), numB: a.numB || rwNum(a.hdg + 180) }); }
    mainAirport = lastAirport = airports.find((a) => a.main) || airports[0];
    airports.forEach(buildAirport); updateBeaconColors(); buildCities(); buildRoads(); buildHouses(); deckRef = null;
    $('apSel').innerHTML = ''; airports.forEach((a, i) => { const o = document.createElement('option'); o.value = i; o.textContent = `${a.code} — ${a.name}`; $('apSel').appendChild(o); });
    if (window.BR) window.BR.origin = reg.origin || null;
    if (window.DFST) window.DFST.reset();
    buildPlaces().catch((e) => console.warn('cidades', e));
    P.pos.x += dx; P.pos.z += dz; camera.position.x += dx; camera.position.z += dz; P.touch = null; FX.clear();
    for (let k = 0; k < 40; k++) if (updateTerrain(camera.position, 40) === 0) break;
    for (let k = 0; k < 20; k++) updateTrees(P.pos, 4);
  },
  get acId() { return sel.ac || curAc; },
  get wind() { return { dir: windDir, kt: windKt }; },
  acData() { const id = sel.ac || curAc, d = AIRCRAFT.find((a) => a.id === id); if (!d) return null; const o = Object.assign({}, AC_DEFAULT, d.profile); return { id, name: d.name, mf: o.mf, burn0: o.burn0, burn1: o.burn1, kgl: FUEL.KGL }; },
  hasAirport(c) { return airports.some((a) => a.code === c); },
  showAirportStep() { selShow(1); },
  startFlight(code, fuelKg) {
    const i = airports.findIndex((a) => a.code === code); if (i < 0 || state !== 'menu') return false;
    sel.ap = i; $('apSel').value = String(i); startGame();
    if (fuelKg > 0) { P.fuel = Math.min(1, fuelKg / AC.mf); toast(`Tanque abastecido para o plano de voo · ${Math.round(P.fuel * AC.mf)} kg`, 6); }
    return true;
  },
  snapshot() { return { ac: curAc, q: P.q.toArray(), vel: P.vel.toArray(), w: P.w.toArray(), thr: P.thr, pf: P.pf, rpm: P.rpm, engine: P.engine, flapSel: P.flapSel, flapDeg: P.flapDeg, gearSel: P.gearSel, gearPos: P.gearPos, trim: P.trim, fuel: P.fuel, tod: timeOfDay, wxKey, windDir, windKt }; },
};
async function resumeHop(h) {
  try { await ensureAircraft(h.ac); activateAircraft(h.ac); } catch (e) { console.warn('aeronave do salto', e); }
  sel.open = false; menuCam.span = 0; $('start').classList.add('hidden'); $('sel').classList.add('hidden'); $('hud').style.display = 'block'; hudOn = false; mapOn = false;
  lastAirport = mainAirport; state = 'play'; respawn(mainAirport);
  P.pos.set(h.x, Math.max(h.y, heightAt(h.x, h.z) + 25), h.z); P.q.fromArray(h.q); P.vel.fromArray(h.vel); P.w.fromArray(h.w); basis();
  Object.assign(P, { thr: h.thr, pf: h.pf, rpm: h.rpm, engine: h.engine, flapSel: h.flapSel, flapDeg: h.flapDeg, gearSel: h.gearSel === undefined ? 1 : h.gearSel, gearPos: h.gearPos === undefined ? 1 : h.gearPos, trim: h.trim, fuel: h.fuel, onGround: false, wasFlying: true, parking: false, airT: 5, touch: null });
  timeOfDay = h.tod; wxKey = h.wxKey; Object.assign(wx, WX[wxKey]); windDir = h.windDir; windKt = h.windKt; updateSky(true);
  camDir.copy(P.fwd); toast('Nova região carregada · voo retomado', 4); canvas.focus();
}
