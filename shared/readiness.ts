import { buildChecklist, extraFieldsFor, needsFidc, needsKycPj, KYC_PJ_SECTIONS, type Profile, type ServiceKey, type DocStatus } from "./catalog";

export interface DemandPayload {
  profile: Profile;
  services: ServiceKey[];
  details?: Record<string, Record<string, string>>; // por serviço
  kyc?: Record<string, string>;
  fidc?: Record<string, string>;
  notes?: string;
}

export interface Readiness {
  score: number; // 0..100
  missingDocs: string[];
  missingFields: string[];
  blockers: string[];
  ready: boolean;
}

/**
 * Gate de prontidão: a demanda só segue para análise quando o essencial existe.
 * Mesma ideia do quality gate do MecProAI: regra pura, testável, sem I/O.
 */
export function assessReadiness(p: DemandPayload, docs: Record<string, DocStatus>): Readiness {
  const checklist = buildChecklist(p.profile, p.services).filter((c) => c.required);
  const missingDocs = checklist.filter((c) => {
    const st = docs[c.id];
    return !st || st === "pendente" || st === "recusado";
  }).map((c) => c.label);

  const missingFields: string[] = [];
  for (const { service, fields } of extraFieldsFor(p.profile, p.services)) {
    for (const f of fields) {
      if (f.required && !(p.details?.[service]?.[f.key] ?? "").trim()) missingFields.push(f.label);
    }
  }
  if (needsKycPj(p.profile, p.services)) {
    const required = KYC_PJ_SECTIONS.flatMap((s) => s.fields).filter((f) => f.required);
    for (const f of required) if (!(p.kyc?.[f.key] ?? "").trim()) missingFields.push(`KYC PJ: ${f.label}`);
  }
  const blockers: string[] = [];
  if (needsFidc(p.profile, p.services) && !(p.fidc?.fat_medio ?? "").trim()) blockers.push("Questionário FIDC sem faturamento médio.");
  if (p.services.length === 0) blockers.push("Nenhuma demanda selecionada.");

  const total = checklist.length + missingFields.length + (checklist.length ? 0 : 0);
  const done = checklist.length - missingDocs.length;
  const base = checklist.length || 1;
  const score = Math.max(0, Math.min(100, Math.round((done / base) * 100 - missingFields.length * 3)));
  void total;
  return { score, missingDocs, missingFields, blockers, ready: missingDocs.length === 0 && missingFields.length === 0 && blockers.length === 0 };
}
