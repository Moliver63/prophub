import { useMemo, useState } from "react";
import { trpc, errMsg, type Out } from "../../lib/trpc";
import { Field } from "../../components/ui";
import { Countdown, StatusPill } from "./parts";
import { brl, num, parseNum } from "@shared/format";
import { manualBreakdown, proposalError, validityError, vsTarget } from "@shared/fxmanual";

type View = Out["hub"]["inquiry"];

const fullDate = (d: string | Date) => new Date(d).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" });
const rate4 = (n: number) => `R$ ${num(n, 4)}`;
/** valor para <input type="datetime-local"> no fuso do navegador */
const localInput = (d: Date) => { const z = new Date(d.getTime() - d.getTimezoneOffset() * 60000); return z.toISOString().slice(0, 16); };

function proposalOf(v: View) {
  const op = v.operation; if (!op) return null;
  const o = v.offers.find((x) => x.id === op.offerId);
  return o?.quote ? o : null;
}

/** O que o cliente (e a equipe) vê num pedido manual: o pedido, e a proposta quando chega. */
export function ManualRequest({ v }: { v: View }) {
  const p = v.inquiry.params as any; const out = p.direction === "saida";
  const o = proposalOf(v); const q = o?.quote; const expired = v.display === "proposta_expirada";
  const iofPct = o?.iofPct;
  const diff = q ? vsTarget(q.effectiveRate, p.targetEffectiveRate, p.direction) : null;
  return (
    <section className="card manual" aria-labelledby="mr-title">
      <div className="row between"><h2 id="mr-title" className="h3" style={{ margin: 0 }}>{q ? "Proposta da equipe" : "Seu pedido de cotação"}</h2><StatusPill s={v.display} /></div>
      <dl className="mx" style={{ marginTop: 14 }}>
        <div><dt>Operação</dt><dd>{out ? "Pagamento ao exterior" : "Recebimento do exterior"}</dd></div>
        <div><dt>Valor</dt><dd className="num">{p.currency} {num(p.amountForeign)}</dd></div>
        <div><dt>Finalidade</dt><dd>{p.purpose || "Não informada"}</dd></div>
        <div><dt>Sua cotação-alvo</dt><dd className="num">{p.targetEffectiveRate ? rate4(p.targetEffectiveRate) : "Não informada"}</dd></div>
      </dl>
      {p.targetEffectiveRate ? <p className="muted small" style={{ margin: "8px 0 0" }}>A cotação-alvo é a sua meta, usada como referência. A taxa da proposta vem da equipe e o total depende dela e dos custos.</p> : null}

      {!q && <div className="banner warn" role="status"><b>Aguardando cotação.</b> A equipe vai responder com a taxa, o custo total, o prazo e até quando a proposta vale. Você recebe um aviso quando ela chegar.</div>}

      {q && o && (
        <div className={`proposal ${expired ? "dead" : ""}`}>
          {expired
            ? <div className="banner bad" role="status"><b>Proposta expirada.</b> Ela valia até {fullDate(o.expiresAt!)}. Fale com a equipe para receber uma nova proposta.</div>
            : <p className="small" style={{ margin: "14px 0 0" }}>Válida até <b>{fullDate(o.expiresAt!)}</b> · faltam <Countdown to={o.expiresAt} /></p>}
          <table className="breakdown">
            <tbody>
              <tr><th scope="row">Taxa de câmbio oferecida</th><td className="num">{rate4(q.rate)}</td></tr>
              <tr><th scope="row">Valor convertido em reais</th><td className="num">{brl(q.gross)}</td></tr>
              <tr><th scope="row">IOF{iofPct != null ? ` (${num(iofPct, 2)}%)` : ""}</th><td className="num">{out ? "+ " : "− "}{brl(q.iof)}</td></tr>
              <tr><th scope="row">Tarifas</th><td className="num">{out ? "+ " : "− "}{brl(q.fees)}</td></tr>
              <tr className="total"><th scope="row">{out ? "Total que você paga" : "Total líquido que você recebe"}</th><td className="num">{brl(q.finalCost)}</td></tr>
            </tbody>
          </table>
          <dl className="mx" style={{ marginTop: 12 }}>
            <div><dt>Custo efetivo por {p.currency}</dt><dd className="num">{rate4(q.effectiveRate)}</dd></div>
            <div><dt>Prazo de liquidação</dt><dd>D+{q.settlementDays}</dd></div>
            {diff != null && <div><dt>Em relação à sua meta</dt><dd className="num">{Math.abs(diff) < 0.00005 ? "Igual à meta" : `${rate4(Math.abs(diff))} ${diff > 0 ? "acima" : "abaixo"} da meta`}</dd></div>}
            {o.reference && <div><dt>Referência</dt><dd>{o.reference}</dd></div>}
          </dl>
          {o.pendencies.length > 0 && <p className="small" style={{ marginBottom: 0 }}><b>Observação da equipe:</b> {o.pendencies.join(" ")}</p>}
        </div>
      )}
    </section>
  );
}

/** Painel da equipe num pedido manual: preencher e enviar a proposta, renovar e avançar a operação. */
export function ManualStaff({ v, onDone, toast }: { v: View; onDone: () => void; toast: (m: string) => void }) {
  const op = v.operation; const current = proposalOf(v);
  const canPropose = !op || op.status === "aguardando_confirmacao";
  const [open, setOpen] = useState(!op);
  const adv = trpc.hub.advance.useMutation({ onSuccess: () => { onDone(); toast("Etapa registrada."); }, onError: (e) => toast(errMsg(e)) });
  return (
    <section className="card staff">
      <div className="row between"><h3 style={{ margin: 0 }}>Equipe · pedido de cotação manual</h3><span className="pill brass">Visível só para a equipe</span></div>
      <div className="row" style={{ marginTop: 12 }}>
        {canPropose && op && <button className="btn sm" onClick={() => setOpen(!open)}>{v.display === "proposta_expirada" ? "Enviar nova proposta" : "Ajustar e reenviar a proposta"}</button>}
        {op?.status === "confirmada_cliente" && <button className="btn sm primary" onClick={() => adv.mutate({ inquiryId: v.inquiry.id, to: "contratada" })}>Marcar contratada</button>}
        {op?.status === "contratada" && <button className="btn sm primary" onClick={() => adv.mutate({ inquiryId: v.inquiry.id, to: "liquidada" })}>Marcar liquidada</button>}
        {op && !["liquidada", "cancelada"].includes(op.status) && <button className="btn sm" onClick={() => adv.mutate({ inquiryId: v.inquiry.id, to: "cancelada" })}>Cancelar operação</button>}
      </div>
      {canPropose && open && <ProposalEditor v={v} current={current} onSent={(renewed) => { setOpen(false); onDone(); toast(renewed ? "Nova proposta enviada ao cliente." : "Proposta enviada ao cliente."); }} />}
    </section>
  );
}

function ProposalEditor({ v, current, onSent }: { v: View; current: ReturnType<typeof proposalOf>; onSent: (renewed: boolean) => void }) {
  const p = v.inquiry.params as any; const out = p.direction === "saida";
  const ref = v.inquiry.referenceRate as any;
  const cq = current?.quote; const cIof = current?.iofPct;
  const [f, setF] = useState({
    rate: cq ? num(cq.rate, 4) : "", iof: cIof != null ? num(cIof, 2) : (out ? "3,5" : "0,38"), fees: cq ? num(cq.fees, 2) : "0",
    days: String(cq?.settlementDays ?? 1), until: localInput(new Date(Date.now() + 2 * 3600_000)), ref: current?.reference ?? "", note: current?.pendencies.join(" ") ?? "",
  });
  const [step, setStep] = useState<"form" | "preview">("form");
  const [err, setErr] = useState("");
  const send = trpc.hub.sendManualProposal.useMutation({ onSuccess: (r) => onSent(r.renewed), onError: (e) => { setErr(errMsg(e)); setStep("form"); } });
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement>) => { setF({ ...f, [k]: e.target.value }); setErr(""); };
  const vals = { direction: p.direction as "saida" | "entrada", amountForeign: Number(p.amountForeign), rate: parseNum(f.rate), iofPct: f.iof.trim() === "" ? NaN : parseNum(f.iof), feesBrl: f.fees.trim() === "" ? NaN : parseNum(f.fees), settlementDays: Number(f.days) };
  const validIso = f.until ? new Date(f.until).toISOString() : "";
  const problem = proposalError(vals) ?? validityError(validIso || null);
  const b = useMemo(() => (problem ? null : manualBreakdown(vals)), [problem, f]);
  const review = (e: React.FormEvent) => { e.preventDefault(); if (problem) return setErr(problem); setStep("preview"); };
  return (
    <form className="staffform" onSubmit={review} style={{ display: "block" }}>
      {ref && <p className="muted small" style={{ margin: "0 0 10px" }}>PTAX no momento do pedido: {ref.symbol} {num(out ? ref.sell : ref.buy, 4)}. {p.targetEffectiveRate ? `Meta do cliente: ${rate4(p.targetEffectiveRate)} (só referência).` : ""}</p>}
      {step === "form" && (
        <div className="grid3">
          <Field label="Taxa de câmbio oferecida (R$)"><input inputMode="decimal" value={f.rate} onChange={set("rate")} placeholder="5,4800" autoFocus /></Field>
          <Field label="IOF aplicável (%)" hint={out ? "Ex.: 3,5 para pagamentos a terceiros; 0,38 para importação, conforme o caso." : "Normalmente 0,38%, conforme o caso."}><input inputMode="decimal" value={f.iof} onChange={set("iof")} /></Field>
          <Field label="Tarifas (R$)"><input inputMode="decimal" value={f.fees} onChange={set("fees")} /></Field>
          <Field label="Prazo de liquidação (D+)"><input inputMode="numeric" value={f.days} onChange={set("days")} /></Field>
          <Field label="Proposta válida até"><input type="datetime-local" value={f.until} onChange={set("until")} /></Field>
          <Field label="Referência interna (opcional)"><input value={f.ref} onChange={set("ref")} maxLength={80} /></Field>
          <Field label="Observação ao cliente (opcional)" className="full"><input value={f.note} onChange={set("note")} maxLength={300} /></Field>
        </div>
      )}
      {b && (
        <div className="preview" aria-live="polite">
          <p className="eyebrow" style={{ margin: "16px 0 6px" }}>{step === "preview" ? "Prévia final: é isto que o cliente vai ver" : "Prévia do cálculo"}</p>
          <table className="breakdown">
            <tbody>
              <tr><th scope="row">{p.currency} {num(p.amountForeign)} × {rate4(vals.rate)}</th><td className="num">{brl(b.converted)}</td></tr>
              <tr><th scope="row">IOF ({num(vals.iofPct, 2)}%)</th><td className="num">{out ? "+ " : "− "}{brl(b.iof)}</td></tr>
              <tr><th scope="row">Tarifas</th><td className="num">{out ? "+ " : "− "}{brl(b.fees)}</td></tr>
              <tr className="total"><th scope="row">{out ? "Total que o cliente paga" : "Líquido que o cliente recebe"}</th><td className="num">{brl(b.total)}</td></tr>
            </tbody>
          </table>
          <p className="muted small">Custo efetivo {rate4(b.total / vals.amountForeign)} por {p.currency} · liquidação D+{vals.settlementDays} · válida até {fullDate(validIso)}{f.note ? ` · observação: ${f.note}` : ""}</p>
        </div>
      )}
      {err && <p className="err" role="alert">{err}</p>}
      <div className="row" style={{ marginTop: 12 }}>
        {step === "form" && <button className="btn primary sm" type="submit">Revisar proposta</button>}
        {step === "preview" && <>
          <button type="button" className="btn primary sm" disabled={send.isPending} onClick={() => send.mutate({ inquiryId: v.inquiry.id, rate: vals.rate, iofPct: vals.iofPct, feesBrl: vals.feesBrl, settlementDays: vals.settlementDays, validUntil: validIso, reference: f.ref || undefined, note: f.note || undefined })}>{send.isPending ? "Enviando…" : "Enviar proposta"}</button>
          <button type="button" className="btn sm" disabled={send.isPending} onClick={() => setStep("form")}>Voltar e ajustar</button>
        </>}
      </div>
    </form>
  );
}
