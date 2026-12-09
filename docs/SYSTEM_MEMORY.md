# SYSTEM_MEMORY · Propósito Hub Financeiro

Histórico técnico por sessão. Atualize no fim de cada sessão de trabalho.

## Sessão 1 (09/12/2026): fundação
- Fontes: Checklist Unificado (PDF, 13 páginas), Contrato de Indicador (docx), CRM de Câmbio (HTML de arquivo único, 14 abas).
- Decisão: seguir a organização do MecProAI e do site da Shadia Hasan (React + Vite + TS, Express + tRPC, Drizzle + PostgreSQL, Render, JWT, e-mail via Resend, painel admin, programa de parceiros com aprovação manual, auditoria).
- Catálogo do checklist em `shared/catalog.ts`. Documentos, campos, KYC PJ e questionário FIDC são dados. Serviço ou documento novo entra por configuração.
- Regras puras e testadas em `shared/`: `readiness.ts` (gate de prontidão), `boleta.ts` (porte da lógica do CRM), `commission.ts`, `contract.ts`.
- Banco: PGlite em desenvolvimento, PostgreSQL em produção. Migrações SQL geradas com `drizzle-kit generate` e aplicadas no boot. Nunca `drizzle-kit push` em produção.
- Integrações: MCP (JSON-RPC, chave com escopo read/write), webhooks HMAC, PTAX do BCB, Resend, Groq/Gemini com fallback, WhatsApp Cloud API, Turnstile, GA4. Todas ligam por variável de ambiente.
- Dados reais do CRM de origem NÃO foram importados. O seed (`SEED_DEMO=1`) é 100% fictício.

## Pendências abertas
1. Revisão jurídica do contrato digital antes de ligar o cadastro de indicadores em produção (ver docs/PENDENCIAS_JURIDICAS.md).
2. Importador do CRM antigo (xlsx) com mapeamento de colunas e tratamento de CPF/CNPJ, só depois de decidir a política de dados pessoais.
3. Armazenamento de documentos em objeto (Cloudflare R2 ou S3). Hoje: disco persistente do Render.
4. Pagamento de comissões: manual por PIX. Integração Asaas só com autorização expressa.
5. Abas do CRM ainda não portadas: Notícias de Mercado, MFO Clientes (posições), Financeiro (DRE/fluxo), Parceiros B2B, Boletas com envio por Outlook.

## Sessão 2 (09/12/2026): hub financeiro, câmbio de ponta a ponta
- Base comum (migração 0001): hub_clients, partners, inquiries, offers, operations, case_events, alert_rules, notifications, consents, data_flows, shares, outbox. Outros produtos reutilizam essas tabelas; só mudam `shared/products.ts` (métricas, ordenação, etapas) e o conector.
- Rótulos: Simulação (parametrizado), Proposta formal (parceiro: manual ou HTTP), Contratada (após confirmação do cliente + efetivação do parceiro). Confirmação só pelo próprio cliente (assessor não confirma).
- Conectores (`server/_core/hub/connectors.ts`): parametrizado | manual | http (HMAC, resposta validada com zod; falha vira etapa manual).
- Ranking por preferências com motivos (`shared/fx.ts`), cenários por volatilidade histórica (`shared/forecast.ts`, recusa série < 30 pontos), alertas de custo-alvo (avaliador a cada 5 min), outbox com retentativa (30 s).
- Rotas: /hub, /hub/cambio/nova, /hub/consulta/:id, /hub/alertas; admin: /admin/cambio, /admin/parceiros, /admin/ecossistema. Papel novo: assessor.
- Pendente: home equity e financiamento (mesmo fluxo), seguros, planejamento (Open Finance/ERP), WhatsApp com modelo aprovado, conector de CRM nativo, revisão jurídica de IOF/IR parametrizados.
