# Propósito Hub · Contrato padrão de cotação de câmbio (versão 1)

Este documento é a especificação para instituições financeiras e corretoras que querem responder cotações automaticamente ao Propósito Hub. Se a sua instituição ainda não tem API, ele descreve o que precisa ser implementado. Se preferir, podemos desenvolver essa camada com vocês (seção 9).

## 1. Como funciona

1. O cliente pede uma cotação no Propósito Hub.
2. O Hub envia um `POST` HTTPS ao endereço informado pela instituição.
3. A instituição responde na mesma chamada, em JSON, com a cotação.
4. O Hub confere assinatura, formato, validade e valores antes de mostrar a proposta.
5. Se algo falhar, o pedido segue para atendimento manual. A contratação sempre exige confirmação do cliente e efetivação pela instituição. Esta API não contrata nem liquida operação.

Nenhum nome, documento ou contato de cliente é enviado.

## 2. Requisitos

- HTTPS com certificado válido, em domínio público. Endereços IP e redirecionamentos não são aceitos.
- Um endereço de homologação e um de produção.
- Um segredo de assinatura de 32 caracteres ou mais, diferente em cada ambiente, trocado por canal seguro.
- Opcional: chave de acesso, enviada em `Authorization: Bearer <chave>`.
- Tempo de resposta: até 5 segundos por padrão (ajustável entre 1 e 10).
- Resposta de no máximo 64 KB.

## 3. Requisição

Cabeçalhos:

| Cabeçalho | Conteúdo |
|---|---|
| `Content-Type` | `application/json` |
| `X-Hub-Timestamp` | horário do envio, em segundos (Unix) |
| `X-Hub-Nonce` | 32 caracteres hexadecimais, novos a cada envio |
| `X-Hub-Signature` | `sha256=` + HMAC-SHA256 (seção 5) |

Corpo:

```json
{
  "version": "1",
  "product": "cambio",
  "protocol": "CB-202701-A1B2C3",
  "direction": "saida",
  "currency": "USD",
  "amount": 10000,
  "purpose": "Pagamento de importação",
  "maxSettlementDays": 2,
  "test": false
}
```

| Campo | Significado |
|---|---|
| `protocol` | identificador do pedido. O mesmo protocolo pode ser reenviado após falha de rede |
| `direction` | `saida` (cliente paga em reais e envia moeda) ou `entrada` (cliente recebe moeda e converte em reais) |
| `currency` | moeda em 3 letras (ISO 4217) |
| `amount` | valor na moeda estrangeira |
| `purpose` | finalidade da operação, ou `null` |
| `maxSettlementDays` | prazo máximo de liquidação desejado (D+), ou `null` |
| `test` | `true` no teste de conexão. Responda normalmente, sem reservar taxa |

## 4. Resposta

Status `200`, com os cabeçalhos `X-Hub-Timestamp` (horário da resposta) e `X-Hub-Signature`.

```json
{
  "protocol": "CB-202701-A1B2C3",
  "currency": "USD",
  "rate": 5.4321,
  "iof": 190.12,
  "fees": 50.00,
  "netAmount": 54561.12,
  "settlementDays": 1,
  "validUntil": "2027-01-10T15:30:00-03:00",
  "reference": "COT-98765"
}
```

Os valores acima são ilustrativos.

| Campo | Obrigatório | Regra |
|---|---|---|
| `protocol`, `currency` | sim | iguais aos do pedido |
| `rate` | sim | reais por unidade da moeda, já com o preço final ao cliente |
| `iof` | sim | em reais, 0 ou mais |
| `fees` | sim | tarifas cobradas do cliente, em reais, 0 ou mais |
| `netAmount` | sim | em reais. `saida`: `amount × rate + iof + fees`. `entrada`: `amount × rate − iof − fees`. Tolerância de R$ 0,05. Não inclui IR |
| `settlementDays` | sim | inteiro de 0 a 10 (D+) |
| `validUntil` | sim | data e hora ISO 8601 com fuso, pelo menos 30 segundos no futuro |
| `reference` | não | referência interna da instituição, até 80 caracteres |
| `recipientReceives` | não | valor que o destinatário recebe, na moeda |
| `pendencies` | não | até 10 avisos curtos (200 caracteres), exibidos ao cliente |
| `costRate` | não | taxa de repasse ao Propósito, quando houver acordo comercial. Nunca é mostrada ao cliente |
| `institutionFees` | não | tarifas da instituição ao Propósito, em reais |

**Qualquer outro campo faz a resposta ser recusada.** Também são recusadas: cotação vencida, assinatura que não confere, horário com mais de 5 minutos de diferença e, quando `costRate` é informado, cotação com margem negativa.

## 5. Assinatura

Pedido e resposta usam HMAC-SHA256 em hexadecimal, com o segredo do ambiente, sobre o texto:

```
<timestamp>.<nonce>.<corpo>
```

- `corpo` é o texto exato enviado, byte a byte. Não reformate o JSON antes de assinar ou conferir.
- Na resposta, use o **seu** `timestamp` e o **mesmo nonce recebido** no pedido.

Exemplo em Node.js:

```js
const crypto = require("node:crypto");
const sign = (secret, ts, nonce, body) =>
  "sha256=" + crypto.createHmac("sha256", secret).update(`${ts}.${nonce}.${body}`).digest("hex");
```

Para conferir a sua implementação:

- segredo: `segredo-de-exemplo-com-32-caracteres`
- timestamp: `1800000000`
- nonce: `0123456789abcdef0123456789abcdef`
- corpo: `{"version":"1"}`
- assinatura esperada: `sha256=04bd05fb80d077596e08e985c24ce4cad2d14c5b7bb1967a3c75612af3a6d144`

Ao receber o pedido, a instituição deve conferir a assinatura, recusar horário com mais de 5 minutos de diferença e recusar nonce já usado nesse intervalo. Responda `401` quando a assinatura não conferir.

## 6. Erros e disponibilidade

- Use status HTTP de erro (4xx ou 5xx) quando não puder cotar. O pedido segue para atendimento manual.
- O Hub repete o envio uma única vez, e só em falha de conexão.
- Após 3 falhas seguidas, as chamadas ficam pausadas por 2 minutos.

## 7. Homologação

1. Instituição informa o endereço de homologação e os segredos são trocados.
2. O Hub roda o teste de conexão.
3. Juntos conferimos os valores de um envio e de um recebimento.
4. Instituição informa o endereço e o segredo de produção; novo teste; ativação.

## 8. O que informar para começar

Nome e CNPJ; contato técnico; endereços de homologação e produção; se exige chave de acesso; moedas e finalidades atendidas; valores mínimo e máximo; horário de atendimento.

## 9. Sua instituição não tem API?

Podemos desenvolver a camada deste contrato junto com a sua equipe: o endereço que recebe o pedido, a assinatura, a ligação com a sua fonte de preço e os testes de homologação. Escopo, prazo, valor e responsabilidades são combinados em proposta própria, depois de uma conversa técnica. Enquanto a API não existe, a parceria pode operar no modo manual ou com condições cadastradas.
