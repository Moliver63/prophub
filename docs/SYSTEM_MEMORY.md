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
3. ~~Armazenamento de documentos em objeto~~: feito na sessão 10 (Cloudflare R2).
4. Pagamento de comissões: manual por PIX. Integração Asaas só com autorização expressa.
5. Abas do CRM ainda não portadas: Notícias de Mercado, MFO Clientes (posições), Financeiro (DRE/fluxo), Parceiros B2B, Boletas com envio por Outlook.

## Sessão 2 (09/12/2026): hub financeiro, câmbio de ponta a ponta
- Base comum (migração 0001): hub_clients, partners, inquiries, offers, operations, case_events, alert_rules, notifications, consents, data_flows, shares, outbox. Outros produtos reutilizam essas tabelas; só mudam `shared/products.ts` (métricas, ordenação, etapas) e o conector.
- Rótulos: Simulação (parametrizado), Proposta formal (parceiro: manual ou HTTP), Contratada (após confirmação do cliente + efetivação do parceiro). Confirmação só pelo próprio cliente (assessor não confirma).
- Conectores (`server/_core/hub/connectors.ts`): parametrizado | manual | http (HMAC, resposta validada com zod; falha vira etapa manual).
- Ranking por preferências com motivos (`shared/fx.ts`), cenários por volatilidade histórica (`shared/forecast.ts`, recusa série < 30 pontos), alertas de custo-alvo (avaliador a cada 5 min), outbox com retentativa (30 s).
- Rotas: /hub, /hub/cambio/nova, /hub/consulta/:id, /hub/alertas; admin: /admin/cambio, /admin/parceiros, /admin/ecossistema. Papel novo: assessor.
- Pendente: home equity e financiamento (mesmo fluxo), seguros, planejamento (Open Finance/ERP), WhatsApp com modelo aprovado, conector de CRM nativo, revisão jurídica de IOF/IR parametrizados.

## Sessão 3 (09/12/2026): auditoria de UI/UX (branch ui-ux-refinement)
- Achados críticos: logo sem altura no login (1000 px, estourava a tela), classe `.band` do hub quebrava a faixa de indicadores da home, KPIs do painel com overflow horizontal em 14 larguras, favicon cortado, wordmark do logo ilegível a 38 px.
- Logo: arquivos recortados sem margem e reduzidos (480x216, proporção original), símbolo quadrado (`mark-*.png`), favicons e ícones do manifest novos. Cabeçalho 52 px (desktop) / 44 px (celular) com rótulo "Hub Financeiro" ao lado da marca Propósito Partners.
- Design system: tokens em `:root` (cores, espaços 4/8, `--brass-ink` para texto de acento em fundo claro), botões em 4 níveis (primário, secundário, `.ghost`, `.danger`), `Button` com loading e bloqueio de clique duplo, `Skeleton`, `Icon`, máscaras (`client/src/lib/mask.ts`), foco visível, skip link, reduced-motion.
- Navegação: Soluções, Parceiros, Indicadores, Acompanhar demanda; menu móvel fecha com Esc, toque fora e seleção. Painel com menu lateral recolhível (ícones) e menu móvel. "Parceiros" financeiros passaram a ser "Instituições" na interface (rota mantida).
- Home: nova proposta de valor, seção de três perfis (cliente, parceiro profissional, indicador). White label aparece como "em avaliação", sem simular funcionalidade.
- Pendências: páginas de Privacidade e Termos de uso não existem (rodapé não linka); contato institucional não cadastrado; cadastro de parceiro profissional e white label seguem sem implementação; cabeçalhos de cache dos estáticos no servidor.

## Sessão 4 (09/12/2026): login com Google (branch google-login)
- Padrão da Shadia Hasan: rotas `/api/auth/google` e `/api/auth/google/callback`, variáveis `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GOOGLE_CALLBACK_URL`. Diferença deliberada: aqui o mesmo e-mail NÃO entra direto, exige confirmar a senha da conta existente.
- Detalhes em docs/GOOGLE_LOGIN.md. Validação do id_token no servidor com `jose`. Pendente: cadastrar o cliente OAuth no Google Cloud e as variáveis no Render; convite por e-mail para assessor/parceiro (hoje a equipe cria o usuário em Usuários e a pessoa vincula o Google).

## Sessão 5 (09/12/2026): Base CRM (branch crm-base-import)
- Origem: HTML único do CRM de gestão (14 abas, ~3,5 MB de dados). Decisão: dados reais vão para o banco do Render por importação do Master, não para o Git (CPF, conta e e-mail de pessoas). Revisa a pendência 2 da sessão 1: o importador agora existe e usa o HTML do próprio CRM, não o xlsx.
- Migração 0006 (`crm_records`, `crm_datasets`, `crm_imports`). Detalhes em docs/BASE_CRM.md.
- Corrigida a rota `/admin/*?` no App.tsx: `/admin/:rest*` não casava caminhos com mais de um segmento.
- Pendente: rodar a importação em produção (Admin > Base CRM > Importar base) e revisar o jurídico sobre guarda desses dados (docs/PENDENCIAS_JURIDICAS.md, item de prazos de guarda).

## Sessão 6 (09/12/2026): importação por planilha e modo mesclar (branch crm-import-xlsx)
- Importação de .xlsx por aba, com mapeamento de colunas, simulação e gravação. Modo padrão passou a ser "acrescentar e atualizar" (não apaga); "substituir tudo" é opcional e confirmado. Vale também para o HTML de origem: importar duas vezes seguidas dá 0 mudanças.
- Dependência nova: `read-excel-file` (só servidor). Identidade dos registros em `shared/crmsheet.ts` (`identity`).
- Decisão: o analista importa se o Master liberar (migração 0007, `users.can_import`; checkbox em Equipe e acessos).
- Pendente: ler outras abas do mesmo .xlsx; baixar modelo de planilha por tipo.

## Sessão 7 (09/12/2026): layout do Admin igual ao CRM de origem (branch crm-layout)
- Admin agora tem cabeçalho escuro com logo e "Plataforma Propósito Partners", faixa de cotações fixa no topo (TradingView, `MarketStrip.tsx`, com pausa e troca para a PTAX do Banco Central) e menu lateral em botões na ordem do original: Início, Dashboard Gestão, Base de Clientes, Pipeline, Notícias Mercado, Boletador, Câmbios Fechados, Demais operações, MFO Clientes, Financeiro, Parceiros, Leads, Base e revisão, Usuários.
- As telas do hub (demandas, clientes do hub, fechamentos, câmbio, instituições, ecossistema, indicadores, integrações) ficam num grupo "Hub financeiro" abaixo. O painel antigo do hub passou de `/admin` para `/admin/painel`; `/admin` é o Início.
- Notícias Mercado: feed RSS da Agência Brasil buscado no servidor (`server/_core/crm/news.ts`), cache de 10 min.
- Não portado: simulador de mercado e carteira de investimentos da aba Notícias Mercado do original.

## Sessão 8 (09/12/2026): duplicidades e liberação de contas (branch accounts-audit)
- Auditoria das abas do hub contra as do CRM. Só uma era duplicada de verdade: "Clientes do hub" (lista de leitura montada a partir das demandas, sem ação própria) repetia a Base de Clientes. Removida (tela, rota e `admin.clients`).
- Mantidas por terem função própria: Painel do hub (funil de demandas do site e comissões), Demandas, Fechamentos (único lugar que registra fechamento e gera comissão de indicador), Câmbio do hub (alertas dos clientes), Instituições (catálogo editável usado nas ofertas), Ecossistema, Indicadores (aprovação e comissão), Integrações (chaves de API).
- Dados repetidos na origem (identidade da importação): clientes 26, leads 139 linhas extras, câmbios 71, outras 1, pipeline 5, parceiros 5. A importação mantém todos (sufixo `#n`); nada foi apagado do banco.
- Liberação de contas: o menu "Usuários" mostra um contador de cadastros aguardando aprovação e o Início mostra um aviso com link, só para o Master.

## Sessão 9 (10/12/2026): validação de cadastros e permissões (branch accounts-approval)
- Travas achadas: (1) o cliente não podia ser promovido pela tela, embora o convite mandasse "Use Mudar perfil"; (2) recusar desativava em silêncio: login com erro genérico, novo cadastro com "já tem cadastro", sem e-mail e sem volta; (3) cadastro sem aprovação caía em `/hub` com erros em vez da tela de espera; (4) aprovação sem escolha de perfil; (5) senha mínima de 8 no cadastro contra 10 no resto.
- Feito: perfil escolhido na aprovação, recusa com motivo e e-mail, lista Recusados com Reconsiderar, seletor de perfil para clientes, `HubGate` e redirecionamento no login, mensagem clara no login só depois que a senha confere, senha mínima 10 em todos os cadastros. Migração 0008.
- Decisão: aprovar continua só com o Master (conceder perfil é decisão de acesso). Matriz de permissões por pessoa não foi criada: o escopo por registro e `can_import` cobrem o uso atual.
- Pendente: aprovação em lote; aviso por e-mail ao Master quando entra cadastro novo; Google cujo e-mail já pertence a conta recusada mostra "conta desativada" (sem o motivo).


## Sessão 10 (10/12/2026): documentos no Cloudflare R2 (branch r2-storage)
- Bucket privado `proposito-hub` (acesso público desligado) na conta Cloudflare do Michel. Token de API próprio, só Object Read & Write e só nesse bucket.
- Camada `server/_core/storage.ts`: com `R2_ENDPOINT`, `R2_BUCKET`, `R2_ACCESS_KEY_ID` e `R2_SECRET_ACCESS_KEY` grava no R2 (chave `documentos/<nome aleatório>`); sem elas, segue no disco (`UPLOAD_DIR`). A leitura tenta o R2 e cai no disco, para arquivos antigos.
- O endereço `/uploads/<arquivo>` e a regra de acesso (só master e analista) não mudaram. O servidor busca no R2 e repassa o arquivo (`Cache-Control: private, no-store`). Nenhum link público ou assinado sai do servidor, então não há CORS a configurar.
- `/api/health` mostra `storage: r2|disk`.
- Dependência nova: `@aws-sdk/client-s3`.
- Pendente: migrar para o R2 arquivos que estejam só no disco do Render (no plano gratuito o disco já é efêmero, então provavelmente não há o que migrar).

## Sessão 11 (10/12/2026): domínio próprio, troca de e-mail pelo Master e recuperação de senha (branch password-recovery)
- Domínio `propositohub.com.br` (Registro.br) com DNS no Cloudflare apontando para o Render (raiz e www, certificado emitido). Domínio verificado no Resend (região São Paulo). `/api/health` responde pelo domínio novo.
- `MAIL_FROM` padrão passou para `nao-responder@propositohub.com.br` (o domínio verificado). O envio só liga com `RESEND_API_KEY` no Render.
- Master troca o e-mail de login de qualquer pessoa da equipe ou indicador, inclusive o próprio (`admin.changeUserEmail`, pede a senha dele).
- Recuperação de senha: Esqueci minha senha (60 min) e link gerado pelo Master (24 h), uso único, tabela `password_resets` (migração 0009). Regras em `shared/passwordreset.ts` com testes. Detalhes em EQUIPE_E_ACESSOS.md.
- Pendente: `RESEND_API_KEY` no Render; registrar `https://propositohub.com.br/api/auth/google/callback` no Google Cloud e então trocar `APP_URL` e `GOOGLE_CALLBACK_URL`; banco gratuito do Render vence em 08/01/2027.

## Sessão 12 (11/12/2026): painel de manutenção e compatibilização das abas
- Tela Manutenção (só Master): cada aba do site e do painel fica ligada, oculta ou desligada, mais um modo manutenção do site inteiro com aviso. Detalhes em MANUTENCAO.md.
- Compatibilização: pares Base CRM × hub mostrados lado a lado com uso real e sugestão de ocultar a aba vazia. Rodapé: link duplicado da área do parceiro unido ao da área do cliente.
- Decisão: nada foi desligado por padrão, porque os logs de acesso do Render estavam indisponíveis e o banco de produção não é acessível daqui. O Master decide com os números da tela.
- Migração 0010 (`app_settings`).

## Sessão 13 (11/12/2026): Base CRM ligada ao site
- A planilha segue como base padrão; o site e a equipe gravam nas mesmas abas. Demanda e consulta de câmbio viram card no Pipeline e lead; fechamento (ou câmbio liquidado) vira linha em Câmbios/Demais operações e cliente.
- Etapa, valor e responsável do card do site seguem a demanda (travados no editor). Equipe cria e edita pelas abas; Master exclui só o que a equipe criou.
- Reimportação: o sistema prevalece. Campo digitado não é sobrescrito; "Substituir tudo" só apaga o que veio da planilha sem edição.
- Abas repetidas do hub (Painel, Demandas, Câmbio, Instituições) ocultas por padrão.
- Migração 0011 (aditiva). Detalhes em BASE_CRM.md.
- Pendente: aprovar etapa do Pipeline direto no card do site (hoje é pela demanda); sincronização de indicações de parceiros com Leads.

## Sessão 14 (11/12/2026): auditoria de botões por perfil
- Varredura com login de master, analista, assessor, cliente e indicador, clicando em todos os botões que não gravam nem apagam. Painel da equipe completo, sem erro de servidor.
- Corrigido: menu da conta no topo do site para qualquer perfil logado (atalhos da área, Minha conta, Sair), também no menu do celular. Regra única de destino em `client/src/lib/areas.ts` (`homeOf`, `areaLinks`), usada no login, no topo e em Minha conta.
- Minha conta ganhou Sair. Portal ganhou Minha conta e atalho para o hub; hub ganhou Minhas demandas.
- Indicador não entra mais no hub (vai para o portal) e o hub só mostra "Área do assessor" e Cadastrar cliente para assessor e equipe.
- Tela de login com sessão aberta mostra "Você já entrou", com Ir para a minha área e Sair e entrar com outra conta.

## Sessão 15 (11/12/2026): bibliotecas atualizadas e carregamento dividido
- drizzle-orm 0.36 → 0.45 e zod 3 → 4 (alertas altos do npm audit). drizzle-kit 0.31, vite 6, esbuild 0.25. Restam 4 alertas moderados só no drizzle-kit (ferramenta de geração de migração, fora do site).
- Zod 4: `errorMap` virou `{ error }`; filtro do CRM usa `z.partialRecord` (record com enum agora exige todas as chaves).
- Telas carregadas sob demanda (`lazy` em `client/src/App.tsx`); React e tRPC em arquivos próprios (`manualChunks` no `vite.config.ts`). Primeira abertura do site: ~107 KB compactados (antes 156 KB). Painel da equipe só baixa para quem entra nele.
- Esquema do banco inalterado (`db:generate` sem mudanças).

## Sessão 16 (11/12/2026): ramo contato-valido incorporado ao main
- Abertura de demanda valida o contato no navegador e no servidor (`shared/contact.ts`, testes em `shared/contact.test.ts`): e-mail em formato válido, sem domínios descartáveis ou de exemplo, e domínio que existe (MX ou A, `server/_core/contactcheck.ts`); WhatsApp ou telefone brasileiro com DDD válido. E-mail e telefone são gravados normalizados.
- Falha de DNS do servidor não barra o cliente: se nem um domínio conhecido resolve, a checagem de domínio é ignorada.
- Mensagens padrão de validação do zod em português (`z.config(z.locales.pt())` em `server/_core/trpc.ts`).
- Ramos antigos: os demais já estavam no main. `fase1-seguranca-infra` não foi incorporado (choca com a recuperação de senha e o R2 do main e mexe no banco).

## Sessão 17 (11/12/2026): cotação manual de câmbio
- Consulta automática sem oferta (sem PTAX, sem parceiro ativo ou nenhum parceiro devolveu preço) não grava nada e devolve `noOffers`. O formulário mantém os dados, mostra "A cotação online está indisponível no momento…" e o botão "Solicitar cotação à equipe".
- O pedido entra no mesmo fluxo de consultas (`inquiries.request_mode = 'manual'`), ligado ao cliente autenticado, com moeda, valor, finalidade e cotação-alvo. A meta é só referência e pode ficar abaixo da PTAX.
- Duplicidade: chave gerada pelo formulário com índice único (cliente, chave), e o mesmo pedido em aberto nos últimos 10 minutos devolve o existente. O teste fez três cliques simultâneos e gerou um só pedido.
- A área de acompanhamento do cliente é "Consultas e operações", no Hub financeiro (`/hub`). Não existe "Minhas solicitações", e "Minhas demandas" é o portal das demandas do site.
- Equipe (master e analista): aviso no Início, item "Câmbio (hub)" no menu com contador (aparece mesmo com a aba oculta) e o pedido na mesa como "Aguardando cotação". Na tela do pedido, a equipe preenche taxa, IOF %, tarifas, prazo D+ e validade, revisa a prévia e clica em "Enviar proposta".
- A proposta é gravada como oferta da instituição interna "Mesa de câmbio Propósito" (inativa, fora da lista de Instituições) e abre a operação em aguardando confirmação. Com isso a confirmação, o histórico, o compartilhamento e o card do Pipeline existentes são reaproveitados.
- Situação exibida: Aguardando cotação, Proposta enviada e Proposta expirada (após a validade, com a confirmação recusada). A equipe pode enviar uma nova proposta enquanto o cliente não confirmar; depois da confirmação, os valores ficam travados.
- Cálculo em `shared/fxmanual.ts`, com testes. Pagamento ao exterior: convertido = valor × taxa; IOF = convertido × %; total = convertido + IOF + tarifas. Recebimento: líquido = convertido − IOF − tarifas.
- Migração 0012 (aditiva): `request_mode`, `request_key` e índice único. Para testar localmente com ofertas: `FX_REF_OVERRIDE=USD=5.30`.

## Sessão 18 (11/12/2026): câmbio com versões, margem e comissões (ramo cambio-margem-comissoes)
- Motor único em `shared/fxengine.ts`. Consulta automática (`fx.ts`), proposta da equipe (`fxmanual.ts`), resposta da API do parceiro e Boletador (`boleta.ts`) calculam por ele. IOF sempre em %, valores arredondados ao centavo, IR por gross-up 0/15/25. Nenhuma alíquota no código.
- Alíquotas por finalidade na tabela `fx_tax_rates` (aba Alíquotas e comissões). Sem alíquota cadastrada, o conector parametrizado pula a simulação e o pedido cai para cotação manual.
- `proposal_versions`: cada envio é uma versão (instituição de origem, custo, taxa ao cliente, IOF, IR, tarifas da instituição e repassadas, validade, responsável). Nunca sobrescreve. Serviço em `server/_core/hub/proposals.ts`, com transação e trava na consulta (`SELECT … FOR UPDATE`).
- Confirmação recebe `versionId` e é recusada se a versão foi substituída ou venceu. Uma operação por consulta: transação + índice único `operations_inquiry_uq`.
- Resposta ao cliente montada em `viewFor` (router do hub): sem referência interna, e-mails da equipe, custo, margem, instituição de origem ou ids internos. Equipe recebe `versions`.
- Liquidação (`advance` → `settle`) gera o fechamento da versão confirmada: receita = spread + tarifas repassadas; margem bruta = receita − tarifas da instituição; custos diretos = tarifas da instituição + outros custos; margem operacional = receita − custos diretos. IOF e IR são repasse, não receita.
- Comissões por `commission_rules` (parte = indicador ou parceiro comercial; produto ou `*`). Contrato novo: base margem operacional antes de comissões, sem cascata. Contratos antigos de indicadores migrados com base resultado líquido.
- Cadastro único em `partners` com `roles` (instituicao, parceiro). Migração 0013 traz instituições e parceiros da Base CRM (inativos, por nome), liga `crm_records.partner_id` e `closings.partner_id`, cria versão 1 das propostas abertas e registra tudo na auditoria com actor `migracao:0013`.
- Pipeline: tarefa a cada minuto registra proposta expirada no histórico e ressincroniza o card. Câmbios Fechados vem do fechamento quando ele existe (sem duplicar).
- Testes de banco em `server/tests/` (PGlite + migrações): `npm run test:db`. Atenção: dentro de `db.transaction`, nunca chamar o `db` global (trava a conexão única do PGlite).
- Nada publicado no Render. 5356a63 também segue sem deploy.

## Sessão 19 (16/12/2026): fonte serifada e logo horizontal (pedido do Leonardo Hauschild)
- Serifada: Instrument Serif saiu, entrou Cormorant Garamond (400, 500 e 500 itálico, `@fontsource/cormorant-garamond`), a mesma do material de identidade (ITBI-Holdings-Proposito-Marfer.pdf). Títulos serifados com peso 500 e letter-spacing 0 (display, hero, section-head, page-title, cta-band, cartões). Hanken Grotesk segue no resto.
- Logo: `logo-white.png` e `logo-dark.png` agora são o logo horizontal (símbolo à esquerda, PROPÓSITO/PARTNERS à direita), 1334x240, fundo transparente. Extraídos da arte do PDF em alta (5028 px). Na arte do PDF a haste do primeiro P vinha na cor do fundo do símbolo; corrigido para a cor do texto. Símbolo só em traço, como o `mark-*.png`. Se o Leonardo mandar os arquivos originais, basta trocar os dois PNGs (mesmo nome, proporção perto de 5,56:1).
- Alturas: topo 40 px (34 px abaixo de 1080 px), rodapé 48, login 44, admin 40, Início do admin 84. `Logo` com width/height 1334x240.

## Sessão 20 (17/12/2026): grupo de WhatsApp no fechamento de câmbio (ramo grupo-whatsapp-fechamento)
- Auditoria: não havia criação automática (só o registro "Grupo (manual)" no compartilhamento e o aviso interno de nova demanda).
- Implementado com migração 0018 (aditiva). Detalhes em GRUPOS_WHATSAPP.md. Sem deploy.
- Depois: configuração no admin (token cifrado, teste, ativação), manual para leigos, um clique para confirmar. Telas conferidas em navegador local (desktop e celular) com dados fictícios. API oficial só testada com respostas simuladas.

**Publicado em 17/12/2026:** merge no main (33c26f2) e deploy disparado pela API (dep-dcht6meq1p3s73dnt3e0), live, migração 0018 aplicada na inicialização sem erro no log. Michel dispensou o backup desta vez. O push no main não iniciou o deploy sozinho: conferir o Render a cada publicação.

## Sessão 21 (17/12/2026): integração de cotação por API (ramo integracao-cambio-api)
- Auditoria: já existiam os três modos, POST assinado com HMAC (só timestamp), validação zod não estrita e queda para etapa manual. Faltavam cifra do segredo, restrição ao Master, nonce, assinatura da resposta, HTTPS obrigatório, teste, disjuntor, log e telas.
- Contrato v1 em CONTRATO_API_COTACAO.md; operação em INTEGRACAO_INSTITUICOES.md. Muda o contrato anterior (assinatura agora inclui o nonce e a resposta é assinada).
- Código: `hub/partnerHttp.ts`, `hub/connectorsAdmin.ts`, `hub/secrets.ts`, `pages/admin/Connectors.tsx`. Migração 0019 (aditiva).
- Publicado em 17/12/2026 com autorização do Michel: merge na main (f7cada1), deploy dep-dchumjl9fdbs73e038h0 live, inicialização sem erro no log. Sem backup do banco nesta publicação.

## Sessão 22 — e-mail para parceiros (publicado em 17/12 com autorização, sem backup do banco)
- Modelo de referência: Caro Vargas (envio individual, enviados, responder) e Shadia (finalidade, prévia, teste, um por destinatário, sem repetir).
- Onde: Instituições e parceiros e Base CRM > Parceiros (B2B e Instituições). Só Master. Até 30 por vez, um e-mail separado para cada.
- Modelos em `shared/partnerEmail.ts`; envio em `server/_core/partnerMail.ts`; tabela `partner_emails` (migração 0020, aditiva).
- O endereço vem sempre do cadastro, nunca da tela. O PDF do contrato está em `server/assets/contrato-cotacao-v1.pdf`: ao mudar `docs/CONTRATO_API_COTACAO.md`, gerar o PDF de novo.
- Respostas voltam para `MAIL_INBOX_FROM` (caixa do painel); sem a variável, para o e-mail de quem enviou.
- Não testado com o Resend real nem em produção.

## Sessão 23 (19/12/2026): domínio próprio para os usuários (ramo dominio-proprio)
- Auditoria: em produção o login com Google mandava o retorno para `https://prophub-5xby.onrender.com/api/auth/google/callback` (conferido no redirecionamento de `/api/auth/google` em 19/12). Como o cookie `ph_goauth` é gravado em propositohub.com.br, o login com Google começado no domínio cai em "sessão expirada". Os links de e-mail (convite, redefinir senha, confirmar e-mail, acesso liberado, indicador, avisos do hub e da mesa de câmbio) e o endereço MCP usam `APP_URL`; o endereço do onrender.com abria o site sem redirecionar.
- Código: `shared/canonical.ts` (regra pura, testes em `shared/canonical.test.ts`) e middleware no `server/index.ts`. Quando `APP_URL` é domínio próprio, qualquer outro host (onrender.com, www) recebe 301 (GET/HEAD) ou 308 (demais) para o mesmo caminho no domínio. Ficam de fora `/api/health`, `/api/webhook/*` e `/mcp`. Com `APP_URL` local ou do onrender.com nada muda.
- Para valer: cadastrar o callback novo no Google Cloud, trocar `APP_URL` para `https://propositohub.com.br` e deixar `GOOGLE_CALLBACK_URL` vazio ou no domínio, depois publicar. E-mails já enviados com link do onrender.com continuam funcionando pelo redirecionamento.

- **Publicado em 19/12/2026** com autorização do Michel: `APP_URL=https://propositohub.com.br` e `GOOGLE_CALLBACK_URL=https://propositohub.com.br/api/auth/google/callback` no Render, main em cd0eeee, deploy dep-dcj5i1ek1f9s73a5gsu0 live (disparado pela API: o push não iniciou sozinho). Conferido no log de requisições: onrender.com e www respondem 301 para o domínio, e `/api/auth/google` manda o Google voltar para o domínio. O Google aceita os dois endereços de retorno (o novo já estava cadastrado). Login com Google ponta a ponta não testado (precisa de conta real).

## Sessão 24 (22/12/2026): contrato de indicador de dez/2026 e aba Partnership (ramo partnership-contrato-2026-12)
- Contrato: versão `2026.12-digital` a partir do docx recebido em 22/12. Quarta empresa (Propósito Partners Corretora de Seguros Ltda) em `PROPOSITO_ENTITIES`, o que atualiza rodapé, Termos e Privacidade. PARTE1 pessoa jurídica (redação genérica se o documento for CPF), pagamento em conta PJ por PIX, "e relacionados pela PARTE1" na 2.1, fecho com signatários. Base continua resultado líquido. Aceites antigos guardam versão e hash; nada muda para quem já aceitou. Testes em `shared/contract.test.ts`.
- Aba Partnership (Master): regras do modelo em `shared/partnership.ts` (testes em `shared/partnership.test.ts`, dados fictícios), router `server/_core/partnership.ts`, tela `client/src/pages/admin/Partnership.tsx`. Ratings e composição acionária colados pelo Master, gravados em `app_settings` (`partnership`). Sem migração. Detalhes em PARTNERSHIP.md.
- Verificação: testes puros (contract, partnership, legal, modules) rodados com node strip-types numa cópia e checagem de tipos dos dois módulos puros. `npm ci`, `npm run check`, `npm test` e `npm run build` não rodados (instalar pacotes pede o sim do Michel). Sem deploy.
- **Publicado em 23/12/2026** com autorização do Michel (ligação): `npm ci`, check, 211 testes (matriz de permissões atualizada: `partnership.*` só Master) e build ok; `npm audit --omit=dev` sem alertas. Main em ec22d8e, deploy dep-dclr0p6q1p3s73c4p8q0 live, disparado pela API (o push não iniciou sozinho), inicialização sem erro no log. Sem migração, sem backup. Falta: o Master colar ratings e composição acionária na aba Partnership.

## Sessão 25 (23/12/2026): perfis, vínculo de clientes e hierarquia (ramo perfis-hierarquia)
- Pedido do Michel (ligação): Analista passa a Assistente; novos perfis Correspondente e Sócio; cada cliente vinculado a um assessor, pelo Master, manual por agora e com rodízio depois; promover usuários a administrador; mapa da hierarquia a partir do Master.
- Decisão: a chave `analista` fica no banco e no código, só o rótulo virou Assistente. Evita migração de dados e choque de numeração com as migrações 0021/0022 do ramo cambio-manual-operacional.
- Permissões copiadas: Sócio = Assistente (painel, sem equipe e integrações, importação só se liberada); Correspondente = Assessor (só a própria carteira). Grupos em `shared/staff.ts`.
- Tela Hierarquia e vínculos (`/admin/hierarquia`, só Master), router `server/_core/hierarchy.ts`, regras em `shared/hierarchy.ts` com testes. Ordem e modo em `app_settings` (`hierarquia`). Sem migração. Detalhes em HIERARQUIA.md.
- Aprovação de cliente pede o assessor quando há assessor ativo. Promoção a Master pede confirmação na tela. `hub.assignAdvisor` agora é só Master.
- Matriz de permissões (`server/tests/permissoes.*`) ganhou sócio e correspondente, preenchidos como cópia de assistente e assessor, mais as rotas `hierarchy.*` (só Master). Precisa rodar `npm test` para confirmar.
- Verificação: testes puros (staff, hierarchy, modules, legal, passwordreset) rodados com node strip-types numa cópia, checagem de tipos dos módulos puros. `npm ci`, check, testes de banco e build não rodados (instalar pacotes pede o sim do Michel). Sem deploy.
- Ordem da hierarquia: o Michel escolheu a Comercial (Master > Sócio > Assessor > Assistente > Correspondente > Indicador > Cliente), que já é o padrão em `shared/hierarchy.ts`.
- **Publicado em 23/12/2026** com autorização do Michel (ligação): `npm ci`, check, 225 testes (matriz de permissões com sócio e correspondente confirmada; teste novo `server/tests/hierarquia.test.ts`) e build ok; `npm audit --omit=dev` sem alertas. Main em 02e511e (contrato de dez/2026 + Partnership + perfis), deploy dep-dcltrqugekts739j3rog live, disparado pela API (o push não iniciou sozinho), inicialização sem erro no log. Sem migração, sem backup. O ramo cambio-manual-operacional segue fora da main.

## Sessão 26 (22 e 23/12/2026): câmbio PF e PJ alinhado ao manual operacional v001 (ramo cambio-manual-operacional)
- Fonte: Manual Operacional e de Governança · Câmbio PF e PJ, versão 001, minuta em validação. Comparação etapa por etapa e o que ficou de fora em FLUXO_CAMBIO.md.
- Fechamento passa a nascer quando a instituição confirma a execução (`hub.advance` → `contratada`, `closeWithInstitution`): referência da contratação (provisória se faltar, `hub.setBankReference` troca), enquadramento obrigatório, receita prevista, comissões e grupo. Liquidação só registra a data. Novo estado `nao_executada`. Cancelar depois do fechamento é estorno (Master, motivo).
- Enquadramento: `shared/fxnature.ts` (Anexos III, IV, VI e VII, regra dos US$ 50 mil, versão do catálogo). Proposta firme sem enquadramento é recusada.
- Checklist PF/PJ do manual em `shared/catalog.ts`; status de documento "em análise" e "dispensado pelo banco" (motivo obrigatório).
- Migração 0021 (aditiva). Testes novos em `server/tests/cambio.test.ts` e `shared/fxnature.test.ts`; `auditoria`, `grupos` e `crmsync` ajustados ao novo momento do fechamento; `permissoes.snapshot.json` com `hub.setBankReference`.
- 23/12, a pedido do Michel ("colocar o que está faltando"): cadastro do cliente por instituição (Gate 1) e instruções bancárias, preenchidos pelo Master, com travas do fechamento que o Master liga (desligadas por padrão). `shared/fxbank.ts`, `server/_core/hub/bank.ts`, `BankPanel`, migração 0022 (aditiva, gerada com drizzle-kit), `server/tests/banco.test.ts`, snapshot de permissões atualizado (6 procedimentos novos).
- 23/12, ramo atualizado com a main (perfis Assistente/Sócio/Correspondente, vínculo cliente-assessor, aba Partnership). O que é só do Master no câmbio segue fechado para o Sócio (`ctx.user.role !== "master"` e `masterProcedure`).
- 23/12, a pedido do Michel: controle manual de DI, DUIMP e DU-E (manual item 10). `shared/customs.ts` (regras puras e testes), `server/_core/hub/customs.ts`, tabelas customs_documents, customs_allocations, customs_pendencies e customs_events (migração 0023, aditiva, gerada com drizzle-kit), telas em `client/src/pages/hub/Customs.tsx` (painel da consulta e relatório no painel do câmbio), `server/tests/aduaneiro.test.ts`. Estorno de vínculo só do Master. Sem integração com o Portal Único.
- **Publicado em 26/12/2026** com autorização do Michel (ligação, escolheu publicar sem backup porque o banco gratuito bloqueia acesso externo e as migrações 0021 a 0023 só adicionam). Check, 251 testes e build ok; `npm audit --omit=dev` sem alertas. Main em 42ee586 (fast-forward do ramo cambio-manual-operacional), deploy dep-dcnroe3tqb8s73dvlfp0 live, disparado pela API, inicialização sem erro no log. Travas do fechamento desligadas por padrão. Falta: o Master preencher o cadastro por banco e as instruções e ligar as travas; rodar os 12 cenários de homologação do manual. Atenção: o banco gratuito prophub-db expira em 08/01/2027 segundo o Render.
- Verificação em 23/12 com os pacotes instalados (sim do Michel): `npm run check`, `npm test` e `npm run build` no ramo. Sem deploy.
- Se o ramo partnership-contrato-2026-12 entrar antes, este arquivo terá conflito só no fim (as duas sessões acrescentam texto aqui); manter as duas.


## Sessão 27 (28/12/2026): Base de cálculo do câmbio (ramo base-calculo-dez26)
- Pedido do Michel (ligação): manter a conta de hoje e só tornar editáveis os percentuais. Detalhes em BASE_CALCULO.md.
- `shared/calcbase.ts` (regras puras e testes), `server/_core/hub/calcbase.ts` (rotas `calcBase.*`), tela `client/src/pages/admin/CalcBase.tsx`, migração 0024 (aditiva), testes `server/tests/basecalculo.test.ts`.
- Spread padrão de 1% editável (vazio = 1%); PTAX do dia continua padrão, D-1 como opção. Repartição opcional e só informativa (`economics.calcSplit`).
- Criado docs/MAPA_DO_SITE.md; daqui pra frente todo commit que mudar o Hub atualiza o mapa.

- **Publicado em 28/12/2026** com autorização do Michel, sem backup (dispensado por ele): main em ca6d180, deploy disparado pela API, inicialização sem erro no log.

## Sessão 28 (28/12/2026): excluir câmbio (ramo excluir-cambio-dez28)
- `crm.remove` ampliada: em Câmbios o Master exclui também registro da planilha. Regra em `removeBlock` (`shared/crmsync.ts`), diálogo em `CrmEditor.tsx`, testes em `server/tests/excluir-cambio.test.ts`. Sem migração. Sem deploy.
- **Publicado em 28/12/2026** com autorização do Michel: main em 2440b23, inicialização sem erro no log.

## Sessão 29 (28/12/2026): trava do IOF/IR (ramo trava-iof-dez28)
- `requireTaxRule` em `fx_rules`; regra em `taxRuleError` (`shared/fxbank.ts`), aplicada em `saveProposal` e `closeWithInstitution`. Ligada por padrão (manual, cenário 11). Sem migração.
- A pedido do Michel (ligação): "Falta fazer" no Início do Master e resumo por e-mail. `shared/pending.ts`, `server/_core/hub/pending.ts`, rotas `hub.pending` (Master) e `hub.fxRules` (equipe). Estado do e-mail em `app_settings` (`pending_reminder`). Sem deploy.
- A pedido do Michel (ligação), travas sem engessar: `restrictManualFx` (`manualFxError`, `touchesClosedFx`; rotas `admin.addClosing` e `crm.save`) e `requireBankReference` (`settle`), ligadas por padrão e na mão do Master. `lockReference` evita número de contratação repetido em gravação simultânea. Testes em `server/tests/travas.test.ts`. Sem migração. Sem deploy.
- **Publicado em 28/12/2026** com autorização do Michel: main em f86fc7a, inicialização sem erro no log; "Falta fazer" conferido no ar com 3 itens.

## Sessão 30 (29/12/2026): respostas do Eduardo (ramo respostas-eduardo-dez29)
- IR só na saída, pela maior entre taxa final do cliente e PTAX de venda D-2 (motor, proposta, consulta automática, API de instituição, Boletador, MCP). Entrada sem IR.
- % do spread repassado por banco define a receita de spread (`fxEconomics`, `bankSharePct` da Base de cálculo). A alíquota de imposto por banco, feita na primeira leitura, foi retirada antes de publicar.
- Opção de operação sem IOF e/ou sem IR com motivo; enquadramento manual editável; removida da documentação a menção à simplificação por faixa de valor.
- Testes: `server/tests/eduardo.test.ts`, `shared/fxengine.test.ts`, `shared/fxnature.test.ts`. Migração 0025 aditiva (`tax_exempt`). Sem deploy.
- **Publicado em 29/12/2026** com autorização do Michel: main em 5478b49, inicialização sem erro no log. % do spread de 9 bancos cadastrado na Base de cálculo (valores só no banco de dados); faltam Braza Bank e Braza UK, que hoje são um cadastro só.

## Sessão 31 (30/12/2026): navegação por camadas, desligada (ramo camadas-pf-pj-30dez)
- `FEATURE_CAMADAS` e `CONSORCIO_CATEGORIAS_EXTRA` em `server/env.ts`, entregues à tela por `public.config`. Regras puras em `shared/layers.ts`; telas `LayerPicker.tsx`, `DemandWizard.tsx`, `FxNew.tsx`, `Inquiry.tsx` e `Crm.tsx`.
- `products.ts` não mudou: a lista dele aparece na tela inicial do Hub mesmo com produto inativo. Os produtos novos vivem em `LAYERED_SERVICES`.
- Servidor: com a chave desligada recusa os produtos novos e ignora pessoa e dados do câmbio. Pedido aberto com a chave ligada continua legível se ela for desligada.
- Segunda rodada, no mesmo dia: a chave virou interruptor do Master em Manutenção (`server/_core/layers.ts`, `app_settings` chave `layers`), com interruptor separado para Implementos; home equity e o crédito atual voltaram às camadas; a pessoa no Pipeline passou a vir do CPF ou CNPJ e, sem documento, do que foi marcado no pedido (`crm.pipePeople`).
- Terceira rodada: com as camadas ligadas a demanda começa pelo CPF ou CNPJ (`payload.document`, `shared/document.ts`), conferido também no servidor. A consulta de câmbio segue com a escolha PF ou PJ, porque o cliente já tem cadastro.
- Sem migração. Testes: `shared/layers.test.ts` e `server/tests/camadas.test.ts`; suíte completa rodada com a chave em 0 e em 1. Com 0, 15 telas comparadas com a main tiveram o mesmo HTML.
- Publicada em 30/12/2026 com as camadas desligadas, com o OK do Michel. Ramo `versao-1.1` = código anterior (`6bbc0a4`). Voltar: pelo botão em Manutenção ou publicando o código desse ramo.

## White label (publicado em 30/12/2026; código anterior: `b6456f3`)
- Marca configurável por `BRAND` + `brands/<id>/brand.json`, uma instalação por empresa. Sem a variável, tudo continua Propósito. Ver docs/WHITE_LABEL.md.
- Nome, CNPJ, cidade ou endereço da empresa nunca vão escritos à mão no código: use `brand` de `shared/brand.ts` (há teste que barra).
