/* DFS ATC — configurações. Não coloque segredos/chaves de API neste arquivo. */
(() => {
  'use strict';
  window.DFS_ATC_CONFIG = Object.freeze({
    language: 'pt-BR',
    callsign: 'PT-DFS',
    airportFallback: 'AERÓDROMO DFS',
    // Endpoint opcional de um backend seu. Deve aceitar POST JSON e devolver
    // { text: "fala do controlador" }. Deixe vazio para usar somente o ATC local.
    onlineEndpoint: '',
    requestTimeoutMs: 9000,
    recognitionLang: 'pt-BR',
    autoOpenOnFlightStart: false,
    showOnMobile: true,
    radioClick: true,
    // Voz: deixe '' para escolha automática (prefere vozes Natural/Neural/Google).
    // Use window.DFS_ATC_VOICE.listVoices() no console para ver as disponíveis.
    voiceName: '',
    voiceRate: 1.02,
    // TTS neural por servidor (opcional): POST { text, language } -> áudio. Soa bem mais natural
    // e passa pelo filtro de rádio. Vazio = voz do navegador.
    ttsEndpoint: '',
    // true: o piloto precisa sintonizar o órgão certo (realista). false: a fala "Torre, ..." troca o canal sozinha.
    strictFrequency: true,
    // Ajustes opcionais do motor (veja o objeto T em atc-engine.js), ex.: atc: { unstableIas: 120 }
    atc: {},
    sectors: {
      ground: { name: 'SOLO', frequency: '121.900', voicePitch: 0.88, voiceRate: 0.94 },
      tower: { name: 'TORRE', frequency: '118.000', voicePitch: 1.02, voiceRate: 0.96 },
      approach: { name: 'APROXIMAÇÃO', frequency: '119.300', voicePitch: 1.12, voiceRate: 0.98 }
    }
  });
})();
