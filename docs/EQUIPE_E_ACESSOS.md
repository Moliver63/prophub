# Equipe e acessos (convites e perfis)

Adaptação do admin multinível da Shadia para o Propósito Hub.

| Shadia | Propósito |
|---|---|
| superadmin | **master** (administrador): gerencia equipe, integrações, parceiros |
| admin | **analista**: opera demandas, documentos, câmbio |
| (sem equivalente) | **assessor**: só a própria carteira no hub |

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

## Login por e-mail ou usuário
- A tela de entrada aceita **e-mail ou nome de usuário** no mesmo campo (se tem `@`, é e-mail).
- Usuário: minúsculas, 3 a 32 caracteres (letras, números, `.`, `-`, `_`), único, nunca com `@`. Cada pessoa define o seu em **Minha conta**. O Master criado no primeiro boot já nasce com `admin`.
- A mensagem de erro é a mesma para usuário inexistente e senha errada.
- Auditoria: `user.username.set`. Migração 0005 (coluna e índice único, aditiva).
