# Segurança: medidas aplicadas

- **Sessão:** em produção o servidor não sobe sem `JWT_SECRET` próprio de pelo menos 32 caracteres.
- **Limite de requisições (por IP, em memória):** login e cadastro 10 por 15 min; abrir demanda 10 por hora; acompanhar 30 por 10 min; upload 30 por 10 min; Google 30 por 10 min; geral 900 por minuto. Resposta 429 com `Retry-After`. Em instância única funciona bem; com várias instâncias, trocar por Redis.
- **Upload:** só PDF, JPG, PNG, WebP, DOCX, XLSX e KMZ. O conteúdo real é verificado (assinatura do arquivo coerente com a extensão), PDF com ação de execução e Office com macros são recusados, ZIP e arquivo genérico não são mais aceitos. O nome gravado é aleatório e a extensão vem do tipo verificado.
- **Cabeçalhos:** `X-Content-Type-Options: nosniff`, `X-Frame-Options: SAMEORIGIN`, `Referrer-Policy`.

## Ainda depende de decisão
- Comissão do indicador aceita com 0% e definida depois (jurídico).
- Acompanhamento por protocolo e e-mail trocado por link temporário (exige e-mail transacional ativo).
- Armazenamento de documentos em R2 ou S3 (o disco do plano gratuito é efêmero).
- Turnstile: configurar `TURNSTILE_SECRET` e a chave do site para ligar a proteção anti-bot. Sem ele o limite por IP é a única barreira.
