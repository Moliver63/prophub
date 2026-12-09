# Painel PTAX flutuante

Botão flutuante no canto da tela (todas as páginas, menos `/entrar` e `/convite`) que mostra o dólar PTAX com seta e cor de alta ou queda e abre um painel.

## O que o painel tem
- Moedas: USD, EUR, GBP, CHF, JPY, CAD, AUD.
- Preço de venda em destaque (compra ao lado), variação em R$ e % contra o dia anterior, com cor, seta e texto (a cor nunca é o único sinal).
- Gráfico interativo (toque, mouse ou setas do teclado) com períodos 7D, 1M, 3M, 6M e 1A, máxima, mínima, média e amplitude.
- **Consultar uma data**: PTAX de qualquer dia desde 03/01/2000. Fim de semana e feriado mostram o pregão anterior, com aviso, e comparam com o preço de hoje.
- Boletins do dia (abertura, intermediários, fechamento), conversor rápido (moeda para BRL e inverso), botão copiar.
- Atualiza a cada 60 s com o painel aberto e a cada 5 min fechado. O valor pisca em verde ou vermelho quando muda.
- Desktop: arrastável (duplo clique volta ao canto; a posição fica salva no navegador). Celular: abre como painel de baixo para cima.
- Acessível: foco entra no painel e volta ao botão com Esc, rótulos para leitor de tela, respeita `prefers-reduced-motion`.

## Dados
Fonte única: API Olinda PTAX do Banco Central (`CotacaoDolarPeriodo` e `CotacaoMoedaPeriodo`), cache de 15 min no servidor e, se o BCB cair, a última leitura conhecida. É referência oficial, não cotação comercial executável.

API (tRPC, pública): `public.ptaxPanel({symbol, days})` e `public.ptaxOn({symbol, date})`. Cálculos puros em `shared/ptaxstats.ts`.

Em desenvolvimento, `FX_REF_OVERRIDE="USD=5.40,EUR=5.85"` gera uma série sintética identificada na fonte. Nunca use em produção.
