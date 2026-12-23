/**
 * Hierarquia dos perfis e vínculo cliente → assessor. Regras puras, sem I/O.
 * A ordem fica no banco (app_settings "hierarquia") e o Master troca pela tela. Master é sempre o topo.
 */
import { ROLE_SHORT } from "./staff";

export const HIERARCHY_ROLES = ["master", "socio", "analista", "assessor", "correspondente", "indicador", "cliente"] as const;
export type HierarchyRole = (typeof HIERARCHY_ROLES)[number];

/** Duas leituras possíveis da ordem abaixo do Master. A escolha é do Master. */
export const HIERARCHY_PRESETS = {
  comercial: {
    label: "Comercial: o Assistente apoia o Assessor",
    order: ["master", "socio", "assessor", "analista", "correspondente", "indicador", "cliente"] as HierarchyRole[],
  },
  acesso: {
    label: "Pelo acesso no sistema: quem opera o painel vem antes",
    order: ["master", "socio", "analista", "assessor", "correspondente", "indicador", "cliente"] as HierarchyRole[],
  },
} as const;
export type HierarchyPreset = keyof typeof HIERARCHY_PRESETS;
export const DEFAULT_ORDER: HierarchyRole[] = [...HIERARCHY_PRESETS.comercial.order];

const isRole = (x: unknown): x is HierarchyRole => typeof x === "string" && (HIERARCHY_ROLES as readonly string[]).includes(x);

/** Diz o que está errado numa ordem enviada pela tela, ou null se ela vale. */
export function validateOrder(order: unknown): string | null {
  if (!Array.isArray(order)) return "Ordem inválida.";
  if (order.length !== HIERARCHY_ROLES.length) return "A ordem precisa ter todos os perfis, uma vez cada.";
  if (!order.every(isRole) || new Set(order).size !== order.length) return "A ordem precisa ter todos os perfis, uma vez cada.";
  if (order[0] !== "master") return "O Master é sempre o primeiro nível.";
  return null;
}

/** Lê o que está gravado sem quebrar: perfis desconhecidos saem, os que faltam entram no fim na ordem padrão, Master vai para o topo. */
export function normalizeOrder(raw: unknown): HierarchyRole[] {
  const seen = new Set<HierarchyRole>(["master"]);
  const out: HierarchyRole[] = ["master"];
  if (Array.isArray(raw)) for (const r of raw) if (isRole(r) && !seen.has(r)) { seen.add(r); out.push(r); }
  for (const r of DEFAULT_ORDER) if (!seen.has(r)) { seen.add(r); out.push(r); }
  return out;
}

/** Nível de cada perfil (1 = topo). Perfis iguais ficam em níveis diferentes: é uma ordem, não um empate. */
export function ranking(order: HierarchyRole[]): { role: HierarchyRole; label: string; level: number }[] {
  return normalizeOrder(order).map((role, i) => ({ role, label: ROLE_SHORT[role] ?? role, level: i + 1 }));
}
/** Quem vem logo abaixo de um perfil (null no último). */
export const nextBelow = (order: HierarchyRole[], role: HierarchyRole): HierarchyRole | null => {
  const o = normalizeOrder(order); const i = o.indexOf(role); return i >= 0 && i < o.length - 1 ? o[i + 1] : null;
};

/* ── Vínculo cliente → assessor ── */

/** Quem pode receber clientes vinculados. */
export const LINK_TARGET_ROLES = ["assessor"] as const;
export const ASSIGN_MODES = ["manual", "rodizio"] as const;
export type AssignMode = (typeof ASSIGN_MODES)[number];
/** Rodízio automático (catraca) pronto no código e desligado: só liga quando o Master pedir. */
export const ROTATION_AVAILABLE = false;

export type HierarchySettings = { order: HierarchyRole[]; assign: { mode: AssignMode; lastAdvisorId: number | null } };
export function normalizeSettings(raw: unknown): HierarchySettings {
  const r = (raw && typeof raw === "object" ? raw : {}) as Record<string, any>;
  const a = (r.assign && typeof r.assign === "object" ? r.assign : {}) as Record<string, any>;
  const mode: AssignMode = ROTATION_AVAILABLE && a.mode === "rodizio" ? "rodizio" : "manual";
  const last = Number.isInteger(a.lastAdvisorId) && a.lastAdvisorId > 0 ? (a.lastAdvisorId as number) : null;
  return { order: normalizeOrder(r.order), assign: { mode, lastAdvisorId: last } };
}

/** Catraca: o próximo assessor depois do último que recebeu, em ordem de cadastro (id), voltando ao primeiro no fim. */
export function nextInRotation(advisorIds: number[], lastId: number | null): number | null {
  const ids = [...new Set(advisorIds)].sort((a, b) => a - b);
  if (!ids.length) return null;
  if (lastId == null) return ids[0];
  return ids.find((i) => i > lastId) ?? ids[0];
}

/** Só conta de cliente é vinculada a assessor. */
export function canBeLinked(client: { role: string } | null | undefined): string | null {
  if (!client) return "Cliente não encontrado.";
  if (client.role !== "cliente") return "Só contas de cliente são vinculadas a um assessor.";
  return null;
}
/** O assessor precisa estar ativo e aprovado. */
export function canReceiveClients(u: { role: string; active: boolean; approved: boolean } | null | undefined): string | null {
  if (!u) return "Assessor não encontrado.";
  if (!(LINK_TARGET_ROLES as readonly string[]).includes(u.role)) return "Escolha uma pessoa com o perfil Assessor.";
  if (!u.active || !u.approved) return "Esse assessor está desativado ou ainda não foi aprovado.";
  return null;
}
