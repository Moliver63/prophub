# Base de cálculo do câmbio (ramo base-calculo-dez26)

Pedido de 28/12/2026: **manter a conta de hoje e só tornar editáveis os percentuais**. Nenhum percentual real fica no repositório: os valores vivem só no banco.

## Tela
**Admin > Hub financeiro > Base de cálculo** (`/admin/base-calculo`, `client/src/pages/admin/CalcBase.tsx`). Só o Master e a pessoa da equipe liberada por ele (coluna `users.can_edit_calc_base`, marcada na própria tela, seção "Quem pode ver e editar").

### Usado hoje na cotação (a conta do site)
- **Spread padrão sobre a PTAX (%)**: vale na cotação automática para a instituição sem spread próprio no cadastro. Vem preenchido com o valor de hoje (1%); campo vazio também vale 1%.
- **PTAX de referência**: a mais recente do dia (como hoje, padrão) ou a de fechamento do dia útil anterior (D-1, opção).

### Repartição (opcional, só informação)
- Imposto da casa, desconto-base, fatia 1, fatia 2 com a partilha entre sócios, % de cada instituição sobre o spread e tarifa, % e retenção de cada parceiro comercial.
- Conta (`shared/calcbase.ts`, `calcSplit`): lucro da casa = spread × % da instituição × (1 − imposto); base = lucro × (1 − desconto-base); fatias e comissão do parceiro saem da base; a comissão desconta a retenção.
- Com tudo preenchido, o fechamento guarda a repartição em `closings.economics.calcSplit`, com os percentuais e a versão usados. Incompleta, fica marcada como incompleta, **sem travar e sem aviso**. Não muda a receita, as margens nem as comissões do fechamento.
- **Exceção desde 29/12/2026**: o % sobre o spread de cada instituição define a receita de spread das propostas e dos fechamentos novos (ver FLUXO_CAMBIO.md). O resto da repartição continua só informativo.

## Histórico e versões
- A base fica em `app_settings` (chave `calc_base`, com número de versão).
- Cada gravação entra em `calc_base_history` (versão, quem, quando, antes e depois de cada campo, foto completa) e no `audit_log` (`calc_base.save`).
- Gravação com versão desatualizada é recusada (duas pessoas editando ao mesmo tempo).

## Migração
`0024_base_calculo.sql`, só adiciona (tabela `calc_base_history` e coluna `users.can_edit_calc_base`). Roda sozinha no boot.

## Testes
`shared/calcbase.test.ts` e `server/tests/basecalculo.test.ts`: conta da repartição, permissões, histórico, conflito de versão, fechamento igual ao de antes com a base vazia, spread padrão de 1% na cotação automática e troca pelo valor da base.

## Pendente (gestão de câmbio)
- Destino do restante da base e partilha da fatia 2 entre sócios.
- Os demais percentuais da planilha de gestão que ainda não têm explicação.
- Desconto em dobro do imposto em operações antigas da planilha.
- Se a tarifa por instituição entra na repartição.
- Se a comissão do parceiro passa a sair só desta tela (hoje sai das regras de Alíquotas e comissões; não somar as duas).
