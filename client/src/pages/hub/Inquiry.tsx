import { useState } from "react";
import { Link } from "wouter";
import { trpc, errMsg, type Out } from "../../lib/trpc";
import { Field, useToast } from "../../components/ui";
import { KindBadge, Countdown, StatusPill, ago, dt, CHANNEL_LABEL, MODE_LABEL } from "./parts";
import { brl, fx, num, parseNum } from "@shared/format";
import { PERSON_LABEL, fxFields } from "@shared/layers";
import type { Profile } from "@shared/catalog";
import { kindOfStatus, OPERATION_STATUS_LABEL, type OperationStatus } from "@shared/products";
import { CustomsPanel } from "./Customs";
import { BankPanel, ManualRequest, ManualStaff, ProposalEditor, StageButtons, VersionHistory } from "./Manual";

type View = Out["hub"]["inquiry"];
type OfferV = View["offers"][number];

const SORTS = [["preferencia", "Minha preferência"], ["custo", "Menor custo"], ["prazo", "Menor prazo"], ["validade", "Maior validade"]] as const;

export default function Inquiry({ id }: { id: number }) {
  const [sort, setSort] = useState<(typeof SORTS)[number][0]>("preferencia");
  const q = trpc.hub.inquiry.useQuery({ id, sort }, { refetchInterval: 20000 });
  const utils = trpc.useUtils();
  const toast = useToast();
  const refresh = () => utils.hub.inquiry.invalidate();
  const [shareFor, setShareFor] = useState<number | null>(null);
  if (q.isLoading) return <div className="wrap"><p className="muted" style={{ padding: 48 }}>Carregando…</p></div>;
  if (q.error || !q.data) return <div className="narrow page-head"><h1 className="page-title">Consulta indisponível</h1><p className="muted">{errMsg(q.error)}</p><Link href="/hub" className="btn">Voltar ao hub</Link></div>;
  const v = q.data; const p = v.inquiry.params as any; const op = v.operation; const as = v.as;
  const opStatus = (op?.status ?? "consulta") as string;
  const best = v.offers.find((o) => o.rank === 1);
  const ref = v.inquiry.referenceRate as any;
  return (
    <div className="wrap hub">
      <div className="page-head">
        <Link href="/hub" className="small">← Hub</Link>
        <div className="row between" style={{ marginTop: 8 }}>
          <div>
            <span className="eyebrow">Câmbio · {v.inquiry.protocol}</span>
            <h1 className="page-title">{p.direction === "saida" ? "Envio" : "Recebimento"} de {p.currency} {fx(p.amountForeign, p.currency)}</h1>
            <p className="muted" style={{ margin: 0 }}>{v.client.name}{p.purpose ? ` · ${p.purpose}` : ""}{ref ? <> · referência {ref.symbol} {num(ref.sell, 4)} <span className="tag">{ref.source}{ref.refAt ? ` · ${ref.refAt.slice(8, 10)}/${ref.refAt.slice(5, 7)} ${ref.refAt.slice(11, 16)}` : ref.refDate ? ` · ${String(ref.refDate).split("-").reverse().join("/")}` : ""}</span></> : null}</p>
          </div>
          <div className="row"><StatusPill s={v.display} /></div>
        </div>
      </div>

      <Tracker status={opStatus} manual={v.manual} />
      {p.profile && <LayerData profile={p.profile} details={p.details ?? {}} />}
      {as === "equipe" && (v.manual ? <ManualStaff v={v} onDone={refresh} toast={toast.show} /> : <StaffBar v={v} onDone={refresh} toast={toast.show} />)}
      {v.manual && <ManualRequest v={v} />}
      {op && op.status === "aguardando_confirmacao" && v.display !== "proposta_expirada" && <ConfirmPanel v={v} as={as} onDone={() => { refresh(); toast.show("Confirmação registrada."); }} />}
      {op && op.status === "confirmada_cliente" && <div className="banner ok"><b>Você confirmou em {dt(op.confirmedAt as any)}.</b> Agora o parceiro precisa efetivar a contratação nas condições dele. Você será avisado a cada etapa.</div>}
      {op && op.status === "nao_executada" && <div className="banner warn"><b>A instituição não executou a operação nas condições confirmadas.</b> Nada foi contratado. A equipe vai enviar uma nova proposta para você confirmar.</div>}
      {(op?.status === "contratada" || op?.status === "liquidada") && <div className="banner ok"><b>{OPERATION_STATUS_LABEL[op.status as OperationStatus]}.</b>{op.bankReference && !op.bankReferenceTemp ? ` Referência da instituição: ${op.bankReference}.` : ""}{op.nature ? ` Natureza ${(op.nature as any).code} (${(op.nature as any).label}).` : ""} Compartilhe o comprovante por e-mail ou WhatsApp abaixo.</div>}

      {!v.manual && <>
      <div className="row between" style={{ margin: "28px 0 12px" }}>
        <h2 className="h3" style={{ margin: 0 }}>Ofertas lado a lado</h2>
        <div className="row"><label className="small muted" htmlFor="sort">Ordenar por</label><select id="sort" className="sel" value={sort} onChange={(e) => setSort(e.target.value as any)}>{SORTS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></div>
      </div>
      <p className="muted small" style={{ marginTop: 0 }}>Mesmo valor, mesma finalidade e mesma referência para todos. <b>Simulação</b> usa as condições cadastradas do parceiro e não é oferta firme. <b>Proposta formal</b> vem do parceiro, com validade. <b>Contratada</b> só depois da sua confirmação.</p>
      <div className="offers">
        {v.offers.map((o) => <OfferCard key={o.id} o={o} v={v} as={as} best={best?.id === o.id} onShare={() => setShareFor(o.id)} onDone={refresh} toast={toast.show} />)}
      </div>

      </>}
      {v.explain.length > 0 && <details className="card explain"><summary>Entenda as diferenças entre as duas primeiras</summary><ul>{v.explain.map((t, i) => <li key={i}>{t}</li>)}</ul></details>}
      {shareFor != null && <SharePanel v={v} offerId={shareFor} onClose={() => { setShareFor(null); refresh(); }} />}

      <div className="hub-cols" style={{ marginTop: 32 }}>
        <section>
          <Scenario currency={p.currency} amount={p.amountForeign} direction={p.direction} />
          <h2 className="h3" style={{ marginTop: 32 }}>Quem recebeu seus dados e de onde veio cada informação</h2>
          <div className="tablewrap"><table><thead><tr><th>Quando</th><th>Sentido</th><th>Parte</th><th>Dado</th><th>Como</th></tr></thead><tbody>
            {v.flows.map((f) => <tr key={f.id}><td className="muted">{dt(f.at as any)}</td><td><span className={`pill ${f.direction === "enviado" ? "warn" : ""}`}>{f.direction === "enviado" ? "Enviado" : "Recebido"}</span></td><td>{f.counterparty}</td><td>{f.dataset}{f.fields.length ? <span className="muted small"><br />{f.fields.join(", ")}</span> : null}</td><td>{MODE_LABEL[f.mode] ?? f.mode}</td></tr>)}
          </tbody></table></div>
          <p className="muted small">Cadastro e documentos só são enviados a um parceiro depois que você pede a proposta formal com ele.</p>
        </section>
        <aside>
          <h2 className="h3">Histórico</h2>
          <ol className="log">
            {v.events.map((e) => <li key={e.id} className={e.status === "pendente" ? "pending" : ""}><span className="dot" /><div><b>{e.label}</b><span className="muted small">{e.status === "pendente" ? "Pendente" : dt(e.at as any)} · {e.owner}{e.mode === "manual" ? " · etapa manual" : ""}{e.actor && e.actor !== "hub" ? ` · ${e.actor}` : ""}</span></div></li>)}
          </ol>
          {v.shares.length > 0 && <><h3 className="h3" style={{ marginTop: 24 }}>Compartilhamentos</h3><ul className="plain small">{v.shares.map((s) => <li key={s.id}>{CHANNEL_LABEL[s.channel]} · {s.status.replace("_", " ")} · {ago(s.at as any)}</li>)}</ul></>}
        </aside>
      </div>
      {toast.node}
    </div>
  );
}

function Tracker({ status, manual }: { status: string; manual?: boolean }) {
  const steps = manual ? ["Pedido", "Proposta da equipe", "Confirmação", "Fechamento com a instituição", "Liquidação"] : ["Consulta", "Proposta formal", "Confirmação", "Fechamento com a instituição", "Liquidação"];
  const now = { consulta: 1, proposta_solicitada: 1, aguardando_confirmacao: 2, nao_executada: 1, confirmada_cliente: 3, contratada: 4, liquidada: 5, cancelada: -1 }[status] ?? 1;
  if (status === "cancelada") return <div className="banner bad">Operação cancelada.</div>;
  return <div className="timeline" aria-label="Etapas">{steps.map((s, i) => <div key={s} className={i < now ? "done" : i === now ? "now" : ""}>{s}</div>)}</div>;
}

function OfferCard({ o, v, as, best, onShare, onDone, toast }: { o: OfferV; v: View; as: string; best: boolean; onShare: () => void; onDone: () => void; toast: (m: string) => void }) {
  const op = v.operation; const mine = op?.offerId === o.id;
  const kind = mine ? kindOfStatus(op!.status as OperationStatus) : o.kind;
  const req = trpc.hub.requestFormal.useMutation({ onSuccess: () => { onDone(); toast("Pedido registrado."); }, onError: (e) => toast(errMsg(e)) });
  const q = o.quote; const p = v.inquiry.params as any; const out = p.direction === "saida";
  if (!q) return (
    <article className="offer waiting"><header><h3>{o.partnerName}</h3><KindBadge kind="simulacao" /></header>
      <p><b>Aguardando a proposta do parceiro.</b></p><p className="muted small">{o.source}. {o.pendencies.join(" ")} Quando a equipe lançar a resposta, ela aparece aqui e você é avisado.</p></article>
  );
  return (
    <article className={`offer ${best ? "best" : ""} ${mine ? "mine" : ""} ${o.expired ? "dead" : ""}`}>
      {best && <div className="flag">Em destaque</div>}
      <header><h3>{o.partnerName}</h3><KindBadge kind={kind} /></header>
      <div className="reasons">{o.reasons.map((r) => <span key={r} className="chip">{r}</span>)}</div>
      <div className="big"><span className="lab">{out ? "Custo final" : "Você recebe"}</span><b className="num">{brl(q.finalCost)}</b><span className="muted small">{brl(q.effectiveRate)} por {p.currency}, já com tarifas e tributos ({q.vsReferencePct >= 0 ? "+" : ""}{num(q.vsReferencePct)}% sobre a referência)</span></div>
      <dl className="mx">
        <div><dt>Taxa aplicada</dt><dd className="num">{num(q.rate, 4)}</dd></div>
        <div><dt>Tarifas</dt><dd className="num">{brl(q.fees)}</dd></div>
        <div><dt>IOF</dt><dd className="num">{brl(q.iof)}</dd></div>
        <div><dt>IR</dt><dd className="num">{brl(q.ir)}</dd></div>
        <div><dt>Destinatário recebe</dt><dd className="num">{p.currency} {fx(q.recipientReceives, p.currency)}</dd></div>
        <div><dt>Prazo</dt><dd>D+{q.settlementDays}</dd></div>
        <div><dt>Validade</dt><dd><Countdown to={o.expiresAt} /></dd></div>
      </dl>
      {o.pendencies.length > 0 && <ul className="pend">{o.pendencies.map((t) => <li key={t}>{t}</li>)}</ul>}
      <p className="src muted small">Origem: {o.source}{as === "equipe" && o.reference ? ` · ref. ${o.reference}` : ""} · atualizado {ago(o.updatedAt)}</p>
      <footer className="row">
        {!op && (as === "cliente" || as === "assessor") && <button className="btn primary sm" disabled={req.isPending || o.expired} onClick={() => req.mutate({ inquiryId: v.inquiry.id, offerId: o.id })}>{o.kind === "proposta" ? "Seguir com esta proposta" : "Pedir proposta formal"}</button>}
        {mine && <span className="pill dark" style={{ background: "var(--navy-900)", color: "#fff" }}>Oferta escolhida</span>}
        <button className="btn sm" onClick={onShare}>Compartilhar</button>
      </footer>
    </article>
  );
}

function ConfirmPanel({ v, as, onDone }: { v: View; as: string; onDone: () => void }) {
  const [ok, setOk] = useState(false); const [err, setErr] = useState("");
  const m = trpc.hub.confirm.useMutation({ onSuccess: onDone, onError: (e) => setErr(errMsg(e)) });
  const o = v.offers.find((x) => x.id === v.operation!.offerId)!;
  const pr = v.proposal;
  const who = v.manual ? "a equipe" : o.partnerName;
  if (!pr) return <div className="banner warn"><b>Proposta sem versão registrada.</b> A equipe precisa reenviar a proposta antes da confirmação.</div>;
  const expired = new Date(pr.validUntil).getTime() <= Date.now();
  if (as !== "cliente") return <div className="banner warn"><b>Aguardando a confirmação do cliente.</b> Só o próprio cliente confirma. A proposta nº {pr.version} vale até {dt(pr.validUntil)}.</div>;
  return (
    <section className="card confirm">
      <h3>Confirme para seguir com {who}</h3>
      <p>Proposta nº {pr.version} com custo final de <b>{brl(pr.quote.finalCost)}</b>, válida por <b><Countdown to={pr.validUntil} /></b>. A contratação depende desta confirmação.</p>
      {pr.nature && <p className="small" style={{ marginTop: 0 }}>Natureza da operação no Banco Central: <b>{pr.nature.code}</b> · {pr.nature.label}. A taxa só fica firme quando a instituição confirma a execução.</p>}
      <label className={`check ${ok ? "on" : ""}`}><input type="checkbox" checked={ok} onChange={(e) => setOk(e.target.checked)} /><span>Li as condições da proposta nº {pr.version} e confirmo que quero contratar. Entendo que a operação ainda precisa ser efetivada.</span></label>
      {err && <p className="err" role="alert">{err}</p>}
      <button className="btn primary" style={{ marginTop: 14 }} disabled={!ok || m.isPending || expired} onClick={() => m.mutate({ inquiryId: v.inquiry.id, versionId: pr.id, accept: true })}>Confirmar contratação</button>
    </section>
  );
}

function StaffBar({ v, onDone, toast }: { v: View; onDone: () => void; toast: (m: string) => void }) {
  const op = v.operation;
  const priced = v.offers.filter((o) => o.status !== "recusada");
  const [open, setOpen] = useState(false);
  const [offerId, setOfferId] = useState<number>(op?.offerId ?? priced[0]?.id ?? 0);
  const canPropose = !op || ["proposta_solicitada", "aguardando_confirmacao", "nao_executada"].includes(op.status);
  return (
    <section className="card staff">
      <div className="row between"><h3 style={{ margin: 0 }}>Equipe</h3><span className="pill brass">Visível só para a equipe</span></div>
      {!op && <p className="muted small">Ainda não há pedido de proposta formal. Você pode registrar a proposta de um parceiro em qualquer oferta.</p>}
      <div className="row" style={{ marginTop: 12 }}>
        {canPropose && <button className="btn sm" onClick={() => setOpen(!open)}>Registrar proposta do parceiro</button>}
        <StageButtons v={v} onDone={onDone} toast={toast} />
      </div>
      {canPropose && open && <>
        {!op && <Field label="Oferta" style={{ marginTop: 12, maxWidth: 320 }}><select value={offerId} onChange={(e) => setOfferId(Number(e.target.value))}>{priced.map((o) => <option key={o.id} value={o.id}>{o.partnerName}</option>)}</select></Field>}
        <ProposalEditor key={offerId} v={v} offerId={op?.offerId ?? offerId} onSent={(renewed) => { setOpen(false); onDone(); toast(renewed ? "Nova versão registrada." : "Proposta registrada."); }} />
      </>}
      <VersionHistory v={v} />
      <BankPanel v={v} toast={toast} />
      <CustomsPanel v={v} toast={toast} />
    </section>
  );
}

function SharePanel({ v, offerId, onClose }: { v: View; offerId: number; onClose: () => void }) {
  const [ch, setCh] = useState<"email" | "whatsapp_direto" | "manual_grupo">("email");
  const [to, setTo] = useState(""); const [res, setRes] = useState<{ text: string; link: string | null; message: string } | null>(null); const [err, setErr] = useState("");
  const m = trpc.hub.share.useMutation({ onSuccess: (r) => setRes(r), onError: (e) => setErr(errMsg(e)) });
  const o = v.offers.find((x) => x.id === offerId)!;
  return (
    <section className="card share">
      <div className="row between"><h3 style={{ margin: 0 }}>Compartilhar oferta de {o.partnerName}</h3><button className="linkbtn" onClick={onClose}>Fechar</button></div>
      <p className="muted small">O texto traz o rótulo correto: simulação, proposta formal ou comprovante de operação contratada.</p>
      <div className="seg" role="radiogroup">{(["email", "whatsapp_direto", "manual_grupo"] as const).map((k) => <button key={k} type="button" role="radio" aria-checked={ch === k} className={ch === k ? "on" : ""} onClick={() => { setCh(k); setRes(null); setErr(""); }}>{CHANNEL_LABEL[k]}</button>)}</div>
      {ch !== "manual_grupo" && <Field label={ch === "email" ? "E-mail (vazio = e-mail do cliente)" : "WhatsApp com DDD (vazio = número do cliente)"} style={{ marginTop: 12 }}><input value={to} onChange={(e) => setTo(e.target.value)} /></Field>}
      {ch === "manual_grupo" && <p className="small" style={{ marginTop: 12 }}>Grupos de WhatsApp não têm integração direta. Copie o texto, envie no grupo e o registro fica no histórico.</p>}
      {err && <p className="err" role="alert">{err}</p>}
      <button className="btn primary sm" style={{ marginTop: 12 }} disabled={m.isPending} onClick={() => { setErr(""); setRes(null); m.mutate({ inquiryId: v.inquiry.id, offerId, channel: ch, recipient: to || undefined }); }}>{ch === "email" ? "Enviar e-mail" : ch === "whatsapp_direto" ? "Gerar link do WhatsApp" : "Registrar envio manual"}</button>
      {res && <div style={{ marginTop: 14 }}><p className="small"><b>{res.message}</b></p><textarea readOnly rows={9} value={res.text} onFocus={(e) => e.currentTarget.select()} />
        <div className="row" style={{ marginTop: 8 }}><button className="btn sm" onClick={() => navigator.clipboard?.writeText(res.text)}>Copiar texto</button>{res.link && <a className="btn sm primary" href={res.link} target="_blank" rel="noreferrer">Abrir WhatsApp</a>}</div></div>}
    </section>
  );
}

function Scenario({ currency, amount, direction }: { currency: string; amount: number; direction: "saida" | "entrada" }) {
  const [h, setH] = useState(30);
  const f = trpc.hub.forecast.useQuery({ currency: currency as any, horizonDays: h, amountForeign: amount, direction });
  const d = f.data; const pr = d?.projecao;
  return (
    <div className="scen">
      <div className="row between"><h2 className="h3" style={{ margin: 0 }}>Cenários para {currency}</h2><select className="sel" value={h} onChange={(e) => setH(Number(e.target.value))} aria-label="Horizonte">{[15, 30, 60].map((x) => <option key={x} value={x}>{x} dias</option>)}</select></div>
      {!d ? <p className="muted">Carregando…</p> : (
        <div className="scen-grid">
          <div className="scen-block"><span className="tagk obs">Dado observado</span><b className="num">{d.observado.spot != null ? num(d.observado.spot, 4) : "indisponível"}</b><span className="muted small">{d.observado.source} · {d.observado.refDate?.split("-").reverse().join("/")}</span></div>
          <div className="scen-block"><span className="tagk proj">Projeção estatística</span>
            {pr?.ok && pr.band ? (<><b className="num">{num(pr.band.p10, 3)} a {num(pr.band.p90, 3)}</b><Band lo={pr.band.p10} mid={pr.band.p50} hi={pr.band.p90} /><span className="muted small">80% dos cenários simulados em {h} dias. Incerteza {pr.uncertainty}. {pr.basis}</span></>) : (<><b>Sem projeção agora</b><span className="muted small">{pr?.reason}</span></>)}
          </div>
          <div className="scen-block"><span className="tagk imp">Impacto no seu valor</span>
            {d.impacto ? (<><b className="num">{brl(d.impacto.p10)} a {brl(d.impacto.p90)}</b><span className="muted small">Variação sobre {currency} {fx(amount, currency)} nos extremos da faixa. {d.impacto.note}</span></>) : <span className="muted small">Depende da projeção.</span>}
          </div>
        </div>
      )}
      <p className="muted small">Projeção é um cálculo sobre o histórico, não promessa nem proposta de parceiro. O câmbio pode sair da faixa.</p>
    </div>
  );
}
const Band = ({ lo, mid, hi }: { lo: number; mid: number; hi: number }) => (
  <svg viewBox="0 0 200 22" className="rangebar" role="img" aria-label={`Faixa de ${lo.toFixed(3)} a ${hi.toFixed(3)}`}><rect x="6" y="9" width="188" height="4" rx="2" fill="#dcd9d0" /><rect x="40" y="6" width="120" height="10" rx="5" fill="#a98443" opacity=".55" /><line x1="100" x2="100" y1="3" y2="19" stroke="var(--navy-900)" strokeWidth="2" /><title>{`mediana ${mid.toFixed(3)}`}</title></svg>
);

/** Pessoa e dados complementares informados na consulta. Só existe em consulta aberta com as camadas ligadas. */
function LayerData({ profile, details }: { profile: Profile; details: Record<string, string> }) {
  const filled = fxFields(profile).filter((f) => details[f.key]);
  return <div className="card" style={{ marginTop: 16 }}><h3 style={{ margin: 0 }}>{PERSON_LABEL[profile]}</h3>
    {filled.length > 0 && <dl className="grid2" style={{ margin: "12px 0 0" }}>{filled.map((f) => <div key={f.key}><dt className="small muted">{f.label}</dt><dd style={{ margin: 0 }}>{details[f.key]}</dd></div>)}</dl>}</div>;
}
