# Páginas legais e rodapé

- Rotas públicas: `/termos-de-uso`, `/politica-de-privacidade`, `/politica-de-uso`. Conteúdo em `shared/legal.ts` (versão e data no topo do arquivo), página em `client/src/pages/Legal.tsx`.
- Rodapé: links legais, "Preferências de cookies", CNPJs e endereço das três empresas, e a linha "© 2026 Propósito Partners. Todos os direitos reservados. Criação e desenvolvimento: Lab Quântico de Software."
- Cookies: Google Analytics 4 só carrega depois que a pessoa aceita (`ph_cookies` no navegador). O aviso aparece sozinho só se `VITE_GA4_ID` estiver configurado. O rodapé reabre a escolha a qualquer momento.
- Aceite: aviso com links nos formulários de cadastro, login com Google, convite e demanda.
- Variáveis de ambiente (Render): `PRIVACY_EMAIL` (canal do titular, opcional) e `PRIVACY_OFFICER` (nome do encarregado, opcional). Sem elas, o texto remete ao "Abrir demanda".
- Ao mudar os textos: atualizar `LEGAL_VERSION` e `LEGAL_UPDATED`, e rodar `npm test` (há testes de integridade do conteúdo).
- Pontos para o jurídico: `docs/PENDENCIAS_JURIDICAS.md`, seção "Termos de Uso, Política de Privacidade e Política de Uso".
