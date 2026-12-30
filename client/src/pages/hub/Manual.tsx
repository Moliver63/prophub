import { useMemo, useState } from "react";
import { Link } from "wouter";
import { trpc, errMsg, type Out } from "../../lib/trpc";
import { Field } from "../../components/ui";
import { Countdown, StatusPill } from "./parts";
import { brl, fx, num, parseNum } from "@shared/format";
import { proposalEconomics, proposalError, proposalQuote, validityError, vsTarget } from "@shared/fxmanual";
import { IR_PTAX_MISSING } from "@shared/fxengine";
import { ANNEX_III, ANNEX_IV, ANNEX_III_LIMIT_USD, annexFor, codesOf, findNature, natureError, type NatureInput } from "@shared/fxnature";
import { CustomsPanel } from "./Customs";
import { exemptError, fullyExempt, BANK_APPROVAL_LABEL, BANK_APPROVAL_STATUS, CHARGES, gate1Error, instructionError } from "@shared/fxbank";
import { brand } from "@shared/brand";

type View = Out["hub"]["inquiry"];
type Version = NonNullable<View["versions"]>[number];

const fullDate = (d: string | Date) => new Date(d).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" });
const rate4 = (n: number) => `R$ ${num(n, 4)}`;
/** valor para <input type="datetime-local"> no fuso do navegador */
const localInput = (d: Date) => { const z = new Date(d.getTime() - d.getTimezoneOffset() * 60000); return z.toISOString().slice(0, 16); };
const sign = (out: boolean) => (out ? "+ " : "− ");

/** Quadro do preço ao cliente. É o mesmo na tela do cliente e na prévia da equipe. */
function ClientBreakdown({ q, iofPct, irPct, currency, out }: { q: { rate: number; gross: number; iof: number; ir: number; fees: number; finalCost: number; irRate?: number }; iofPct: number; irPct: number; currency: string; out: boolean }) {
  return (
    <table className="breakdown">
      <tbody>
        <tr><th scope="row">Taxa de câmbio</th><td className="num">{rate4(q.rate)}</td></tr>
        <tr><th scope="row">Valor convertido em reais</th><td className="num">{brl(q.gross)}</td></tr>
        <tr><th scope="row">IOF ({num(iofPct, 2)}%)</th><td className="num">{sign(out)}{brl(q.iof)}</td></tr>
        {irPct > 0 && <tr><th scope="row">IR ({irPct}%){q.irRate != null && <span className="muted small"><br />Base à taxa {num(q.irRate, 4)} ({q.irRate > q.rate ? "PTAX de venda de D-2" : "taxa do cliente"})</span>}</th><td className="num">{sign(out)}{brl(q.ir)}</td></tr>}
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

/** Rascunho do enquadramento cambial na tela (regras em shared/fxnature.ts). */
type NatureDraft = { manual: boolean; label: string; code: string; usd: string; usdSource: string; preferIV: boolean; bankAgreed: boolean; subnature: string; reviewNote: string };
const isUsd = (p: any) => String(p?.currency ?? "").toUpperCase() === "USD";
const natureDraft = (p: any, prev?: any): NatureDraft => ({
  manual: !!prev?.manual, label: prev?.manual ? prev.label ?? "" : "", code: prev?.code ?? "", usd: prev?.usdEquivalent != null ? num(prev.usdEquivalent, 2) : isUsd(p) ? num(Number(p.amountForeign), 2) : "",
  usdSource: prev?.usdSource ?? (isUsd(p) ? "Moeda já em USD" : ""), preferIV: !!prev?.preferIV, bankAgreed: !!prev?.bankAgreed, subnature: prev?.subnature ?? "", reviewNote: prev?.reviewNote ?? "",
});
const toNature = (d: NatureDraft): NatureInput => ({
  code: d.code.trim(), ...(d.manual ? { manual: true, label: d.label.trim() } : {}), usdEquivalent: d.usd.trim() === "" ? NaN : parseNum(d.usd), usdSource: d.usdSource.trim() || null, preferIV: d.preferIV, bankAgreed: d.bankAgreed,
  subnature: d.subnature.trim() || null, reviewNote: d.reviewNote.trim() || null,
});
/** Erro do enquadramento na tela, com a mesma regra do servidor. */
const natureProblem = (d: NatureDraft, p: any) => {
  const n = toNature(d); const e = natureError(n); if (e) return e;
  if (isUsd(p) && Math.abs(n.usdEquivalent - Number(p.amountForeign)) > 0.01) return "Em operação em dólar, o equivalente em USD é o próprio valor da operação.";
  return null;
};

/** Enquadramento cambial: valor em USD define o anexo; a equipe escolhe a natureza da lista vigente. */
function NatureFields({ p, d, set }: { p: any; d: NatureDraft; set: (d: NatureDraft) => void }) {
  const usd = d.usd.trim() === "" ? NaN : parseNum(d.usd);
  const annex = usd > 0 ? annexFor(usd, d) : null;
  const list = annex ? codesOf(annex) : [];
  const groups = [...new Set(list.map((c) => c.group))];
  const picked = annex && !d.manual ? findNature(annex, d.code) : undefined;
  const upd = (k: keyof NatureDraft) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => set({ ...d, [k]: e.target.type === "checkbox" ? (e.target as HTMLInputElement).checked : e.target.value });
  return (
    <>
      <p className="eyebrow" style={{ margin: "16px 0 8px" }}>Enquadramento no Banco Central</p>
      <label className="check" style={{ marginBottom: 10 }}><input type="checkbox" checked={d.manual} onChange={(e) => set({ ...d, manual: e.target.checked, code: "", label: "", reviewNote: "" })} /><span>Não é do dia a dia: inserir à mão o enquadramento informado pelo banco</span></label>
      <div className="grid3">
        <Field label="Equivalente em US$" hint={isUsd(p) ? "Operação em dólar: é o próprio valor." : "Use a equivalência e a fonte da instituição."}><input inputMode="decimal" value={d.usd} onChange={upd("usd")} readOnly={isUsd(p)} /></Field>
        <Field label="Fonte da equivalência"><input value={d.usdSource} onChange={upd("usdSource")} maxLength={120} placeholder="Ex.: paridade do banco em 22/12" /></Field>
        <Field label="Anexo" hint={`Até US$ ${ANNEX_III_LIMIT_USD.toLocaleString("pt-BR")} (inclusive): Anexo III. Acima: Anexo IV.`}><input readOnly value={annex ? `Anexo ${annex} (${annex === "III" ? ANNEX_III.length : ANNEX_IV.length} códigos)` : "Informe o valor em US$"} /></Field>
        {d.manual ? <>
          <Field label="Código informado pelo banco"><input value={d.code} onChange={upd("code")} maxLength={20} /></Field>
          <Field label="Descrição do enquadramento"><input value={d.label} onChange={upd("label")} maxLength={200} placeholder="Como o banco descreveu" /></Field>
          <Field label="Quem informou no banco (opcional)"><input value={d.reviewNote} onChange={upd("reviewNote")} maxLength={300} placeholder="Nome, canal e data" /></Field>
        </> : <Field label="Natureza (código BCB)" className="full" hint={picked?.hint ?? picked?.review ?? "A finalidade real define o código, nunca a menor alíquota. Confirme o código com o banco."}>
          <select value={d.code} onChange={upd("code")} disabled={!annex}>
            <option value="">Escolha…</option>
            {groups.map((g) => <optgroup key={g} label={g}>{list.filter((c) => c.group === g).map((c) => <option key={c.code} value={c.code}>{c.code} · {c.label}</option>)}</optgroup>)}
          </select>
        </Field>}
        <Field label="Subnatureza interna (opcional)" className="full" hint="Detalhe que não pode se perder mesmo com código genérico. Ex.: importação antecipada até 180 dias."><input value={d.subnature} onChange={upd("subnature")} maxLength={160} /></Field>
        {picked?.review && <Field label="Validação do banco ou da Compliance" className="full" hint={picked.review}><input value={d.reviewNote} onChange={upd("reviewNote")} maxLength={300} placeholder="Quem validou, quando e como" /></Field>}
      </div>
      {usd > 0 && usd <= ANNEX_III_LIMIT_USD && <div className="row" style={{ gap: 16 }}>
        <label className="check"><input type="checkbox" checked={d.preferIV} onChange={upd("preferIV")} /><span>Cliente pediu o Anexo IV</span></label>
        {d.preferIV && <label className="check"><input type="checkbox" checked={d.bankAgreed} onChange={upd("bankAgreed")} /><span>Banco concordou com o Anexo IV</span></label>}
      </div>}
    </>
  );
}

/** Registro do fechamento: só depois que a instituição confirma a execução (taxa firme e referência). */
function CloseForm({ v, needsNature, isMaster, bankRef, setBankRef, other, setOther, cost, setCost, busy, onCancel, onSubmit }: {
  v: View; needsNature: boolean; isMaster: boolean; bankRef: string; setBankRef: (s: string) => void; other: string; setOther: (s: string) => void; cost: string; setCost: (s: string) => void;
  busy: boolean; onCancel: () => void; onSubmit: (nature: NatureInput | null) => void;
}) {
  const p = v.inquiry.params as any;
  const [nat, setNat] = useState<NatureDraft>(() => natureDraft(p));
  const [err, setErr] = useState("");
  const submit = () => {
    if (needsNature) { const e = natureProblem(nat, p); if (e) return setErr(e); }
    setErr(""); onSubmit(needsNature ? toNature(nat) : null);
  };
  return (
    <div className="staffform" style={{ display: "block", width: "100%" }}>
      <p className="small" style={{ margin: "0 0 8px" }}>Registre só depois que a instituição confirmar a execução, com a taxa firme e a referência da contratação. A cotação ou o aceite sozinhos não fecham a operação. O fechamento gera a linha em Câmbios Fechados, a receita prevista e as comissões.</p>
      <div className="grid3">
        <Field label="Referência da instituição" hint="Número do contrato ou da boleta. Sem número ainda, deixe vazio: o sistema usa uma referência provisória para trocar depois."><input value={bankRef} onChange={(e) => setBankRef(e.target.value)} maxLength={80} /></Field>
        {isMaster && <Field label="Outros custos diretos (R$)" hint="Reduzem a base das comissões."><input inputMode="decimal" value={other} onChange={(e) => setOther(e.target.value)} /></Field>}
        {isMaster && <Field label="Taxa de custo (só se a proposta não tiver)"><input inputMode="decimal" value={cost} onChange={(e) => setCost(e.target.value)} placeholder="5,2000" /></Field>}
      </div>
      {needsNature && <NatureFields p={p} d={nat} set={setNat} />}
      {err && <p className="err" role="alert">{err}</p>}
      <div className="row" style={{ marginTop: 12 }}>
        <button type="button" className="btn primary sm" disabled={busy} onClick={submit}>{busy ? "Registrando…" : "Confirmar fechamento"}</button>
        <button type="button" className="btn sm" disabled={busy} onClick={onCancel}>Voltar</button>
      </div>
    </div>
  );
}

/**
 * Botões de etapa da equipe (manual operacional de câmbio v001):
 * fechamento confirmado pela instituição (referência, enquadramento e custos), não executada, liquidação e cancelamento.
 */
export function StageButtons({ v, onDone, toast }: { v: View; onDone: () => void; toast: (m: string) => void }) {
  const op = v.operation; const [other, setOther] = useState("0"); const [cost, setCost] = useState("");
  const [closing, setClosing] = useState(false); const [bankRef, setBankRef] = useState(""); const [newRef, setNewRef] = useState("");
  const isMaster = trpc.auth.me.useQuery().data?.role === "master";
  const adv = trpc.hub.advance.useMutation({ onSuccess: (r: any) => { setClosing(false); onDone(); toast(r?.warning ? `Etapa registrada. ${r.warning}` : r?.closingId ? "Fechamento registrado em Câmbios Fechados e no Financeiro (receita prevista)." : "Etapa registrada."); }, onError: (e) => toast(errMsg(e)) });
  const setRef = trpc.hub.setBankReference.useMutation({ onSuccess: () => { setNewRef(""); onDone(); toast("Referência da instituição registrada."); }, onError: (e) => toast(errMsg(e)) });
  const needsRef = trpc.hub.fxRules.useQuery().data?.requireBankReference !== false;
  if (!op) return null;
  const current = (v.versions ?? []).find((x) => x.id === op.confirmedVersionId);
  const needsNature = op.status === "confirmada_cliente" && current && !current.nature;
  const costs = () => { const n = other.trim() === "" ? 0 : parseNum(other); const c = cost.trim() === "" ? undefined : parseNum(cost); return { n, c }; };
  return (
    <>
      {op.status === "confirmada_cliente" && !closing && <>
        <button className="btn sm primary" onClick={() => setClosing(true)}>Registrar fechamento da instituição</button>
        <button className="btn sm" onClick={() => { const why = prompt("O que a instituição informou? (ex.: cotação expirou, limite, recusa)"); if (why && why.trim()) adv.mutate({ inquiryId: v.inquiry.id, to: "nao_executada", note: why.trim() }); }}>Instituição não executou</button>
      </>}
      {op.status === "confirmada_cliente" && closing && <CloseForm v={v} needsNature={!!needsNature} isMaster={isMaster} bankRef={bankRef} setBankRef={setBankRef} other={other} setOther={setOther} cost={cost} setCost={setCost} busy={adv.isPending}
        onCancel={() => setClosing(false)} onSubmit={(nature) => { const { n, c } = costs(); if (!(n >= 0)) return toast("Outros custos precisam ser zero ou mais."); if (c !== undefined && !(c > 0)) return toast("Informe uma taxa de custo válida.");
          adv.mutate({ inquiryId: v.inquiry.id, to: "contratada", bankReference: bankRef.trim() || undefined, nature: nature ?? undefined, otherDirectCostsBrl: isMaster ? n : undefined, costRate: isMaster ? c : undefined }); }} />}
      {(op.status === "contratada" || op.status === "liquidada") && op.bankReferenceTemp && <span className="row" style={{ gap: 8 }}>
        <label className="small muted" htmlFor="nref">Referência provisória {op.bankReference}. Número da instituição</label>
        <input id="nref" className="sel" style={{ width: 150 }} value={newRef} onChange={(e) => setNewRef(e.target.value)} maxLength={80} />
        <button className="btn sm" disabled={setRef.isPending || newRef.trim().length < 3} onClick={() => setRef.mutate({ inquiryId: v.inquiry.id, reference: newRef.trim() })}>Salvar referência</button>
      </span>}
      {op.status === "contratada" && <span className="row" style={{ gap: 8 }}>
        {/* operação fechada antes da regra do manual (sem data de execução): o fechamento ainda nasce na liquidação */}
        {isMaster && !op.executedAt && <>
          <label className="small muted" htmlFor="oc">Outros custos diretos (R$)</label>
          <input id="oc" className="sel" style={{ width: 110 }} inputMode="decimal" value={other} onChange={(e) => setOther(e.target.value)} />
          <label className="small muted" htmlFor="oct">Taxa de custo (só se a proposta não tiver)</label>
          <input id="oct" className="sel" style={{ width: 90 }} inputMode="decimal" value={cost} onChange={(e) => setCost(e.target.value)} placeholder="5,2000" />
        </>}
        <button className="btn sm primary" disabled={adv.isPending || (needsRef && !!op.bankReferenceTemp)} title={needsRef && op.bankReferenceTemp ? "Registre antes o número da contratação dado pelo banco" : undefined} onClick={() => {
          const legacy = isMaster && !op.executedAt; const { n, c } = costs();
          if (legacy && !(n >= 0)) return toast("Outros custos precisam ser zero ou mais."); if (legacy && c !== undefined && !(c > 0)) return toast("Informe uma taxa de custo maior que zero.");
          const note = prompt("Liquidação confirmada pela instituição. Observação (ex.: comprovante SWIFT recebido em 22/12), opcional:");
          if (note === null) return;
          adv.mutate({ inquiryId: v.inquiry.id, to: "liquidada", note: note.trim() || undefined, otherDirectCostsBrl: legacy ? n : undefined, costRate: legacy ? c : undefined });
        }}>Confirmar liquidação</button>
        <span className="small muted">Liquidar não encerra pendências de documentos (DI, DUIMP, DU-E).</span>
      </span>}
      {!["liquidada", "cancelada"].includes(op.status) && (op.status !== "contratada" || isMaster) && <button className="btn sm" onClick={() => {
        if (op.status === "contratada") { const why = prompt("A operação já foi fechada com a instituição. Cancelar é estorno: o fechamento fica registrado, sai do faturamento e as comissões não pagas são canceladas. Motivo:"); if (why && why.trim().length >= 5) adv.mutate({ inquiryId: v.inquiry.id, to: "cancelada", note: why.trim() }); else if (why != null) toast("Explique o motivo do estorno (mínimo de 5 caracteres)."); }
        else adv.mutate({ inquiryId: v.inquiry.id, to: "cancelada" });
      }}>{op.status === "contratada" ? "Cancelar com estorno" : "Cancelar operação"}</button>}
    </>
  );
}

/** Painel da equipe num pedido manual: enviar e renovar a proposta, ver as versões e avançar a operação. */
export function ManualStaff({ v, onDone, toast }: { v: View; onDone: () => void; toast: (m: string) => void }) {
  const op = v.operation;
  const canPropose = !op || op.status === "aguardando_confirmacao" || op.status === "nao_executada";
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
      <BankPanel v={v} toast={toast} />
      <CustomsPanel v={v} toast={toast} />
    </section>
  );
}

/** Enquadramento aplicado à operação, com edição a qualquer momento antes do cancelamento. Não muda valores. */
function NatureCard({ v }: { v: View }) {
  const p = v.inquiry.params as any; const utils = trpc.useUtils();
  const ver = (v.versions ?? []).find((x) => x.id === v.operation?.confirmedVersionId) ?? (v.versions ?? []).find((x) => x.current && x.offerId === v.operation?.offerId);
  const cur = (ver?.nature ?? v.operation?.nature ?? null) as any;
  const [d, setD] = useState<NatureDraft | null>(null); const [err, setErr] = useState("");
  const save = trpc.hub.saveNature.useMutation({ onSuccess: async () => { await utils.hub.inquiry.invalidate(); setD(null); }, onError: (e) => setErr(errMsg(e)) });
  if (!v.operation || !ver) return null;
  return (
    <div className="nature-card">
      <div className="row between"><div><b className="small">Enquadramento da operação</b>
        <p style={{ margin: "4px 0 0" }}>{cur ? <><b>{cur.code}</b> · {cur.label} {cur.manual && <span className="pill">Inserido à mão</span>}</> : "Ainda sem enquadramento"}</p>
        {cur?.manual && cur.reviewNote && <p className="muted small" style={{ margin: "2px 0 0" }}>Informado por: {cur.reviewNote}</p>}</div>
        {!d && v.operation.status !== "cancelada" && <button type="button" className="btn sm" onClick={() => { setErr(""); setD(natureDraft(p, cur)); }}>Editar enquadramento</button>}</div>
      {d && <form onSubmit={(e) => { e.preventDefault(); const x = natureProblem(d, p); if (x) return setErr(x); setErr(""); save.mutate({ inquiryId: v.inquiry.id, nature: toNature(d) }); }}>
        <NatureFields p={p} d={d} set={(x) => { setD(x); setErr(""); }} />
        {err && <p className="err" role="alert">{err}</p>}
        <div className="row" style={{ marginTop: 12 }}><button className="btn primary sm" disabled={save.isPending}>{save.isPending ? "Salvando…" : "Salvar enquadramento"}</button><button type="button" className="btn sm" onClick={() => setD(null)}>Cancelar</button></div>
      </form>}
    </div>
  );
}

/** Histórico de versões com responsável, origem, custo e margem. Só a equipe recebe estes dados. */
export function VersionHistory({ v }: { v: View }) {
  const list = v.versions ?? [];
  if (!list.length) return null;
  const confirmed = v.operation?.confirmedVersionId;
  return (<>
    <NatureCard v={v} />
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
            <td className="num">{num(x.iofPct, 2)}%{x.taxExempt && <span className="muted small"><br />{x.taxExempt.iof && x.taxExempt.ir ? "Sem IOF e IR" : x.taxExempt.iof ? "Sem IOF" : "Sem IR"}</span>}</td>
            <td className="num">{x.economics ? brl(x.economics.operatingMargin) : "—"}</td>
            <td>{fullDate(x.validUntil)}</td>
            <td className="small">{x.createdBy}<br /><span className="muted">{fullDate(x.createdAt)}</span></td>
            <td>{x.id === confirmed ? <span className="pill ok">Confirmada</span> : x.current ? <span className="pill">Vigente</span> : <span className="muted small">Substituída</span>}</td>
          </tr>
        ))}</tbody>
      </table></div>
      {list.some((x) => x.internalNote) && <ul className="plain small">{list.filter((x) => x.internalNote).map((x) => <li key={x.id}>v{x.version}: {x.internalNote}</li>)}</ul>}
    </details>
  </>);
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
  const d2 = trpc.hub.ptaxD2.useQuery({ currency: p.currency }, { enabled: out });
  const offer = offerId != null ? v.offers.find((o) => o.id === offerId) : undefined;
  const last = (v.versions ?? []).find((x) => x.current && (offerId == null || x.offerId === offerId));
  const [f, setF] = useState(() => ({
    inst: String(offer?.partnerId ?? last?.institutionId ?? ""), sref: last?.sourceReference ?? "",
    cost: last?.costRate != null ? num(last.costRate, 4) : "", rate: last ? num(last.clientRate, 4) : offer?.quote ? num(offer.quote.rate, 4) : "",
    iof: last ? num(last.iofPct, 2) : "", ir: String(last?.irPct ?? ""), instFees: last ? num(last.institutionFeesBrl, 2) : "0", passed: last ? num(last.passedFeesBrl, 2) : "0",
    days: String(last?.settlementDays ?? offer?.quote?.settlementDays ?? 1), until: localInput(new Date(Date.now() + 2 * 3600_000)), note: last?.clientNote ?? "", internal: "",
  }));
  const tax = taxes.data?.find((t) => t.active && t.direction === p.direction && t.purpose.trim().toLowerCase() === String(p.purpose ?? "").trim().toLowerCase());
  // natureza sem IOF e/ou sem IR: marcação explícita, com motivo. Na entrada nunca há IR.
  const [ex, setEx] = useState(() => ({ iof: !!last?.taxExempt?.iof, ir: !!last?.taxExempt?.ir, reason: last?.taxExempt?.reason ?? "" }));
  // com a trava ligada, IOF e IR vêm só da tabela; desligada, a tabela preenche o campo vazio
  const taxLocked = trpc.hub.fxRules.useQuery().data?.requireTaxRule !== false;
  const taxMissing = taxLocked && taxes.isSuccess && !tax && !fullyExempt(ex, p.direction);
  const iofVal = ex.iof ? "0" : tax && (taxLocked || f.iof === "") ? num(tax.iofPct, 3) : taxLocked ? "" : f.iof;
  const irVal = !out || ex.ir ? "0" : tax && (taxLocked || f.ir === "") ? String(tax.irPct) : taxLocked ? "" : f.ir;
  const [step, setStep] = useState<"form" | "preview">("form");
  const [err, setErr] = useState("");
  const [allowLoss, setAllowLoss] = useState(false);
  const [nat, setNat] = useState<NatureDraft>(() => natureDraft(p, last?.nature));
  const isMaster = trpc.auth.me.useQuery().data?.role === "master";
  const send = trpc.hub.saveProposal.useMutation({ onSuccess: (r) => onSent(r.renewed), onError: (e) => { setErr(errMsg(e)); setStep("form"); } });
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) => { setF({ ...f, [k]: e.target.value }); setErr(""); };
  const nOr = (s: string) => (s.trim() === "" ? NaN : parseNum(s));
  const inst = insts.data?.find((i) => String(i.id) === f.inst);
  const vals = {
    direction: p.direction as "saida" | "entrada", amountForeign: Number(p.amountForeign), clientRate: parseNum(f.rate), costRate: f.cost.trim() === "" ? null : parseNum(f.cost),
    iofPct: nOr(iofVal), irPct: (irVal === "" ? NaN : Number(irVal)) as 0 | 15 | 25, irPtaxD2: d2.data?.sell ?? null, bankSharePct: inst?.bankSharePct ?? null, institutionFeesBrl: nOr(f.instFees), passedFeesBrl: nOr(f.passed), settlementDays: Number(f.days),
    referenceRate: ref ? (out ? ref.sell : ref.buy) : null,
  };
  const validIso = f.until ? new Date(f.until).toISOString() : "";
  const manual = v.manual;
  const problem = (taxMissing ? `Falta cadastrar o IOF e o IR de "${p.purpose || "finalidade não informada"}". ${isMaster ? "Cadastre em Alíquotas e comissões." : "Peça ao Master para cadastrar em Alíquotas e comissões."}` : null) ?? (!f.inst ? "Escolha a instituição de origem da cotação." : null) ?? (manual && vals.costRate == null ? "Informe a taxa de custo da instituição." : null) ?? exemptError(ex, { iofPct: vals.iofPct, irPct: vals.irPct }) ?? proposalError(vals) ?? (vals.irPct > 0 && !vals.irPtaxD2 ? (d2.isLoading ? "Buscando a PTAX de D-2 para o IR." : IR_PTAX_MISSING) : null) ?? validityError(validIso || null) ?? natureProblem(nat, p);
  const q = useMemo(() => (problem ? null : proposalQuote(vals)), [problem, f, iofVal, irVal, nat, vals.irPtaxD2, ex]);
  const eco = useMemo(() => (problem ? null : proposalEconomics(vals)), [problem, f, iofVal, irVal, nat, vals.bankSharePct, ex]);
  const natPicked = !problem ? (() => { const n = toNature(nat); return n.manual ? { code: n.code, label: n.label ?? "" } : findNature(annexFor(n.usdEquivalent, n), n.code); })() : undefined;
  const review = (e: React.FormEvent) => { e.preventDefault(); if (problem) return setErr(problem); setStep("preview"); };
  const instOptions = (insts.data ?? []).filter((i) => i.active || String(i.id) === f.inst);
  return (
    <form className="staffform" onSubmit={review} style={{ display: "block" }}>
      {ref && <p className="muted small" style={{ margin: "0 0 10px" }}>PTAX no momento do pedido: {ref.symbol} {num(out ? ref.sell : ref.buy, 4)}. {p.targetEffectiveRate ? `Meta do cliente: ${rate4(p.targetEffectiveRate)} (só referência).` : ""}</p>}
      {taxMissing && <div className="home-alert" role="status" style={{ margin: "0 0 14px" }}><b>Proposta bloqueada: falta a alíquota de IOF e IR desta finalidade.</b> {isMaster ? <Link href="/admin/aliquotas">Cadastrar alíquotas</Link> : "Avise o Master para cadastrar em Alíquotas e comissões."}</div>}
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
            <Field label="Tarifas da instituição (R$)" hint={`Custo que ${brand.a} ${brand.short} paga. Não aparece para o cliente.`}><input inputMode="decimal" value={f.instFees} onChange={set("instFees")} /></Field>
            <Field label="Observação interna (opcional)" className="full"><input value={f.internal} onChange={set("internal")} maxLength={500} /></Field>
          </div>
          <p className="eyebrow" style={{ margin: "16px 0 8px" }}>Preço ao cliente</p>
          <div className="grid3">
            <Field label="Taxa ao cliente (R$)"><input inputMode="decimal" value={f.rate} onChange={set("rate")} placeholder="5,4800" autoFocus /></Field>
            <Field label="IOF (%)" hint={ex.iof ? "Operação marcada sem IOF." : tax ? `Alíquota cadastrada para ${tax.purpose}: ${num(tax.iofPct, 3)}%` : taxLocked ? "Sem alíquota cadastrada para esta finalidade." : "Sem alíquota cadastrada para esta finalidade. Confira e informe."}><input inputMode="decimal" value={iofVal} onChange={set("iof")} readOnly={taxLocked || ex.iof} /></Field>
            {out && <Field label="IR" hint={ex.ir ? "Operação marcada sem IR." : Number(irVal) > 0 && d2.data ? `Base: a maior entre a taxa final do cliente e a PTAX de venda de D-2 (${num(d2.data.sell, 4)}, de ${d2.data.date.split("-").reverse().join("/")}).` : undefined}>
              <select value={irVal} onChange={set("ir")} disabled={taxLocked || ex.ir}><option value="">Escolha…</option><option value="0">Sem IR</option><option value="15">15%</option><option value="25">25%</option></select>
            </Field>}
            <Field label="Tarifas repassadas ao cliente (R$)"><input inputMode="decimal" value={f.passed} onChange={set("passed")} /></Field>
            <Field label="Prazo de liquidação (D+)"><input inputMode="numeric" value={f.days} onChange={set("days")} /></Field>
            <Field label="Proposta válida até"><input type="datetime-local" value={f.until} onChange={set("until")} /></Field>
            <Field label="Observação ao cliente (opcional)" className="full"><input value={f.note} onChange={set("note")} maxLength={300} /></Field>
          </div>
          <NatureFields p={p} d={nat} set={(d) => { setNat(d); setErr(""); }} />
          <p className="eyebrow" style={{ margin: "16px 0 8px" }}>Natureza sem imposto</p>
          <div className="row" style={{ gap: 12 }}>
            {out && <label className="check"><input type="checkbox" checked={ex.iof && ex.ir} onChange={(e) => { setEx({ ...ex, iof: e.target.checked, ir: e.target.checked }); setErr(""); }} /><span>Não haverá IR nem IOF</span></label>}
            <label className="check"><input type="checkbox" checked={ex.iof} onChange={(e) => { setEx({ ...ex, iof: e.target.checked }); setErr(""); }} /><span>Sem IOF</span></label>
            {out && <label className="check"><input type="checkbox" checked={ex.ir} onChange={(e) => { setEx({ ...ex, ir: e.target.checked }); setErr(""); }} /><span>Sem IR</span></label>}
          </div>
          {(ex.iof || ex.ir) && <Field label="Por que não há imposto" hint="O que a lei prevê para esta natureza. Fica na auditoria; o cliente não vê."><input value={ex.reason} onChange={(e) => { setEx({ ...ex, reason: e.target.value }); setErr(""); }} maxLength={300} /></Field>}
        </>
      )}
      {q && (
        <div className="preview-cols" aria-live="polite">
          <div>
            <p className="eyebrow" style={{ margin: "16px 0 6px" }}>{step === "preview" ? "Prévia final: é isto que o cliente vai ver" : "O que o cliente vê"}</p>
            <ClientBreakdown q={q} iofPct={vals.iofPct} irPct={vals.irPct} currency={p.currency} out={out} />
            <p className="muted small">Custo efetivo {rate4(q.effectiveRate)} por {p.currency} · liquidação D+{vals.settlementDays} · válida até {fullDate(validIso)}{natPicked ? ` · natureza ${natPicked.code} (${natPicked.label})` : ""}{f.note ? ` · observação: ${f.note}` : ""}</p>
            <p className="muted small" style={{ marginTop: 0 }}>Sujeita a alteração até a confirmação da instituição. O cliente não vê custo, spread nem comissão.</p>
          </div>
          <div>
            <p className="eyebrow" style={{ margin: "16px 0 6px" }}>Resultado interno</p>
            {eco ? (
              <table className="breakdown">
                <tbody>
                  <tr><th scope="row">Spread total da operação</th><td className="num">{brl(eco.spreadTotal)}</td></tr>
                  <tr><th scope="row">{eco.bankSharePct != null ? `Repasse do banco (${num(eco.bankSharePct, 2)}% do spread)` : "Repasse do banco (sem percentual cadastrado)"}</th><td className="num">{brl(eco.spreadRevenue)}</td></tr>
                  <tr><th scope="row">Tarifas repassadas</th><td className="num">{brl(eco.passedFees)}</td></tr>
                  <tr><th scope="row">Receita</th><td className="num">{brl(eco.revenue)}</td></tr>
                  <tr><th scope="row">Tarifas da instituição</th><td className="num">− {brl(eco.institutionFees)}</td></tr>
                  <tr className="total"><th scope="row">Margem operacional (antes de comissões)</th><td className="num">{brl(eco.operatingMargin)}</td></tr>
                </tbody>
              </table>
            ) : <p className="muted small">Sem taxa de custo, a margem não é calculada nesta versão.</p>}
            {eco && eco.bankSharePct == null && <p className="err">Este banco não tem o percentual do spread cadastrado. A receita acima mostra o spread inteiro, não a parte {brand.da} {brand.short}. Cadastre na Base de cálculo.</p>}
            {eco && eco.operatingMargin < 0 && <p className="err">Margem negativa: {brand.a} {brand.short} perde dinheiro nesta proposta. {isMaster ? "Para enviar, marque a autorização abaixo." : "Só o master pode autorizar o envio."}</p>}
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
            validUntil: validIso, clientNote: f.note || null, internalNote: f.internal || null, allowLoss: allowLoss || undefined, nature: toNature(nat), taxExempt: ex.iof || ex.ir ? ex : null,
          })}>{send.isPending ? "Enviando…" : last ? "Enviar nova versão" : "Enviar proposta"}</button>
          <button type="button" className="btn sm" disabled={send.isPending} onClick={() => setStep("form")}>Voltar e ajustar</button>
        </>}
      </div>
    </form>
  );
}

type BankDraft = { status: string; protocol: string; limitAmount: string; limitCurrency: string; validUntil: string; purposes: string; representative: string; note: string };
type InstrDraft = { direction: "saida" | "entrada"; counterpartyName: string; country: string; bankName: string; account: string; swift: string; routing: string; intermediary: string; charges: string; details: string };

/**
 * Cadastro do cliente na instituição (Gate 1) e instruções bancárias (manual de câmbio, itens 3.5 e 4).
 * Só a equipe vê. O Master grava a aprovação, confirma instruções e liga as travas do fechamento.
 */
export function BankPanel({ v, toast }: { v: View; toast: (m: string) => void }) {
  const clientId = (v.client as any).id as number | undefined;
  const me = trpc.auth.me.useQuery().data;
  const isMaster = me?.role === "master";
  const p = v.inquiry.params as any;
  const insts = trpc.hub.institutions.useQuery();
  const cur = (v.versions ?? []).find((x) => x.id === v.operation?.confirmedVersionId) ?? (v.versions ?? []).find((x) => x.current);
  const [inst, setInst] = useState<string>(cur?.institutionId ? String(cur.institutionId) : "");
  const panel = trpc.hub.bankPanel.useQuery({ clientId: clientId ?? 0 }, { enabled: !!clientId });
  const refresh = () => panel.refetch();
  const onErr = (e: any) => toast(errMsg(e));
  const saveAp = trpc.hub.saveBankApproval.useMutation({ onSuccess: () => { refresh(); toast("Cadastro na instituição atualizado."); }, onError: onErr });
  const addIns = trpc.hub.addBankInstruction.useMutation({ onSuccess: () => { refresh(); setShowIns(false); toast("Instrução registrada. Ela só vale depois de confirmada por outro Master."); }, onError: onErr });
  const confIns = trpc.hub.confirmBankInstruction.useMutation({ onSuccess: () => { refresh(); toast("Instrução confirmada."); }, onError: onErr });
  const discIns = trpc.hub.discardBankInstruction.useMutation({ onSuccess: () => { refresh(); toast("Instrução descartada."); }, onError: onErr });
  const saveRules = trpc.hub.saveFxRules.useMutation({ onSuccess: () => { refresh(); toast("Regras do fechamento salvas."); }, onError: onErr });
  const instId = Number(inst);
  const ap = panel.data?.approvals.find((a) => a.partnerId === instId);
  const list = (panel.data?.instructions ?? []).filter((i) => i.partnerId === instId);
  const [d, setD] = useState<BankDraft | null>(null);
  const [showIns, setShowIns] = useState(false);
  const [ins, setIns] = useState<InstrDraft>({ direction: p.direction === "entrada" ? "entrada" : "saida", counterpartyName: "", country: "", bankName: "", account: "", swift: "", routing: "", intermediary: "", charges: "", details: "" });
  if (!clientId) return null;
  const rules = panel.data?.rules;
  const gate = instId ? gate1Error(ap ? { ...ap, validUntil: ap.validUntil } : null, { amountForeign: Number(p.amountForeign), currency: String(p.currency) }) : null;
  const draft: BankDraft = d ?? { status: ap?.status ?? "aguardando_documentos", protocol: ap?.protocol ?? "", limitAmount: ap?.limitAmount != null ? num(ap.limitAmount, 2) : "", limitCurrency: ap?.limitCurrency ?? String(p.currency ?? ""), validUntil: ap?.validUntil ?? "", purposes: ap?.purposes ?? "", representative: ap?.representative ?? "", note: ap?.note ?? "" };
  const setDr = (k: keyof BankDraft) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setD({ ...draft, [k]: e.target.value });
  const setIn = (k: keyof InstrDraft) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setIns({ ...ins, [k]: e.target.value } as InstrDraft);
  const insProblem = instructionError({ ...ins, charges: ins.charges || null });
  const confirmedOk = list.some((i) => i.status === "confirmada" && i.direction === p.direction);
  return (
    <details className="versions" style={{ marginTop: 16 }}>
      <summary className="small"><b>Cadastro na instituição e instruções bancárias</b>{instId ? <> · {gate ? <span className="pill warn">Cadastro pendente</span> : <span className="pill ok">Cadastro aprovado</span>} {confirmedOk ? <span className="pill ok">Instrução confirmada</span> : <span className="pill warn">Sem instrução confirmada</span>}</> : null}</summary>
      <div className="grid3" style={{ marginTop: 10 }}>
        <Field label="Instituição">
          <select value={inst} onChange={(e) => { setInst(e.target.value); setD(null); }}>
            <option value="">Escolha…</option>
            {(insts.data ?? []).map((i) => <option key={i.id} value={i.id}>{i.name}{i.active ? "" : " (inativa)"}</option>)}
          </select>
        </Field>
      </div>
      {rules && <p className="small muted" style={{ margin: "6px 0" }}>
        Travas do fechamento: cadastro aprovado na instituição {rules.requireBankApproval ? <b>ligada</b> : "desligada"} · instrução confirmada {rules.requireConfirmedInstruction ? <b>ligada</b> : "desligada"} · IOF/IR da tabela {rules.requireTaxRule ? <b>ligada</b> : "desligada"} · lançamento à mão só pelo Master {rules.restrictManualFx ? <b>ligada</b> : "desligada"} · número do banco para liquidar {rules.requireBankReference ? <b>ligada</b> : "desligada"}.
        {isMaster && <> <button type="button" className="btn sm" onClick={() => saveRules.mutate({ ...rules, requireBankApproval: !rules.requireBankApproval })}>{rules.requireBankApproval ? "Desligar a trava do cadastro" : "Ligar a trava do cadastro"}</button>
          {" "}<button type="button" className="btn sm" onClick={() => saveRules.mutate({ ...rules, requireConfirmedInstruction: !rules.requireConfirmedInstruction })}>{rules.requireConfirmedInstruction ? "Desligar a trava da instrução" : "Ligar a trava da instrução"}</button>
          {" "}<button type="button" className="btn sm" onClick={() => saveRules.mutate({ ...rules, requireTaxRule: !rules.requireTaxRule })}>{rules.requireTaxRule ? "Desligar a trava do IOF/IR" : "Ligar a trava do IOF/IR"}</button>
          {" "}<button type="button" className="btn sm" onClick={() => saveRules.mutate({ ...rules, restrictManualFx: !rules.restrictManualFx })}>{rules.restrictManualFx ? "Desligar a trava do lançamento à mão" : "Ligar a trava do lançamento à mão"}</button>
          {" "}<button type="button" className="btn sm" onClick={() => saveRules.mutate({ ...rules, requireBankReference: !rules.requireBankReference })}>{rules.requireBankReference ? "Desligar a trava do número do banco" : "Ligar a trava do número do banco"}</button></>}
      </p>}
      {instId > 0 && <>
        <p className="eyebrow" style={{ margin: "12px 0 6px" }}>Cadastro do cliente nesta instituição</p>
        {gate && <p className="small" style={{ margin: "0 0 6px" }}>{gate}</p>}
        <div className="grid3">
          <Field label="Situação"><select value={draft.status} onChange={setDr("status")} disabled={!isMaster}>{BANK_APPROVAL_STATUS.map((s) => <option key={s} value={s}>{BANK_APPROVAL_LABEL[s]}</option>)}</select></Field>
          <Field label="Protocolo no banco"><input value={draft.protocol} onChange={setDr("protocol")} readOnly={!isMaster} maxLength={80} /></Field>
          <Field label="Validade da aprovação"><input type="date" value={draft.validUntil} onChange={setDr("validUntil")} readOnly={!isMaster} /></Field>
          <Field label="Limite aprovado"><input inputMode="decimal" value={draft.limitAmount} onChange={setDr("limitAmount")} readOnly={!isMaster} /></Field>
          <Field label="Moeda do limite"><input value={draft.limitCurrency} onChange={setDr("limitCurrency")} readOnly={!isMaster} maxLength={3} /></Field>
          <Field label="Representante autorizado"><input value={draft.representative} onChange={setDr("representative")} readOnly={!isMaster} maxLength={160} /></Field>
          <Field label="Finalidades aprovadas pelo banco" className="full"><input value={draft.purposes} onChange={setDr("purposes")} readOnly={!isMaster} maxLength={300} /></Field>
          <Field label="Observação (pendências, retorno do banco)" className="full"><input value={draft.note} onChange={setDr("note")} readOnly={!isMaster} maxLength={500} /></Field>
        </div>
        {ap && <p className="small muted" style={{ margin: "4px 0" }}>Atualizado por {ap.updatedBy} em {fullDate(ap.updatedAt as any)}. Aprovação em um banco não vale para outro.</p>}
        {isMaster && <button type="button" className="btn sm primary" disabled={saveAp.isPending} onClick={() => {
          const lim = draft.limitAmount.trim() === "" ? null : parseNum(draft.limitAmount);
          if (lim != null && !(lim > 0)) return toast("Informe um limite maior que zero ou deixe vazio.");
          saveAp.mutate({ clientId, partnerId: instId, status: draft.status as any, protocol: draft.protocol || null, limitAmount: lim, limitCurrency: draft.limitCurrency || null, validUntil: draft.validUntil || null, purposes: draft.purposes || null, representative: draft.representative || null, note: draft.note || null });
        }}>Salvar cadastro</button>}

        <p className="eyebrow" style={{ margin: "16px 0 6px" }}>Instruções bancárias</p>
        <p className="small muted" style={{ margin: "0 0 6px" }}>Use só instruções emitidas ou confirmadas pelo banco. Troca de conta ou beneficiário é instrução nova e só vale confirmada por canal já conhecido, por um Master que não a registrou. Não aceite troca só por mensagem.</p>
        {list.length > 0 && <div className="tablewrap"><table>
          <thead><tr><th>Sentido</th><th>Contraparte</th><th>Banco</th><th>Conta</th><th>SWIFT</th><th>Despesas</th><th>Situação</th><th></th></tr></thead>
          <tbody>{list.map((i) => <tr key={i.id}>
            <td>{i.direction === "saida" ? "Remessa" : "Ingresso"}</td><td>{i.counterpartyName}<span className="muted small"><br />{i.country}</span></td>
            <td>{i.bankName ?? "—"}</td><td className="num">{i.account ?? "—"}</td><td>{i.swift ?? "—"}</td><td>{i.charges ?? "—"}</td>
            <td className="small">{i.status === "confirmada" ? <span className="pill ok">Confirmada</span> : i.status === "a_confirmar" ? <span className="pill warn">A confirmar</span> : <span className="muted">Substituída</span>}
              <br /><span className="muted">registrada por {i.createdBy}{i.confirmedBy ? `; confirmada por ${i.confirmedBy} (${i.confirmChannel})` : ""}</span></td>
            <td>{i.status === "a_confirmar" && <span className="row" style={{ gap: 6 }}>
              {isMaster && me?.email !== i.createdBy && <button type="button" className="btn sm" onClick={() => { const ch = prompt("Como a instrução foi confirmada? Use um canal já conhecido (ex.: ligação para o telefone cadastrado do cliente em 23/12):"); if (ch && ch.trim().length >= 5) confIns.mutate({ id: i.id, channel: ch.trim() }); else if (ch != null) toast("Descreva o canal da confirmação."); }}>Confirmar</button>}
              <button type="button" className="btn sm" onClick={() => discIns.mutate({ id: i.id })}>Descartar</button></span>}</td>
          </tr>)}</tbody>
        </table></div>}
        {!showIns && <button type="button" className="btn sm" onClick={() => setShowIns(true)}>Registrar instrução</button>}
        {showIns && <div className="staffform" style={{ display: "block" }}>
          <div className="grid3">
            <Field label="Sentido"><select value={ins.direction} onChange={setIn("direction")}><option value="saida">Remessa ao exterior</option><option value="entrada">Ingresso no Brasil</option></select></Field>
            <Field label={ins.direction === "saida" ? "Beneficiário" : "Pagador no exterior"}><input value={ins.counterpartyName} onChange={setIn("counterpartyName")} maxLength={160} /></Field>
            <Field label="País"><input value={ins.country} onChange={setIn("country")} maxLength={80} /></Field>
            <Field label="Banco"><input value={ins.bankName} onChange={setIn("bankName")} maxLength={160} /></Field>
            <Field label="IBAN ou conta"><input value={ins.account} onChange={setIn("account")} maxLength={60} /></Field>
            <Field label="SWIFT/BIC"><input value={ins.swift} onChange={setIn("swift")} maxLength={20} /></Field>
            <Field label="Routing/ABA, se houver"><input value={ins.routing} onChange={setIn("routing")} maxLength={40} /></Field>
            <Field label="Banco intermediário, se pedido"><input value={ins.intermediary} onChange={setIn("intermediary")} maxLength={200} /></Field>
            <Field label="Despesas"><select value={ins.charges} onChange={setIn("charges")}><option value="">Não informado</option>{CHARGES.map((c) => <option key={c} value={c}>{c}</option>)}</select></Field>
            <Field label={ins.direction === "saida" ? "Observação (valor que deve chegar, prazo)" : "Instrução de recebimento do banco brasileiro"} className="full"><input value={ins.details} onChange={setIn("details")} maxLength={500} /></Field>
          </div>
          {insProblem && <p className="small muted">{insProblem}</p>}
          <div className="row" style={{ marginTop: 8 }}>
            <button type="button" className="btn sm primary" disabled={!!insProblem || addIns.isPending} onClick={() => addIns.mutate({ clientId, partnerId: instId, direction: ins.direction, counterpartyName: ins.counterpartyName, country: ins.country, bankName: ins.bankName || null, account: ins.account || null, swift: ins.swift || null, routing: ins.routing || null, intermediary: ins.intermediary || null, charges: (ins.charges || null) as any, details: ins.details || null })}>Registrar</button>
            <button type="button" className="btn sm" onClick={() => setShowIns(false)}>Voltar</button>
          </div>
        </div>}
      </>}
    </details>
  );
}
