# Motor do Cessna 172 (V12.2) — modelo, controles e calibração

O C172 agora tem um motor Lycoming IO-360-L2A (180 hp @ 2700 rpm) com hélice de passo fixo, resolvido em `public/sim/js/aviao/motor.js`.
O modelo antigo continua disponível: abra o jogo com `?motor=classico` (ou `DFS_ENGINE.setLegacy(true)` no console) para comparar.
O Meridian (turboprop) não mudou.

## Controles
| O que | Como |
|---|---|
| Mistura | Menu **SYSTEMS › ENGINE › MISTURA** (clique e arraste para cima/baixo, ou roda do mouse) · teclas `.` enriquece e `,` empobrece (segure; ≈3 s de curso) |
| Magnetos | **SYSTEMS › ENGINE › MAGNETOS**: cada toque avança OFF → R → L → BOTH |
| Instrumentos | Painel de informações (tecla `U`): seção **MOTOR** com RPM, MAP, consumo (L/h e gph), EGT/CHT (°F), mistura e magnetos |
| Cockpit 3D | A manete de mistura do modelo 3D acompanha a alavanca |

Estado inicial (e ao reiniciar): mistura cheia-rica, magnetos em BOTH — o procedimento de partida de antes (segurar `I`) continua igual.
Magnetos em OFF, mistura em corte ou tanque vazio impedem a partida e param o motor em voo, com aviso na tela.

## O que o modelo faz
- **RPM** vem do equilíbrio de torque motor × hélice (inércia 1 kg·m²): ~2345 rpm estático, ~2420 na subida a 75 kt, ~2600 no cruzeiro, sobe em mergulho. Marcha lenta ≈ 690 rpm.
- **Hélice** com CT(J) e CP(J) (J = V/nD): empuxo e arrasto de moinho saem do mesmo modelo (antes o empuxo usava um RPM irreal de 2700).
- **Potência** ∝ pressão ambiente × rpm: cai com a altitude e com o calor. Plena potência a 8000 ft ≈ 62% (cheia-rica) ou ≈ 70% (mistura ideal).
- **Mistura**: relação combustível/ar φ. Cheia-rica = potência máxima ao nível do mar, mas fica rica demais com a altitude. Pico de EGT com a alavanca perto de 75–80%. Abaixo de ~35% o motor para (pobre demais); em corte, para.
- **Magnetos**: R ou L = queda de ~60–80 rpm em 1800 rpm (limite do POH: 150 rpm, diferença máxima 50 rpm) e marcha irregular. OFF para o motor.
- **Consumo** = vazão de ar × φ: plena potência rico ≈ 14 gph, ~70% rico ≈ 10 gph, empobrecido ≈ 8 gph, marcha lenta ≈ 1,1 gph.
- **EGT/CHT**: EGT com pico perto da mistura estequiométrica; CHT sobe com potência alta, mistura pobre e pouca ventilação (motor em solo).
- **Hélice em moinho** (motor parado em voo): ≈ 880 rpm a 75 kt, freia o avião (≈ 175 N a 75 kt).

## O que muda no voo (nível do mar, 1043 kg, polar do simulador)
| | Antes | Agora | Real (C172S) |
|---|---|---|---|
| Velocidade máx. em nível | 136 kt (2700 rpm) | 126 kt (2664 rpm) | ≈ 125 kt |
| Manete 70% | 84 kt | 103 kt (2217 rpm) | ≈ 105–110 kt a 2300 rpm |
| Manete 50% | não sustenta nível | 82 kt (1856 rpm) | — |
| Subida a 74 KIAS, plena | 1194 ft/min | 1015 ft/min | 730–830 ft/min |
| Empuxo na aproximação (65 kt) | manete ≈ 0,4–0,5 | manete ≈ 0,2 (≈ 1350 rpm) | ≈ 1500 rpm |
| Consumo plena potência | 10,1 gph | 14,1 gph | 14–17 gph |
| Consumo 70% (rico / empobrecido) | 7,4 gph | 9,9 / 8,3 gph | ≈ 10 / ≈ 8,5 gph |
| Autonomia em cruzeiro (tanque cheio) | 7,1 h | 5,3 h rico / 6,4 h empobrecido | ≈ 5,3 / 6,4 h |

Em outras palavras: a manete agora responde como a do avião real. Em potência parcial há muito mais empuxo do que antes (o modelo antigo
dava quase nenhum empuxo abaixo de 70%), então a aproximação pede manete bem mais baixa.
A razão de subida segue acima do POH porque o **arrasto aerodinâmico** do simulador (polar CD0 0,031, K 0,0568) é um pouco otimista — não foi alterado.

## Calibração e testes
Os coeficientes da hélice (`PROP172` em `motor.js`) foram ajustados por mínimos quadrados a: RPM estático 2345, subida 2430, cruzeiro 2570–2600,
eficiência da hélice ≤ 0,82, empuxo estático ≈ 2400 N, marcha lenta ≈ 700 rpm e moinho 800–900 rpm a 75 kt.
Constantes do motor em `ENG172`; curva potência × mistura em `MIX_TABLE`. `DFS_ENGINE.c172` expõe as funções internas para testes no console.

## Limites conhecidos (próximos passos possíveis)
- Seletor/bomba de combustível e falhas aleatórias (motor, vácuo, alternador) ainda não existem.
- O consumo realista é ~40% maior em potência alta que o anterior (o novo é o que bate com o POH); para voltar ao antigo basta `?motor=classico`.
