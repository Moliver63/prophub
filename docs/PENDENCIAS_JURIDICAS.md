# Pendências do contrato de indicador (para o jurídico)

O contrato digital em `shared/contract.ts` parte do modelo em docx. Antes de produção:

1. **Nomenclatura.** O título diz "contrato", o corpo diz "convênio". Padronizei em "contrato". Confirmar.
2. **Percentual em branco.** O modelo traz "00,00%". No hub, o percentual é definido pelo Master na aprovação e aparece na cláusula 3.3 do contrato mostrado ao indicador. O aceite hoje registra o texto com 0%. Decidir se o aceite deve ocorrer depois da definição do percentual (recomendado).
3. **Pagamento em conta PF.** A cláusula 3.3 original manda pagar "na conta PF do sócio", e a cláusula 3.2 exige Nota Fiscal. Rever a coerência fiscal. O hub usa "chave PIX informada".
4. **Normas citadas.** Resolução 2.202/1995, Resolução 3.568/2008, Circular 3.691/2013 e Circular 3.461/2009 podem ter sido substituídas por normas mais novas (marco cambial, regras de correspondentes e de PLD/FT). Confirmar a lista vigente.
5. **Afirmação regulatória.** O considerando (b) afirma credenciamento como correspondente no Banco Central. Conferir a redação exata, já que o site público não repete essa afirmação.
6. **Assinatura eletrônica.** O hub guarda nome digitado, documento, IP, user agent, data e hash SHA-256 do texto. Avaliar se basta ou se exige certificado ICP-Brasil / plataforma de assinatura.
7. **Contraparte.** Registrada quando o Master ativa o indicador. Texto sobre quem assina pela Propósito deve estar claro.
8. **Cláusula 2.3.** Digitação no Sisbacen: o texto não cabe a indicador que apenas indica clientes. Rever o escopo.
