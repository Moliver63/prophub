import { useMemo, useState } from "react";
import { trpc, errMsg, type Out } from "../../lib/trpc";
import { Field } from "../../components/ui";
import { Countdown, StatusPill } from "./parts";
import { brl, fx, num, parseNum } from "@shared/format";
import { proposalEconomics, proposalError, proposalQuote, validityError, vsTarget } from "@shared/fxmanual";

type View = Out["hub"]["inquiry"];
type Version = NonNullable<View["versions"]>[number];

const fullDate = (d: string | Date) => new Date(d).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" });
const rate4 = (n: number) => `R$ ${num(n, 4)}`;
/** valor para <input type="datetime-local"> no fuso do navegador */
const localInput = (d: Date) => { const z = new Date(d.getTime() - d.getTimezoneOffset() * 60000); return z.toISOString().slice(0, 16); };
const sign = (out: boolean) => (out ? "+ " : "− ");

/** Quadro do preço ao cliente. É o mesmo na tela do cliente e na prévia da equipe. */
function ClientBreakdown({ q, iofPct, irPct, currency, out }: { q: { rate: number; gross: number; iof: number; ir: number; fees: number; finalCost: number }; iofPct: number; irPct: number; currency: string; out: boolean }) {
  return (
    <table className="breakdown">
      <tbody>
        <tr><th scope="row">Taxa de câmbio</th><td className="num">{rate4(q.rate)}</td></tr>
        <tr><th scope="row">Valor convertido em reais</th><td className="num">{brl(q.gross)}</td></tr>
        <tr><th scope="row">IOF ({num(iofPct, 2)}%)</th><td className="num">{sign(out)}{brl(q.iof)}</td></tr>
        {irPct > 0 && <tr><th scope="row">IR ({irPct}%)</th><td className="num">{sign(out)}{brl(q.ir)}</td></tr>}
        <tr><th scope="row">Tarifas</th><td className="num">{sign(out)}{brl(q.fees)}</td></tr>
        <tr className="total"><th scope="row">{out ? "Total a pagar" : "Total líquido a receber"}</th><td className="num">{brl(q.finalCost)}</td></tr>
      </tbody>
    </table>
  );
}

/** O que o cliente (e a equipe) vê num pedido manual: o pedido, e a proposta vigente quando chega. */
export function ManualRequest({ v }: { v: View }) {
  const p = v.inquiry.params as any; const out = p.direction === "saida";
  const pr = v.proposal; const q = pr?.quote; const expired = v.display === "proposta_expirada";
  const diff = q ? vsTarget(q.effectiveRate, p.targetEffectiveRate, p.direction) : null;
  return (
    <section className="card manual" aria-labelledby="mr-title">
      <div className="row between"><h2 id="mr-title" className="h3" style={{ margin: 0 }}>{q ? "Proposta da equipe" : "Seu pedido de cotação"}</h2><StatusPill s={v.display} /></div>
      <dl className="mx" style={{ marginTop: 14 }}>
        <div><dt>Operação</dt><dd>{out ? "Pagamento ao exterior" : "Recebimento do exterior"}</dd></div>
        <div><dt>Valor</dt><dd className="num">{p.currency} {fx(p.amountForeign, p.currency)}</dd></div>
        <div><dt>Finalidade</dt><dd>{p.purpose || "Não informada"}</dd></div>
        <div><dt>Sua cotação-alvo</dt><dd className="num">{p.targetEffectiveRate ? rate4(p.targetEffectiveRate) : "Não informada"}</dd></div>
      </dl>
      {p.targetEffectiveRate ? <p className="muted small" style={{ margin: "8px 0 0" }}>A cotação-alvo é a sua meta, usada como referência. A taxa da proposta vem da equipe e o total depende dela e dos custos.</p> : null}

      {!q && <div className="banner warn" role="status"><b>Aguardando cotação.</b> A equipe vai responder com a taxa, o custo total, o prazo e até quando a proposta vale. Você recebe um aviso quando ela chegar.</div>}

      {q && pr && (
        <div className={`proposal ${expired ? "dead" : ""}`}>
          {expired
            ? <div className="banner bad" role="status"><b>Proposta expirada.</b> Ela valia até {fullDate(pr.validUntil)}. Fale com a equipe para receber uma nova proposta.</div>
            : <p className="small" style={{ margin: "14px 0 0" }}>Proposta nº {pr.version} · válida até <b>{fullDate(pr.validUntil)}</b> · faltam <Countdown to={pr.validUntil} /></p>}
          <ClientBreakdown q={q} iofPct={pr.iofPct} irPct={pr.irPct} currency={p.currency} out={out} />
          <dl className="mx" style={{ marginTop: 12 }}>
            <div><dt>Custo efetivo por {p.currency}</dt><dd className="num">{rate4(q.effectiveRate)}</dd></div>
            <div><dt>Prazo de liquidação</dt><dd>D+{q.settlementDays}</dd></div>
            {diff != null && <div><dt>Em relação à sua meta</dt><dd className="num">{Math.abs(diff) < 0.00005 ? "Igual à meta" : `${rate4(Math.abs(diff))} ${diff > 0 ? "acima" : "abaixo"} da meta`}</dd></div>}
          </dl>
          {pr.clientNote && <p className="small" style={{ marginBottom: 0 }}><b>Observação da equipe:</b> {pr.clientNote}</p>}
        </div>
      )}
    </section>
  );
}

/** Botões de etapa da equipe: contratada, liquidada (com outros custos diretos) e cancelada. */
export function StageButtons({ v, onDone, toast }: { v: View; onDone: () => void; toast: (m: string) => void }) {
  const op = v.operation; const [other, setOther] = useState("0"); const [cost, setCost] = useState("");
  const isMaster = trpc.auth.me.useQuery().data?.role === "master";
  const adv = trpc.hub.advance.useMutation({ onSuccess: (r: any) => { onDone(); toast(r?.warning ? `Etapa registrada. ${r.warning}` : r?.closingId ? "Liquidada. Fechamento gerado no Financeiro." : "Etapa registrada."); }, onError: (e) => toast(errMsg(e)) });
  if (!op) return null;
  return (
    <>
      {op.status === "confirmada_cliente" && <button className="btn sm primary" onClick={() => adv.mutate({ inquiryId: v.inquiry.id, to: "contratada" })}>Marcar contratada</button>}
      {op.status === "contratada" && <span className="row" style={{ gap: 8 }}>
        {isMaster && <>
          <label className="small muted" htmlFor="oc">Outros custos diretos (R$)</label>
          <input id="oc" className="sel" style={{ width: 110 }} inputMode="decimal" value={other} onChange={(e) => setOther(e.target.value)} />
          <label className="small muted" htmlFor="oct">Taxa de custo (só se a proposta não tiver)</label>
          <input id="oct" className="sel" style={{ width: 90 }} inputMode="decimal" value={cost} onChange={(e) => setCost(e.target.value)} placeholder="5,2000" />
        </>}
        <button className="btn sm primary" disabled={adv.isPending} onClick={() => { const n = other.trim() === "" ? 0 : parseNum(other); if (!(n >= 0)) return toast("Outros custos precisam ser zero ou mais."); const c = cost.trim() === "" ? undefined : parseNum(cost); if (c !== undefined && !(c > 0)) return toast("Informe uma taxa de custo maior que zero."); adv.mutate({ inquiryId: v.inquiry.id, to: "liquidada", ...(isMaster ? { otherDirectCostsBrl: n, ...(c ? { costRate: c } : {}) } : {}) }); }}>Marcar liquidada e gerar fechamento</button>
      </span>}
      {!["liquidada", "cancelada"].includes(op.status) && <button className="btn sm" onClick={() => adv.mutate({ inquiryId: v.inquiry.id, to: "cancelada" })}>Cancelar operação</button>}
    </>
  );
}

/** Painel da equipe num pedido manual: enviar e renovar a proposta, ver as versões e avançar a operação. */
export function ManualStaff({ v, onDone, toast }: { v: View; onDone: () => void; toast: (m: string) => void }) {
  const op = v.operation;
  const canPropose = !op || op.status === "aguardando_confirmacao";
  const [open, setOpen] = useState(!op);
  return (
    <section className="card staff">
      <div className="row between"><h3 style={{ margin: 0 }}>Equipe · pedido de cotação manual</h3><span className="pill brass">Visível só para a equipe</span></div>
      <div className="row" style={{ marginTop: 12 }}>
        {canPropose && op && <button className="btn sm" onClick={() => setOpen(!open)}>{v.display === "proposta_expirada" ? "Enviar nova proposta" : "Ajustar e reenviar a proposta"}</button>}
        <StageButtons v={v} onDone={onDone} toast={toast} />
      </div>
      {canPropose && open && <ProposalEditor v={v} onSent={(renewed) => { setOpen(false); onDone(); toast(renewed ? "Nova versão enviada ao cliente." : "Proposta enviada ao cliente."); }} />}
      <VersionHistory v={v} />
    </section>
  );
}

/** Histórico de versões com responsável, origem, custo e margem. Só a equipe recebe estes dados. */
export function VersionHistory({ v }: { v: View }) {
  const list = v.versions ?? [];
  if (!list.length) return null;
  const confirmed = v.operation?.confirmedVersionId;
  return (
    <details className="versions" style={{ marginTop: 16 }} open={list.length <= 3}>
      <summary className="small"><b>Versões da proposta ({list.length})</b></summary>
      <div className="tablewrap"><table>
        <thead><tr><th>Versão</th><th>Instituição</th><th>Custo</th><th>Cliente</th><th>IOF</th><th>Margem operacional</th><th>Validade</th><th>Responsável</th><th>Situação</th></tr></thead>
        <tbody>{list.map((x: Version) => (
          <tr key={x.id}>
            <td>v{x.version}</td>
            <td>{x.institution ?? "—"}{x.sourceReference ? <span className="muted small"><br />ref. {x.sourceReference}</span> : null}</td>
            <td className="num">{x.costRate != null ? num(x.costRate, 4) : "Não informado"}</td>
            <td className="num">{num(x.clientRate, 4)}</td>
            <td className="num">{num(x.iofPct, 2)}%</td>
            <td className="num">{x.economics ? brl(x.economics.operatingMargin) : "—"}</td>
            <td>{fullDate(x.validUntil)}</td>
            <td className="small">{x.createdBy}<br /><span className="muted">{fullDate(x.createdAt)}</span></td>
            <td>{x.id === confirmed ? <span className="pill ok">Confirmada</span> : x.current ? <span className="pill">Vigente</span> : <span className="muted small">Substituída</span>}</td>
          </tr>
        ))}</tbody>
      </table></div>
      {list.some((x) => x.internalNote) && <ul className="plain small">{list.filter((x) => x.internalNote).map((x) => <li key={x.id}>v{x.version}: {x.internalNote}</li>)}</ul>}
    </details>
  );
}

/**
 * Formulário de proposta da equipe, para pedido manual e para oferta de parceiro.
 * Registra a instituição de origem, o custo, o preço ao cliente, tributos e tarifas.
 * Mostra lado a lado o que o cliente vai ver e a margem interna.
 */
export function ProposalEditor({ v, offerId, onSent }: { v: View; offerId?: number; onSent: (renewed: boolean) => void }) {
  const p = v.inquiry.params as any; const out = p.direction === "saida";
  const ref = v.inquiry.referenceRate as any;
  const insts = trpc.hub.institutions.useQuery();
  const taxes = trpc.hub.taxRates.useQuery();
  const offer = offerId != null ? v.offers.find((o) => o.id === offerId) : undefined;
  const last = (v.versions ?? []).find((x) => x.current && (offerId == null || x.offerId === offerId));
  const tax = taxes.data?.find((t) => t.active && t.direction === p.direction && t.purpose.toLowerCase() === String(p.purpose ?? "").toLowerCase());
  const [f, setF] = useState(() => ({
    inst: String(offer?.partnerId ?? last?.institutionId ?? ""), sref: last?.sourceReference ?? "",
    cost: last?.costRate != null ? num(last.costRate, 4) : "", rate: last ? num(last.clientRate, 4) : offer?.quote ? num(offer.quote.rate, 4) : "",
    iof: last ? num(last.iofPct, 2) : "", ir: String(last?.irPct ?? ""), instFees: last ? num(last.institutionFeesBrl, 2) : "0", passed: last ? num(last.passedFeesBrl, 2) : "0",
    days: String(last?.settlementDays ?? offer?.quote?.settlementDays ?? 1), until: localInput(new Date(Date.now() + 2 * 3600_000)), note: last?.clientNote ?? "", internal: "",
  }));
  // alíquota da finalidade preenche IOF e IR quando o campo ainda está vazio
  const iofVal = f.iof !== "" ? f.iof : tax ? num(tax.iofPct, 2) : "";
  const irVal = f.ir !== "" ? f.ir : tax ? String(tax.irPct) : "";
  const [step, setStep] = useState<"form" | "preview">("form");
  const [err, setErr] = useState("");
  const [allowLoss, setAllowLoss] = useState(false);
  const isMaster = trpc.auth.me.useQuery().data?.role === "master";
  const send = trpc.hub.saveProposal.useMutation({ onSuccess: (r) => onSent(r.renewed), onError: (e) => { setErr(errMsg(e)); setStep("form"); } });
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) => { setF({ ...f, [k]: e.target.value }); setErr(""); };
  const nOr = (s: string) => (s.trim() === "" ? NaN : parseNum(s));
  const vals = {
    direction: p.direction as "saida" | "entrada", amountForeign: Number(p.amountForeign), clientRate: parseNum(f.rate), costRate: f.cost.trim() === "" ? null : parseNum(f.cost),
    iofPct: nOr(iofVal), irPct: (irVal === "" ? NaN : Number(irVal)) as 0 | 15 | 25, institutionFeesBrl: nOr(f.instFees), passedFeesBrl: nOr(f.passed), settlementDays: Number(f.days),
    referenceRate: ref ? (out ? ref.sell : ref.buy) : null,
  };
  const validIso = f.until ? new Date(f.until).toISOString() : "";
  const manual = v.manual;
  const problem = (!f.inst ? "Escolha a instituição de origem da cotação." : null) ?? (manual && vals.costRate == null ? "Informe a taxa de custo da instituição." : null) ?? proposalError(vals) ?? validityError(validIso || null);
  const q = useMemo(() => (problem ? null : proposalQuote(vals)), [problem, f, iofVal, irVal]);
  const eco = useMemo(() => (problem ? null : proposalEconomics(vals)), [problem, f, iofVal, irVal]);
  const review = (e: React.FormEvent) => { e.preventDefault(); if (problem) return setErr(problem); setStep("preview"); };
  const instOptions = (insts.data ?? []).filter((i) => i.active || String(i.id) === f.inst);
  return (
    <form className="staffform" onSubmit={review} style={{ display: "block" }}>
      {ref && <p className="muted small" style={{ margin: "0 0 10px" }}>PTAX no momento do pedido: {ref.symbol} {num(out ? ref.sell : ref.buy, 4)}. {p.targetEffectiveRate ? `Meta do cliente: ${rate4(p.targetEffectiveRate)} (só referência).` : ""}</p>}
      {step === "form" && (
        <>
          <p className="eyebrow" style={{ margin: "4px 0 8px" }}>Origem e custo (interno)</p>
          <div className="grid3">
            <Field label="Instituição de origem">
              <select value={f.inst} onChange={set("inst")} disabled={!!offer}>
                <option value="">Escolha…</option>
                {instOptions.map((i) => <option key={i.id} value={i.id}>{i.name}{i.active ? "" : " (inativa)"}</option>)}
              </select>
            </Field>
            <Field label="Referência da instituição (opcional)"><input value={f.sref} onChange={set("sref")} maxLength={80} /></Field>
            <Field label={manual ? "Taxa de custo (R$)" : "Taxa de custo (R$, se houver)"}><input inputMode="decimal" value={f.cost} onChange={set("cost")} placeholder="5,4200" /></Field>
            <Field label="Tarifas da instituição (R$)" hint="Custo que a Propósito paga. Não aparece para o cliente."><input inputMode="decimal" value={f.instFees} onChange={set("instFees")} /></Field>
            <Field label="Observação interna (opcional)" className="full"><input value={f.internal} onChange={set("internal")} maxLength={500} /></Field>
          </div>
          <p className="eyebrow" style={{ margin: "16px 0 8px" }}>Preço ao cliente</p>
          <div className="grid3">
            <Field label="Taxa ao cliente (R$)"><input inputMode="decimal" value={f.rate} onChange={set("rate")} placeholder="5,4800" autoFocus /></Field>
            <Field label="IOF (%)" hint={tax ? `Alíquota cadastrada para ${tax.purpose}: ${num(tax.iofPct, 2)}%` : "Sem alíquota cadastrada para esta finalidade. Confira e informe."}><input inputMode="decimal" value={iofVal} onChange={set("iof")} /></Field>
            <Field label="IR">
              <select value={irVal} onChange={set("ir")}><option value="">Escolha…</option><option value="0">Sem IR</option><option value="15">15%</option><option value="25">25%</option></select>
            </Field>
            <Field label="Tarifas repassadas ao cliente (R$)"><input inputMode="decimal" value={f.passed} onChange={set("passed")} /></Field>
            <Field label="Prazo de liquidação (D+)"><input inputMode="numeric" value={f.days} onChange={set("days")} /></Field>
            <Field label="Proposta válida até"><input type="datetime-local" value={f.until} onChange={set("until")} /></Field>
            <Field label="Observação ao cliente (opcional)" className="full"><input value={f.note} onChange={set("note")} maxLength={300} /></Field>
          </div>
        </>
      )}
      {q && (
        <div className="preview-cols" aria-live="polite">
          <div>
            <p className="eyebrow" style={{ margin: "16px 0 6px" }}>{step === "preview" ? "Prévia final: é isto que o cliente vai ver" : "O que o cliente vê"}</p>
            <ClientBreakdown q={q} iofPct={vals.iofPct} irPct={vals.irPct} currency={p.currency} out={out} />
            <p className="muted small">Custo efetivo {rate4(q.effectiveRate)} por {p.currency} · liquidação D+{vals.settlementDays} · válida até {fullDate(validIso)}{f.note ? ` · observação: ${f.note}` : ""}</p>
          </div>
          <div>
            <p className="eyebrow" style={{ margin: "16px 0 6px" }}>Resultado interno</p>
            {eco ? (
              <table className="breakdown">
                <tbody>
                  <tr><th scope="row">Receita de spread</th><td className="num">{brl(eco.spreadRevenue)}</td></tr>
                  <tr><th scope="row">Tarifas repassadas</th><td className="num">{brl(eco.passedFees)}</td></tr>
                  <tr><th scope="row">Receita</th><td className="num">{brl(eco.revenue)}</td></tr>
                  <tr><th scope="row">Tarifas da instituição</th><td className="num">− {brl(eco.institutionFees)}</td></tr>
                  <tr className="total"><th scope="row">Margem operacional (antes de comissões)</th><td className="num">{brl(eco.operatingMargin)}</td></tr>
                </tbody>
              </table>
            ) : <p className="muted small">Sem taxa de custo, a margem não é calculada nesta versão.</p>}
            {eco && eco.operatingMargin < 0 && <p className="err">Margem negativa: a Propósito perde dinheiro nesta proposta. {isMaster ? "Para enviar, marque a autorização abaixo." : "Só o master pode autorizar o envio."}</p>}
            {eco && eco.operatingMargin < 0 && isMaster && <label className="check"><input type="checkbox" checked={allowLoss} onChange={(e) => setAllowLoss(e.target.checked)} /><span>Autorizo enviar esta proposta com prejuízo</span></label>}
          </div>
        </div>
      )}
      {err && <p className="err" role="alert">{err}</p>}
      <div className="row" style={{ marginTop: 12 }}>
        {step === "form" && <button className="btn primary sm" type="submit">Revisar proposta</button>}
        {step === "preview" && <>
          <button type="button" className="btn primary sm" disabled={send.isPending} onClick={() => send.mutate({
            inquiryId: v.inquiry.id, offerId, institutionId: Number(f.inst), sourceReference: f.sref || null, costRate: vals.costRate, clientRate: vals.clientRate,
            iofPct: vals.iofPct, irPct: vals.irPct, institutionFeesBrl: vals.institutionFeesBrl, passedFeesBrl: vals.passedFeesBrl, settlementDays: vals.settlementDays,
            validUntil: validIso, clientNote: f.note || null, internalNote: f.internal || null, allowLoss: allowLoss || undefined,
          })}>{send.isPending ? "Enviando…" : last ? "Enviar nova versão" : "Enviar proposta"}</button>
          <button type="button" className="btn sm" disabled={send.isPending} onClick={() => setStep("form")}>Voltar e ajustar</button>
        </>}
      </div>
    </form>
  );
}
