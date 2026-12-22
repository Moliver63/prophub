# Pendências do contrato de indicador (para o jurídico)

9. **Base da comissão (em aberto).** O modelo de 22/12/2026 mantém "resultado líquido (valor bruto − impostos − despesas)". O cálculo do sistema (commission_rules, padrão novo) usa margem operacional antes de comissões; indicadores antigos foram migrados com resultado líquido. Decisão do Michel pendente.

O contrato digital em `shared/contract.ts` parte do modelo em docx. Antes de produção:

1. **Nomenclatura.** O título diz "contrato", o corpo diz "convênio". Padronizei em "contrato". Confirmar.
2. **Percentual em branco.** O modelo traz "00,00%". No hub, o percentual é definido pelo Master na aprovação e aparece na cláusula 3.3 do contrato mostrado ao indicador. O aceite hoje registra o texto com 0%. Decidir se o aceite deve ocorrer depois da definição do percentual (recomendado).
3. **Pagamento em conta PJ (atualizado em 22/12/2026).** O modelo recebido em 22/12/2026 passou a pagar "na conta PJ" por PIX, coerente com a Nota Fiscal da cláusula 3.2, e descreve a PARTE1 como pessoa jurídica com CNPJ. O cadastro do Hub ainda aceita CPF: o contrato digital usa a redação de pessoa jurídica quando o documento é CNPJ e a genérica quando é CPF. Decidir se o programa de indicadores passa a aceitar só CNPJ.
4. **Normas citadas.** Resolução 2.202/1995, Resolução 3.568/2008, Circular 3.691/2013 e Circular 3.461/2009 podem ter sido substituídas por normas mais novas (marco cambial, regras de correspondentes e de PLD/FT). Confirmar a lista vigente.
5. **Afirmação regulatória.** O considerando (b) afirma credenciamento como correspondente no Banco Central. Conferir a redação exata, já que o site público não repete essa afirmação.
6. **Assinatura eletrônica.** O hub guarda nome digitado, documento, IP, user agent, data e hash SHA-256 do texto. Avaliar se basta ou se exige certificado ICP-Brasil / plataforma de assinatura.
7. **Contraparte.** Registrada quando o Master ativa o indicador. Desde a versão 2026.12-digital, o fecho do contrato nomeia quem assina pela Propósito conforme o modelo: Rodrigo Ribeiro Madke (CEO) e Luis Eduardo Pires Valente.
8. **Cláusula 2.3.** Digitação no Sisbacen: o texto não cabe a indicador que apenas indica clientes. Rever o escopo.

# Termos de Uso, Política de Privacidade e Política de Uso (para o jurídico)

Os três textos estão em `shared/legal.ts` (versão 1.0, 09/12/2026) e foram escritos a partir da legislação (LGPD, Marco Civil da Internet, CDC, Lei de Direitos Autorais, Lei do Software, Lei da Propriedade Industrial, Lei 9.613/1998) e do que o sistema realmente faz. **São um ponto de partida, não parecer jurídico.** Revisar antes de depender deles:

1. **Controlador.** Os textos tratam o grupo (as três empresas) como controlador. Definir qual empresa é a controladora formal de cada tratamento e se há controladoria conjunta.
2. **Encarregado e canal do titular.** O art. 41 da LGPD e a regulamentação da ANPD pedem identidade e contato públicos. Sem `PRIVACY_EMAIL` e `PRIVACY_OFFICER` no Render, os textos remetem ao formulário "Abrir demanda". Definir o e-mail (ex.: um endereço de privacidade da empresa) e o nome.
3. **Natureza da atuação.** O texto fala em "intermediação" e "apoio ao atendimento". O contrato do indicador e a triagem de IA falam em correspondente bancária. Confirmar o enquadramento regulatório (Banco Central, correspondente, câmbio) e ajustar a seção 3 dos Termos. A empresa de valores mobiliários do grupo (CVM) pode exigir avisos próprios.
4. **Custos e remuneração.** Os Termos dizem que abrir demanda é gratuito e que qualquer remuneração é informada antes da contratação. Confirmar com o modelo comercial.
5. **Prazos de guarda.** Há apenas o mínimo de 6 meses para registros de acesso (Marco Civil, art. 15) e remissão a prazos legais e regulatórios. Definir uma tabela de retenção (cadastro, documentos, KYC, PLD, contratos).
6. **Bases legais.** Conferir a escolha por base legal de cada finalidade, em especial legítimo interesse (segurança, auditoria, melhoria) e o compartilhamento com instituições.
7. **Transferência internacional.** Render, Resend, Groq, Google e Meta podem operar fora do Brasil. Confirmar a região de hospedagem e as garantias contratuais (art. 33 LGPD, Resolução CD/ANPD 19/2024).
8. **IA na triagem.** Hoje só segue para Groq/Gemini um resumo (protocolo, perfil, serviços, nome, valor, prontidão e pendências), nunca os arquivos, e só se as chaves estiverem ativas. Se o uso crescer, rever.
9. **Cookies.** O Google Analytics só carrega após consentimento (aviso com os dois botões em pé de igualdade). Se novas ferramentas de terceiros entrarem, atualizar a lista de cookies na política.
10. **Aceite dos termos.** Hoje o aceite é por aviso com link no cadastro, no login com Google, no convite e no envio de demanda. Avaliar se vale registrar o aceite (versão, data, IP) por usuário, como já é feito no contrato do indicador.
11. **Foro e consumidor.** Foro de Porto Alegre, ressalvado o domicílio do consumidor (CDC). Conferir.
12. **Direitos autorais e criação.** O rodapé diz "© 2026 Propósito Partners. Todos os direitos reservados" e credita a criação e o desenvolvimento ao Lab Quântico de Software. Confirmar a titularidade do software e o texto do crédito.
