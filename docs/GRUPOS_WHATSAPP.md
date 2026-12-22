# Grupo de WhatsApp no fechamento de câmbio

Quando a instituição confirma o fechamento de um câmbio no hub (desde 22/12/2026, regra do manual operacional; antes era na liquidação) ou quando se lança um fechamento de produto "Câmbio" à mão, o sistema grava um registro em `closing_groups` (um por fechamento, índice único) com cliente e assessor. Tela: Painel > Grupos de câmbio (Master e Analista).

## Modo manual (padrão)
1. Criar o grupo no celular com o nome e a descrição copiados da tela.
2. Colar o link de convite. O sistema envia o convite por e-mail e libera o botão "Enviar no WhatsApp".

## API oficial (opcional)
Configurada pelo Master em Painel > Grupos de câmbio > Configuração: ID do número, token (cifrado com chave derivada do JWT_SECRET), teste de conexão e ativação. O manual para leigos está na aba "Manual passo a passo". Com a API ligada, o padrão é um clique em "Confirmar e criar grupo"; há opção de criar sozinho ao liquidar. Variáveis `WHATSAPP_*` ainda valem enquanto nada for salvo pela tela.

## Antes de publicar
1. Backup do banco de produção: `pg_dump "<External Database URL do Render>" -Fc -f backup-AAAA-MM-DD.dump` e conferir com `pg_restore -l`.
2. Só então juntar ao `main`. As migrações (0018) rodam no boot.

## Limites
- Não há liquidação parcial no hub: um fechamento por consulta. Parciais lançadas como fechamentos separados geram um grupo cada.
- O envio do convite por WhatsApp é por clique (link wa.me). Envio automático exigiria modelo aprovado pela Meta.
- Fechamentos anteriores não são processados sozinhos: aparecem em "Câmbios sem grupo" (até 20).
- Mensagens levam só nome e protocolo. Estorno cancela o grupo pendente.
- O modo API só foi testado com respostas simuladas.
