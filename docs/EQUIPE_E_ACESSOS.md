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
