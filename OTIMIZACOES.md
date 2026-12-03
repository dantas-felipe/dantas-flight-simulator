# Relatório de otimização de desempenho — DFS / AeroExplore 3D

Data: 02/12/2026 · Escopo: `public/sim/` (o simulador); nenhuma mudança em `src/` (React/TanStack).

## Resultado resumido (medido no Chromium, qualidade Alta, mesma cena antes/depois)

| Cenário | Triângulos/quadro antes | depois | Redução |
|---|---|---|---|
| No solo (Caruaru), tempo limpo | 795.701 | 310.565 | −61% |
| No solo, nublado | 1.089.253 | 345.117 | −68% |
| Em voo (400 m AGL), limpo | 748.778 | 265.266 | −65% |
| Em voo, nublado | 1.042.330 | 310.010 | −70% |
| Voo rápido cruzando o mapa, limpo | 763.654 | 296.648 | −61% |
| Menu inicial (render do mundo) | ~1,04 M triângulos/quadro | **0** (não renderiza mais atrás do menu) | −100% |

Chamadas de desenho: 277 → 300 no solo (+8%, custo das células de casas/nuvens); 137 → 161 em voo. Em compensação cada chamada ficou bem mais barata.
Tempo de JavaScript por quadro: ~0,7–0,9 ms (inalterado: o gargalo do jogo é GPU, não CPU).
Qualidades Média e Baixa tiveram a mesma redução (~60%).

## O que foi feito

1. **Casas em células espaciais, com culling, LOD e sombra por distância** (`mundo/arvores-casas.js`, `principal/loop-principal.js`).
   Todas as ~3.800 casas do mundo eram 2 InstancedMesh gigantes: nunca saíam do frustum e eram desenhadas (e projetavam sombra) todo quadro.
   Agora: células de 1,5 km, cada uma com sua esfera de culling; casas só até 9 km; versão simples (16 tri em vez de 92/140) a partir de ~1,4 km; sombra só até 450 m.
2. **Parou de renderizar o mundo atrás do menu inicial** (`principal/loop-principal.js`). O `#start` é opaco; os 4 primeiros quadros ainda são desenhados (compilam shaders e sobem texturas), depois o render é pulado enquanto o menu estiver visível. Economiza GPU e bateria na tela inicial.
3. **Removido um 3º contexto WebGL escondido** (`menu/menu-aviao-3d.js`). O CSS escondia esse canvas para sempre, mas ele criava um renderizador com antialias, PMREM e desenhava a cada quadro. Fica o `window.DFS_MENU_CESSNA_LEGACY = true` para reativar.
4. **Correção de bug: nuvens cúmulos 3D nunca compilavam** (`mundo/arvores-casas.js`). `50000*2.2` vale `110000.00000000001` em JS, o que gerava `55000.00000000001.0` no GLSL (erro de compilação). Com tempo nublado, a geometria (~340 mil triângulos) era enviada à GPU e não aparecia. Corrigido com `toFixed(1)`.
   **Atenção:** os cúmulos passam a aparecer (é o comportamento que o código previa). Para manter o custo baixo, foram divididos em 64 células e só as que estão no campo de visão e dentro da névoa são desenhadas (≈ 4–13 células em vez de 64).
5. **Camadas de nuvens (shader)** (`clima/nuvens.js`): descarte antecipado quando a camada é transparente (fora da faixa de altitude / borda distante) e antes do 2º fbm nos pixels de céu limpo; camada com cobertura ~0 nem é desenhada.
6. **Árvores distantes**: copa de 20 → 8 triângulos (a mais de 1 km ocupa poucos pixels).
7. **Chuva**: removidas ~6.600 alocações de arrays por quadro (menos coletas de lixo → menos engasgos).
8. **Celulares**: orçamento de geração de terreno por quadro menor (2,5 ms em vez de 4 ms; 5 em vez de 8 parado) para reduzir micro-travadas; CSS `desempenho-toque.css` remove `backdrop-filter` dos painéis do HUD em telas de toque (o navegador refazia o desfoque a cada quadro sobre o canvas) e compensa com um pouco mais de opacidade; o menu inicial e a seleção de aeronave ficam iguais.
9. **Loop do controle de toque** só escreve no DOM quando o valor muda; `#cloudfx` com elemento em cache.
10. **Suporte a GLB comprimido (meshopt)** nos carregadores (`three-globals.js`, `inicializacao.js`, `frota.js`): permite trocar os aviões por versões comprimidas sem mexer no código (ver recomendações).

## O que NÃO foi alterado (de propósito)

Qualidade/escala de resolução, sombras, texturas, antialias, distância de névoa/visão, resolução do terreno, física e HUD continuam como estavam.
Continua valendo o comportamento "sem redução automática de qualidade".

## Limitações da medição

- Não existe GPU nem os GLBs dos aviões aqui (`cessna172.glb` 26 MB e `meridian.glb` 22 MB ficam no CDN da Lovable). Usei um avião-caixa de teste e o Chromium com renderização por software; por isso as comparações são de **triângulos e chamadas de desenho** (medidos pelo `renderer.info`) e de **tempo de JS**, não de FPS em GPU real. A redução de carga de vértices/sombra é proporcional ao ganho de FPS em GPUs limitadas por geometria (típico de celulares); o ganho exato depende do aparelho.
- Não foi possível rodar `bun test`/`lint`/`build` (sem instalação de pacotes). As mudanças estão só em arquivos estáticos de `public/sim/` e foram validadas por testes de navegador (menu → seleção → voo, 5 climas, emulação de celular, comparação visual de capturas: diferença média por pixel < 1,4/255, concentrada nas nuvens novas).
- Recomendo testar num celular real (Android médio) antes de publicar.

## Recomendações para os próximos passos (maior impacto restante)

1. **Comprimir os aviões** (48 MB no total): `npx gltfpack -i cessna172.glb -o cessna172.glb -cc -tc -si 0.7` (meshopt + KTX2/Basis). O jogo já aceita o resultado. Reduz o download de ~48 MB para poucos MB e a memória de vídeo.
2. **Texturas do aeroporto SNRU**: ~36 texturas 1024² (~150 MB de VRAM descomprimidas). Converter para KTX2 ou reduzir para 512 nas menores/dos hangares reduz a pressão de memória em celulares.
3. **Três.js r160 → versão atual** (reverse depth buffer): permitiria trocar o `logarithmicDepthBuffer` (que desliga o early-Z e pesa em GPUs móveis) por depth reverso sem z-fighting.
4. **Terreno**: cada nó é uma malha própria (~160 chamadas de desenho); agrupar/instanciar reduziria chamadas de CPU.
5. **Service worker** (o `sw.js` não veio no pacote): cache offline dos ~5 MB de assets.
6. Opcional: resolução dinâmica **opt-in** (hoje removida de propósito) como "Auto" no menu de gráficos para celulares fracos.
7. Aviso pré-existente (não alterado): `DFS_STAT` loga `TypeError ... hG` no menu, antes de existir posição do avião (o wrapper de proteção já trata).

---

## Adendo (02/12/2026) — clima real onde o avião estiver

O modo de clima real já existia (`assets/weather.js`, Open-Meteo, consulta a posição do avião a cada 10 min ou a cada 25 km), mas **nunca era aplicado**: `menu/nome-piloto-e-clima.js` e `atc/atc-world.js` embrulham `DFS_WX_SET` e o setter do primeiro re-embrulhava o wrapper do segundo, gerando recursão infinita (`RangeError`, engolido por um `.catch`). Só o texto do chip do menu atualizava; o céu seguia no tempo sorteado.
Correção em `nome-piloto-e-clima.js` (reatribuições posteriores não são mais re-embrulhadas) e nova tentativa após falha de rede em 20 s (antes 60 s).
Testado com resposta simulada: chuva (código 63, 3 mm/h, visibilidade 4,5 km) → chuva ativa, 100% de nuvens, vento 140°/9 kt; depois céu limpo → chuva some.
