# Base de cálculo do câmbio (ramo base-calculo-dez26)

Pedido de 28/12/2026: tirar os percentuais de repartição do código e da planilha de gestão e colocar numa tela do admin, onde o Master e quem ele autorizar preenchem. Nenhum percentual real fica no repositório: os valores vivem só no banco.

## Tela
**Admin > Hub financeiro > Base de cálculo** (`/admin/base-calculo`, `client/src/pages/admin/CalcBase.tsx`). Só o Master e a pessoa da equipe liberada por ele (coluna `users.can_edit_calc_base`, marcada na própria tela, seção "Quem pode ver e editar").

Campos:
- **PTAX de referência**: D-1 (fechamento do dia útil anterior, padrão) ou a mais recente do dia. Vale para a consulta automática e o pedido manual.
- **Imposto da casa (%)**: sobre a receita da casa. Sem padrão (o contador confirma a alíquota).
- **Desconto-base (%)**: tirado do lucro da casa antes das fatias.
- **Fatia 1 e Fatia 2 (%)**, com nome editável, e a **partilha da fatia 2** entre sócios (soma 100%).
- **Por instituição**: % sobre o spread (parte que a instituição repassa à casa) e tarifa em reais (guardada; ainda não entra na conta).
- **Por parceiro comercial**: % sobre a base e retenção (%).

## Conta (`shared/calcbase.ts`, `calcSplit`)
- spread = (taxa ao cliente − taxa da instituição) × volume (o mesmo `spreadRevenue` do motor)
- lucro da casa = spread × % da instituição × (1 − imposto da casa)
- base = lucro da casa × (1 − desconto-base)
- fatia 1 = base × %; fatia 2 = base × %, dividida pela partilha
- comissão do parceiro = base × % do parceiro, menos a retenção
- restante = base − fatias − comissão bruta do parceiro (destino a confirmar)

Campo obrigatório vazio **não usa padrão**: a repartição não é calculada e o aviso diz o que falta. O fechamento continua sendo registrado (receita, margens e comissões de `commission_rules` como antes), com o aviso no retorno para a equipe. O custo do cliente (IOF, IR, tarifas) não muda.

## Histórico e versões
- A base fica em `app_settings` (chave `calc_base`, com número de versão).
- Cada gravação entra em `calc_base_history` (versão, quem, quando, antes e depois de cada campo, foto completa) e no `audit_log` (`calc_base.save`).
- Gravação com versão desatualizada é recusada (duas pessoas editando ao mesmo tempo).
- O fechamento guarda a repartição e os percentuais usados em `closings.economics.calcSplit` (com a versão da base). Mudança posterior vale só para operações novas.

## Outras mudanças
- Spread vazio no cadastro da instituição não vira mais 1%: a simulação automática daquela instituição é pulada com o motivo.
- PTAX D-1 (`getReferenceQuote` em `server/_core/integrations/ptax.ts`), com cache próprio (`USD@D1`). A data é a de Brasília.

## Migração
`0024_base_calculo.sql`, só adiciona (tabela `calc_base_history` e coluna `users.can_edit_calc_base`). Roda sozinha no boot: fazer backup antes do deploy.

## Pendente (gestão de câmbio)
- Destino do restante da base e partilha da fatia 2 entre sócios.
- Os demais percentuais da planilha de gestão que ainda não têm explicação.
- Desconto em dobro do imposto em operações antigas da planilha.
- Se a tarifa por instituição desconta do lucro da casa.
- Se a comissão do parceiro passa a sair só daqui (hoje o fechamento também gera comissão pelas regras de Alíquotas e comissões; não somar as duas).
