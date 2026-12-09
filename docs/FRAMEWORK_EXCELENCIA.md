# FRAMEWORK_EXCELENCIA · regras do projeto

1. **Dinâmico e reutilizável.** Nada de regra presa a um cliente. O que varia vive em `shared/catalog.ts`.
2. **Regra pura em `shared/`.** Sem I/O, com teste em `shared/core.test.ts` (`npm test`).
3. **Anti-alucinação.** IA só resume dados cadastrados e nunca inventa valor, taxa, prazo ou aprovação. Provedor de IA é opcional e há resumo determinístico de fallback.
4. **Copy do site sem prova social inventada.** Sem números de clientes, selos ou depoimentos que não existam. Afirmações regulatórias ficam só no contrato revisado.
5. **Migrações aditivas.** `npm run db:generate`, revisar o SQL, commitar. Nunca `drizzle-kit push` em produção.
6. **Segredos fora do código.** Chaves de API exibidas uma vez, guardadas só como hash SHA-256. Segredo de webhook exibido uma vez.
7. **Dado pessoal.** Documentos só são acessíveis pela equipe autenticada. Cliente acessa pelo par protocolo + e-mail.
8. **Auditoria.** Ação sensível grava em `audit_log`.
9. **Antes de cada commit:** `npm run check`, `npm test`, `npm run build`.
