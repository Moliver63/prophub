# Partnership dos sócios (aba Partnership, só Master)

Fonte das regras: apresentação interna "Evolução 2S2023 a 2S2026 Partnership Propósito Partners" (dez/2026). O PDF "Evolução do Partnership" é uma versão editada dela e cita um "Contrato de Partnership (2025)" que não está no projeto.

## O que está no código (`shared/partnership.ts`)
- Comissão por operação: produtos (câmbio, derivativos, crédito, seguros, investimentos, consórcios) 35% originador, 30% gestor, 35% Grupo; consultoria e M&A 20/45/35.
- Distribuição: mensal desproporcional a originador e gestor; semestral (janeiro e julho) 50% por resultado e 50% por participação; dividendos líquidos de imposto; reserva de 6 meses de custo fixo com Capex. Pró-labore só para sócio que não gera receita.
- Scorecard: pesos 50% própria área, 30% demais áreas, 20% pares. Ratings 1 a 6 e encaminhamentos. Rating 4 por quatro semestres seguidos vira 5; rating 5 inicia redução e saída; rating 6 é a janela de 6 meses do sócio novo; ratings 1 e 2 recorrentes abrem análise de aumento de participação.
- Leitura da tabela colada (tabulação ou ponto e vírgula), contagem por faixa e alertas pelas regras. Os alertas não decidem nada.

## O que fica no banco
`app_settings` chave `partnership`: `{ ratings: { semesters, partners[{name, ratings}] }, capital: { columns, rows[{holder, values}] } }`. Nomes, ratings e participações de pessoas não vão para o Git (mesma regra da Base CRM). Auditoria grava só contagens.

## Divergência conhecida
A contagem por faixa do slide 08 do PDF não bate com a tabela por sócio do PowerPoint a partir de 1S2025 (o PowerPoint tem rating 5 em 1S2025 e dois em 2S2026; o PDF diz zero). A tela conta a partir da tabela colada.

## Ainda não ligado
A divisão originador/gestor/Grupo é só referência. As comissões do Hub continuam vindo de `commission_rules` (indicador e parceiro comercial). Levar a divisão para o fechamento exige decidir a base (receita, margem ou resultado líquido) e quem é originador e gestor em cada operação.
