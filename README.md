# Propósito Hub Financeiro

Site, portal do cliente, programa de indicadores e painel interno da Propósito Partners.
Base: Checklist Unificado, Contrato de Indicador e CRM de Câmbio. Organização no padrão MecProAI / Shadia Hasan.

## Rodar local (sem instalar banco)
```bash
npm install
cp .env.example .env   # opcional em dev
SEED_DEMO=1 MASTER_PASSWORD=SuaSenha123! npm run dev
```
Web em http://localhost:5173, API em http://localhost:3000. O banco de desenvolvimento é PGlite (Postgres embarcado em `./data`).
Sem `MASTER_PASSWORD`, uma senha temporária é impressa no log do primeiro boot.

## Produção (Render)
`render.yaml` cria o serviço web, o PostgreSQL e o disco de uploads. Defina `APP_URL`, `MASTER_EMAIL` e `MASTER_PASSWORD`. As migrações rodam no boot.

## Estrutura
```
client/src/pages        site público, wizard de demanda, acompanhamento, portal, indicadores
client/src/pages/admin  dashboard, pipeline, demanda, clientes, fechamentos, boletador, indicadores, integrações, usuários
server/_core            router tRPC, auth, MCP, serviços, integrações/
server/schema.ts        tabelas Drizzle   |   server/migrations   SQL versionado
shared/                 catálogo do checklist, prontidão, boletador, comissão, contrato (regra pura, testada)
docs/                   SYSTEM_MEMORY, FRAMEWORK_EXCELENCIA, PENDENCIAS_JURIDICAS
```

## Integrações (ligam por variável de ambiente)
| Integração | Variável | O que faz |
|---|---|---|
| PTAX Banco Central | nenhuma | Cotações no topo do site e no boletador, com cache e fallback |
| MCP | chave gerada em Integrações | Claude/ChatGPT consultam demandas, PTAX, simulam boleta, movem etapa |
| Webhooks | cadastro em Integrações | Eventos assinados com HMAC-SHA256 |
| Resend | `RESEND_API_KEY` | E-mails de protocolo, aprovação e avisos internos |
| Groq / Gemini | `GROQ_API_KEY`, `GEMINI_API_KEY` | Resumo de triagem da demanda |
| WhatsApp Cloud API | `WHATSAPP_*` | Aviso interno de nova demanda |
| Turnstile | `TURNSTILE_SECRET`, `VITE_TURNSTILE_SITEKEY` | Anti-bot nos formulários públicos |
| GA4 | `VITE_GA4_ID` | Métricas |

## MCP
`POST /mcp` com `Authorization: Bearer phk_...`. Ferramentas: `list_demands`, `get_demand`, `get_ptax`, `simulate_boleta` (leitura) e `move_demand_stage` (escrita).

## Comandos
`npm run check` tipos · `npm test` regras · `npm run build` · `npm run db:generate` nova migração
