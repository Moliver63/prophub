# Mapa do site · Propósito Hub Financeiro

Ponto de partida de qualquer trabalho no Hub: o que existe, as regras de negócio, o que foi feito e o que falta.
**Regra (pedido do Michel em 28/12/2026): todo commit que mudar o Hub atualiza este mapa.** Detalhe técnico por sessão em SYSTEM_MEMORY.md; cada assunto tem seu documento em `docs/`.
Repositório público: aqui não entram dados de clientes, e-mails, CPF, percentuais reais, nomes de bancos parceiros, endereços de banco de dados nem segredos.

## Telas
Catálogo completo, com liga e desliga, em `shared/modules.ts` (tela Manutenção).

**Site público:** página inicial (Soluções, Para quem é), Abrir demanda `/demanda`, Acompanhar demanda `/acompanhar`, Programa de indicadores `/indicador`, Criar conta e entrar `/entrar`, Hub de câmbio do cliente `/hub`.

**Painel (CRM):** Início `/admin`, Dashboard Gestão, Base de Clientes, Pipeline, Notícias Mercado, Boletador, Câmbios Fechados, Demais operações, MFO Clientes, Financeiro, Partnership (só Master), Parceiros, Leads, Base e revisão (importação), Usuários (só Master), Hierarquia e vínculos (só Master), Manutenção (só Master).

**Painel (hub financeiro):** Painel do hub, Demandas, Fechamentos, Grupos de câmbio, Câmbio (hub), Instituições e parceiros, **Base de cálculo** (Master e quem ele autorizar), Alíquotas e comissões, Ecossistema, Indicadores, Caixa de e-mails (só Master), Integrações (só Master).

## Navegação por camadas (publicada em 30/12/2026, DESLIGADA)
**Versões:** 1.1 é o Hub sem camadas (código `6bbc0a4`); 1.2 é o Hub com camadas. Em Admin > Manutenção, o Master ativa a 1.2 e volta para a 1.1 no mesmo botão, sem publicar de novo e sem perder pedidos. Se o problema for na publicação, volta-se o site para o código `6bbc0a4`; a 1.2 não muda a estrutura do banco.
Pedido do Rodrigo: pessoa > família > produto. **Interruptor "Navegação por camadas (PF/PJ)" em Admin > Manutenção**, só do Master, desligado por padrão. Fica em `app_settings` (chave `layers`), sem migração, com quem mudou e quando na própria tela e na auditoria (`admin.layers.*`). `FEATURE_CAMADAS` é só o valor inicial: depois que o Master mexe, vale o que ele salvou. Desligado, o site fica como antes. Regras e listas em `shared/layers.ts`; produtos novos em `LAYERED_SERVICES` (`shared/catalog.ts`), fora de `SERVICES` para não aparecerem na página inicial, no rodapé nem nos Termos.
- **Abrir demanda:** começa pelo CPF ou CNPJ, com conferência dos dígitos (`shared/document.ts`, aceita CNPJ com letras), e a pessoa sai do número. Depois a família, depois só os produtos daquela pessoa. O pedido segue aceitando vários produtos. Nenhum produto de hoje sai: o "Crédito" atual aparece como "Outras linhas de crédito" (o código e o nome no pedido não mudam).
- **Crédito PF:** auto equity, home equity, crédito imobiliário, crédito pessoal. **Crédito PJ:** desconto de duplicatas, capital de giro, giro de estoque imobiliário, home equity. Campos e documentos próprios dos novos são opcionais.
- **Câmbio (nova consulta do Hub):** PF ou PJ antes do resto e os campos da demanda, opcionais. Ficam em `inquiries.params`, sem migração, fora das listas e do envio aos parceiros. A conta bancária não é pedida ali: segue no cadastro só do Master.
- **Consórcio:** categorias atuais mais "Implementos", com interruptor próprio do Master na mesma tela. `CONSORCIO_CATEGORIAS_EXTRA` dá o valor inicial dele e aceita outras categorias.
- **Pipeline:** filtro por pessoa, família e produto. A pessoa vem do CPF (11 dígitos) ou CNPJ (14): o do próprio pedido ou, sem ele, o do cliente de mesmo nome na Base de Clientes e no Hub (se o nome tiver CPF e CNPJ, não serve). Sem documento, vale PF ou PJ marcado no pedido. Sem nenhum dos dois: "Não informada". O nome nunca classifica, e o servidor devolve só PF ou PJ (`crm.pipePeople`).

## Regras de negócio
- **Perfis e logins** (EQUIPE_E_ACESSOS.md, HIERARQUIA.md): Master, Sócio, Assistente (chave `analista`), Assessor, Correspondente, Indicador e Cliente. Só o Master cria login, convida, aprova cadastro, muda perfil e desativa conta; ninguém muda o próprio perfil nem se desativa. Cadastro pelo site (inclusive Google) nasce Cliente aguardando aprovação. Indicador tem cadastro e contrato próprios. Matriz de permissões conferida em `server/tests/permissoes.snapshot.json`.
- **Câmbio** (FLUXO_CAMBIO.md): consulta automática (PTAX + condições da instituição), pedido manual à mesa, propostas com versões, aceite do cliente preso à versão, fechamento só quando a instituição confirma, liquidação separada, estorno só do Master. Motor único de conta em `shared/fxengine.ts`.
- **Custo do cliente:** valor convertido + IOF + IR (gross-up, 0/15/25%) + tarifas. IOF e IR vêm da tabela por finalidade em Alíquotas e comissões; nenhuma alíquota no código.
- **Resultado da casa:** spread (taxa ao cliente − taxa da instituição) × volume + tarifas repassadas; margens e comissões pelas regras de Alíquotas e comissões.
- **Base de cálculo** (BASE_CALCULO.md): torna editáveis os percentuais que o site já usa, com o valor de hoje como inicial: spread padrão da cotação automática (1%) e PTAX de referência (a do dia; D-1 como opção). A repartição (corte da instituição, imposto da casa, desconto-base, fatias, parceiros) é opcional e só informativa: guardada no fechamento quando completa, sem mudar receita nem custo. Histórico com antes e depois de cada campo.
- **Aprovação de cadastro e vínculo:** Master aprova o cliente e escolhe o assessor; o cadastro do cliente no hub é criado na aprovação.
- **Impostos e receita do câmbio**: IOF e IR por finalidade em Alíquotas e comissões (IR só na saída, pela maior entre taxa do cliente e PTAX de venda D-2); % do spread por banco na Base de cálculo define a receita; opção sem IOF/IR com motivo e enquadramento manual na consulta. Regras em FLUXO_CAMBIO.md.
- **Falta fazer** (`shared/pending.ts`): lista do Master no Início com o que falta para o câmbio operar (alíquotas, instituição ativa, cadastro no banco, instrução a confirmar, número da contratação, DI/DUIMP vencida, regra de comissão). Resumo por e-mail aos Masters: na hora, quando surge item novo (no máximo um por dia) e toda semana. Item novo entra em `PendingFacts` e `buildPending`.
- **Segurança** (SEGURANCA.md): limites por IP, upload verificado, documentos em armazenamento privado, links de uso único, auditoria das ações sensíveis.

## Feito (publicações recentes)
| Data | O quê | Commit |
|---|---|---|
| 23/12/2026 | Contrato de indicador dez/2026, Partnership, perfis e hierarquia | 02e511e |
| 26/12/2026 | Câmbio alinhado ao manual operacional v001, controle DI/DUIMP/DU-E | 42ee586 |
| 28/12/2026 | Base de cálculo editável, histórico, PTAX D-1 opcional, este mapa | ca6d180 |
| 28/12/2026 | Excluir câmbio (só Master), com confirmação e cópia na auditoria | 2440b23 |
| 28/12/2026 | Trava do IOF/IR na proposta e no fechamento, travas do lançamento à mão e do número do banco, e "Falta fazer" do Master no Início e por e-mail | ramo trava-iof-dez28 |
| 30/12/2026 | Versão 1.2: navegação por camadas, publicada desligada, com botão de voltar para a 1.1 | ramo camadas-pf-pj-30dez |

## Pendente
- **CPF ou CNPJ na abertura (camadas):** obrigatório por decisão do Michel em 30/12/2026, no padrão dos bancos; confirmar no parecer do Eduardo.
- **Camadas:** ativar só depois do parecer do Eduardo e do "pode implementar" do Michel. Com o Eduardo: campos e documentos obrigatórios de cada produto novo; se auto equity atende PJ; onde entram Capex, ACC, Finimp, 4131 e CPR (hoje em "Outras linhas de crédito"); se duplicatas é produto próprio ou FIDC. Com o Rodrigo: se "Implementos" é o mesmo que "Máquinas e equipamentos" e se "Serviço" continua; posição de Seguros, M&A e FIDC; se o cliente segue pedindo vários produtos juntos.
- **Camadas, técnico:** o painel mostra só o valor do primeiro produto do pedido; os produtos novos não estão na lista do lançamento de fechamento; revisar os Termos ao publicar.
- Gestão de câmbio: destino do restante da base, os demais percentuais da planilha de gestão sem explicação e o desconto em dobro do imposto em operações antigas; se a tarifa por instituição entra na repartição; se a comissão do parceiro passa a sair só da Base de cálculo (hoje sai de Alíquotas e comissões; não somar as duas).
- Regra de logins: auditoria das tentativas bloqueadas, regra de nível escrita no código e trava do último Master (ramo regra-logins-dez26, aguardando aprovação).
- Importação do CRM antigo (roda na máquina do Michel, com simulação antes e backup).
- Conferência das alíquotas de IOF pelo contador.
- Banco gratuito do Render vence em 08/01/2027: contratar plano pago ou fazer backup completo antes.
- Câmbio: o Master preencher o cadastro por banco e as instruções e ligar as travas; rodar os 12 cenários de homologação do manual.
