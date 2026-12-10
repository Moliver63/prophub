# Segurança: medidas aplicadas

- **Sessão:** em produção o servidor não sobe sem `JWT_SECRET` próprio de pelo menos 32 caracteres.
- **Limite de requisições (por IP, em memória):** login, cadastro e recuperação de senha 10 por 15 min; abrir demanda 10 por hora; acompanhar 30 por 10 min; upload 30 por 10 min; Google 30 por 10 min; geral 900 por minuto. Resposta 429 com `Retry-After`. Em instância única funciona bem; com várias instâncias, trocar por Redis.
- **Upload:** só PDF, JPG, PNG, WebP, DOCX, XLSX e KMZ. O conteúdo real é verificado (assinatura do arquivo coerente com a extensão), PDF com ação de execução e Office com macros são recusados, ZIP e arquivo genérico não são mais aceitos. O nome gravado é aleatório e a extensão vem do tipo verificado.
- **Armazenamento:** documentos no Cloudflare R2, bucket privado, token restrito ao bucket. O navegador nunca acessa o R2: o servidor confere o login e repassa o arquivo. Sem as variáveis R2, volta ao disco.
- **Recuperação de senha:** links de uso único, token aleatório de 32 bytes guardado como hash, 60 min (pedido pela pessoa) ou 24 h (gerado pelo Master). O pedido não revela se a conta existe e tem limite próprio (3 por identificador a cada 15 min, além da regra de login por IP). Troca de e-mail feita pelo Master exige a senha dele e avisa os dois endereços.
- **Cabeçalhos:** `X-Content-Type-Options: nosniff`, `X-Frame-Options: SAMEORIGIN`, `Referrer-Policy`.

## Ainda depende de decisão
- Comissão do indicador aceita com 0% e definida depois (jurídico).
- Acompanhamento por protocolo e e-mail trocado por link temporário (exige e-mail transacional ativo).
- Turnstile: configurar `TURNSTILE_SECRET` e a chave do site para ligar a proteção anti-bot. Sem ele o limite por IP é a única barreira.
