/* Tela cheia: o navegador só permite depois de um toque/clique, então ativa no primeiro toque em qualquer ponto do menu inicial. */
(function () {
  var done = false;
  function goFull() {
    if (done) return; done = true;
    var el = document.documentElement, rq = el.requestFullscreen || el.webkitRequestFullscreen;
    if (!rq || document.fullscreenElement || document.webkitFullscreenElement) return;
    try {
      var r = rq.call(el, { navigationUI: 'hide' });
      if (r && r.then) r.then(function () { if (screen.orientation && screen.orientation.lock) screen.orientation.lock('landscape').catch(function () {}); }).catch(function () {});
    } catch (e) { /* sem suporte (ex.: iPhone no Safari) */ }
  }
  /* registra o app instalável (só funciona em https ou localhost) */
  /* sw.js não veio no pacote migrado: registro do app instalável desativado até o arquivo existir. */
  var st = document.getElementById('start');
  if (st) st.addEventListener('pointerdown', goFull, { once: true, capture: true });
})();
