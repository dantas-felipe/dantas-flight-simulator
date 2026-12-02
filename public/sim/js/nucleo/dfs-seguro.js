'use strict';
/* =========================================================================
   V12.0 — DFS_SAFE: validação numérica, registro de erros e modo DEBUG
   Carrega ANTES de todos os outros arquivos (não depende de nada).
   - num/pos: devolvem um valor seguro quando o cálculo gerou NaN/Infinity/undefined/null
     e registram a ocorrência (nunca em silêncio).
   - fail: registra um erro de sistema com etiqueta [DFS][Sistema], sem repetir a mesma
     mensagem a cada quadro.
   - run: executa um sistema isolado; a falha dele não derruba os demais.
   ========================================================================= */
(function (root) {
  const now = () => (root.performance && root.performance.now ? root.performance.now() : Date.now());
  const BAD_TEXT = /-?\b(NaN|Infinity|undefined|null)\b/g, BAD_TEST = /NaN|Infinity|undefined|null/;
  const inv = { total: 0, last: null, lastAt: 0, byKey: {} };
  const err = { total: 0, last: null, byTag: {}, byKey: {} };
  const boot = { stage: 'App', stages: ['App'], loopStarted: false, domReady: false };
  let debug = false;
  try { debug = /[?&]debug=1\b/.test(root.location.search) || root.localStorage.getItem('dfs_debug') === '1'; } catch (e) { /* sem armazenamento */ }

  const isNum = (x) => typeof x === 'number' && Number.isFinite(x);

  /* valor inválido detectado: a 1ª ocorrência de cada variável sempre vai ao console;
     as repetições só aparecem no modo DEBUG (no máximo uma a cada 2 s por variável). */
  function invalid(tag, name, value) {
    const key = tag + ':' + name, t = now(), k = inv.byKey[key] || (inv.byKey[key] = { n: 0, at: -1e9 });
    k.n++; inv.total++; inv.last = key; inv.lastAt = t;
    if (k.n === 1 || (debug && t - k.at > 2000)) {
      k.at = t;
      console.warn(`[DFS][${tag}] valor inválido em "${name}" (${String(value)}) — usando valor seguro` + (k.n > 1 ? ` (${k.n}×)` : ''));
    }
  }
  function num(x, fallback, tag, name) {
    if (isNum(x)) return x;
    invalid(tag || 'Core', name || '?', x);
    return isNum(fallback) ? fallback : 0;
  }
  function pos(x, fallback, tag, name) {   // exige número finito e maior que zero (massas, áreas, divisores)
    if (isNum(x) && x > 0) return x;
    invalid(tag || 'Core', name || '?', x);
    return isNum(fallback) && fallback > 0 ? fallback : 1;
  }
  const vecOk = (v) => !!v && isNum(v.x) && isNum(v.y) && isNum(v.z);
  const quatOk = (q) => !!q && isNum(q.x) && isNum(q.y) && isNum(q.z) && isNum(q.w) && (q.x * q.x + q.y * q.y + q.z * q.z + q.w * q.w) > 1e-12;

  /* erro de um sistema: as 3 primeiras ocorrências de cada erro vão completas ao console;
     depois, um resumo a cada 5 s com a contagem (não inunda o console a 60 quadros/s). */
  function fail(tag, e, where) {
    const msg = e && e.message ? e.message : String(e), key = tag + '|' + (where || '') + '|' + msg, t = now();
    const k = err.byKey[key] || (err.byKey[key] = { n: 0, at: -1e9 });
    k.n++; err.total++; err.byTag[tag] = (err.byTag[tag] || 0) + 1; err.last = `${tag}${where ? ' · ' + where : ''}: ${msg}`;
    if (k.n <= 3) { k.at = t; console.error(`[DFS][${tag}]${where ? ' ' + where + ':' : ''}`, e); }
    else if (t - k.at > 5000) { k.at = t; console.error(`[DFS][${tag}]${where ? ' ' + where + ':' : ''} ${msg} (repetido ${k.n}×)`); }
  }
  /* executa fn(a, b, c) isolado: devolve true se concluiu, false se falhou (já registrado). */
  function run(tag, where, fn, a, b, c) {
    try { fn(a, b, c); return true; } catch (e) { fail(tag, e, where); return false; }
  }
  /* textos de HUD/instrumentos: nunca mostram NaN, Infinity, undefined ou null. */
  function text(s, tag) {
    if (typeof s !== 'string') s = String(s);
    if (!BAD_TEST.test(s)) return s;
    invalid(tag || 'HUD', 'texto', s.slice(0, 40));
    return s.replace(BAD_TEXT, '—');
  }
  function fmt(x, digits, unit) { return isNum(x) ? x.toFixed(digits || 0) + (unit || '') : '—'; }
  function scrub(el, tag) {   // rede de segurança para blocos de HTML do HUD
    if (!el || !BAD_TEST.test(el.textContent)) return;
    invalid(tag || 'HUD', el.id || 'html', el.textContent.replace(/\s+/g, ' ').slice(0, 60));
    el.innerHTML = el.innerHTML.replace(BAD_TEXT, '—');
  }
  function stage(name) { boot.stage = name; boot.stages.push(name); if (debug) console.info('[DFS][Boot] etapa: ' + name); }
  function stats() {
    return { invalid: inv.total, lastInvalid: inv.last, recentInvalid: inv.total > 0 && now() - inv.lastAt < 5000, errors: err.total, lastError: err.last, errorsByTag: err.byTag, stage: boot.stage };
  }
  function showFatal(message) {
    try {
      const box = root.document.getElementById('loadErr'), txt = root.document.getElementById('loadErrText');
      if (txt) txt.textContent = message;
      if (box) box.classList.remove('hidden');
    } catch (e) { /* a página ainda não montou o aviso */ }
  }

  /* Falha na carga de um arquivo do jogo (ou erro no topo de um script) antes do início:
     em vez de ficar parado na tela de carregamento, mostra uma mensagem clara. */
  const SECONDARY = /\/js\/(atc|trafego|progressao|menu)\//;
  if (root.addEventListener) {
    root.addEventListener('error', (ev) => {
      const el = ev.target;
      if (el && el.tagName === 'SCRIPT' && el.src) {
        const critical = /\/(js|vendor)\//.test(el.src) && !SECONDARY.test(el.src);
        console.error(`[DFS][Boot] não foi possível baixar ${el.src}`);
        err.total++; err.byTag.Boot = (err.byTag.Boot || 0) + 1; err.last = 'Boot: falha ao baixar ' + el.src;
        if (critical && !boot.loopStarted) showFatal('Não foi possível baixar um arquivo do simulador (' + el.src.split('/').slice(-2).join('/') + '). Verifique a conexão e recarregue a página.');
        return;
      }
      if (ev.error || ev.message) {
        const file = ev.filename || '';
        fail('Boot', ev.error || new Error(ev.message), file.split('/').slice(-2).join('/') + (ev.lineno ? ':' + ev.lineno : ''));
        if (!boot.domReady && /\/js\//.test(file) && !SECONDARY.test(file)) showFatal('Erro ao iniciar o simulador em ' + file.split('/').slice(-2).join('/') + ': ' + (ev.message || 'erro desconhecido') + '. Recarregue a página.');
      }
    }, true);
    root.addEventListener('unhandledrejection', (ev) => { fail('Async', ev.reason instanceof Error ? ev.reason : new Error(String(ev.reason)), 'promessa não tratada'); });
    root.addEventListener('DOMContentLoaded', () => { boot.domReady = true; });
  }

  root.DFS_SAFE = {
    isNum, num, pos, vecOk, quatOk, invalid, fail, run, text, fmt, scrub, stage, stats, showFatal, boot,
    get debug() { return debug; }, set debug(v) { debug = !!v; },
  };
})(typeof window !== 'undefined' ? window : globalThis);
