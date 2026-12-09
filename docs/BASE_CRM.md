# Base CRM (importada do CRM de gestão da Propósito)

Telas em **Admin > Base CRM** (`/admin/crm/<aba>`): Metas e resultados, Base de clientes, Pipeline (quadro e lista), Câmbios fechados, Demais operações, MFO clientes, Financeiro, Parceiros, Leads e Importar base (só Master). Código em `client/src/pages/admin/Crm.tsx`, API em `server/_core/crm/router.ts` (`crm.*`, equipe autenticada).

## Importação (Admin > Base CRM > Importar base)
Quem importa: o **Master** sempre. O **analista** só depois que o Master liberar em **Equipe e acessos** (coluna "Importar base"). Sem permissão, a aba mostra o aviso e as rotas respondem 403. Rebaixar o perfil tira a permissão. Auditoria: `user.import.grant` e `user.import.revoke`. Regra em `canImportCrm` (`shared/staff.ts`), coluna `users.can_import` (migração 0007).
Duas entradas, com prévia e dois modos:
- **Planilha .xlsx por aba** (`POST /api/admin/crm-sheet`, `step=headers|preview|commit`): lê a primeira aba (até 20 mil linhas), sugere o mapeamento das colunas pelo título, converte data e número em formato brasileiro e **simula antes de gravar** (novos, atualizados, sem mudança, removidos, com erro e a linha de cada erro). Tipos: clientes, leads, câmbios, demais operações, pipeline, parceiros B2B. Colunas por tipo em `shared/crmsheet.ts`.
- **Arquivo completo do CRM** (`POST /api/admin/crm-import`): HTML ou JSON de origem.
- **Acrescentar e atualizar** (padrão): cada linha é casada com o registro existente pela identidade (CPF/CNPJ, e-mail, ou nome+produto+data, conforme o tipo). Atualiza só os campos preenchidos, nunca zera campo vazio, insere o novo e não apaga nada. Linhas repetidas legítimas não se fundem.
- **Substituir tudo**: apaga os registros do tipo e grava só o arquivo. Pede confirmação.
- Metas, financeiro e cabeçalhos (`crm_datasets`) sempre vêm da versão do arquivo completo.
- Auditoria: `crm.import` e `crm.sheet`.

## Dados: nunca no Git
O arquivo de origem (`Proposito_Partners_Acesso.html`) tem CPF/CNPJ, conta bancária, telefone e e-mail de pessoas reais. Ele **não** entra no repositório. O Master envia o arquivo em **Importar base** (`POST /api/admin/crm-import`, até 30 MB). O servidor lê em memória, grava no PostgreSQL e descarta. Auditoria: `crm.import`.

- Aceita o HTML inteiro ou um JSON `{ contactSeed, otherSeed, seed, managementSeed }`.
- Tudo roda numa transação.
- Leitura pura em `shared/crmimport.ts` (HTML) e `shared/crmsheet.ts` (planilha e mesclagem), testada em `shared/crmimport.test.ts` com dados fictícios.

## Tabelas (migração 0006, aditiva)
- `crm_records(kind, ref, line, name, data jsonb)`: clientes, pipe, câmbios, demais operações, leads, parceiros B2B, acessos, indicações, instituições, posições e ativos MFO. Tipo novo entra sem migração.
- `crm_datasets(key, payload jsonb)`: cabeçalhos, séries financeiras, metas, scorecard, planilha de fechamentos.
- `crm_imports`: quem importou, quando, quantos registros.

## Regras portadas do CRM de origem (`shared/crmview.ts`)
Etapa do workflow do pipeline a partir do texto livre, rating do scorecard (4 abaixo de 80%, 3 até 100%, 1 acima de 100% com demais áreas em 100%, senão 2), metas (percentual só com resultado e meta maior que zero), faturamento consolidado sem a Holding.

## Pendências
- Edição pelo painel (hoje as abas são de consulta; o CRM de origem editava em memória do navegador).
- Notícias de Mercado, Boletador de cenários com cotação em imagem e exportações Outlook/CSV do CRM de origem.
- Quinta coluna das séries financeiras do CRM de origem sem rótulo conhecido (guardada em `crm_datasets`, não exibida).
