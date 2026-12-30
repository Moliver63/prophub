# Painel de manutenção (liga e desliga das abas)

Tela **Manutenção** no painel (`/admin/manutencao`), só para o Master. Catálogo das abas em `shared/modules.ts` (regras puras, testes em `shared/modules.test.ts`). Aba nova = um item a mais no catálogo.

## Estados
- **Ligada**: aparece no menu e funciona. É o padrão (sem configuração, tudo ligado).
- **Oculta**: some dos menus, botões e links. O endereço direto continua abrindo. Bom para compatibilizar abas repetidas sem bloquear ninguém.
- **Desligada**: some e o endereço mostra "em manutenção".
  - Site público: o servidor também recusa a ação (503) para quem não é da equipe. Master e analista continuam usando, para testar.
  - Painel: some para o analista; o Master ainda abre pelo endereço, com uma faixa avisando.
- Travadas (sempre ligadas): Início, Usuários e Manutenção.

Nenhum estado apaga dados.

## Site inteiro em manutenção
Chave única com aviso editável. O público vê só o aviso. Ficam no ar: login, páginas legais e o painel. Todas as ações públicas do catálogo (abrir demanda, acompanhar, cadastro de indicador, hub do cliente, criar conta) são recusadas no servidor. A equipe logada navega normalmente, com uma faixa avisando.

## Navegação por camadas (PF/PJ)
Dois interruptores do Master no mesmo cartão: as camadas (desligadas por padrão, com confirmação para ligar; o botão aparece como "Ativar a versão 1.2" e "Voltar para a versão 1.1") e "Implementos no Consórcio". Rotas `admin.layers` e `admin.setLayers`, só Master. Regras em `server/_core/layers.ts` e `shared/layers.ts`. Cache de 30 s, como as abas. O que cada um faz está em MAPA_DO_SITE.md.

## Compatibilização
O painel tem duas origens: Base CRM (planilha importada) e hub financeiro (site). Pares parecidos: Dashboard Gestão × Painel do hub, Pipeline × Demandas, Câmbios Fechados × Câmbio (hub), Parceiros × Instituições, Leads × Indicadores. A tela mostra os pares lado a lado com quantos registros cada um tem e a data do último. Quando uma aba está vazia e a parecida tem uso, aparece a sugestão de ocultar (nunca de desligar).

Desde a sessão 13 a Base CRM é a tela padrão e recebe os dados do site. Painel do hub, Demandas, Câmbio (hub) e Instituições começam **ocultas** (somem do menu, abrem pelo link "Abrir no hub" de cada registro). O Master religa na tela Manutenção. Só se grava o estado que difere do padrão do módulo (`defaultState` em `shared/modules.ts`).

No rodapé, "Área do cliente" e "Área do parceiro" levavam ao mesmo lugar e viraram um link só.

## Técnica
- Tabela `app_settings` (chave `modules`, migração 0010, aditiva). Cache de 30 s no servidor; com várias instâncias a mudança leva até 30 s para valer em todas.
- Bloqueio no servidor: middleware em `server/_core/trpc.ts` (`moduleGate`), aplicado a todos os procedimentos; decide por `blockedModule`.
- Navegador: `client/src/lib/modules.tsx` (`useModules`, `ModuleGate`, `MaintenanceNotice`).
- Auditoria: `admin.module.set` (de, para), `admin.maintenance.on` e `admin.maintenance.off`.
- Abas do painel desligadas não têm bloqueio no servidor (a Base CRM usa uma consulta comum a várias abas). O acesso ao painel já é só da equipe.

## White label (demonstração)
Cartão que mostra o site público com a marca de um interessado, só na aba do Master. Detalhes em docs/WHITE_LABEL.md.
