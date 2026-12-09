# Base CRM (importada do CRM de gestão da Propósito)

Telas em **Admin > Base CRM** (`/admin/crm/<aba>`): Metas e resultados, Base de clientes, Pipeline (quadro e lista), Câmbios fechados, Demais operações, MFO clientes, Financeiro, Parceiros, Leads e Importar base (só Master). Código em `client/src/pages/admin/Crm.tsx`, API em `server/_core/crm/router.ts` (`crm.*`, equipe autenticada).

## Dados: nunca no Git
O arquivo de origem (`Proposito_Partners_Acesso.html`) tem CPF/CNPJ, conta bancária, telefone e e-mail de pessoas reais. Ele **não** entra no repositório. O Master envia o arquivo em **Importar base** (`POST /api/admin/crm-import`, até 30 MB). O servidor lê em memória, grava no PostgreSQL e descarta. Auditoria: `crm.import`.

- Aceita o HTML inteiro ou um JSON `{ contactSeed, otherSeed, seed, managementSeed }`.
- Importar de novo **substitui** os tipos presentes no arquivo, numa transação. Não duplica.
- Leitura pura em `shared/crmimport.ts`, testada em `shared/crmimport.test.ts` com dados fictícios.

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
