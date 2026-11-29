/* DFS ATC — ponte opcional para IA online via backend próprio.
   O backend deve validar regras/estado; o navegador nunca recebe a chave do provedor. */
(() => {
  'use strict';
  const cfg = window.DFS_ATC_CONFIG || {};
  async function ask(text) {
    const endpoint = String(cfg.onlineEndpoint || '').trim();
    if (!endpoint) return null;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), cfg.requestTimeoutMs || 9000);
    try {
      const c = window.DFS_ATC_CORE;
      const response = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          text,
          language: 'pt-BR',
          simulationOnly: true,
          telemetry: c?.telemetry?.(),
          sector: c?.state?.sector,
          phase: c?.state?.phase,
          callsign: c?.state?.callsign,
          airport: c?.airport
        }),
        signal: controller.signal
      });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const data = await response.json();
      if (!data || typeof data.text !== 'string' || !data.text.trim()) throw new Error('Resposta inválida do servidor ATC');
      return data.text.trim().slice(0, 700);
    } finally { clearTimeout(timer); }
  }
  window.DFS_ATC_ONLINE = { ask, get configured() { return !!String(cfg.onlineEndpoint || '').trim(); } };
})();
