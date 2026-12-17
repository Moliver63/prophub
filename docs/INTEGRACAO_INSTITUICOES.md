# Conectar instituições de câmbio (uso interno)

Tudo pela tela, sem deploy. Contrato para enviar às empresas: CONTRATO_API_COTACAO.md.

## Antes de publicar esta versão
- Backup do banco (a migração 0019 só cria a tabela `partner_api_calls`).
- Segredos HTTP antigos em texto puro são cifrados na inicialização; a instituição fica inativa até novo teste.
- Não troque o `JWT_SECRET` do Render: as credenciais são cifradas com uma chave derivada dele. Se trocar, cole as credenciais de novo.

## Conectar a primeira instituição (Master)
1. Painel → menu **Hub financeiro → Instituições e parceiros**. Se não aparecer, ligue em **Manutenção** ou abra `/admin/parceiros`.
2. **Nova instituição (guiado)** → nome e tipo → **Continuar**. (Já cadastrada, inclusive vinda da Base CRM: botão **Conexão** na linha.)
3. Modo **API (HTTP assinado)**.
4. Endereço de homologação, ambiente **Homologação**, tempo limite 5.
5. **Gerar segredo** → **Copiar segredo** → envie à instituição por canal seguro (não por e-mail comum) junto com o contrato.
6. **Salvar dados da API**.
7. Quando a instituição avisar que configurou: **Testar conexão**. Corrija até aparecer "Sucesso".
8. Troque para o endereço e o segredo de **produção**, ambiente **Produção**, salve e teste de novo.
9. Confira em **Alíquotas e comissões** se há IOF cadastrado para as finalidades atendidas.
10. **Ativar para clientes**.
11. Faça uma consulta de valor baixo e confira em **Saúde das APIs**.

## Erros do teste
| Mensagem | O que fazer |
|---|---|
| Não foi possível conectar | conferir o endereço; a instituição liberar o acesso |
| Sem resposta em X ms | aumentar o tempo limite (até 10 s) ou pedir ajuste |
| Recusou a assinatura ou a chave (401/403) | conferir segredo e chave nos dois lados |
| A assinatura da resposta não confere | ela deve assinar `timestamp.nonce.corpo` com o nonce recebido |
| Campos fora do contrato | enviar a lista de campos do erro à instituição |
| Valor líquido não fecha | conferir a fórmula da seção 4 do contrato |
| Cotação vencida | `validUntil` no futuro e relógio do servidor certo |

## Regras do sistema
- Só Master muda modo, credenciais, teste, ativação e liberação de margem. Analista edita cadastro e condições parametrizadas.
- Trocar modo, endereço, ambiente ou credencial desativa a instituição até novo teste e ativação.
- Homologação nunca gera preço para cliente.
- Falha da API: se outra instituição respondeu, fica a etapa manual na consulta; se nenhuma respondeu, vira pedido à equipe (contador no menu e e-mail).
- Margem só é conferida quando a instituição envia `costRate`.
- Disjuntor em memória, por instância: reinício do serviço zera a pausa.
- O registro de chamadas não tem limpeza automática.
