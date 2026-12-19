# Login com Google

O Google só **identifica** a pessoa. Papel, organização, carteira e permissões continuam definidos pelo Hub (`users.role`, `hub_clients`, `clientAccess`). Login por e-mail e senha segue ativo.

## Rotas e variáveis
- Início: `GET /api/auth/google` (vincular estando logado: `?intent=link`)
- Callback: `GET /api/auth/google/callback`
- Variáveis (Render): `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, opcional `GOOGLE_CALLBACK_URL` (padrão: `APP_URL` + `/api/auth/google/callback`). Sem as duas primeiras o botão não aparece.
- Os endereços do Google só podem ser trocados fora de produção (`GOOGLE_AUTH_URL`, `GOOGLE_TOKEN_URL`, `GOOGLE_JWKS_URL`, `GOOGLE_ISSUER`), para testes com Google simulado.

## Fluxo (código de autorização + PKCE)
1. Início gera `state`, `nonce` e `code_verifier` e os guarda em cookie assinado (httpOnly, 10 min, path `/api/auth`).
2. O callback confere o `state`, troca o código no servidor com o segredo, valida o `id_token` (assinatura via JWKS do Google, emissor, público = client id, validade e `nonce`) e exige `email_verified`.
3. Decisão pura em `shared/oauth.ts` (`decideGoogle`, com testes):
   - Google já vinculado: entra na conta dele.
   - Mesmo e-mail de conta existente sem vínculo: **não entra**. Cookie de pendência (15 min) e a tela pede a senha da conta; só então grava a identidade (`auth.confirmGoogleLink`, com limite de tentativas).
   - Logado em "Minha conta": vincula pela sessão (`/conta`), mesmo com e-mail diferente.
   - Sem conta: primeiro acesso. Cliente é criado na hora (`auth.completeGoogleSignup`, sem senha, `password_set=false`). Indicador segue o cadastro com contrato e aprovação (`indicator.submitApplication` com `viaGoogle`). Assessor, parceiro e equipe entram por convite da equipe e vinculam o Google depois.
4. Desvincular exige senha e só é permitido se a conta tem senha própria (`auth.setPassword` cria uma).

Tabelas: `auth_identities` (provider+subject únicos, um Google por usuário) e coluna `users.password_set` (migração 0002, aditiva). Ações auditadas: `google.login`, `google.link`, `google.signup`, `google.unlink`, `google.recusado`.

## Google Cloud Console
- Tipo: Aplicativo da Web. Escopos: `openid`, `email`, `profile`.
- URI de redirecionamento autorizado: `https://propositohub.com.br/api/auth/google/callback`. O antigo `https://prophub-5xby.onrender.com/api/auth/google/callback` pode ficar cadastrado: desde 19/12/2026 o site usa só o domínio.
- Origem JavaScript autorizada: não é necessária (o fluxo é todo por redirecionamento no servidor).
- Tela de consentimento OAuth: página inicial, política de privacidade e termos em `https://propositohub.com.br`, e `propositohub.com.br` em domínios autorizados.
- O retorno do Google precisa cair no mesmo domínio em que o login começou, porque o cookie de segurança (`ph_goauth`) é do domínio. Com `APP_URL` no domínio próprio e `GOOGLE_CALLBACK_URL` vazio (ou igual ao domínio), tudo fica em `propositohub.com.br`. Um retorno que ainda chegue pelo onrender.com é redirecionado ao domínio com o código (`shared/canonical.ts`).
