/* DFS ATC — configurações. Não coloque segredos/chaves de API neste arquivo. */
(() => {
  'use strict';
  window.DFS_ATC_CONFIG = Object.freeze({
    language: 'pt-BR',
    callsign: 'PT-DFS',
    aircraftType: 'Cessna 172',
    airportFallback: 'AERÓDROMO DFS',
    // Endpoint opcional de um backend seu. Deve aceitar POST JSON e devolver
    // { text: "fala do controlador" }. Deixe vazio para usar somente o ATC local.
    onlineEndpoint: '',
    requestTimeoutMs: 9000,
    recognitionLang: 'pt-BR',
    autoOpenOnFlightStart: false,
    showOnMobile: true,

    /* ---------- Voz ---------- */
    radioClick: true,        // clique de PTT no início/fim de cada transmissão
    radioNoise: true,        // chiado de fundo (squelch) enquanto o rádio transmite
    radioNoiseLevel: 0.012,  // 0..0.05
    // Deixe '' para escolha automática (prefere vozes Natural/Neural/Online/Google).
    // Use window.DFS_ATC_VOICE.listVoices() no console para ver as disponíveis.
    voiceName: '',
    voiceRate: 1.06,         // controlador fala mais rápido que um TTS padrão
    // TTS neural por servidor (opcional): POST { text, language, role } -> áudio.
    // Soa bem mais natural e passa pelo filtro de rádio. Vazio = voz do navegador.
    ttsEndpoint: '',

    /* ---------- Procedimento ---------- */
    // true: o piloto precisa sintonizar o órgão certo (realista). false: a fala "Torre, ..." troca o canal sozinha.
    strictFrequency: true,
    // Padrões dos botões do painel (o jogador pode mudar no painel):
    autoTune: true,          // após cotejar "contate Torre 118,0", o rádio muda de frequência sozinho
    autoReadback: false,     // cotejamento automático (o piloto lê de volta sozinho)
    speakPilot: true,        // os pedidos por botão são "falados" com voz de piloto
    // Ajustes opcionais do motor (veja o objeto T em atc-engine.js), ex.: atc: { unstableIas: 120 }
    atc: {},
    sectors: {
      ground:   { name: 'SOLO',        frequency: '121.900', voicePitch: 0.90, voiceRate: 0.00 },
      tower:    { name: 'TORRE',       frequency: '118.000', voicePitch: 1.00, voiceRate: 0.00 },
      approach: { name: 'APROXIMAÇÃO', frequency: '119.300', voicePitch: 1.08, voiceRate: 0.02 },
      atis:     { name: 'ATIS',        frequency: '127.650', voicePitch: 0.96, voiceRate: -0.06 }
    }
  });
})();
