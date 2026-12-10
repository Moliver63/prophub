# Fase 1: implantação, custos e reversão

Branch: `fase1-seguranca-infra`. Nada desta fase foi publicado em produção. A produção só muda com aprovação do Michel.

## O que a fase 1 entrega

| Item da auditoria | Situação na branch |
|---|---|
| C5 conta com e-mail alheio via demandas e hub | Corrigido e testado |
| M5 sessão continua após trocar a senha | Corrigido e testado |
| Recuperação de senha | Novo, testado |
| C2 documentos somem no disco do plano free | Código pronto para R2; falta criar o bucket |
| A7 tela diz que enviou e-mail sem provedor | Corrigido; falta configurar o Resend |
| C2 banco free expira em 08/01/2027 | Depende de contratação (abaixo) |
| A10 homologação separada | Roteiro pronto (abaixo); falta criar o serviço |

## Custos mensais (preços públicos de 09–10/12/2026, em dólar)

| Serviço | Opção mínima | Opção recomendada | Observação |
|---|---|---|---|
| Render web (produção) | US$ 7 (0,5 CPU, 512 MB, sem hibernar) | US$ 7 | O app atual roda em 512 MB; subir para US$ 25 só se faltar memória |
| Render Postgres (produção) | US$ 6 (256 MB) + armazenamento | US$ 19 (1 GB RAM) + armazenamento | Armazenamento US$ 0,30/GB; 5 GB = US$ 1,50. Recuperação para um ponto no tempo: 3 dias no workspace Hobby |
| Render homologação | US$ 0 web free + US$ 6 banco | US$ 7 web + US$ 6 banco | Web free hiberna, aceitável para teste; banco free expira em 30 dias, por isso o de US$ 6 |
| Cloudflare R2 | US$ 0 até 10 GB | US$ 0 até 10 GB | Depois US$ 0,015/GB por mês; sem custo de saída |
| Resend (e-mail) | US$ 0 até 3.000/mês e 100/dia | US$ 0 no início; US$ 20 para 50.000/mês | Exige domínio verificado (DNS) |
| Workspace Render Hobby | US$ 0 | US$ 0 | 5 GB de banda/mês incluídos |
| **Total** | **≈ US$ 21/mês** | **≈ US$ 41/mês** | Com Resend Pro: + US$ 20 |

Fontes: render.com/pricing, developers.cloudflare.com/r2/pricing, resend.com/pricing. Conferir no painel antes de contratar; preço do Render é por segundo, proporcional.

## Passo a passo (cada passo depende de aprovação)

1. **Backup antes de tudo.** No painel do Render, banco `prophub-db`: exportar backup lógico (ou `pg_dump` com a URL externa a partir de uma máquina com acesso). Guardar fora do Render. O banco free não tem recuperação para um ponto no tempo.
2. **Banco pago.** Mudar o tipo da instância `prophub-db` para Basic no painel (confirmar que a troca é feita no mesmo banco, sem nova URL). Se o painel exigir banco novo: criar o pago, restaurar o backup do passo 1 e trocar `DATABASE_URL`.
3. **Web pago.** Mudar `prophub` de Free para o tipo de US$ 7. Some a hibernação; alertas e fila de eventos passam a rodar sem pausa.
4. **R2.** Na Cloudflare: criar bucket privado (sem acesso público, sem domínio público), criar token de API com permissão só de leitura e escrita de objetos nesse bucket. No Render, preencher `R2_ACCOUNT_ID`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`, `R2_BUCKET`. Usar `R2_PREFIX=homolog/` na homologação e `demandas/` na produção.
5. **Resend.** Verificar o domínio de envio (registros SPF/DKIM no DNS), criar chave de API, preencher `RESEND_API_KEY`, `MAIL_FROM` (ex.: `Propósito Hub <nao-responder@dominio>`) e `NOTIFY_EMAIL` (caixa da equipe).
6. **Homologação.** Novo web service na branch `homolog`, banco próprio, `SEED_DEMO=1`, `R2_PREFIX=homolog/`, auto-deploy ligado. Produção continua na `main`.
7. **Teste em homologação** com os roteiros abaixo e uma conferência manual: cadastro, e-mail de confirmação real, esqueci a senha, envio e abertura de documento, URL direta do bucket sem assinatura deve dar erro.
8. **Publicação em produção** (só com aprovação): merge da branch na `main`. A migração 0009 roda sozinha ao subir.
9. **Depois de publicar:** Master chama `POST /api/admin/storage-migrate` para copiar ao R2 o que ainda estiver no disco (provavelmente nada, porque o disco do free some a cada deploy). Avisar clientes que já tinham conta que vão receber pedido de confirmação de e-mail ao entrar.

## Efeito nas contas existentes

A migração 0009 marca como confirmados: equipe (master, analista, assessor), contas com Google do mesmo e-mail e convites aceitos. Clientes e indicadores do formulário ficam sem confirmação: continuam entrando e vendo o que abriram logados, mas demandas ligadas só pelo e-mail aparecem depois que abrirem o link. Na tela eles veem o aviso com o botão "Reenviar e-mail de confirmação". **Sem o Resend configurado esse link não chega**, por isso o passo 5 vem antes do 8.

## Reversão

- **Código:** redeploy do commit anterior (`d987338`) no Render. A migração é só aditiva: o código antigo ignora as colunas novas e a tabela `email_tokens`. Nada é apagado.
- **Efeito da reversão:** a falha C5 volta a existir; documentos enviados ao R2 depois da publicação deixam de abrir pelo código antigo (que lê só o disco) até voltar para a versão nova. Nenhum dado se perde.
- **Banco:** restaurar o backup do passo 1 só em caso de corrupção; a migração não altera dados existentes além de preencher `email_verified_at` nas contas da equipe.
- **R2 com problema:** apagar as quatro variáveis `R2_*` faz o servidor voltar a gravar no disco local, sem novo deploy de código.

## Testes

- `npm test`: 71 testes unitários (5 novos em `shared/identity.test.ts`).
- `tests/e2e/fase1.sh <pasta do build anterior>`: sobe o código anterior, reproduz a falha, sobe esta branch sobre a mesma base e roda 31 verificações de ponta a ponta (confirmação, vínculo, redefinição, sessões, upload no bucket, URL assinada, permissões, arquivo antigo, cópia para o R2). Usa S3 local (`s3rver`) no lugar do R2.
- Limite conhecido: o simulador S3 não exige assinatura para leitura. O bloqueio de leitura sem assinatura só é verificável no R2 real (passo 7).

## Riscos que continuam depois da fase 1

- IOF fixo, alertas que criam consultas, CRM isolado, liquidação sem fechamento e máscara monetária seguem como na auditoria (fases 2 a 4).
- Limite de tentativas continua em memória (M6) e Turnstile segue sem chave (M7).
- Contas antigas de clientes dependem de abrirem o link; quem não abrir só perde o vínculo por e-mail, não o acesso.
