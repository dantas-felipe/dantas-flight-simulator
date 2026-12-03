/* Menu inicial: nome do piloto editável (salvo no aparelho) e clima real no chip */
(function () {
  var KEY = 'dfs_name', DEF = 'Cmdt. Filipe';
  function init() {
    var inp = document.getElementById('hmNameIn'); if (!inp) return;
    var v = ''; try { v = (localStorage.getItem(KEY) || '').trim(); } catch (e) {}
    if (v) inp.value = v;
    function fit() { inp.style.width = Math.max(6, inp.value.length + 1) + 'ch'; }
    fit();
    inp.addEventListener('input', function () { fit(); try { localStorage.setItem(KEY, inp.value.trim()); } catch (e) {} });
    inp.addEventListener('blur', function () { if (!inp.value.trim()) { inp.value = DEF; fit(); try { localStorage.setItem(KEY, DEF); } catch (e) {} } });
    /* o jogo usa Espaço/Enter/setas no menu: impede que digitar o nome dispare atalhos */
    ['keydown', 'keyup', 'keypress'].forEach(function (t) { inp.addEventListener(t, function (e) { e.stopPropagation(); if (t === 'keydown' && e.key === 'Enter') inp.blur(); }); });
    setTimeout(function () { var w = document.getElementById('hmWx'); if (w && /Obtendo/.test(w.textContent)) w.textContent = 'Clima indisponível'; }, 15000);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
  /* weather.js chama window.DFS_WX_SET com o clima real; o chip só repete esse dado */
  var wrapped;
  /* cada atribuição guarda a SUA função num closure próprio: com uma variável compartilhada, quem encadeava outro wrapper por cima
     (ex.: atc-world.js) fazia a chamada voltar para si mesma (recursão infinita) e o clima real nunca era aplicado */
  Object.defineProperty(window, 'DFS_WX_SET', { configurable: true,
    get: function () { return wrapped; },
    set: function (fn) { var inner = fn; wrapped = function (d) { try { var w = document.getElementById('hmWx'); if (w && d) w.textContent = d.name + ' • ' + Math.round(d.temp) + '°C'; } catch (e) {} return inner.apply(this, arguments); }; } });
})();
