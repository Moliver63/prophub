import { useState } from "react";
import { Field } from "../../components/ui";
import { trpc, errMsg } from "../../lib/trpc";
import { brl, fx, num, parseAmount, parseNum } from "@shared/format";
import type { BoletaResult } from "@shared/boleta";
import { SYMBOLS_UI } from "./symbols";

const blank = { type: "Saída", currency: "USD", amount: "", priceMode: "spread", rate: "", spread: "", clientRate: "", bank: "", purpose: "", fixedIof: "", quoteIof: "", ir: "0", tariffMode: "Isenta", tariff: "", ptax: "" };

export default function Boletador() {
  const [f, setF] = useState(blank);
  const [res, setRes] = useState<BoletaResult | null>(null);
  const [err, setErr] = useState("");
  const calc = trpc.tools.boleta.useMutation();
  const banks = trpc.tools.boletaBanks.useQuery();
  const taxes = trpc.hub.taxRates.useQuery();
  const dir = f.type === "Entrada" ? "entrada" : "saida";
  const purposes = (taxes.data ?? []).filter((t) => t.active && t.direction === dir);
  const bank = banks.data?.find((b) => b.name === f.bank);
  const bankTaxes = trpc.hub.bankTaxRates.useQuery();
  // a alíquota própria da instituição vem antes da tabela geral
  const rateOf = (purpose: string, bankName: string) => (bankTaxes.data ?? []).find((t) => t.active && t.institution === bankName && t.direction === dir && t.purpose === purpose) ?? purposes.find((t) => t.purpose === purpose);
  const taxFields = (purpose: string, bankName: string) => { const t = purpose ? rateOf(purpose, bankName) : undefined; return t ? { fixedIof: num(t.iofPct, 3), quoteIof: num(t.iofPct, 3), ir: String(t.irPct) } : {}; };
  const names = [...new Set([...purposes, ...(bankTaxes.data ?? []).filter((t) => t.active && t.direction === dir && t.institution === f.bank)].map((t) => t.purpose))];
  // finalidade escolhida preenche IOF e IR com a alíquota cadastrada pela equipe
  const pickPurpose = (e: React.ChangeEvent<HTMLSelectElement>) => setF({ ...f, purpose: e.target.value, ...taxFields(e.target.value, f.bank) });
  const pickBank = (e: React.ChangeEvent<HTMLSelectElement>) => setF({ ...f, bank: e.target.value, ...taxFields(f.purpose, e.target.value) });
  const ptax = trpc.tools.quote.useQuery({ symbol: f.currency as any }, { enabled: SYMBOLS_UI.includes(f.currency) });
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setF({ ...f, [k]: e.target.value });
  const n = (s: string) => (s.trim() ? parseNum(s) : undefined);
  const run = async (e: React.FormEvent) => {
    e.preventDefault(); setErr(""); setRes(null);
    const amount = parseAmount(f.amount);
    if (!Number.isFinite(amount)) return setErr("Informe o valor fixo em reais.");
    if (!f.bank) return setErr("Escolha a instituição.");
    if (!f.fixedIof.trim() || !f.quoteIof.trim()) return setErr("Informe o IOF ou escolha a finalidade para usar a alíquota cadastrada.");
    try {
      setRes(await calc.mutateAsync({ type: f.type as any, currency: f.currency, amount, priceMode: f.priceMode as any, rate: n(f.rate), spread: n(f.spread), clientRate: n(f.clientRate), bank: f.bank, fixedIof: parseNum(f.fixedIof), quoteIof: parseNum(f.quoteIof), ir: f.ir as any, tariffMode: f.tariffMode as any, tariff: n(f.tariff), ptax: n(f.ptax) }) as BoletaResult);
    } catch (x) { setErr(errMsg(x)); }
  };
  const p = ptax.data;
  return (<><h1>Boletador de câmbio</h1><p className="sub">Informe o valor fixo em reais e a taxa. O cálculo segue a regra do BRL FIXED: IOF, IR e tarifa sobre a cotação.</p>
    <div className="grid2" style={{ alignItems: "start" }}>
      <form className="card" onSubmit={run}><div className="grid2">
        <Field label="Tipo de operação"><select value={f.type} onChange={set("type")}><option>Entrada</option><option>Saída</option></select></Field>
        <Field label="Moeda"><input value={f.currency} onChange={set("currency")} maxLength={6} /></Field>
        <Field label="Valor fixo em reais (BRL)" className="full"><input value={f.amount} onChange={set("amount")} inputMode="decimal" placeholder="100.000,00" /></Field>
        <Field label="Forma de cotação"><select value={f.priceMode} onChange={set("priceMode")}><option value="spread">Spread (%)</option><option value="client">Taxa do cliente</option></select></Field>
        <Field label="Instituição" hint={bank && (bank.fee.feeBrl || bank.fee.feeForeign) ? `Tarifa cadastrada: ${bank.fee.feeBrl ? `R$ ${num(bank.fee.feeBrl, 2)}` : ""}${bank.fee.feeBrl && bank.fee.feeForeign ? " + " : ""}${bank.fee.feeForeign ? `${num(bank.fee.feeForeign, 2)} na moeda` : ""}` : undefined}><select value={f.bank} onChange={pickBank}><option value="">Escolha…</option>{(banks.data ?? []).filter((b) => b.active || b.name === f.bank).map((b) => <option key={b.id} value={b.name}>{b.name}{b.active ? "" : " (inativa)"}</option>)}</select></Field>
        <Field label="Finalidade" hint={names.length ? undefined : "Nenhuma alíquota cadastrada para este tipo. Informe o IOF à mão."}><select value={f.purpose} onChange={pickPurpose}><option value="">Informar à mão</option>{names.map((n) => <option key={n} value={n}>{n}</option>)}</select></Field>
        {f.priceMode === "spread" ? <><Field label="Taxa de cobertura / banco"><input value={f.rate} onChange={set("rate")} inputMode="decimal" />{p?.sell != null && <button type="button" className="linkbtn small" style={{ textAlign: "left" }} onClick={() => setF({ ...f, rate: String(p.sell).replace(".", ",") })}>Usar PTAX {f.currency} {num(p.sell, 4)}</button>}</Field>
          <Field label="Spread (%)"><input value={f.spread} onChange={set("spread")} inputMode="decimal" /></Field></> : <Field label="Taxa do cliente" className="full"><input value={f.clientRate} onChange={set("clientRate")} inputMode="decimal" /></Field>}
        <Field label="IOF do BRL FIXED (%)"><input value={f.fixedIof} onChange={set("fixedIof")} inputMode="decimal" /></Field>
        <Field label="IOF da cotação (%)"><input value={f.quoteIof} onChange={set("quoteIof")} inputMode="decimal" /></Field>
        <Field label="IR da cotação (%)"><select value={f.ir} onChange={set("ir")}><option>0</option><option>15</option><option>25</option></select></Field>
        <Field label="Tarifa"><select value={f.tariffMode} onChange={set("tariffMode")}><option>Isenta</option><option>Manual em BRL</option><option>Tarifa cadastrada</option></select></Field>
        {f.tariffMode === "Manual em BRL" && <Field label="Tarifa manual (BRL)"><input value={f.tariff} onChange={set("tariff")} inputMode="decimal" /></Field>}
        {f.tariffMode === "Tarifa cadastrada" && f.currency !== "USD" && !!bank?.fee.feeForeign && <Field label="PTAX USD D-1 (BRL)"><input value={f.ptax} onChange={set("ptax")} inputMode="decimal" /></Field>}
      </div>{err && <p className="err" role="alert">{err}</p>}<div style={{ marginTop: 16 }}><button className="btn primary" disabled={calc.isPending}>Calcular</button></div></form>
      <div className="result" aria-live="polite">{!res ? <p style={{ margin: 0, color: "#b8c4da" }}>Preencha os campos e calcule.</p> : <dl>
        {res.entry != null && <><div><dt>Taxa de entrada</dt><dd>{num(res.entry, 4)}</dd></div><div><dt>Taxa de saída</dt><dd>{num(res.exit!, 4)}</dd></div></>}
        <div><dt>Taxa aplicada (BRL por {f.currency})</dt><dd>{num(res.conversion, 4)}</dd></div>
        <div><dt>Valor em moeda estrangeira</dt><dd>{f.currency} {fx(res.foreign, f.currency)}</dd></div>
        <div><dt>Valor bruto em reais</dt><dd>{brl(res.gross)}</dd></div><div><dt>IOF na cotação</dt><dd>{brl(res.iof)}</dd></div><div><dt>IR na cotação{res.irRate != null && res.irPtaxD2 != null ? ` (base a ${num(res.irRate, 4)}, ${res.irRate > res.conversion ? "PTAX D-2" : `fechamento, maior que a PTAX D-2 de ${num(res.irPtaxD2, 4)}`})` : ""}</dt><dd>{brl(res.ir)}</dd></div><div><dt>Tarifa</dt><dd>{brl(res.fee)}</dd></div>
        {Math.abs(res.difference) >= 0.005 && <div><dt>Diferença para o BRL FIXED</dt><dd>{brl(res.difference)}</dd></div>}
        <div className="total"><dt>{res.incoming ? "Total crédito estimado" : "Total débito estimado"}</dt><dd>{brl(res.total)}</dd></div></dl>}</div>
    </div></>);
}
