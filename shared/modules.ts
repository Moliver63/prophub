import { brand } from "./brand";
/**
 * Painel de manutenção: catálogo das abas do site e do painel, com liga e desliga.
 * Regras puras, sem I/O. Para incluir uma aba nova basta acrescentar um item ao catálogo.
 *
 * Estados:
 *  - ligado:    aparece no menu e funciona.
 *  - oculto:    some dos menus e links, mas o endereço direto continua funcionando (nada é bloqueado).
 *  - desligado: some dos menus e o endereço mostra "em manutenção". Nas abas públicas o servidor também recusa as ações.
 * O Master sempre consegue abrir uma aba do painel, mesmo desligada, para conferir antes de religar.
 */
export const MODULE_STATES = ["ligado", "oculto", "desligado"] as const;
export type ModuleState = (typeof MODULE_STATES)[number];
export const STATE_LABEL: Record<ModuleState, string> = { ligado: "Ligada", oculto: "Oculta", desligado: "Desligada" };

export type ModuleArea = "site" | "painel" | "hub";
export const AREA_LABEL: Record<ModuleArea, string> = { site: "Site público", painel: "Painel (CRM)", hub: "Painel (hub financeiro)" };

export type ModuleDef = {
  key: string;
  area: ModuleArea;
  label: string;
  /** O que a aba faz, numa linha. */
  help: string;
  /** Endereço principal, para o link no painel de manutenção. */
  path?: string;
  /** Não pode ser desligada (sem ela o sistema ou o próprio painel param). */
  locked?: boolean;
  /** Abas que fazem algo parecido. Usado para a compatibilização e para a sugestão. */
  overlaps?: string[];
  /** Procedimentos do servidor recusados quando desligada (prefixo exato ou terminado em "."). */
  procedures?: string[];
  /** Estado de fábrica, quando o Master ainda não mexeu. */
  defaultState?: ModuleState;
  /** Onde contar uso: tabela do banco ou tipos da Base CRM. */
  usage?: { table?: string; crmKinds?: string[] };
};

const ALL_MODULES: ModuleDef[] = [
  // Site público
  { key: "site_ticker", area: "site", label: "Faixa de cotações", help: "Cotações em movimento no topo do site e do painel." },
  { key: "site_solucoes", area: "site", label: "Soluções", help: "Seção de serviços na página inicial e no rodapé.", path: "/#solucoes" },
  { key: "site_parceiros", area: "site", label: "Para quem é", help: "Seção de clientes, parceiros e indicadores na página inicial.", path: "/#parceiros" },
  { key: "site_demanda", area: "site", label: "Abrir demanda", help: "Formulário público para abrir uma demanda.", path: "/demanda", procedures: ["public.createDemand"], usage: { table: "demands" } },
  { key: "site_acompanhar", area: "site", label: "Acompanhar demanda", help: "Consulta por protocolo e e-mail.", path: "/acompanhar", procedures: ["public.track"] },
  { key: "site_indicador", area: "site", label: "Programa de indicadores", help: "Página e cadastro de indicadores (o portal do indicador já aprovado continua).", path: "/indicador", procedures: ["indicator.submitApplication", "indicator.contractPreview"], usage: { table: "indicators" } },
  { key: "site_hub_cliente", area: "site", label: "Hub de câmbio do cliente", help: "Área do cliente para consultas de câmbio e alertas.", path: "/hub", procedures: ["hub."], usage: { table: "inquiries" } },
  { key: "site_cadastro", area: "site", label: "Criar conta", help: "Cadastro próprio na tela de entrada. Convites da equipe continuam.", path: "/entrar", procedures: ["auth.register", "auth.completeGoogleSignup"] },

  // Painel, na ordem do menu
  { key: "inicio", area: "painel", label: "Início", help: "Primeira tela do painel.", path: "/admin", locked: true },
  { key: "crm_dashboard", area: "painel", label: "Dashboard Gestão", help: "Números da Base CRM importada.", path: "/admin/crm/dashboard", overlaps: ["hub_painel"], usage: { crmKinds: ["client", "pipe", "cambio", "other"] } },
  { key: "crm_clientes", area: "painel", label: "Base de Clientes", help: "Clientes da Base CRM.", path: "/admin/crm/clientes", usage: { crmKinds: ["client"] } },
  { key: "crm_pipeline", area: "painel", label: "Pipeline", help: "Funil da Base CRM importada.", path: "/admin/crm/pipeline", overlaps: ["hub_demandas"], usage: { crmKinds: ["pipe"] } },
  { key: "mercado", area: "painel", label: "Notícias Mercado", help: "Notícias da Agência Brasil.", path: "/admin/mercado" },
  { key: "boletador", area: "painel", label: "Boletador", help: "Calculadora de boleta de câmbio.", path: "/admin/boletador" },
  { key: "crm_cambio", area: "painel", label: "Câmbios Fechados", help: "Câmbios registrados na Base CRM.", path: "/admin/crm/cambio", overlaps: ["hub_cambio"], usage: { crmKinds: ["cambio"] } },
  { key: "crm_outras", area: "painel", label: "Demais operações", help: "Crédito, seguros e demais produtos da Base CRM.", path: "/admin/crm/outras", usage: { crmKinds: ["other"] } },
  { key: "crm_mfo", area: "painel", label: "MFO Clientes", help: "Carteiras e posições de clientes.", path: "/admin/crm/mfo", usage: { crmKinds: ["position", "position_asset"] } },
  { key: "crm_financeiro", area: "painel", label: "Financeiro", help: "Fechamentos do site por mês e o financeiro importado das empresas do grupo.", path: "/admin/crm/financeiro", usage: { crmKinds: ["cambio", "other"] } },
  { key: "partnership", area: "painel", label: "Partnership", help: "Regras do modelo de sócios, histórico de ratings e composição acionária. Só o Master vê.", path: "/admin/partnership" },
  { key: "crm_parceiros", area: "painel", label: "Parceiros", help: "Parceiros, instituições e acessos da Base CRM.", path: "/admin/crm/parceiros", overlaps: ["hub_instituicoes"], usage: { crmKinds: ["partner", "institution", "partner_access"] } },
  { key: "crm_leads", area: "painel", label: "Leads", help: "Contatos e indicações da Base CRM.", path: "/admin/crm/leads", overlaps: ["hub_indicadores"], usage: { crmKinds: ["contact", "referral"] } },
  { key: "crm_importar", area: "painel", label: "Base e revisão", help: "Importação da planilha e revisão de duplicados.", path: "/admin/crm/importar" },
  { key: "usuarios", area: "painel", label: "Usuários", help: "Equipe, acessos e aprovações.", path: "/admin/usuarios", locked: true },
  { key: "hierarquia", area: "painel", label: "Hierarquia e vínculos", help: "Mapa dos perfis a partir do Master e vínculo de cada cliente a um assessor. Só o Master vê.", path: "/admin/hierarquia" },
  { key: "manutencao", area: "painel", label: "Manutenção", help: "Este painel.", path: "/admin/manutencao", locked: true },

  // Hub financeiro
  { key: "hub_painel", area: "hub", label: "Painel do hub", help: "Funil das demandas do site e comissões.", path: "/admin/painel", overlaps: ["crm_dashboard"], usage: { table: "demands" } , defaultState: "oculto" },
  { key: "hub_demandas", area: "hub", label: "Demandas", help: "Demandas abertas pelo site, com documentos.", path: "/admin/pipeline", overlaps: ["crm_pipeline"], usage: { table: "demands" } , defaultState: "oculto" },
  { key: "hub_fechamentos", area: "hub", label: "Fechamentos", help: "Registra fechamento e gera comissão do indicador.", path: "/admin/fechamentos", usage: { table: "closings" } },
  { key: "hub_grupos", area: "hub", label: "Grupos de câmbio", help: "Grupo de WhatsApp de cada fechamento de câmbio (cliente e assessor).", path: "/admin/grupos", usage: { table: "closing_groups" } },
  { key: "hub_cambio", area: "hub", label: "Câmbio (hub)", help: "Consultas de câmbio dos clientes do hub e alertas.", path: "/admin/cambio", overlaps: ["crm_cambio"], usage: { table: "inquiries" } , defaultState: "oculto" },
  { key: "hub_instituicoes", area: "hub", label: "Instituições e parceiros", help: "Cadastro único de instituições financeiras e parceiros comerciais.", path: "/admin/parceiros", overlaps: ["crm_parceiros"], usage: { table: "partners" } , defaultState: "oculto" },
  { key: "hub_base_calculo", area: "hub", label: "Base de cálculo", help: "Percentuais que repartem o resultado do câmbio (instituição, imposto da casa, fatias, parceiros) e a PTAX de referência. Só o Master e quem ele autorizar.", path: "/admin/base-calculo", usage: { table: "calc_base_history" } },
  { key: "hub_aliquotas", area: "hub", label: "Alíquotas e comissões", help: "IOF e IR por finalidade, regras de comissão e origem dos clientes.", path: "/admin/aliquotas", usage: { table: "commission_rules" } },
  { key: "hub_ecossistema", area: "hub", label: "Ecossistema", help: "Fila de envios e integrações do hub.", path: "/admin/ecossistema", usage: { table: "outbox" } },
  { key: "emails", area: "hub", label: "Caixa de e-mails", help: "Caixa de entrada, enviados e registro dos e-mails do sistema.", path: "/admin/emails", usage: { table: "inbox_messages" } },
  { key: "hub_indicadores", area: "hub", label: "Indicadores", help: "Aprovação, percentual e comissões dos indicadores.", path: "/admin/indicadores", overlaps: ["crm_leads"], usage: { table: "indicators" } },
  { key: "integracoes", area: "hub", label: "Integrações", help: "Chaves de API e webhooks.", path: "/admin/integracoes", usage: { table: "api_keys" } },
];
/** Partnership são as regras internas de sócios da Propósito: só existe na marca que liga essa tela. */
export const MODULES = ALL_MODULES.filter((m) => m.key !== "partnership" || brand.partnership);

export const MODULE_KEYS = MODULES.map((m) => m.key);
export const moduleByKey = (key: string) => MODULES.find((m) => m.key === key);

export type MaintenanceMode = { on: boolean; message: string };
export const MAINTENANCE_DEFAULT_MESSAGE = "Estamos fazendo uma atualização. Volte em alguns minutos.";
export const MAINTENANCE_MESSAGE_MAX = 240;
export type ModuleSettings = { states: Record<string, ModuleState>; maintenance: MaintenanceMode };
export const DEFAULT_SETTINGS: ModuleSettings = { states: {}, maintenance: { on: false, message: "" } };

/** Lê o que veio do banco sem confiar no formato: chave desconhecida ou estado inválido é ignorado, aba travada fica sempre ligada. */
export function normalizeSettings(raw: unknown): ModuleSettings {
  const r = (raw && typeof raw === "object" ? raw : {}) as { states?: Record<string, unknown>; maintenance?: { on?: unknown; message?: unknown } };
  const states: Record<string, ModuleState> = {};
  for (const [k, v] of Object.entries(r.states ?? {})) {
    const m = moduleByKey(k);
    if (m && !m.locked && (MODULE_STATES as readonly string[]).includes(v as string) && v !== (m.defaultState ?? "ligado")) states[k] = v as ModuleState;
  }
  const message = typeof r.maintenance?.message === "string" ? r.maintenance.message.slice(0, MAINTENANCE_MESSAGE_MAX) : "";
  return { states, maintenance: { on: r.maintenance?.on === true, message } };
}

export const stateOf = (s: ModuleSettings, key: string): ModuleState => { const m = moduleByKey(key); return m?.locked ? "ligado" : s.states[key] ?? m?.defaultState ?? "ligado"; };
/** Aparece em menus e links. */
export const isShown = (s: ModuleSettings, key: string) => stateOf(s, key) === "ligado";
/** Abre pelo endereço. */
export const isOpen = (s: ModuleSettings, key: string) => stateOf(s, key) !== "desligado";

export function canSetState(key: string, state: string): string | null {
  const m = moduleByKey(key);
  if (!m) return "Aba desconhecida.";
  if (!(MODULE_STATES as readonly string[]).includes(state)) return "Estado inválido.";
  if (m.locked && state !== "ligado") return `${m.label} não pode ser desligada: sem ela o painel para.`;
  return null;
}

const STAFF = ["master", "socio", "analista"];
/**
 * Diz se uma chamada ao servidor deve ser recusada e por qual aba.
 * Equipe do painel (Master, Sócio e Assistente) passa sempre (a equipe testa antes de religar). Só valem as abas do site, que é onde há público.
 * Com o modo manutenção ligado, todas as ações públicas listadas no catálogo param.
 */
export function blockedModule(s: ModuleSettings, path: string, role: string | null | undefined): ModuleDef | null {
  if (role && STAFF.includes(role)) return null;
  for (const m of MODULES) {
    if (m.area !== "site" || !m.procedures) continue;
    const hit = m.procedures.some((p) => (p.endsWith(".") ? path.startsWith(p) : path === p));
    if (hit && (s.maintenance.on || stateOf(s, m.key) === "desligado")) return m;
  }
  return null;
}
export const blockedMessage = (s: ModuleSettings, m: ModuleDef) =>
  s.maintenance.on ? (s.maintenance.message || MAINTENANCE_DEFAULT_MESSAGE) : `${m.label} está temporariamente indisponível.`;

/** Primeira aba que responde por um endereço do painel. */
export function moduleForAdminPath(path: string): ModuleDef | null {
  if (path.startsWith("/admin/demanda/")) return moduleByKey("hub_demandas") ?? null;
  if (path === "/admin/crm") return moduleByKey("crm_dashboard") ?? null;
  return MODULES.find((m) => m.area !== "site" && m.path === path) ?? null;
}

export type Usage = { count: number; last: string | null };
/**
 * Sugestão de compatibilização: ocultar a aba que está sem uso e repete outra que tem uso.
 * Nunca sugere desligar (ocultar não bloqueia nada e se desfaz num clique).
 */
export function suggestion(key: string, usage: Record<string, Usage | undefined>, s: ModuleSettings): string | null {
  const m = moduleByKey(key);
  if (!m || m.locked || !m.overlaps?.length || stateOf(s, key) !== "ligado") return null;
  const mine = usage[key];
  if (!mine || mine.count > 0) return null;
  const twin = m.overlaps.map(moduleByKey).find((o) => o && (usage[o.key]?.count ?? 0) > 0);
  return twin ? `Sem registros, e ${twin.label} faz algo parecido e está em uso. Sugestão: ocultar.` : null;
}
