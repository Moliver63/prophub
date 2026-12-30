/**
 * Liga o site à Base CRM. A estrutura da planilha é o padrão: o que entra pelo site vira registro
 * dos mesmos tipos (pipe, contact, client, cambio, other), com a origem marcada.
 * Regras puras, sem I/O. Testes em crmsync.test.ts.
 */
import { STAGES, SERVICE_BY_KEY, type ServiceKey } from "./catalog";
import { OPERATION_STATUS_LABEL } from "./products";
import { specOf } from "./crmsheet";
import type { PipeStage } from "./crmview";

export const CRM_SOURCES = ["planilha", "site", "equipe"] as const;
export type CrmSource = (typeof CRM_SOURCES)[number];
export const SOURCE_LABEL: Record<CrmSource, string> = { planilha: "Planilha", site: "Site", equipe: "Equipe" };
/** Tipos que a equipe pode criar e editar pelo painel (os mesmos da importação por planilha). */
export const EDITABLE_KINDS = ["client", "contact", "pipe", "cambio", "other", "partner"] as const;
export type EditableKind = (typeof EDITABLE_KINDS)[number];

export const isEmpty = (v: unknown) => v == null || (typeof v === "string" && v.trim() === "");

/** Registro que a reimportação não pode apagar: veio do site, foi criado pela equipe ou teve campo digitado no sistema. */
export const isProtected = (r: { source?: string | null; manualKeys?: string[] | null }) => (r.source ?? "planilha") !== "planilha" || (r.manualKeys?.length ?? 0) > 0;

/**
 * Motivo para não excluir, ou null se pode. Criado pela equipe: pode. Câmbio vindo da planilha: pode (28/12/2026).
 * Registro do site nunca: a sincronização o recria. Quem pode excluir (só o Master) é decidido na rota.
 */
export function removeBlock(kind: string, source?: string | null): string | null {
  const src = source ?? "planilha";
  if (src === "site") return "Registro do site segue a demanda: encerre ou marque como perdida por lá.";
  if (src === "equipe" || (src === "planilha" && kind === "cambio")) return null;
  return "Registro da planilha volta na próxima importação. Corrija na planilha ou edite aqui.";
}

/**
 * Valor que fica num campo quando a planilha traz `incoming`.
 * Sistema prevalece: campo digitado no sistema e já preenchido não muda. Os demais seguem a planilha.
 */
export function mergeField(current: unknown, incoming: unknown, manual: boolean): unknown {
  if (incoming == null) return current;
  if (manual && !isEmpty(current)) return current;
  return incoming;
}

/* ---------- referências dos registros que vêm do site ---------- */
export const refDemand = (id: number) => `site:demand:${id}`;
export const refClosing = (id: number) => `site:closing:${id}`;
export const refInquiry = (id: number) => `site:inquiry:${id}`;
export const refInquiryDeal = (id: number) => `site:inquiry-op:${id}`;
/** Para onde o card leva no painel (a tela de trabalho detalhado do site). */
export function siteLink(ref: string): string | null {
  const m = ref.match(/^site:(demand|inquiry|closing|inquiry-op):(\d+)$/);
  if (!m) return null;
  if (m[1] === "demand") return `/admin/demanda/${m[2]}`;
  if (m[1] === "closing") return "/admin/fechamentos";
  return "/admin/cambio";
}

/* ---------- campos que só o site controla ---------- */
/** Num card ligado a uma demanda ou consulta, estes campos seguem o site e não se editam na Base CRM. */
export const LIVE_KEYS: Record<string, string[]> = { pipe: ["stage", "workflowStage", "value", "owner"] };
export function lockedKeys(kind: string, ref: string): string[] {
  return /^site:(demand|inquiry):/.test(ref) ? LIVE_KEYS[kind] ?? [] : [];
}

/* ---------- etapa ---------- */
const DEMAND_TO_PIPE: Record<string, PipeStage> = {
  novo: "Pré-cadastro", documentos: "Pré-cadastro", analise: "Em análise", encaminhado: "Em análise",
  negociacao: "Formalização", fechado: "Finalizado", perdido: "Encerrado / declinado",
};
export const demandPipeStage = (stage: string): PipeStage => DEMAND_TO_PIPE[stage] ?? "Em análise";
const stageLabel = (stage: string) => STAGES.find((s) => s.key === stage)?.label ?? stage;

const OP_TO_PIPE: Record<string, PipeStage> = {
  proposta_solicitada: "Em análise", proposta_formal: "Em análise", aguardando_confirmacao: "Aprovado",
  confirmada_cliente: "Formalização", nao_executada: "Aprovado", contratada: "Formalização", liquidada: "Finalizado", cancelada: "Encerrado / declinado",
};
export const opPipeStage = (status: string | null | undefined): PipeStage => (status ? OP_TO_PIPE[status] ?? "Em análise" : "Pré-cadastro");

const day = (d: Date | string) => new Date(d).toISOString().slice(0, 10);
const num = (v: unknown): number | null => { const n = typeof v === "number" ? v : v == null || v === "" ? NaN : Number(v); return Number.isFinite(n) ? n : null; };
const clean = (o: Record<string, any>) => Object.fromEntries(Object.entries(o).filter(([, v]) => !isEmpty(v)));

/* ---------- demanda do site ---------- */
export type DemandLike = {
  id: number; protocol: string; profile: string; services: string[]; stage: string;
  contactName: string; contactEmail: string; contactPhone?: string | null; companyOrPerson?: string | null;
  amount?: string | number | null; assignee?: string | null; createdAt: Date | string;
  payload?: { kyc?: Record<string, any>; document?: string } | null;
};
const serviceLabels = (keys: string[]) => keys.map((k) => SERVICE_BY_KEY[k as ServiceKey]?.label ?? k);
export const demandClientName = (d: DemandLike) => (d.companyOrPerson?.trim() || d.payload?.kyc?.razao_social?.trim() || d.contactName).trim();
export const demandDoc = (d: DemandLike) => String(d.payload?.document ?? d.payload?.kyc?.cnpj ?? d.payload?.kyc?.cpf ?? "").trim() || null;

/** Card do Pipeline. `area` e `product` seguem os rótulos dos serviços pedidos. */
export function demandToPipe(d: DemandLike, finder?: string | null): Record<string, any> {
  const labels = serviceLabels(d.services);
  return clean({
    area: labels[0], name: demandClientName(d), date: day(d.createdAt), stage: stageLabel(d.stage), workflowStage: demandPipeStage(d.stage),
    product: labels.join(", "), value: num(d.amount), finder, origin: "Site", owner: d.assignee,
    details: `Demanda ${d.protocol} (${d.profile}) aberta pelo site.`, protocol: d.protocol,
  });
}
/** Contato em Leads. */
export function demandToLead(d: DemandLike): Record<string, any> {
  return clean({ company: demandClientName(d), contact: d.contactName, email: d.contactEmail.toLowerCase(), phone: d.contactPhone, origin: "Site", product: serviceLabels(d.services).join(", ") });
}

/* ---------- fechamento ---------- */
export type ClosingLike = {
  id: number; product: string; bank?: string | null; closedAt: Date | string; originator?: string | null; clientName: string;
  currency?: string | null; quantity?: string | number | null; closingRate?: string | number | null; coverRate?: string | number | null;
  totalBrl?: string | number | null; gross?: string | number | null; taxes?: string | number | null; expenses?: string | number | null;
  reversedAt?: Date | string | null;
};
export const isFx = (product: string) => /c[aâ]mbio|fx/i.test(product);
/** Câmbio vira linha em Câmbios Fechados; o resto, em Demais operações. */
export function closingToRecord(c: ClosingLike): { kind: "cambio" | "other"; data: Record<string, any> } {
  const gross = num(c.gross) ?? 0; const net = gross - (num(c.taxes) ?? 0) - (num(c.expenses) ?? 0);
  if (isFx(c.product)) return { kind: "cambio", data: clean({ date: day(c.closedAt), name: c.clientName, bank: c.bank, origin: c.originator ?? "Site", currency: c.currency, quantity: num(c.quantity), rate: num(c.closingRate), coverage: num(c.coverRate), total: num(c.totalBrl), net, gross }) };
  return { kind: "other", data: clean({ date: day(c.closedAt), name: c.clientName, bank: c.bank, origin: c.originator ?? "Site", product: c.product, gross, net, quantity: num(c.quantity) }) };
}
/** Quem fechou entra na Base de Clientes. */
export function closingToClient(c: ClosingLike, d?: DemandLike | null): Record<string, any> {
  return clean({ name: d ? demandClientName(d) : c.clientName, doc: d ? demandDoc(d) : null, contact: d?.contactName, email: d?.contactEmail?.toLowerCase(), phone: d?.contactPhone, operated: c.product, bank: c.bank, status: "Ativo", approvedOn: day(c.closedAt) });
}

/* ---------- consulta de câmbio do hub ---------- */
export type InquiryLike = { id: number; protocol: string; createdAt: Date | string; params: Record<string, any>; clientName: string; clientEmail?: string | null; clientDoc?: string | null; clientPhone?: string | null; manual?: boolean; stageLabel?: string | null };
export type OperationLike = { status: string; updatedAt?: Date | string | null; partnerName?: string | null; quote?: { rate?: number; finalCost?: number } | null };
export function inquiryToPipe(i: InquiryLike, op?: OperationLike | null): Record<string, any> {
  const p = i.params ?? {};
  const dir = p.direction === "entrada" ? "recebimento" : p.direction === "saida" ? "envio" : null;
  const who = p.profile === "PF" || p.profile === "PJ" ? ` (${p.profile})` : ""; // só existe com as camadas ligadas
  return clean({
    area: "Câmbio", name: i.clientName, date: day(i.createdAt), stage: i.stageLabel ?? (op ? OPERATION_STATUS_LABEL[op.status as keyof typeof OPERATION_STATUS_LABEL] ?? op.status : "Consulta aberta"),
    workflowStage: opPipeStage(op?.status), product: ["Câmbio", dir, p.currency].filter(Boolean).join(" "), value: num(p.amountForeign),
    partner: op?.partnerName, origin: "Hub de câmbio", details: i.manual ? `Pedido de cotação ${i.protocol}${who} enviado à equipe pelo hub de câmbio.` : `Consulta ${i.protocol}${who} aberta no hub de câmbio.`, protocol: i.protocol,
  });
}
/** Operação fechada com a instituição (contratada) ou liquidada vira linha em Câmbios Fechados. */
export function inquiryDealToCambio(i: InquiryLike, op: OperationLike): Record<string, any> | null {
  if (op.status !== "contratada" && op.status !== "liquidada") return null;
  const p = i.params ?? {}; const qty = num(p.amountForeign); const rate = num(op.quote?.rate);
  return clean({ date: day(op.updatedAt ?? i.createdAt), name: i.clientName, bank: op.partnerName, origin: "Hub de câmbio", side: p.direction === "entrada" ? "Exportação" : p.direction === "saida" ? "Importação" : null, currency: p.currency, quantity: qty, rate, total: num(op.quote?.finalCost) ?? (qty != null && rate != null ? Math.round(qty * rate * 100) / 100 : null) });
}

/* ---------- edição pela equipe ---------- */
/** Aplica o que a equipe digitou: só campos do tipo, respeitando os que seguem o site. Devolve os dados e os campos marcados como digitados. */
export function applyEdit(kind: string, ref: string, current: Record<string, any>, manualKeys: string[], patch: Record<string, unknown>) {
  const spec = specOf(kind); if (!spec) throw new Error("Tipo não editável.");
  const locked = new Set(lockedKeys(kind, ref));
  const data = { ...current }; const keys = new Set(manualKeys); const changed: string[] = [];
  for (const f of spec.fields) {
    if (!(f.key in patch) || locked.has(f.key)) continue;
    let v = patch[f.key];
    if (typeof v === "string") v = v.trim();
    if (f.type === "number") v = isEmpty(v) ? null : num(typeof v === "string" ? v.replace(/\./g, "").replace(",", ".") : v);
    if (f.type === "date" && typeof v === "string" && v && !/^\d{4}-\d{2}-\d{2}$/.test(v)) throw new Error(`${f.label}: use o formato AAAA-MM-DD.`);
    if (isEmpty(v)) v = null;
    if (JSON.stringify(data[f.key] ?? null) === JSON.stringify(v)) continue;
    if (v == null) delete data[f.key]; else data[f.key] = v;
    keys.add(f.key); changed.push(f.key);
  }
  const missing = spec.fields.filter((f) => f.required && isEmpty(data[f.key])).map((f) => f.label);
  if (missing.length) throw new Error(`Preencha: ${missing.join(", ")}.`);
  return { data, manualKeys: [...keys], changed };
}
