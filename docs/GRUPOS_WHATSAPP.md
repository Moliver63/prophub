# Grupo de WhatsApp no fechamento de câmbio

Ao liquidar um câmbio no hub (ou lançar um fechamento de produto "Câmbio" à mão), o sistema grava um registro em `closing_groups` (um por fechamento, índice único) com cliente e assessor. Tela: Painel > Grupos de câmbio (Master e Analista).

## Modo manual (padrão)
1. Criar o grupo no celular com o nome e a descrição copiados da tela.
2. Colar o link de convite. O sistema envia o convite por e-mail e libera o botão "Enviar no WhatsApp".

## API oficial (opcional)
`WHATSAPP_GROUPS_ENABLED=1`, `WHATSAPP_TOKEN`, `WHATSAPP_PHONE_ID`. Exige conta comercial oficial (OBA) e número na Cloud API. Máximo de 8 participantes, entrada só por convite. A cada 60 s o link é buscado; se a Meta recusar ou passar de 30 min, o registro volta para manual com o motivo.
Referência: https://developers.facebook.com/documentation/business-messaging/whatsapp/groups/

## Limites
- Não há liquidação parcial no hub: um fechamento por consulta. Parciais lançadas como fechamentos separados geram um grupo cada.
- O envio do convite por WhatsApp é por clique (link wa.me). Envio automático exigiria modelo aprovado pela Meta.
- Fechamentos anteriores não são processados sozinhos: aparecem em "Câmbios sem grupo" (até 20).
- Mensagens levam só nome e protocolo. Estorno cancela o grupo pendente.
- O modo API só foi testado com respostas simuladas.
