# Hierarquia e vínculo de clientes (tela Hierarquia e vínculos, só Master)

Pedido do Michel em 23/12/2026: perfis novos (correspondente e sócio), analista renomeado para assistente, cada cliente vinculado a um assessor pelo Master, opção de promover usuários e um mapa da hierarquia a partir do Master.

## Mapa da hierarquia
- `/admin/hierarquia`. Níveis numerados do Master para baixo, com as pessoas de cada nível e, para assessor e correspondente, o tamanho da carteira. Cliente e indicador aparecem só com a contagem.
- A ordem abaixo do Master é configurável e fica em `app_settings` (chave `hierarquia`). Duas ordens prontas em `shared/hierarchy.ts` (`HIERARCHY_PRESETS`):
  - Comercial (padrão, escolhida pelo Michel em 23/12/2026): Master > Sócio > Assessor > Assistente > Correspondente > Indicador > Cliente.
  - Pelo acesso no sistema: Master > Sócio > Assistente > Assessor > Correspondente > Indicador > Cliente.
- A ordem organiza o mapa. Ela não muda permissões: o acesso continua vindo do perfil de cada pessoa.
- Auditoria: `admin.hierarchy.order`.

## Vínculo cliente → assessor
- Usa a coluna que já existia, `hub_clients.advisor_id`, a mesma que dá ao assessor acesso à carteira. Nenhuma tabela nova.
- Só o Master vincula (`hierarchy.link`, e `hub.assignAdvisor` passou de equipe para só Master, com checagem do assessor). Só assessor ativo e aprovado recebe clientes.
- Na aprovação de um cadastro de cliente, o Master escolhe o assessor. Se existe assessor ativo, a aprovação sem assessor é recusada. Sem nenhum assessor ativo, o cliente entra sem vínculo e aparece na lista da tela.
- Conta de cliente sem cadastro no hub ganha um no vínculo. Cadastro feito pela equipe com o mesmo e-mail e ainda sem conta recebe o vínculo sem trocar de dono.
- O assessor recebe e-mail ao ganhar um cliente. Auditoria: `client.advisor.link` e `client.advisor.unlink`.

## Rodízio automático (catraca)
- Pronto em `shared/hierarchy.ts` (`nextInRotation`: próximo assessor por ordem de cadastro, voltando ao primeiro) e desligado (`ROTATION_AVAILABLE = false`). Mesmo gravado como rodízio, o modo lido é manual.
- Para ligar: decidir com o Michel quando o rodízio age (aprovação, primeiro acesso), virar a chave e mostrar a opção na tela.

## O que o Sócio não vê (pedido do Michel em 23/12/2026)
- O Sócio tem o acesso do Assistente e nada do Master. Toda rota exclusiva do Master usa `masterProcedure` (perfil `master`), e o menu esconde as abas do Master (`isMaster`).
- Fica de fora para o Sócio: Usuários e aprovações, Hierarquia e vínculos, Manutenção, Partnership, Caixa de e-mails, Integrações e chaves, conexão de instituições por API, configuração dos grupos de WhatsApp, e-mail para parceiros, pagamento de comissões e exclusão na Base CRM. São 69 rotas, conferidas na matriz `server/tests/permissoes.snapshot.json` (coluna do sócio igual à do assistente).
- Ao juntar o ramo cambio-manual-operacional, conferir que as partes exclusivas do Master dele também recusam o Sócio.
