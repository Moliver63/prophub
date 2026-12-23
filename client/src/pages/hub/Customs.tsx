/**
 * Controle de DI, DUIMP e DU-E na tela da consulta e no painel do câmbio (manual de câmbio v001, item 10).
 * Lançamento manual do número; sem integração com o Portal Único. Só a equipe vê.
 */
import { useState } from "react";
import { Link } from "wouter";
import { trpc, errMsg } from "../../lib/trpc";
import { Field } from "../../components/ui";
import { num, parseNum } from "@shared/format";
import {
  CRITICALITY, CRITICALITY_LABEL, DOC_TYPES, DOC_TYPE_LABEL, EXPECTED_LABEL, PENDENCY_LABEL, PENDENCY_STATUS, NEEDS_EVIDENCE,
  daysToDue, shownStatus, urgency, type PendencyStatus,
} from "@shared/customs";

const EXPECTED: Record<string, string> = { ...EXPECTED_LABEL, INVOICE: "Invoice ou pro forma", OUTRO: "Outro documento" };
const day = (d: string | null | undefined) => (d ? `${d.slice(8, 10)}/${d.slice(5, 7)}/${d.slice(0, 4)}` : "—");
const when = (d: string | Date | null | undefined) => (d ? new Date(d).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" }) : "—");
const money = (cur: string | null | undefined, v: number) => `${cur ?? ""} ${num(v, 2)}`.trim();

function DueText({ status, dueDate }: { status: string; dueDate: string | null }) {
  const u = urgency({ status, dueDate }); const d = daysToDue(dueDate);
  if (!dueDate) return <span className="cx-due muted">Sem prazo definido</span>;
  if (u === "encerrada") return <span className="cx-due muted">Prazo {day(dueDate)}</span>;
  if (d != null && d < 0) return <span className="cx-due late">Vencida há {-d} {d === -1 ? "dia" : "dias"}</span>;
  if (d === 0) return <span className="cx-due soon">Vence hoje</span>;
  return <span className={`cx-due ${u === "proxima" ? "soon" : "muted"}`}>Vence em {d} {d === 1 ? "dia" : "dias"} ({day(dueDate)})</span>;
}
export function PendencyPill({ status, dueDate }: { status: string; dueDate: string | null }) {
  const s = shownStatus({ status, dueDate }); const u = urgency({ status, dueDate });
  const cls = s === "vencido" || s === "divergente" ? "bad" : u === "encerrada" ? "ok" : u === "proxima" || s === "retificacao" ? "warn" : "";
  return <span className={`pill ${cls}`}>{PENDENCY_LABEL[s as PendencyStatus | "vencido"] ?? s}</span>;
}

const ACTION_LABEL: Record<string, string> = {
  "documento.criado": "Documento cadastrado", "documento.alterado": "Documento alterado", "documento.retificado": "Documento retificado", "documento.cancelado": "Documento cancelado", "documento.registrado": "Documento reativado",
  "vinculo.criado": "Vínculo criado", "vinculo.estornado": "Vínculo estornado", "vinculo.entregue_ao_banco": "Entrega ao banco registrada",
  "pendencia.criada": "Pendência aberta", "pendencia.estado": "Situação da pendência mudou", "pendencia.alterada": "Pendência alterada", "pendencia.contato": "Contato de cobrança",
};
function describe(detail: Record<string, any>) {
  const parts: string[] = [];
  for (const [k, v] of Object.entries(detail ?? {})) {
    if (v && typeof v === "object" && "antes" in v) parts.push(`${k}: ${v.antes ?? "—"} → ${v.depois ?? "—"}`);
    else if (v != null && v !== "" && typeof v !== "object") parts.push(`${k}: ${v}`);
  }
  return parts.join(" · ");
}

type PendDraft = { id?: number; expected: string; dueDate: string; owner: string; contact: string; criticality: string; status: string; reason: string; evidence: string; bankRequired: boolean };
type DocDraft = { id?: number; type: string; number: string; invoiceRef: string; currency: string; eligible: string; issuedAt: string; eventDate: string; status: string; origin: string; responsible: string; note: string };

/** Painel da consulta: pendências, vínculos desta operação, documentos do cliente e histórico. */
export function CustomsPanel({ v, toast }: { v: any; toast: (m: string) => void }) {
  const clientId = v.client?.id as number | undefined;
  const opStatus = v.operation?.status as string | undefined;
  const closed = opStatus === "contratada" || opStatus === "liquidada";
  const isMaster = trpc.auth.me.useQuery().data?.role === "master";
  const q = trpc.hub.customsPanel.useQuery({ inquiryId: v.inquiry.id }, { enabled: !!clientId });
  const ok = (m: string) => () => { q.refetch(); toast(m); };
  const onError = (e: any) => toast(errMsg(e));
  const savePend = trpc.hub.saveCustomsPendency.useMutation({ onSuccess: ok("Pendência salva."), onError });
  const follow = trpc.hub.customsFollowup.useMutation({ onSuccess: ok("Contato registrado."), onError });
  const saveDoc = trpc.hub.saveCustomsDocument.useMutation({ onSuccess: ok("Documento salvo."), onError });
  const alloc = trpc.hub.allocateCustoms.useMutation({ onSuccess: (r) => { q.refetch(); toast(`Vínculo criado. Saldo do documento: ${num(r.balance, 2)}.`); setAl(null); }, onError });
  const rev = trpc.hub.reverseCustomsAllocation.useMutation({ onSuccess: ok("Vínculo estornado."), onError });
  const deliver = trpc.hub.deliverCustomsAllocation.useMutation({ onSuccess: ok("Entrega ao banco registrada."), onError });
  const [pd, setPd] = useState<PendDraft | null>(null);
  const [dd, setDd] = useState<DocDraft | null>(null);
  const [al, setAl] = useState<{ documentId: string; amount: string; installment: string; fxNote: string } | null>(null);
  if (!clientId) return null;
  const data = q.data;
  if (!data) return null;
  if (!closed && !data.pendencies.length) return null;
  const op = data.operation;
  const open = data.pendencies.filter((p: any) => urgency(p) !== "encerrada");
  const late = open.filter((p: any) => urgency(p) === "vencida").length;
  const soon = open.filter((p: any) => urgency(p) === "proxima").length;
  const linked = data.allocations.filter((a: any) => a.status === "ativa").reduce((s: number, a: any) => s + a.amount, 0);
  const sameCurrency = data.allocations.every((a: any) => a.currency === op.currency);
  const newPend = (): PendDraft => ({ expected: op.direction === "entrada" ? "DUE" : "DI_DUIMP", dueDate: "", owner: "", contact: "", criticality: "media", status: "a_receber", reason: "", evidence: "", bankRequired: true });
  const editPend = (p: any): PendDraft => ({ id: p.id, expected: p.expected, dueDate: p.dueDate ?? "", owner: p.owner ?? "", contact: p.contact ?? "", criticality: p.criticality, status: p.status, reason: p.reason ?? "", evidence: p.evidence ?? "", bankRequired: p.bankRequired });
  const newDoc = (): DocDraft => ({ type: op.direction === "entrada" ? "DUE" : "DUIMP", number: "", invoiceRef: "", currency: op.currency ?? "USD", eligible: "", issuedAt: "", eventDate: "", status: "registrado", origin: "", responsible: "", note: "" });
  const editDoc = (d: any): DocDraft => ({ id: d.id, type: d.type, number: d.number, invoiceRef: d.invoiceRef ?? "", currency: d.currency, eligible: num(d.eligibleAmount, 2), issuedAt: d.issuedAt ?? "", eventDate: d.eventDate ?? "", status: d.status, origin: d.origin ?? "", responsible: d.responsible ?? "", note: d.note ?? "" });
  const docsOpen = data.documents.filter((d: any) => d.status !== "cancelado" && d.balance > 0);
  const pickDoc = al ? data.documents.find((d: any) => String(d.id) === al.documentId) : null;

  return (
    <section className="card staff cx" aria-labelledby="cx-title">
      <div className="cx-head">
        <div>
          <h3 id="cx-title">Documentos aduaneiros: DI, DUIMP e DU-E</h3>
          <p>Controle interno do vínculo de cada câmbio com a declaração, conforme a exigência do banco. O número é lançado à mão. A liquidação não encerra a pendência e o documento só conta como entregue com o protocolo do banco.</p>
        </div>
        <span className="pill brass">Visível só para a equipe</span>
      </div>
      {op.nature && <p className="small muted" style={{ margin: "8px 0 0" }}>Natureza {op.nature}{op.natureLabel ? ` · ${op.natureLabel}` : ""}</p>}
      {op.settled && open.length > 0 && <div className="banner warn" role="status" style={{ marginTop: 12 }}><b>Operação liquidada com documento pendente.</b> Siga cobrando até a entrega e o aceite do banco.</div>}

      <div className="cx-stats">
        <div className={`cx-stat ${open.length ? "" : "ok"}`}><span className="v">{open.length}</span><span className="l">Pendências abertas</span></div>
        <div className={`cx-stat ${late ? "bad" : ""}`}><span className="v">{late}</span><span className="l">Vencidas</span></div>
        <div className={`cx-stat ${soon ? "warn" : ""}`}><span className="v">{soon}</span><span className="l">Vencem em até 7 dias</span></div>
        <div className="cx-stat"><span className="v">{sameCurrency ? money(op.currency, linked) : "Várias moedas"}</span><span className="l">Vinculado de {money(op.currency, op.amount)}</span></div>
      </div>

      <div className="cx-sec">
        <div className="row between"><h4>Pendências desta operação</h4>{!pd && <button type="button" className="btn sm" onClick={() => setPd(newPend())}>Nova pendência</button>}</div>
        {data.pendencies.length === 0 ? <p className="cx-empty">Nenhuma pendência. Abra uma se o banco exigir a declaração desta operação.</p> : (
          <div className="tablewrap"><table>
            <thead><tr><th>Documento esperado</th><th>Situação</th><th>Responsável</th><th>Último contato</th><th></th></tr></thead>
            <tbody>{data.pendencies.map((p: any) => { const u = urgency(p); return (
              <tr key={p.id} className={u === "vencida" ? "cx-late" : u === "proxima" ? "cx-soon" : ""}>
                <td><b>{EXPECTED[p.expected] ?? p.expected}</b>{p.reason && <span className="small muted"><br />{p.reason}</span>}{!p.bankRequired && <span className="small muted"><br />Banco não exige</span>}</td>
                <td><PendencyPill status={p.status} dueDate={p.dueDate} /><DueText status={p.status} dueDate={p.dueDate} />{p.evidence && <span className="small muted">Evidência: {p.evidence}</span>}</td>
                <td>{p.owner ?? <span className="muted">—</span>}{p.contact && <span className="small muted"><br />{p.contact}</span>}<span className="small muted"><br />Criticidade {CRITICALITY_LABEL[p.criticality as "media"] ?? p.criticality}</span></td>
                <td className="small">{when(p.lastFollowupAt)}</td>
                <td><span className="row" style={{ gap: 6 }}>
                  <button type="button" className="btn sm" onClick={() => setPd(editPend(p))}>Atualizar</button>
                  {u !== "encerrada" && <button type="button" className="btn sm" onClick={() => { const note = prompt("Com quem falou e o que ficou combinado?"); if (note && note.trim().length >= 3) follow.mutate({ id: p.id, note: note.trim() }); }}>Registrar contato</button>}
                </span></td>
              </tr>); })}</tbody>
          </table></div>
        )}
        {pd && <div className="cx-form">
          <div className="grid3">
            <Field label="Documento esperado"><select value={pd.expected} onChange={(e) => setPd({ ...pd, expected: e.target.value })}>{Object.entries(EXPECTED).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></Field>
            <Field label="Situação"><select value={pd.status} onChange={(e) => setPd({ ...pd, status: e.target.value })}>{PENDENCY_STATUS.map((s) => <option key={s} value={s}>{PENDENCY_LABEL[s]}</option>)}</select></Field>
            <Field label="Prazo de entrega" hint="Combinado com o banco. Não há prazo único no manual."><input type="date" value={pd.dueDate} onChange={(e) => setPd({ ...pd, dueDate: e.target.value })} /></Field>
            <Field label="Responsável (dono)"><input value={pd.owner} onChange={(e) => setPd({ ...pd, owner: e.target.value })} maxLength={120} placeholder="Cliente, despachante ou backoffice" /></Field>
            <Field label="Contato"><input value={pd.contact} onChange={(e) => setPd({ ...pd, contact: e.target.value })} maxLength={160} /></Field>
            <Field label="Criticidade"><select value={pd.criticality} onChange={(e) => setPd({ ...pd, criticality: e.target.value })}>{CRITICALITY.map((c) => <option key={c} value={c}>{CRITICALITY_LABEL[c]}</option>)}</select></Field>
            <Field label="Motivo ou observação" className="full"><input value={pd.reason} onChange={(e) => setPd({ ...pd, reason: e.target.value })} maxLength={300} /></Field>
            {NEEDS_EVIDENCE.includes(pd.status as PendencyStatus) && <Field label="Evidência da baixa" className="full" hint="Protocolo e aceite do banco, ou o documento da dispensa."><input value={pd.evidence} onChange={(e) => setPd({ ...pd, evidence: e.target.value })} maxLength={300} /></Field>}
          </div>
          <label className="check"><input type="checkbox" checked={pd.bankRequired} onChange={(e) => setPd({ ...pd, bankRequired: e.target.checked })} /><span>O banco exige este documento</span></label>
          <div className="row" style={{ marginTop: 10 }}>
            <button type="button" className="btn primary sm" disabled={savePend.isPending} onClick={() => savePend.mutate({ id: pd.id, inquiryId: v.inquiry.id, expected: pd.expected as any, bankRequired: pd.bankRequired, dueDate: pd.dueDate || null, owner: pd.owner || null, contact: pd.contact || null, criticality: pd.criticality as any, status: pd.status as any, reason: pd.reason || null, evidence: pd.evidence || null }, { onSuccess: () => setPd(null) })}>Salvar pendência</button>
            <button type="button" className="btn sm" onClick={() => setPd(null)}>Voltar</button>
          </div>
        </div>}
      </div>

      <div className="cx-sec">
        <div className="row between"><h4>Vínculos desta operação</h4>{closed && !al && <button type="button" className="btn sm" disabled={!docsOpen.length} title={docsOpen.length ? "" : "Cadastre o documento do cliente primeiro"} onClick={() => setAl({ documentId: String(docsOpen[0]?.id ?? ""), amount: "", installment: "1", fxNote: "" })}>Vincular documento</button>}</div>
        {data.allocations.length === 0 ? <p className="cx-empty">{closed ? "Nenhum documento vinculado a esta operação." : "O vínculo fica disponível depois do fechamento com a instituição."}</p> : (
          <div className="tablewrap"><table>
            <thead><tr><th>Documento</th><th>Parcela</th><th className="num">Valor</th><th>Entrega ao banco</th><th></th></tr></thead>
            <tbody>{data.allocations.map((a: any) => (
              <tr key={a.id}>
                <td><b>{a.document ? `${DOC_TYPE_LABEL[a.document.type as "DI"] ?? a.document.type} ${a.document.number}` : "—"}</b>{a.fxNote && <span className="small muted"><br />Conversão: {a.fxNote}</span>}<span className="small muted"><br />por {a.createdBy}, {when(a.createdAt)}</span></td>
                <td>{a.installment}</td>
                <td className="num">{money(a.currency, a.amount)}{a.status === "estornada" && <><br /><span className="pill bad">Estornado</span><span className="small muted"><br />{a.reverseReason}</span></>}</td>
                <td className="small">{a.bankProtocol ? <><span className="pill ok">Entregue</span><br />Protocolo {a.bankProtocol}<br /><span className="muted">{when(a.deliveredAt)}{a.bankReturn ? ` · ${a.bankReturn}` : ""}</span></> : a.status === "ativa" ? <span className="pill warn">Não entregue</span> : "—"}</td>
                <td>{a.status === "ativa" && <span className="row" style={{ gap: 6 }}>
                  {!a.bankProtocol && <button type="button" className="btn sm" onClick={() => { const pr = prompt("Protocolo da entrega no banco:"); if (!pr || pr.trim().length < 3) return; const ret = prompt("Retorno do banco (opcional):") ?? ""; deliver.mutate({ id: a.id, protocol: pr.trim(), bankReturn: ret.trim() || null }); }}>Registrar entrega</button>}
                  {isMaster && <button type="button" className="btn sm danger" onClick={() => { const why = prompt("Motivo do estorno do vínculo (o registro fica no histórico):"); if (why && why.trim().length >= 5) rev.mutate({ id: a.id, reason: why.trim() }); else if (why != null) toast("Explique o motivo (mínimo de 5 caracteres)."); }}>Estornar</button>}
                </span>}</td>
              </tr>))}</tbody>
          </table></div>
        )}
        {al && <div className="cx-form">
          <div className="grid3">
            <Field label="Documento"><select value={al.documentId} onChange={(e) => setAl({ ...al, documentId: e.target.value })}>{docsOpen.map((d: any) => <option key={d.id} value={d.id}>{DOC_TYPE_LABEL[d.type as "DI"]} {d.number} · saldo {money(d.currency, d.balance)}</option>)}</select></Field>
            <Field label={`Valor (${pickDoc?.currency ?? ""})`} hint={pickDoc ? `Saldo disponível: ${money(pickDoc.currency, pickDoc.balance)}` : undefined}><input inputMode="decimal" value={al.amount} onChange={(e) => setAl({ ...al, amount: e.target.value })} /></Field>
            <Field label="Parcela"><input inputMode="numeric" value={al.installment} onChange={(e) => setAl({ ...al, installment: e.target.value })} /></Field>
            {pickDoc && pickDoc.currency !== op.currency && <Field label="Critério de conversão aprovado" className="full" hint={`O câmbio é em ${op.currency} e o documento em ${pickDoc.currency}.`}><input value={al.fxNote} onChange={(e) => setAl({ ...al, fxNote: e.target.value })} maxLength={300} /></Field>}
          </div>
          <div className="row" style={{ marginTop: 10 }}>
            <button type="button" className="btn primary sm" disabled={alloc.isPending || !pickDoc} onClick={() => { const amount = parseNum(al.amount); if (!(amount > 0)) return toast("Informe o valor a vincular."); alloc.mutate({ inquiryId: v.inquiry.id, documentId: Number(al.documentId), amount, currency: pickDoc!.currency, installment: Number(al.installment) || 1, fxNote: al.fxNote || null }); }}>Vincular</button>
            <button type="button" className="btn sm" onClick={() => setAl(null)}>Voltar</button>
          </div>
        </div>}
      </div>

      <div className="cx-sec">
        <div className="row between"><h4>Documentos do cliente</h4>{!dd && <button type="button" className="btn sm" onClick={() => setDd(newDoc())}>Cadastrar documento</button>}</div>
        {data.documents.length === 0 ? <p className="cx-empty">Nenhuma declaração cadastrada para este cliente.</p> : (
          <div className="tablewrap"><table>
            <thead><tr><th>Documento</th><th>Datas</th><th className="num">Valor elegível</th><th>Saldo</th><th>Situação</th><th></th></tr></thead>
            <tbody>{data.documents.map((d: any) => { const used = d.eligibleAmount - d.balance; const pct = d.eligibleAmount > 0 ? Math.min(100, Math.round((used / d.eligibleAmount) * 100)) : 0; return (
              <tr key={d.id}>
                <td><b>{DOC_TYPE_LABEL[d.type as "DI"]} {d.number}</b>{d.invoiceRef && <span className="small muted"><br />Invoice {d.invoiceRef}</span>}{d.origin && <span className="small muted"><br />Origem: {d.origin}</span>}</td>
                <td className="small">Emissão {day(d.issuedAt)}<br />{d.type === "DUE" ? "Embarque ou averbação" : "Embarque ou nacionalização"} {day(d.eventDate)}</td>
                <td className="num">{money(d.currency, d.eligibleAmount)}</td>
                <td style={{ minWidth: 130 }}><span className="num">{money(d.currency, d.balance)}</span><div className={`cx-meter ${pct >= 100 ? "full" : ""}`} aria-label={`${pct}% vinculado`}><span style={{ width: `${pct}%` }} /></div><span className="small muted">{pct}% vinculado</span></td>
                <td><span className={`pill ${d.status === "cancelado" ? "bad" : d.status === "retificado" ? "warn" : ""}`}>{d.status === "registrado" ? "Registrado" : d.status === "retificado" ? "Retificado" : "Cancelado"}</span><span className="small muted"><br />Versão {d.version}</span></td>
                <td><button type="button" className="btn sm" onClick={() => setDd(editDoc(d))}>Editar</button></td>
              </tr>); })}</tbody>
          </table></div>
        )}
        {dd && <div className="cx-form">
          <div className="grid3">
            <Field label="Tipo"><select value={dd.type} onChange={(e) => setDd({ ...dd, type: e.target.value })}>{DOC_TYPES.map((t) => <option key={t} value={t}>{DOC_TYPE_LABEL[t]}</option>)}</select></Field>
            <Field label="Número da declaração" hint="Como consta no documento."><input value={dd.number} onChange={(e) => setDd({ ...dd, number: e.target.value })} maxLength={40} /></Field>
            <Field label="Invoice de referência"><input value={dd.invoiceRef} onChange={(e) => setDd({ ...dd, invoiceRef: e.target.value })} maxLength={80} /></Field>
            <Field label="Moeda"><input value={dd.currency} onChange={(e) => setDd({ ...dd, currency: e.target.value.toUpperCase() })} maxLength={3} /></Field>
            <Field label="Valor elegível para câmbio" hint="Separe frete, seguro e outras rubricas. O valor aduaneiro integral não é a base cambial."><input inputMode="decimal" value={dd.eligible} onChange={(e) => setDd({ ...dd, eligible: e.target.value })} /></Field>
            <Field label="Situação"><select value={dd.status} onChange={(e) => setDd({ ...dd, status: e.target.value })} disabled={!dd.id}><option value="registrado">Registrado</option><option value="retificado">Retificado</option><option value="cancelado">Cancelado</option></select></Field>
            <Field label="Data de emissão"><input type="date" value={dd.issuedAt} onChange={(e) => setDd({ ...dd, issuedAt: e.target.value })} /></Field>
            <Field label={dd.type === "DUE" ? "Embarque ou averbação" : "Embarque ou nacionalização"}><input type="date" value={dd.eventDate} onChange={(e) => setDd({ ...dd, eventDate: e.target.value })} /></Field>
            <Field label="Responsável"><input value={dd.responsible} onChange={(e) => setDd({ ...dd, responsible: e.target.value })} maxLength={120} /></Field>
            <Field label="Origem do número" className="full" hint="Ex.: extrato enviado pelo despachante em 23/12."><input value={dd.origin} onChange={(e) => setDd({ ...dd, origin: e.target.value })} maxLength={160} /></Field>
            <Field label="Observação" className="full"><input value={dd.note} onChange={(e) => setDd({ ...dd, note: e.target.value })} maxLength={500} /></Field>
          </div>
          <div className="row" style={{ marginTop: 10 }}>
            <button type="button" className="btn primary sm" disabled={saveDoc.isPending} onClick={() => { const eligible = parseNum(dd.eligible); if (!(eligible > 0)) return toast("Informe o valor elegível."); saveDoc.mutate({ id: dd.id, clientId, type: dd.type as any, number: dd.number, invoiceRef: dd.invoiceRef || null, currency: dd.currency, eligibleAmount: eligible, issuedAt: dd.issuedAt || null, eventDate: dd.eventDate || null, status: dd.id ? (dd.status as any) : undefined, origin: dd.origin || null, responsible: dd.responsible || null, note: dd.note || null }, { onSuccess: () => setDd(null) }); }}>{dd.id ? "Salvar nova versão" : "Cadastrar"}</button>
            <button type="button" className="btn sm" onClick={() => setDd(null)}>Voltar</button>
          </div>
        </div>}
      </div>

      <details className="cx-sec">
        <summary className="small"><b>Histórico de alterações ({data.events.length})</b></summary>
        {data.events.length === 0 ? <p className="cx-empty">Sem registros ainda.</p> : <ul className="cx-hist">{data.events.map((e: any) => (
          <li key={e.id}><b>{ACTION_LABEL[e.action] ?? e.action}</b> <span className="when">{when(e.at)} · {e.actor}</span>{describe(e.detail) && <div className="small muted">{describe(e.detail)}</div>}</li>
        ))}</ul>}
      </details>
    </section>
  );
}

/** Relatório do câmbio: pendências abertas de todas as operações, das vencidas para as em dia (manual 10.3). */
export function CustomsReport() {
  const q = trpc.hub.customsReport.useQuery(undefined, { refetchInterval: 60000 });
  const rows = [...(q.data ?? [])].sort((a, b) => {
    const order = { vencida: 0, proxima: 1, em_dia: 2, sem_prazo: 3, encerrada: 4 } as const;
    const ua = order[urgency(a)], ub = order[urgency(b)];
    return ua !== ub ? ua - ub : String(a.dueDate ?? "9999").localeCompare(String(b.dueDate ?? "9999"));
  });
  if (!q.data) return null;
  const late = rows.filter((r) => urgency(r) === "vencida").length;
  const soon = rows.filter((r) => urgency(r) === "proxima").length;
  const settled = rows.filter((r) => r.settled).length;
  return (
    <section className="card cx" aria-labelledby="cxr-title">
      <div className="cx-head"><div><h3 id="cxr-title">Pendências de DI, DUIMP e DU-E</h3><p>Operações fechadas ou liquidadas com documento aduaneiro em aberto, das vencidas para as em dia.</p></div></div>
      <div className="cx-stats">
        <div className={`cx-stat ${rows.length ? "" : "ok"}`}><span className="v">{rows.length}</span><span className="l">Abertas</span></div>
        <div className={`cx-stat ${late ? "bad" : ""}`}><span className="v">{late}</span><span className="l">Vencidas</span></div>
        <div className={`cx-stat ${soon ? "warn" : ""}`}><span className="v">{soon}</span><span className="l">Vencem em até 7 dias</span></div>
        <div className={`cx-stat ${settled ? "warn" : ""}`}><span className="v">{settled}</span><span className="l">Liquidadas com documento pendente</span></div>
      </div>
      {rows.length === 0 ? <p className="cx-empty">Nenhuma pendência aberta.</p> : <div className="tablewrap"><table>
        <thead><tr><th>Operação</th><th>Esperado</th><th>Situação</th><th className="num">Vinculado</th><th>Responsável</th><th>Último contato</th></tr></thead>
        <tbody>{rows.map((r) => { const u = urgency(r); return (
          <tr key={r.id} className={u === "vencida" ? "cx-late" : u === "proxima" ? "cx-soon" : ""}>
            <td><Link href={`/hub/consulta/${r.inquiryId}`}>{r.protocol}</Link><span className="small muted"><br />{r.client}{r.settled ? " · liquidada" : ""}</span></td>
            <td>{EXPECTED[r.expected] ?? r.expected}</td>
            <td><PendencyPill status={r.status} dueDate={r.dueDate} /><DueText status={r.status} dueDate={r.dueDate} /></td>
            <td className="num">{money(r.currency, r.linked)}<span className="small muted"><br />de {money(r.currency, r.amount)}</span></td>
            <td>{r.owner ?? <span className="muted">—</span>}</td>
            <td className="small">{when(r.lastFollowupAt)}</td>
          </tr>); })}</tbody>
      </table></div>}
    </section>
  );
}
