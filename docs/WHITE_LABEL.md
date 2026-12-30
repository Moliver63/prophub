# White label: uma instalação por empresa

Publicado em 30/12/2026, com o OK do Michel. No site da Propósito aparece só o cartão White label em Manutenção.

O mesmo código atende outras empresas. Cada uma tem a própria instalação: banco de dados, domínio, chaves e marca. Os dados não se encontram.
A separação de várias empresas no mesmo banco **não existe** e não deve ser prometida.

## Como a marca é escolhida
- A variável `BRAND` aponta para `brands/<id>/brand.json`. Sem ela, vale `proposito`.
- A mesma variável precisa estar na montagem e na execução. No Render, uma variável do serviço vale para as duas.
- Marca inexistente, dado faltando ou imagem faltando interrompe a montagem. Nunca cai na marca de outra empresa.
- O navegador recebe só a marca escolhida.

## O que a marca define
Nome, nome curto, nome do Hub, artigo (o/a), empresas e CNPJs, endereço, cidade do foro, quem assina, quem paga o indicador, site, remetente, cores, logos, ícones e PDF de integração.
Textos legais, contrato de indicador, e-mails, grupos de WhatsApp e telas usam esses dados (`shared/brand.ts`).
- `partnership: false` tira a tela Partnership, que traz as regras internas de sócios da Propósito.
- `legalReviewed: false` impede o cadastro de indicador, porque ele aceita um contrato. Mude só depois do OK do jurídico da empresa.

## Criar uma empresa
1. Copie `brands/exemplo` para `brands/<id>` e preencha com os dados que a empresa enviou. O repositório é público: só entra dado que já é público.
2. Troque as nove imagens de `assets`, com os mesmos nomes. Informe em `logo` a largura e a altura do arquivo do logo.
3. Rode `BRAND=<id> npm run build` e `npm test`.
4. Crie no Render um serviço e um banco **novos**, com `BRAND`, `APP_URL`, `JWT_SECRET`, `MASTER_EMAIL`, `MASTER_PASSWORD` e `MAIL_FROM` próprios. Nunca reaproveite banco, segredo ou bucket de outra empresa.
5. O Master da empresa cadastra bancos, percentuais, IOF/IR e comissões. Nada vem da Propósito.

## Falta decidir ou fazer
- Direito de licenciar o sistema, a confirmar no contrato com a Propósito.
- Termos, política e contrato revisados pelo jurídico de cada empresa. O contrato afirma que ela é correspondente bancária: confirme se é verdade.
- A lista de produtos e as regras de câmbio são as mesmas para todas.

`brands/exemplo` é uma empresa fictícia, só para teste. Não publique como empresa real.

## Demonstração no painel da Propósito
Admin > Manutenção > White label (só o Master). Ele digita nome, cores e logo de um interessado e vê o site público com essa marca.
- Vale só para a aba dele (`sessionStorage`). Não vai ao servidor e não muda nada para os clientes.
- Nada é enviado: o navegador recusa qualquer gravação e só deixa passar as consultas públicas (`shared/branddemo.ts`).
- Login, painel, hub e conta não abrem, porque mostrariam dados reais.
- Não cria a empresa. Isso continua sendo uma instalação própria, como acima.
