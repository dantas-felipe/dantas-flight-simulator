'use strict';
/* =========================================================================
   LUZES DO AVIÃO (navegação · strobe · beacon)
   - Navegação (verde/vermelha/branca) e strobes: só ligam pelo botão
     SYSTEMS › LUZES › NAVEGAÇÃO. Não ligam mais sozinhas com o motor.
   - Beacon (vermelho piscando no leme): botão SYSTEMS › LUZES › BEACON (pode
     ligar antes da partida). Se ainda estiver desligado, liga sozinho quando
     o motor começa a girar; depois você pode desligar pelo botão.
   Roda logo antes de cada renderização, por cima do que o animateAircraft
   decidiu, então não depende de como aquele arquivo está escrito.
   Para mudar o ritmo do pisca, ajuste BEACON e STROBE abaixo.
   ========================================================================= */
(function () {
  const BEACON = { period: 1.3, on: 0.22 };               // s
  const STROBE = { period: 1.2, on1: [0, 0.07], on2: [0.17, 0.24] };   // duplo flash
  let beacon = null, ownLights = null, lastEng = 'off';

  function makeBeacon() {
    const L = AV.lights, sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: spriteTex, color: 0xff2020, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false }));
    sp.scale.setScalar(1.3); sp.visible = false;
    sp.position.copy(AV.pts.fin).add(new THREE.Vector3(0, 0.05, 0.2));
    AV.root.add(sp);
    if (beacon && beacon.parent) beacon.parent.remove(beacon);
    beacon = sp; ownLights = L;
  }

  function apply() {
    const L = typeof AV !== 'undefined' ? AV.lights : null, LT = window.DFS_LIGHTS;
    if (!L || !LT || !AV.pts || !AV.pts.fin) return;
    if (ownLights !== L) makeBeacon();               // aeronave nova = luzes novas
    const eng = typeof P !== 'undefined' ? P.engine : 'off';
    if (eng !== lastEng) {   // motor começou a girar: beacon liga sozinho (se ainda estiver off)
      if (lastEng === 'off' && eng !== 'off' && window.DFS_SYS && DFS_SYS.state.bat && !DFS_SYS.state.beacon) DFS_SYS.set('beacon', true);
      lastEng = eng;
    }
    const t = performance.now() / 1000, nav = LT.nav();
    L.navL.visible = L.navR.visible = L.navT.visible = nav;
    const ph = t % STROBE.period, flash = nav && ((ph >= STROBE.on1[0] && ph < STROBE.on1[1]) || (ph >= STROBE.on2[0] && ph < STROBE.on2[1]));
    for (const s of L.strobes) s.visible = flash;
    beacon.visible = LT.beacon() && (t % BEACON.period) < BEACON.on;
  }

  function install() {
    if (typeof renderer === 'undefined' || !renderer.render) return false;
    if (renderer.render.__luzes) return true;
    const orig = renderer.render.bind(renderer);
    renderer.render = function (s, c) { try { apply(); } catch (e) {} return orig(s, c); };
    renderer.render.__luzes = true;
    return true;
  }
  if (!install()) window.addEventListener('load', () => { if (!install()) console.warn('[luzes-aviao] renderer não encontrado.'); });
})();
