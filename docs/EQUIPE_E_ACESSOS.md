# Equipe e acessos (convites e perfis)

Adaptação do admin multinível da Shadia para o Propósito Hub.

| Shadia | Propósito |
|---|---|
| superadmin | **master** (administrador): gerencia equipe, integrações, parceiros |
| admin | **sócio**: mesmo acesso do assistente (pedido de 23/12/2026) |
| admin | **assistente** (chave interna `analista`): opera demandas, documentos, câmbio |
| (sem equivalente) | **assessor**: só a própria carteira no hub |
| (sem equivalente) | **correspondente**: mesmo acesso do assessor (pedido de 23/12/2026) |

**Analista virou Assistente (23/12/2026).** Só o nome na tela mudou. A chave gravada no banco continua `analista`, então contas, convites, auditoria e permissões antigas seguem valendo sem migração. Grupos em `shared/staff.ts`: `TEAM_ROLES` (painel: master, sócio, assistente), `PORTFOLIO_ROLES` (carteira: assessor, correspondente), `IMPORT_ROLES` (podem receber a liberação de importar a Base CRM: assistente e sócio).

**Promover:** em Usuários, o Master muda o perfil de qualquer pessoa da equipe e promove cliente a qualquer perfil da equipe, inclusive Master (pede confirmação). Hierarquia e vínculo de clientes: docs/HIERARQUIA.md.

Cliente e indicador seguem fora desse fluxo (cadastro e contrato próprios).

## Fluxo
1. Master abre **Equipe e acessos**, informa e-mail e perfil e gera o convite.
2. O link `/convite/<token>` aparece uma vez (também vai por e-mail se o envio estiver ativo). Vale 7 dias, uso único. No banco fica só o hash SHA-256.
3. A pessoa aceita com e-mail e senha (10+ caracteres) ou com Google. No Google, o e-mail verificado precisa ser o do convite.
4. O perfil vem do convite, nunca do Google. O Master pode mudar perfil, desativar e reativar.

## Regras
- Master não altera o próprio perfil nem se desativa.
- Indicador não muda de perfil por esta tela.
- E-mail que já tem conta não recebe convite; só um convite ativo por e-mail.
- Convite aceito, revogado ou expirado não funciona.
- Auditoria: `admin.invite`, `admin.invite.accept`, `admin.invite.revoke`, `admin.role`, `user.deactivate`, `user.reactivate`.

## Primeiro Master
Continua sendo criado no boot por `MASTER_EMAIL` e `MASTER_PASSWORD`.

## Aprovação de cadastros de cliente
- Quem se cadastra sozinho (formulário ou primeiro acesso com Google) nasce `approved = false`.
- Pode entrar e gerenciar a própria senha, mas só vê a tela "Aguardando aprovação" (`/portal`). O login e o `/hub` levam direto para essa tela. Demandas e dados ficam bloqueados no servidor (FORBIDDEN), não só na tela.
- O Master decide em **Equipe e acessos > Aguardando aprovação**, e **escolhe o perfil ao aprovar**: Cliente (padrão, só os próprios dados), Assessor (a própria carteira) ou Analista (opera o painel, com a opção de já liberar a importação da Base CRM). Master nunca sai de uma aprovação. Aprovar envia e-mail à pessoa.
- **Recusar** aceita motivo opcional (até 300 caracteres). A pessoa recebe e-mail e, ao entrar com a senha certa, vê o motivo em vez de erro genérico (senha errada continua com a mensagem única, para não revelar contas). A conta fica inativa e aparece em **Recusados**, onde o Master pode **Reconsiderar** (volta para a fila de aprovação).
- **Mudar perfil de cliente:** a lista "Clientes e indicadores" tem seletor de perfil (Assessor ou Analista). Promover um cadastro ainda não aprovado já o aprova. É o caminho quando alguém entrou como cliente e depois deveria ser da equipe (o convite recusa e-mail que já tem conta).
- Permissões: cliente e assessor não têm permissões soltas, valem as regras por registro (`clientAccess`). A única permissão avulsa é `can_import` do analista. Não há matriz de permissões por pessoa e não é necessária hoje.
- Não passam por essa aprovação: contas existentes (migração 0004 as marca aprovadas), convidados da equipe (o convite já é a aprovação) e indicadores (fluxo próprio de contrato).
- "Acompanhar demanda" por protocolo e e-mail continua aberto.
- Senha mínima de 10 caracteres em cadastro, convite, Minha conta e cadastro de indicador.
- Auditoria: `user.signup`, `google.signup`, `admin.approve` (perfil e importação), `admin.reject` (motivo), `admin.reconsider`, `admin.role`.
- Regras puras e testadas em `shared/staff.ts` (`accountState`, `canDecide`, `canReconsider`, `inactiveLoginMessage`). Migração 0008 (`rejected_at`, `reject_reason`, aditiva).

## Minha conta: e-mail de login e senha
- `auth.changeEmail`: só equipe (master, analista, assessor), exige a senha atual, recusa e-mail já usado, limita tentativas e registra `user.email.change`. A sessão continua. Clientes não trocam e-mail por aqui, porque as demandas deles ligam pelo e-mail de contato.
- `auth.changePassword`: exige a senha atual (mínimo de 10 caracteres) e registra `password.change`.
- `MASTER_EMAIL` só vale quando não existe nenhum Master. Depois disso o e-mail se troca por esta tela.

## Master troca o e-mail de outra pessoa
- Em **Equipe e acessos**, cada linha da equipe e de indicadores tem **Trocar e-mail** (`admin.changeUserEmail`). Vale também para o próprio Master, inclusive o `admin` criado no primeiro boot.
- Pede a senha do Master, limita tentativas, recusa e-mail já usado e o igual ao atual. Cliente fica de fora pelo mesmo motivo de Minha conta. Regra em `shared/passwordreset.ts` (`canAdminChangeEmail`).
- Avisa por e-mail o endereço antigo e o novo, cancela links de nova senha pendentes da pessoa e registra `admin.user.email` com o antes e o depois. A senha não muda.

## Recuperar senha
- **Esqueci minha senha** (link na tela de entrada, `/esqueci-senha`, `auth.requestPasswordReset`): a pessoa informa e-mail ou usuário. A resposta é sempre a mesma, exista ou não a conta. Conta ativa recebe um link de uso único que vale 60 minutos. Registra `password.reset.request`.
- **Link de nova senha** (Equipe e acessos, `admin.passwordResetLink`, só Master, qualquer conta ativa, cliente incluído): vale 24 horas, aparece uma vez na tela para copiar e também vai por e-mail se o envio estiver ativo. Registra `admin.password.reset`.
- `/redefinir-senha/:token`: mostra o e-mail mascarado e o usuário, pede a senha nova duas vezes (mínimo 10), grava, marca o link como usado, avisa por e-mail e já entra. Registra `password.reset`.
- Cada link novo cancela os anteriores ainda não usados da mesma pessoa. No banco fica só o hash SHA-256 do token (tabela `password_resets`, migração 0009, aditiva).
- Sem `RESEND_API_KEY` nada é enviado de fato: o Esqueci minha senha não chega, e o caminho é o Master gerar o link e mandar por um canal seguro.

## Login por e-mail ou usuário
- A tela de entrada aceita **e-mail ou nome de usuário** no mesmo campo (se tem `@`, é e-mail).
- Usuário: minúsculas, 3 a 32 caracteres (letras, números, `.`, `-`, `_`), único, nunca com `@`. Cada pessoa define o seu em **Minha conta**. O Master criado no primeiro boot já nasce com `admin`.
- A mensagem de erro é a mesma para usuário inexistente e senha errada.
- Auditoria: `user.username.set`. Migração 0005 (coluna e índice único, aditiva).
