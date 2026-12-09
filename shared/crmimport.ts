/**
 * Leitura do HTML de origem do CRM da Propósito (arquivo único com blocos <script type="application/json">).
 * Regra pura, sem I/O. O arquivo real traz CPF, conta e e-mail de pessoas: ele é importado para o banco por
 * quem tem perfil Master e nunca entra no repositório.
 */
export type CrmRecordInput = { kind: string; ref: string; line: number | null; name: string | null; data: Record<string, any> };
export type CrmParsed = { source: string; records: CrmRecordInput[]; datasets: Record<string, unknown>; counts: Record<string, number> };

const BLOCKS = ["contactSeed", "otherSeed", "seed", "managementSeed"] as const;
export const B2B_FIELDS = ["name", "doc", "contract", "commission", "contact", "origin", "manager", "phone", "email", "bank", "agency", "account", "pix", "invoice", "value", "comments"] as const;
export const CLIENT_FIELDS = ["flag", "name", "group", "activity", "doc", "commercial", "internal", "finder", "advisor", "contact", "phone", "email", "operated", "bank", "bank2", "account", "product", "iban", "status", "renewal", "renewal2", "approvedOn", "notes"] as const;
export const PIPE_FIELDS = ["area", "line", "name", "date", "stage", "product", "value", "partner", "finder", "origin", "owner", "details", "currency", "usd"] as const;

const text = (v: unknown) => (v == null ? null : String(v).trim() || null);
const obj = <K extends readonly string[]>(keys: K, row: unknown[], skip = 0) => Object.fromEntries(keys.map((k, i) => [k, row[i + skip] ?? null])) as Record<K[number], any>;

/** Extrai os blocos JSON pelo id. Aceita o HTML inteiro ou um JSON já extraído ({ contactSeed, otherSeed, seed, managementSeed }). */
export function extractBlocks(input: string): Record<string, any> {
  const trimmed = input.trimStart();
  const out: Record<string, any> = {};
  if (trimmed.startsWith("{")) {
    const j = JSON.parse(trimmed);
    for (const k of BLOCKS) if (j[k]) out[k] = j[k];
    return out;
  }
  for (const id of BLOCKS) {
    const m = new RegExp(`<script[^>]*\\bid="${id}"[^>]*>([\\s\\S]*?)</script>`).exec(input);
    if (m) out[id] = JSON.parse(m[1]);
  }
  return out;
}

export function parseCrm(input: string): CrmParsed {
  const b = extractBlocks(input);
  if (!b.managementSeed && !b.seed) throw new Error("Arquivo sem dados do CRM (blocos managementSeed ou seed não encontrados).");
  const records: CrmRecordInput[] = [];
  const datasets: Record<string, unknown> = {};
  const push = (kind: string, ref: string, line: number | null, name: unknown, data: Record<string, any>) => records.push({ kind, ref, line, name: text(name), data });
  const source = String(b.managementSeed?.source ?? b.seed?.name ?? "importação");

  for (const [i, r] of (b.contactSeed?.rows ?? []).entries()) push("contact", `c${i + 1}`, i + 1, r[0], { company: r[0] ?? null, contact: r[1] ?? null, email: r[2] ?? null });
  for (const r of b.otherSeed?.rows ?? []) {
    const [row, company, bank, date, origin, product, name, gross, quantity, net, origination, management1, management2, volume] = r;
    push("other", `o${row}`, row, name, { row, company, bank, date, origin, product, name, gross, quantity, net, origination, management1, management2, volume });
  }
  for (const r of b.seed?.rows ?? []) {
    const [line, bank, date, origin, side, name, currency, quantity, rate, coverage, total, net] = r;
    push("cambio", `x${line}`, line, name, { line, bank, date, origin, side, name, currency, quantity, rate, coverage, total, net });
  }
  if (b.seed?.detail) datasets.closureSheet = b.seed.detail;

  const m = b.managementSeed;
  if (m) {
    for (const [line, row] of m.clients ?? []) push("client", `l${line}`, line, row[1], obj(CLIENT_FIELDS, row));
    const ids: Record<string, string> = m.pipeIds ?? {};
    for (const r of m.pipe ?? []) {
      const d = obj(PIPE_FIELDS, r);
      push("pipe", ids[`${d.area}|${d.line}`] ?? `${d.area}|${d.line}`, d.line, d.name, d);
    }
    for (const [line, ...cells] of m.partners ?? []) push("partner", `p${line}`, line, cells[0], obj(B2B_FIELDS, cells));
    for (const [i, r] of (m.partnerAccess ?? []).entries()) push("partner_access", `a${i + 1}`, i + 1, r[0], { cells: r });
    for (const [i, r] of (m.partnerReferrals ?? []).entries()) push("referral", `r${i + 1}`, i + 1, r[0], { cells: r });
    for (const inst of m.institutions ?? []) push("institution", String(inst.id ?? inst.name), inst.sourceLine ?? null, inst.name, inst);
    for (const [i, r] of (m.positions ?? []).entries()) push("position", `s${i + 1}`, i + 1, r[0], { name: r[0], origin: r[1], refMonth: r[2], last: r[3], count: r[4], values: r[5] });
    for (const [i, r] of (m.positionAssets ?? []).entries()) push("position_asset", `t${i + 1}`, r[4] ?? i + 1, r[0], { name: r[0], code: r[1], asset: r[2], assetClass: r[3], line: r[4], values: r[5] });
    for (const k of ["clientHeaders", "institutionHeaders", "institutionSource", "bankSource", "positionMonths", "finance", "dashboard", "scorecard", "pipeIds", "legacyPipeIds"]) if (m[k] != null) datasets[k] = m[k];
  }
  const counts: Record<string, number> = {};
  for (const r of records) counts[r.kind] = (counts[r.kind] ?? 0) + 1;
  return { source, records, datasets, counts };
}
