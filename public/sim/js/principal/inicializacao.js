'use strict';
/* =========================================================================
   INICIALIZAÇÃO
   ========================================================================= */
async function init() {
  try {
    progress('world', 0, 'Baixando mapa, terreno e avião…');
    const qs = new URLSearchParams(location.search), brCode = (qs.get('ap') || '').toUpperCase(), brAt = (qs.get('at') || '').split(',').map(Number);   // ?ap=SBRF → mundo Brasil centrado no aeroporto; ?at=lat,lon → centrado num ponto (salto de região em voo)
    const brSpec = brAt.length === 2 && brAt.every(Number.isFinite) ? { lat: brAt[0], lon: brAt[1] } : brCode && brCode !== 'SNRU' ? brCode : null;
    const region = brSpec && window.BR ? await window.BR.region(brSpec, (f, t) => progress('world', f, t)) : null;
    if (region) window.BR.origin = region.origin;
    const [worldBlob, hBlob, wBlob, colorBlob] = region ? region.blobs : await Promise.all([
      fetchBytes('assets/world.json', 'world'), fetchBytes('assets/terrain.png', 'height'), fetchBytes('assets/water.png', 'water'), fetchBytes('assets/terrain_color.jpg', 'color'),
    ]);
    const loader = new GLTFLoader(); if (window.MeshoptDecoder) loader.setMeshoptDecoder(window.MeshoptDecoder);
    const acP = loader.loadAsync(window.DFS_ASSETS.cessna172, (e) => e.total && progress('aircraft', e.loaded / e.total));
    const buP = loader.loadAsync('assets/buildings.glb');
    const snP = region ? Promise.resolve(null) : Promise.all([fetch('assets/snru/snru.json').then((r) => r.json()), ...Array.from({ length: 11 }, (_, i) => loader.loadAsync(`assets/snru/models/m${i}.glb`))]).catch((e) => { console.warn('SNRU não carregou', e); return null; });
    progress('aircraft', 0);
    Object.assign(W, JSON.parse(await worldBlob.text()));
    W.size = W.world; HALF = W.size / 2; CELL = W.size / (W.n - 1);
    $('loadText').textContent = 'Decodificando o relevo…';
    const hp = await decodePixels(hBlob);
    W.H = new Float32Array(W.n * W.n); W.forest = new Uint8Array(W.n * W.n);
    const span = W.h1 - W.h0;
    for (let i = 0, n = W.n * W.n; i < n; i++) { const o = i * 4; W.H[i] = W.h0 + ((hp.data[o] << 8) | hp.data[o + 1]) / 65535 * span; W.forest[i] = hp.data[o + 2]; }
    const wp = await decodePixels(wBlob);
    W.wn = W.waterN; W.lake = new Float32Array(W.wn * W.wn); W.flat = new Uint8Array(W.wn * W.wn);
    for (let i = 0, n = W.wn * W.wn; i < n; i++) { const o = i * 4, q = (wp.data[o] << 8) | wp.data[o + 1]; W.lake[i] = q ? W.h0 + q / 65535 * span : -1e9; W.flat[i] = wp.data[o + 2]; }
    buildRiverIndex();
    const colorBmp = await createImageBitmap(colorBlob, { imageOrientation: 'flipY' });
    const colorTex = new THREE.Texture(colorBmp); colorTex.flipY = false; colorTex.colorSpace = THREE.SRGBColorSpace; colorTex.anisotropy = MAX_ANISO;
    colorTex.minFilter = THREE.LinearMipmapLinearFilter; colorTex.generateMipmaps = true; colorTex.needsUpdate = true;
    mapImg = await createImageBitmap(colorBlob, { resizeWidth: 1024, resizeHeight: 1024 });
    if (window.DFST) window.DFST.init({ THREE, renderer, W, aniso: MAX_ANISO, quality: qual, toast, airports: () => airports });   // tiles online
    terrainMat = makeTerrainMaterial(colorTex);
    // aeródromos
    const apList = W.airports.map((a) => ({ ...a, h: (a.hdg || 0) * DEG, vExt: a.wid / 2 + a.off + 0.5 + a.apD + 70 }));   // geometria aeronáutica vem do world.json/ROTAER
    for (const a of apList) {
      const h = Number.isFinite(a.h) ? a.h : (a.hdg || 0) * DEG;
      airports.push({ ...a, h, fx: Math.sin(h), fz: -Math.cos(h), rx: Math.cos(h), rz: Math.sin(h), visited: !!a.main, numA: a.numA || rwNum(a.hdg), numB: a.numB || rwNum(a.hdg + 180) });
    }
    mainAirport = lastAirport = airports.find((a) => a.main) || airports[0];
    $('loadText').textContent = 'Carregando o Cessna e as construções do Blender…';
    const [acG, buG] = await Promise.all([acP, buP]);
    SNRU = await snP;
    buG.scene.traverse((o) => { if (['hangar', 'tower', 'windsock', 'tree_pine', 'tree_broad', 'house_a', 'house_b'].includes(o.name) && !B[o.name]) B[o.name] = o; });
    airports.forEach(buildAirport); updateBeaconColors();
    airports.forEach((a, i) => { const o = document.createElement('option'); o.value = i; o.textContent = `${a.code} — ${a.name}`; $('apSel').appendChild(o); });
    $('apSel').value = airports.indexOf(mainAirport);
    try { startMenuCessna(acG.scene); } catch (e) { console.warn('Cessna do menu', e); }
    registerFirstAircraft('c172', acG);
    makeTreeGeos(); buildCities(); buildRoads(); buildHouses(); buildClouds(); buildCloudDecks(); applyQuality(qual, true); buildPlaces().catch((e) => console.warn('cidades', e));
    respawn(mainAirport);
    windDir = Math.round((mainAirport.hdg + (rng() < 0.5 ? 0 : 180) + (rng() - 0.5) * 50 + 360) % 360); windKt = 4 + rng() * 6;   // vento de proa (ou de frente para a outra cabeceira)
    if (Math.abs(wrapDeg(windDir - mainAirport.hdg)) > 90) windDir = (windDir + 180) % 360;
    timeOfDay = realHours(); wxKey = pickWeather(timeOfDay); Object.assign(wx, WX[wxKey]); wxTimer = (8 + Math.random() * 10) * 60;   // hora real do jogador e tempo sorteado para essa hora
    updateSky(true);
    $('loadText').textContent = 'Gerando o terreno ao redor…';
    for (let k = 0; k < 60; k++) { camera.position.copy(P.pos).add(_v1.set(20, 6, 20)); if (updateTerrain(camera.position, 50) === 0) break; }
    for (let k = 0; k < 40; k++) updateTrees(P.pos, 4);
    if (window.DFST && window.DFST.enabled) { $('loadText').textContent = 'Baixando imagens de satélite…'; await window.DFST.prime(P.pos, 5000); }
    progress('world', 1, 'Pronto · toque para voar');
    state = 'menu';
    $('startBtn').disabled = false; $('loadText').textContent = 'Voo Livre ou Plano de Rota'; $('start').classList.add('ready');
    requestAnimationFrame(frame);
    let hop = null; try { hop = JSON.parse(sessionStorage.getItem('dfs_hop') || 'null'); sessionStorage.removeItem('dfs_hop'); } catch (e) { /* sem armazenamento */ }
    if (hop && region) await resumeHop(hop);
    let auto = null; try { auto = JSON.parse(sessionStorage.getItem('dfs_auto') || 'null'); sessionStorage.removeItem('dfs_auto'); } catch (e) { /* sem armazenamento */ }
    if (auto && !hop) { try { await ensureAircraft(auto.ac); activateAircraft(auto.ac); } catch (e) { console.warn(e); } window.DFS_API.startFlight(auto.orig, auto.fuel); }   // veio do plano de voo: já decola da origem   // veio de um salto de região: continua o voo de onde parou
  } catch (err) {
    console.error(err);
    $('loadErrText').textContent = 'Erro ao carregar: ' + err.message + '. Se abriu o arquivo direto do disco, use um servidor local (ex.: python -m http.server) ou o link do GitHub Pages.';
    $('loadErr').classList.remove('hidden');
  }
}
