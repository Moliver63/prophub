# Segurança: medidas aplicadas

- **Sessão:** em produção o servidor não sobe sem `JWT_SECRET` próprio de pelo menos 32 caracteres.
- **Limite de requisições (por IP, em memória):** login e cadastro 10 por 15 min; links por e-mail (confirmar, redefinir) 8 por 15 min e 1 envio por minuto por conta; abrir demanda 10 por hora; acompanhar 30 por 10 min; upload 30 por 10 min; Google 30 por 10 min; geral 900 por minuto. Resposta 429 com `Retry-After`. Em instância única funciona bem; com várias instâncias, trocar por Redis.
- **Upload:** só PDF, JPG, PNG, WebP, DOCX, XLSX e KMZ. O conteúdo real é verificado (assinatura do arquivo coerente com a extensão), PDF com ação de execução e Office com macros são recusados, ZIP e arquivo genérico não são mais aceitos. O nome gravado é aleatório e a extensão vem do tipo verificado.
- **E-mail confirmado (fase 1):** conta nova recebe um link de confirmação (48 h, uso único, só o hash fica no banco). Demandas, fichas de cliente do hub e consultas só são ligadas à conta pelo e-mail depois da confirmação (`linkableEmail` em `shared/identity.ts`). Google e convite aceito contam como confirmação. A migração 0009 marcou como confirmados só equipe, contas com Google do mesmo e-mail e convites aceitos; as demais contas precisam abrir o link.
- **Senha:** "Esqueci minha senha" com link de 1 hora, uso único e resposta igual para e-mail com ou sem conta. Trocar ou redefinir a senha sobe `users.session_version` e derruba as outras sessões (o token de sessão carrega a versão).
- **Documentos (fase 1):** gravados no Cloudflare R2, bucket privado, com Content-Type derivado do conteúdo verificado. Só Master e analista abrem, por redirecionamento para URL assinada que expira em 2 minutos. Arquivos antigos do disco continuam abrindo e podem ser copiados para o R2 pela rota do Master `POST /api/admin/storage-migrate`, sem apagar o disco. O R2 criptografa os objetos em repouso.
- **Cabeçalhos:** `X-Content-Type-Options: nosniff`, `X-Frame-Options: SAMEORIGIN`, `Referrer-Policy`.

## Ainda depende de decisão
- Comissão do indicador aceita com 0% e definida depois (jurídico).
- Acompanhamento por protocolo e e-mail trocado por link temporário (exige e-mail transacional ativo).
- Turnstile: configurar `TURNSTILE_SECRET` e a chave do site para ligar a proteção anti-bot. Sem ele o limite por IP é a única barreira.
