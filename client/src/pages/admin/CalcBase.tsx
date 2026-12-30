import { useEffect, useMemo, useState } from "react";
import { trpc, errMsg } from "../../lib/trpc";
import { Field, useToast } from "../../components/ui";
import { brl, num, parseNum } from "@shared/format";
import { dt } from "../hub/parts";
import { CURRENT_DEFAULTS, PTAX_REFERENCE_LABEL, type CalcBase, type PtaxReference } from "@shared/calcbase";
import { brand } from "@shared/brand";

/** Campos em texto na tela; vazio continua vazio (null) ao gravar. */
type Pct = string;
interface Form {
  defaultSpreadPct: Pct;
  houseTaxPct: Pct; baseDiscountPct: Pct;
  slice1Label: string; slice1Pct: Pct; slice2Label: string; slice2Pct: Pct;
  shares: { label: string; pct: Pct }[];
  institutions: Record<string, { bankSharePct: Pct; feeBrl: Pct }>;
  partners: Record<string, { commissionPct: Pct; retentionPct: Pct }>;
  ptaxReference: PtaxReference;
}

const show = (n: number | null | undefined) => (n == null ? "" : num(n, n % 1 === 0 ? 0 : 2));
const read = (s: string): number | null => (s.trim() === "" ? null : parseNum(s));

const toForm = (b: CalcBase, inst: { id: number }[], part: { id: number }[]): Form => ({
  // valor de hoje como valor inicial: salvar sem mexer mantém a conta igual
  defaultSpreadPct: show(b.defaultSpreadPct ?? CURRENT_DEFAULTS.defaultSpreadPct),
  houseTaxPct: show(b.houseTaxPct), baseDiscountPct: show(b.baseDiscountPct),
  slice1Label: b.slice1Label, slice1Pct: show(b.slice1Pct), slice2Label: b.slice2Label, slice2Pct: show(b.slice2Pct),
  shares: b.slice2Shares.map((s) => ({ label: s.label, pct: show(s.pct) })),
  institutions: Object.fromEntries(inst.map((i) => [String(i.id), { bankSharePct: show(b.institutions[i.id]?.bankSharePct), feeBrl: show(b.institutions[i.id]?.feeBrl) }])),
  partners: Object.fromEntries(part.map((p) => [String(p.id), { commissionPct: show(b.partners[p.id]?.commissionPct), retentionPct: show(b.partners[p.id]?.retentionPct) }])),
  ptaxReference: b.ptaxReference,
});

/** Converte a tela para o formato gravado. Devolve a mensagem do primeiro número ilegível. */
function toBase(f: Form): { base?: any; error?: string } {
  const bad: string[] = [];
  const r = (s: string, name: string) => { const v = read(s); if (s.trim() !== "" && !Number.isFinite(v as number)) bad.push(name); return Number.isFinite(v as number) ? v : null; };
  const base = {
    defaultSpreadPct: r(f.defaultSpreadPct, "spread padrão"),
    houseTaxPct: r(f.houseTaxPct, "imposto da casa"), baseDiscountPct: r(f.baseDiscountPct, "desconto-base"),
    slice1Label: f.slice1Label.trim() || "Fatia 1", slice1Pct: r(f.slice1Pct, f.slice1Label), slice2Label: f.slice2Label.trim() || "Fatia 2", slice2Pct: r(f.slice2Pct, f.slice2Label),
    slice2Shares: f.shares.filter((s) => s.label.trim() || s.pct.trim()).map((s) => ({ label: s.label.trim(), pct: r(s.pct, `partilha ${s.label}`) ?? NaN })),
    institutions: Object.fromEntries(Object.entries(f.institutions).map(([k, v]) => [k, { bankSharePct: r(v.bankSharePct, "% sobre o spread"), feeBrl: r(v.feeBrl, "tarifa") }])),
    partners: Object.fromEntries(Object.entries(f.partners).map(([k, v]) => [k, { commissionPct: r(v.commissionPct, "% do parceiro"), retentionPct: r(v.retentionPct, "retenção") }])),
    ptaxReference: f.ptaxReference,
  };
  if (bad.length) return { error: `Confira o número em: ${bad.join(", ")}.` };
  if (base.slice2Shares.some((s) => !s.label || !Number.isFinite(s.pct))) return { error: "Cada linha da partilha precisa de nome e percentual." };
  return { base };
}

const FIELD_LABEL: Record<string, string> = {
  defaultSpreadPct: "Spread padrão",
  houseTaxPct: "Imposto da casa", baseDiscountPct: "Desconto-base", slice1Label: "Nome da fatia 1", slice1Pct: "Fatia 1", slice2Label: "Nome da fatia 2", slice2Pct: "Fatia 2", slice2Shares: "Partilha da fatia 2", ptaxReference: "Referência PTAX",
};
const fmtVal = (v: unknown) => (v == null ? "vazio" : Array.isArray(v) ? v.map((s: any) => `${s.label} ${num(s.pct, 2)}%`).join(", ") : typeof v === "number" ? num(v, 2) : PTAX_REFERENCE_LABEL[v as PtaxReference] ?? String(v));

/** Base de cálculo: percentuais que repartem o resultado do câmbio. Só o Master e quem ele autorizar. */
export default function CalcBasePage() {
  const toast = useToast();
  const q = trpc.calcBase.get.useQuery(); const utils = trpc.useUtils();
  const [f, setF] = useState<Form | null>(null); const [err, setErr] = useState("");
  useEffect(() => { if (q.data && !f) setF(toForm(q.data.base, q.data.cadastro.institutions, q.data.cadastro.partners)); }, [q.data, f]);
  const save = trpc.calcBase.save.useMutation({
    // relê a base antes de remontar o formulário: com os dados antigos ele voltaria vazio, e salvar de novo apagaria tudo
    onSuccess: async (r) => { await utils.calcBase.get.invalidate(); setF(null); utils.calcBase.history.invalidate(); utils.hub.institutions.invalidate(); toast.show(r.changed ? `Base salva (versão ${r.version}). Vale para as operações novas.` : "Nada mudou."); },
    onError: (e) => setErr(errMsg(e)),
  });
  if (q.error) return <div className="card"><h1 className="h2">Base de cálculo</h1><p className="err">{errMsg(q.error)}</p></div>;
  if (!q.data || !f) return null;
  const d = q.data;
  const set = (k: keyof Form) => (e: any) => setF({ ...f, [k]: e.target.value });
  const setInst = (id: number, k: "bankSharePct" | "feeBrl", v: string) => setF({ ...f, institutions: { ...f.institutions, [id]: { ...f.institutions[id], [k]: v } } });
  const setPart = (id: number, k: "commissionPct" | "retentionPct", v: string) => setF({ ...f, partners: { ...f.partners, [id]: { ...f.partners[id], [k]: v } } });
  const submit = (e: React.FormEvent) => {
    e.preventDefault(); setErr("");
    const r = toBase(f); if (r.error) return setErr(r.error);
    save.mutate({ base: r.base, expectedVersion: d.version });
  };
  return (
    <div>
      <h1 className="h2">Base de cálculo</h1>
      <p className="muted small">Os percentuais que o site já usa, agora editáveis aqui. O spread padrão e a PTAX vazios valem o de hoje. O % sobre o spread de cada banco define a receita {brand.da} {brand.short}. Cada mudança fica no histórico e vale para as operações novas. {d.version ? <>Versão {d.version}, salva por {d.updatedBy} em {dt(d.updatedAt as any)}.</> : "Ainda não salva: os valores mostrados são os de hoje."}</p>
      <p className="muted small">Repartição (opcional, só informação): lucro da casa = spread × % da instituição × (1 − imposto da casa); base = lucro × (1 − desconto-base); fatias e comissão do parceiro saem da base. Quando tudo estiver preenchido, cada fechamento guarda essa repartição. A repartição não muda o custo do cliente nem a receita.</p>

      <form onSubmit={submit}>
        <section className="card" style={{ marginTop: 16 }}>
          <h2 className="h3">Usado hoje na cotação</h2>
          <div className="grid3">
            <Field label="Spread padrão sobre a PTAX (%)" hint="Usado na cotação automática da instituição que não tem spread próprio no cadastro. Hoje: 1%."><input inputMode="decimal" value={f.defaultSpreadPct} onChange={set("defaultSpreadPct")} /></Field>
            <Field label="PTAX de referência da consulta" hint="Hoje: a mais recente do dia."><select value={f.ptaxReference} onChange={set("ptaxReference")}>{Object.entries(PTAX_REFERENCE_LABEL).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></Field>
          </div>
          <h2 className="h3" style={{ marginTop: 16 }}>Repartição (opcional)</h2>
          <div className="grid3">
            <Field label="Imposto da casa (%)" hint="Sobre a receita da casa. Confirme a alíquota com o contador."><input inputMode="decimal" value={f.houseTaxPct} onChange={set("houseTaxPct")} /></Field>
            <Field label="Desconto-base (%)" hint="Tirado do lucro da casa antes das fatias."><input inputMode="decimal" value={f.baseDiscountPct} onChange={set("baseDiscountPct")} /></Field>
          </div>
        </section>

        <section className="card" style={{ marginTop: 16 }}>
          <h2 className="h3">Divisão da base</h2>
          <div className="grid3">
            <Field label="Nome da fatia 1"><input value={f.slice1Label} onChange={set("slice1Label")} maxLength={60} /></Field>
            <Field label="Fatia 1 (%)"><input inputMode="decimal" value={f.slice1Pct} onChange={set("slice1Pct")} /></Field>
            <span />
            <Field label="Nome da fatia 2"><input value={f.slice2Label} onChange={set("slice2Label")} maxLength={60} /></Field>
            <Field label="Fatia 2 (%)"><input inputMode="decimal" value={f.slice2Pct} onChange={set("slice2Pct")} /></Field>
          </div>
          <h3 className="h4" style={{ marginTop: 12 }}>Partilha da {f.slice2Label.toLowerCase()} entre sócios</h3>
          <p className="muted small">Soma 100%. Ex.: 66,67% e 33,33% para dividir em 2/3 e 1/3.</p>
          {f.shares.map((s, i) => <div className="row" key={i} style={{ gap: 8, marginBottom: 8 }}>
            <input aria-label="Sócio" placeholder="Sócio" value={s.label} maxLength={60} onChange={(e) => setF({ ...f, shares: f.shares.map((x, j) => (j === i ? { ...x, label: e.target.value } : x)) })} />
            <input aria-label="Percentual da partilha" placeholder="%" inputMode="decimal" style={{ maxWidth: 100 }} value={s.pct} onChange={(e) => setF({ ...f, shares: f.shares.map((x, j) => (j === i ? { ...x, pct: e.target.value } : x)) })} />
            <button type="button" className="linkbtn" onClick={() => setF({ ...f, shares: f.shares.filter((_, j) => j !== i) })}>Remover</button>
          </div>)}
          {f.shares.length < 10 && <button type="button" className="btn sm" onClick={() => setF({ ...f, shares: [...f.shares, { label: "", pct: "" }] })}>Adicionar sócio</button>}
        </section>

        <section className="card" style={{ marginTop: 16 }}>
          <h2 className="h3">Por instituição</h2>
          <p className="muted small">% sobre o spread: a parte do spread que a instituição repassa {brand.crase} {brand.short}. É ela que define a receita de spread nas propostas e nos fechamentos novos. Não tem relação com IOF e IR, que são impostos. Tarifa: valor em reais por operação, guardado para conferência (ainda não entra na repartição).</p>
          <div className="tablewrap"><table><thead><tr><th>Instituição</th><th>% sobre o spread</th><th>Tarifa (R$)</th></tr></thead><tbody>
            {d.cadastro.institutions.map((i) => <tr key={i.id}>
              <td><b>{i.name}</b>{!i.active && <span className="muted small"> (inativa)</span>}</td>
              <td><input aria-label={`% sobre o spread de ${i.name}`} inputMode="decimal" style={{ maxWidth: 90 }} value={f.institutions[i.id]?.bankSharePct ?? ""} onChange={(e) => setInst(i.id, "bankSharePct", e.target.value)} /></td>
              <td><input aria-label={`Tarifa de ${i.name}`} inputMode="decimal" style={{ maxWidth: 110 }} value={f.institutions[i.id]?.feeBrl ?? ""} onChange={(e) => setInst(i.id, "feeBrl", e.target.value)} /></td>
            </tr>)}
            {!d.cadastro.institutions.length && <tr><td colSpan={3} className="muted">Nenhuma instituição cadastrada em Instituições e parceiros.</td></tr>}
          </tbody></table></div>
        </section>

        <section className="card" style={{ marginTop: 16 }}>
          <h2 className="h3">Por parceiro comercial</h2>
          <p className="muted small">Comissão sobre a base e retenção descontada da comissão. Os parceiros vêm do cadastro de Instituições e parceiros.</p>
          <div className="tablewrap"><table><thead><tr><th>Parceiro</th><th>% sobre a base</th><th>Retenção (%)</th></tr></thead><tbody>
            {d.cadastro.partners.map((p) => <tr key={p.id}>
              <td><b>{p.name}</b>{!p.active && <span className="muted small"> (inativo)</span>}</td>
              <td><input aria-label={`% de ${p.name}`} inputMode="decimal" style={{ maxWidth: 90 }} value={f.partners[p.id]?.commissionPct ?? ""} onChange={(e) => setPart(p.id, "commissionPct", e.target.value)} /></td>
              <td><input aria-label={`Retenção de ${p.name}`} inputMode="decimal" style={{ maxWidth: 90 }} value={f.partners[p.id]?.retentionPct ?? ""} onChange={(e) => setPart(p.id, "retentionPct", e.target.value)} /></td>
            </tr>)}
            {!d.cadastro.partners.length && <tr><td colSpan={3} className="muted">Nenhum parceiro comercial cadastrado.</td></tr>}
          </tbody></table></div>
        </section>

        {err && <p className="err" role="alert" style={{ marginTop: 12 }}>{err}</p>}
        <div className="row" style={{ marginTop: 12 }}>
          <button className="btn primary" disabled={save.isPending}>Salvar base</button>
          <button type="button" className="btn" onClick={() => { setErr(""); setF(toForm(d.base, d.cadastro.institutions, d.cadastro.partners)); }}>Desfazer alterações</button>
        </div>
      </form>

      <Simulation form={f} institutions={d.cadastro.institutions} partners={d.cadastro.partners} />
      <History institutions={d.cadastro.institutions} partners={d.cadastro.partners} />
      {d.isMaster && <Editors toast={toast.show} />}
      {toast.node}
    </div>
  );
}

function Simulation({ form, institutions, partners }: { form: Form; institutions: { id: number; name: string }[]; partners: { id: number; name: string }[] }) {
  const [spread, setSpread] = useState("1.000,00"); const [inst, setInst] = useState(""); const [part, setPart] = useState("");
  const conv = useMemo(() => toBase(form), [form]);
  const s = read(spread);
  const ready = !!inst && Number.isFinite(s as number) && !conv.error;
  const q = trpc.calcBase.simulate.useQuery({ spread: (s as number) ?? 0, institutionId: Number(inst), partnerId: part ? Number(part) : null, base: conv.base }, { enabled: ready });
  const r = q.data;
  return (
    <section className="card" style={{ marginTop: 24 }}>
      <h2 className="h3">Simular com o que está na tela</h2>
      <p className="muted small">Não grava nada. Usa os valores da tela, mesmo antes de salvar.</p>
      <div className="grid3">
        <Field label="Spread da operação (R$)"><input inputMode="decimal" value={spread} onChange={(e) => setSpread(e.target.value)} /></Field>
        <Field label="Instituição"><select value={inst} onChange={(e) => setInst(e.target.value)}><option value="">Escolha…</option>{institutions.map((i) => <option key={i.id} value={i.id}>{i.name}</option>)}</select></Field>
        <Field label="Parceiro (opcional)"><select value={part} onChange={(e) => setPart(e.target.value)}><option value="">Nenhum</option>{partners.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></Field>
      </div>
      {conv.error && <p className="err">{conv.error}</p>}
      {q.error && <p className="err">{errMsg(q.error)}</p>}
      {r && !r.ok && <p className="err" role="alert">{r.error}</p>}
      {r && r.ok && <div className="tablewrap"><table><tbody>
        <tr><td>Spread</td><td className="num">{brl(r.spread)}</td></tr>
        <tr><td>Parte da instituição para a casa ({num(r.used.bankSharePct, 2)}%)</td><td className="num">{brl(r.bankShare)}</td></tr>
        <tr><td>Imposto da casa ({num(r.used.houseTaxPct, 2)}%)</td><td className="num">− {brl(r.houseTax)}</td></tr>
        <tr><td><b>Lucro da casa</b></td><td className="num"><b>{brl(r.houseProfit)}</b></td></tr>
        <tr><td>Desconto-base ({num(r.used.baseDiscountPct, 2)}%)</td><td className="num">− {brl(r.baseDiscount)}</td></tr>
        <tr><td><b>Base</b></td><td className="num"><b>{brl(r.base)}</b></td></tr>
        <tr><td>{r.slice1.label} ({num(r.slice1.pct, 2)}%)</td><td className="num">{brl(r.slice1.amount)}</td></tr>
        <tr><td>{r.slice2.label} ({num(r.slice2.pct, 2)}%)</td><td className="num">{brl(r.slice2.amount)}</td></tr>
        {r.slice2.shares.map((x) => <tr key={x.label}><td className="small">  {x.label} ({num(x.pct, 2)}%)</td><td className="num small">{brl(x.amount)}</td></tr>)}
        {r.partner && <tr><td>{r.partner.name ?? "Parceiro"} ({num(r.partner.pct, 2)}%, retenção {num(r.partner.retentionPct, 2)}%)</td><td className="num">{brl(r.partner.gross)} bruto, {brl(r.partner.net)} líquido</td></tr>}
        <tr><td>Restante da base (destino a confirmar)</td><td className="num">{brl(r.remainder)}</td></tr>
      </tbody></table></div>}
    </section>
  );
}

function History({ institutions, partners }: { institutions: { id: number; name: string }[]; partners: { id: number; name: string }[] }) {
  const q = trpc.calcBase.history.useQuery({ limit: 50 });
  const name = (field: string) => {
    const m = field.match(/^(institutions|partners)\.(\d+)\.(\w+)$/);
    if (!m) return FIELD_LABEL[field] ?? field;
    const list = m[1] === "institutions" ? institutions : partners;
    const who = list.find((x) => String(x.id) === m[2])?.name ?? `#${m[2]}`;
    const what = { bankSharePct: "% sobre o spread", feeBrl: "tarifa (R$)", commissionPct: "% sobre a base", retentionPct: "retenção" }[m[3]] ?? m[3];
    return `${who}: ${what}`;
  };
  return (
    <section style={{ marginTop: 32 }}>
      <h2 className="h3">Histórico</h2>
      <div className="tablewrap"><table><thead><tr><th>Versão</th><th>Quem</th><th>Quando</th><th>O que mudou (antes → depois)</th></tr></thead><tbody>
        {(q.data ?? []).map((h) => <tr key={h.id}><td>{h.version}</td><td className="small">{h.changedBy}</td><td className="small">{dt(h.changedAt as any)}</td>
          <td className="small">{h.changes.map((c, i) => <div key={i}>{name(c.field)}: {fmtVal(c.before)} → {fmtVal(c.after)}</div>)}</td></tr>)}
        {!q.data?.length && <tr><td colSpan={4} className="muted">Nenhuma alteração registrada.</td></tr>}
      </tbody></table></div>
    </section>
  );
}

function Editors({ toast }: { toast: (m: string) => void }) {
  const q = trpc.calcBase.editors.useQuery(); const utils = trpc.useUtils();
  const m = trpc.calcBase.setEditor.useMutation({ onSuccess: () => { utils.calcBase.editors.invalidate(); toast("Acesso atualizado."); }, onError: (e) => toast(errMsg(e)) });
  return (
    <section style={{ marginTop: 32 }}>
      <h2 className="h3">Quem pode ver e editar</h2>
      <p className="muted small">O Master sempre pode. Marque quem mais da equipe cuida da base (por exemplo, o responsável pelo câmbio).</p>
      <div className="tablewrap"><table><thead><tr><th>Pessoa</th><th>E-mail</th><th>Pode editar</th></tr></thead><tbody>
        {(q.data ?? []).map((u) => <tr key={u.id}><td>{u.name}</td><td className="small">{u.email}</td>
          <td><input type="checkbox" aria-label={`Liberar ${u.name}`} checked={u.canEditCalcBase} disabled={m.isPending} onChange={(e) => m.mutate({ userId: u.id, allow: e.target.checked })} /></td></tr>)}
        {!q.data?.length && <tr><td colSpan={3} className="muted">Nenhuma pessoa da equipe além do Master.</td></tr>}
      </tbody></table></div>
    </section>
  );
}
