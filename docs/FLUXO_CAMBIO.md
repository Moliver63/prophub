# Fluxo de câmbio PF e PJ × manual operacional

Referência: *Manual Operacional e de Governança · Câmbio PF e PJ*, versão 001, data-base 22/12/2026, **minuta em validação** (Head de Câmbio, Backoffice, Compliance, Financeiro, Sistema e Gestão ainda não deram parecer). O manual pede homologação antes de automatizar (item 14). Por isso este ramo trata o manual como regra de operação, mas tudo que depende de banco, contrato ou parecer fiscal fica parametrizável ou fora, com o motivo abaixo.

## Etapa por etapa

| Etapa do manual | Antes | Agora |
|---|---|---|
| 01 Demanda (3.2) | Perfil PF/PJ e serviços; nada sobre a operação em si | Câmbio pede sentido (ingresso ou remessa), **finalidade real (obrigatória)**, moeda e volume, país e contraparte, data prevista; PF informa residência fiscal se não for o Brasil |
| 02 Checklist PF (3.3) | Conta de energia, RG/CNH, procurações, DIRPF, CBE, KYC | Comprovante de residência ou equivalente aceito pelo banco, DIRPF do exercício pertinente, origem patrimonial conforme risco, complementos por finalidade; CBE sem a limitação antiga (EUA e 2023) |
| 02 Checklist PJ (3.4) | Contrato social, endereços, RG, faturamento, BP/DRE, KYC | Estatuto, atas e beneficiários finais, organograma quando pedido, procurações e poderes, BP/DRE do último exercício, complementos por natureza (invoice, BL/AWB, DI/DUIMP, DU-E, NBS, SCE…) |
| Status do item (3.4) | Pendente, recebido, conferido, recusado | + **Em análise** e **Dispensado pelo banco** (só com motivo e evidência; o servidor recusa sem). Item obrigatório pendente continua tirando a demanda de "pronta" |
| 03 Aprovação bancária (3.5, Gate 1) | Não existe | Cadastro do cliente **por instituição** (aguardando documentos, em análise no banco, pendência cadastral, aprovado, recusado), com protocolo, limite e moeda, validade, finalidades aprovadas e representante autorizado. Só o Master grava. Aprovar exige representante. Aprovação em um banco não vale para outro |
| 04 Instruções bancárias | Não existe | Remessa (beneficiário, país, banco, IBAN ou conta, SWIFT, routing, intermediário, OUR/SHA/BEN) e ingresso (pagador e instrução do banco recebedor), por cliente e instituição. Nunca se editam: troca é instrução nova, que só vale confirmada por canal já conhecido, por um Master que não a registrou; a anterior fica como substituída. Conta inteira só para o Master; auditoria sem dado bancário |
| 05 Grupo de WhatsApp | Criado na liquidação | Criado no fechamento com a instituição, junto com Câmbios Fechados (pedido de 17/12: grupo no fechamento). O manual cria o grupo antes da cotação, para assessoria: em aberto |
| 06 Cotação e aceite (7.1 a 7.3) | Versões, validade, custo e margem ocultos do cliente, confirmação só pelo cliente | Já batia. Agora a proposta firme exige o **enquadramento** (código BCB, anexo, versão do catálogo) e o resumo diz "sujeita a alteração até a confirmação da instituição" |
| 05 Enquadramento (5.1 a 5.4) | Só "finalidade" em texto livre | Catálogo em `shared/fxnature.ts`: Anexo III (10 códigos, até US$ 50 mil inclusive), Anexo IV (95 códigos, acima), Anexos VI e VII. Anexo IV abaixo do limite só com pedido do cliente e concordância do banco. Em dólar, o equivalente é o próprio valor. Casos especiais (91992, 12186, 46150) pedem a validação registrada |
| 07 Fechamento confirmado (8) | "Marcar contratada" sem referência; fechamento só na liquidação | **Registrar fechamento da instituição**: exige o aceite do cliente na versão vigente, a referência da contratação (ou provisória, trocada depois) e o enquadramento. Gera nesse momento a linha em Câmbios Fechados, a receita prevista, as comissões e o grupo. Chave instituição + referência impede duplicar |
| Não executada (7.3) | Só cancelar | **Instituição não executou**: sem fechamento nem receita; nova proposta e nova confirmação do cliente |
| 08 E-mail formal | Não existe | **Fora** de propósito: o manual proíbe envio automático antes da homologação |
| 09 Liquidação (Gate 3) | Gerava o fechamento | Trilha própria: grava a data, não recria receita e avisa que não encerra pendências de DI/DUIMP/DU-E. Operações fechadas antes desta versão (sem data de execução) ainda recebem o fechamento na liquidação |
| Cancelamento (11.2) | Cancelava; depois da liquidação não podia | Depois do fechamento, cancelar é **estorno**: só o Master, com motivo; o fechamento fica registrado, sai do faturamento e as comissões não pagas são canceladas |
| 10 DI/DUIMP/DU-E | Não existe | Controle manual: documento por cliente (DI, DUIMP ou DU-E, número lançado à mão, valor elegível, versão), vínculo N:N com saldo e parcela, pendência com os estados do manual (vencido é calculado pelo prazo), evidência obrigatória para baixar, entrega ao banco com protocolo, estorno de vínculo só do Master com motivo, histórico com antes e depois. Pendência aberta sozinha no fechamento de natureza 12xxx. Relatório no painel do câmbio. Sem integração com o Portal Único |
| 11 Câmbios Fechados | Uma linha por fechamento | Já batia; a linha entra no fechamento com a instituição |
| 12 Financeiro | Receita = spread + tarifas repassadas | Mantido e marcado como **receita prevista**. A regra do manual (receita pelo acordo e demonstrativo do banco, repasses por contrato) está em aberto |

## Travas do fechamento (Master liga e desliga)
Na tela da consulta, "Cadastro na instituição e instruções bancárias": **trava do cadastro** (Gate 1: aprovado, dentro da validade, com representante e, na mesma moeda, dentro do limite) e **trava da instrução** (instrução confirmada do mesmo sentido para a instituição). **Trava do IOF/IR** (cenário 11 do manual): sem alíquota ativa para a finalidade e o sentido, ou com alíquota diferente da tabela, a proposta não sai e o fechamento é recusado. O Boletador é só simulador e segue aceitando IOF digitado. A do IOF/IR nasce **ligada** (o Master pode desligar); cadastro e instrução começam **desligadas**, para não parar operação enquanto os cadastros não forem preenchidos; ligadas, o fechamento é recusado com o motivo. Nenhum banco, limite ou prazo vem do código. Gravadas em `app_settings` (`fx_rules`).

**Trava do lançamento à mão** (nasce ligada): câmbio fechado registrado em Fechamentos, ou criado/alterado em Câmbios da Base CRM, não passa por aceite, cadastro nem alíquota. Por isso só o Master faz, com motivo (mínimo de 10 caracteres). A auditoria guarda o motivo e, na Base CRM, o valor de antes e o de depois. Linha sem data (em negociação), originador, tipo e os outros produtos seguem livres para a equipe. **Trava do número do banco** (nasce ligada): a operação pode fechar com referência provisória, mas só liquida com o número dado pelo banco. O mesmo número não entra em duas operações do mesmo banco, nem em gravação simultânea.

## Impostos, spread e enquadramento (respostas da operação, 29/12/2026)
- **IR só na saída (remessa)**: a base usa a maior entre a taxa final do cliente, já com spread, e a PTAX de venda de D-2 (`irBaseRate` em `shared/fxengine.ts`). D-2 é o penúltimo dia com boletim do Banco Central antes de hoje (`getPtaxD2`), então feriado não conta. Sem a PTAX de D-2 a conta com IR é recusada. Valor convertido e IOF seguem a taxa do cliente. O IR aceito fica congelado na proposta; se no fechamento a D-2 mudar o valor, a equipe recebe um aviso.
- **Entrada (recebimento)**: não existe IR. Desconta só o IOF. Alíquota ou proposta de entrada com IR é recusada.
- **IOF e IR são impostos definidos em lei pela natureza** (tabela por finalidade). Não dependem do banco nem do spread.
- **% do spread por banco** (Base de cálculo, por instituição): é a remuneração da Propósito. Receita de spread = spread total × %. Vale para propostas e fechamentos novos, e o % da proposta aceita fica congelado. Sem percentual cadastrado, a receita mostra o spread inteiro e a tela avisa. Margem e comissões partem dessa receita. Os percentuais reais ficam só no banco de dados.
- **Operação sem IOF e/ou sem IR**: marcação explícita na proposta, com motivo (mínimo de 10 caracteres), gravada em `proposal_versions.tax_exempt` (migração 0025, aditiva) e na auditoria. O imposto não marcado continua vindo da tabela pela trava fiscal.
- **Enquadramento não corriqueiro**: inserido à mão (código e descrição como o banco informou), editável na proposta e depois do fechamento (`hub.saveNature`), com antes e depois na auditoria. Não muda valores.
- Não há regra por faixa de valor interna das instituições. O limite de US$ 50 mil é outro: separa os Anexos III e IV da Resolução BCB 277/2022.

## Ficou de fora (e por quê)
- **Integração do DI/DUIMP/DU-E com o Portal Único** e prazo padrão por banco (15.1): o controle é manual, o prazo de cada pendência é combinado e lançado à mão.
- **E-mail formal automático** no fechamento: proibido antes da homologação (8).
- **Receita pelo demonstrativo do banco, repasses por contrato congelados e conciliação** (12): depende do Financeiro e da base de comissão (resultado líquido × margem operacional), que segue em aberto.
- **Tributação com norma, artigo e vigência por regra** (6): as alíquotas já vivem em tabela editável por finalidade; falta o parecer do fiscal para o catálogo completo.
- **Pipeline com os 12 status do manual** (11.1): a Base CRM usa as etapas da planilha antiga; trocar mexe nos relatórios.

## Onde está no código
- Regras puras: `shared/fxnature.ts` (testes em `shared/fxnature.test.ts`), checklist e status em `shared/catalog.ts`, estados em `shared/products.ts`.
- Cadastro por instituição e instruções: regras em `shared/fxbank.ts` (testes em `shared/fxbank.test.ts`), serviço em `server/_core/hub/bank.ts`, tela `BankPanel` em `client/src/pages/hub/Manual.tsx`, testes em `server/tests/banco.test.ts`. Migração 0022 (aditiva): `fx_bank_approvals`, `fx_bank_instructions`.
- Fluxo: `server/_core/hub/proposals.ts` (`closeWithInstitution`, `setBankReference`, `settle`, `moveOperation`), rotas em `server/_core/hub/router.ts` (`hub.advance`, `hub.setBankReference`).
- Telas: `client/src/pages/hub/Manual.tsx` (enquadramento, fechamento, liquidação, estorno), `client/src/pages/admin/DemandDetail.tsx` (em análise, dispensa).
- Migração 0021 (aditiva): `operations.bank_reference`, `bank_reference_temp`, `executed_at`, `settled_at`, `nature`; `proposal_versions.nature`.
