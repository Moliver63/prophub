import { useEffect, useState } from "react";
import { Link } from "wouter";
import { trpc, errMsg } from "../../lib/trpc";
import { Field, DocPill, useToast } from "../../components/ui";
import { STAGES, SERVICE_BY_KEY, KYC_PJ_SECTIONS, FIDC_FIELDS, extraFieldsFor, type Profile, type ServiceKey } from "@shared/catalog";
import { brl, dateBR } from "@shared/format";
import { ROLE_SHORT } from "@shared/staff";

export default function DemandDetail({ id }: { id: number }) {
  const q = trpc.admin.demand.useQuery({ id });
  const utils = trpc.useUtils();
  const refresh = () => utils.admin.demand.invalidate({ id });
  const setDoc = trpc.admin.setDoc.useMutation({ onSuccess: refresh });
  const move = trpc.admin.moveStage.useMutation({ onSuccess: (r) => { refresh(); if (r.needsClosing) t.show("Etapa atualizada. Esta demanda ainda não tem fechamento lançado, então não entra no faturamento. Lance em Fechamentos."); } });
  const saveNotes = trpc.admin.saveNotes.useMutation();
  const me = trpc.auth.me.useQuery();
  const isMaster = me.data?.role === "master";
  const staff = trpc.admin.assignableStaff.useQuery(undefined, { enabled: isMaster });
  const assign = trpc.admin.assignDemand.useMutation({ onSuccess: refresh });
  const tri = trpc.admin.triage.useMutation({ onSuccess: refresh });
  const [notes, setNotes] = useState(""); const [assignee, setAssignee] = useState("");
  const [tab, setTab] = useState<"docs" | "dados" | "interno">("docs");
  const t = useToast();
  useEffect(() => { if (q.data) { setNotes(q.data.demand.internalNotes ?? ""); setAssignee(q.data.demand.assignee ?? ""); } }, [q.data?.demand.id]);
  if (!q.data) return <p className="muted">Carregando…</p>;
  const { demand: d, view, indicator } = q.data;
  const payload = d.payload as any;
  const refuse = (itemId: string) => { const note = prompt("Motivo da recusa (o cliente vê esta mensagem):"); if (note) setDoc.mutate({ demandId: id, itemId, status: "recusado", note }); };
  const waive = (itemId: string) => { const note = prompt("Motivo e evidência da dispensa pelo banco (ex.: e-mail do banco de 22/12 dispensando o item):"); if (note && note.trim().length >= 5) setDoc.mutate({ demandId: id, itemId, status: "dispensado", note: note.trim() }); else if (note != null) alert("Descreva o motivo e a evidência da dispensa."); };
  const groups = Object.entries(view.docs.reduce((m: Record<string, any[]>, x: any) => ((m[x.groupLabel] ||= []).push(x), m), {} as Record<string, any[]>)) as [string, any[]][];
  const extras = extraFieldsFor(d.profile as Profile, d.services as ServiceKey[]);
  return (
    <>
      <p className="small"><Link href="/admin/pipeline">← Pipeline</Link></p>
      <div className="row between"><div><h1>{d.companyOrPerson || d.contactName}</h1><p className="sub" style={{ marginBottom: 12 }}>{d.protocol} · {d.profile} · {(d.services as string[]).map((s) => SERVICE_BY_KEY[s as ServiceKey]?.label).join(", ")} · aberta em {dateBR(d.createdAt)}</p></div>
        <select style={{ width: 190 }} value={d.stage} onChange={(e) => move.mutate({ id, stage: e.target.value })} aria-label="Etapa">{STAGES.map((s) => <option key={s.key} value={s.key}>{s.label}</option>)}</select></div>
      <div className="kpis">
        <div className="kpi"><span className="v">{view.readiness.score}%</span><span className="l">Prontidão da documentação</span></div>
        <div className="kpi"><span className="v">{view.readiness.missingDocs.length}</span><span className="l">Documentos obrigatórios faltando</span></div>
        <div className="kpi"><span className="v">{d.amount ? brl(Number(d.amount)) : "—"}</span><span className="l">Valor pedido</span></div>
        <div className="kpi"><span className="v">{indicator ? indicator.code : "Direto"}</span><span className="l">{indicator ? indicator.legalName : "Sem indicador"}</span></div>
      </div>
      <div className="card"><div className="row between"><h3 style={{ margin: 0 }}>Resumo da triagem</h3><button className="btn sm" disabled={tri.isPending} onClick={() => tri.mutate({ id })}>{tri.isPending ? "Gerando…" : d.aiSummary ? "Atualizar resumo" : "Gerar resumo"}</button></div>
        <p style={{ margin: "10px 0 0", whiteSpace: "pre-wrap" }} className={d.aiSummary ? "" : "muted"}>{d.aiSummary ?? "Gera um resumo a partir dos dados da demanda e do que falta. A IA só usa o que está cadastrado."}</p>
        {tri.error && <p className="err">{errMsg(tri.error)}</p>}</div>
      <div className="tabs" role="tablist" style={{ marginTop: 20 }}>{(["docs", "dados", "interno"] as const).map((k) => <button key={k} role="tab" aria-selected={tab === k} className={tab === k ? "on" : ""} onClick={() => setTab(k)}>{{ docs: "Conferência de documentos", dados: "Dados informados", interno: "Controle interno" }[k]}</button>)}</div>

      {tab === "docs" && <div className="card">{groups.map(([g, items]) => <div key={g} style={{ marginBottom: 18 }}><p className="eyebrow" style={{ margin: "0 0 4px" }}>{g}</p>
        {items.map((x: any) => <div className="doc" key={x.id}><div><div className="t">{x.label}{x.required ? "" : " · opcional"}</div>
          {x.files.map((f: any, i: number) => <div key={i} className="small"><a href={f.url} target="_blank" rel="noreferrer">{f.name}</a></div>)}{x.note && <div className="small muted">Nota: {x.note}</div>}</div>
          <div className="row"><DocPill status={x.status} />
            <button className="btn sm" disabled={x.status === "pendente" || x.status === "em_analise"} onClick={() => setDoc.mutate({ demandId: id, itemId: x.id, status: "em_analise" })}>Em análise</button>
            <button className="btn sm" disabled={x.status === "pendente"} onClick={() => setDoc.mutate({ demandId: id, itemId: x.id, status: "conferido" })}>Conferir</button>
            <button className="btn sm" disabled={x.status === "pendente"} onClick={() => refuse(x.id)}>Recusar</button>
            {x.required && <button className="btn sm" disabled={x.status === "dispensado"} title="Só com dispensa expressa do banco, com motivo e evidência" onClick={() => waive(x.id)}>Dispensar</button>}</div></div>)}</div>)}
        <p className="small muted" style={{ margin: 0 }}>Item obrigatório pendente segura a demanda. Dispensar só com dispensa expressa do banco, registrando o motivo e a evidência.</p></div>}

      {tab === "dados" && <div className="stack">
        <div className="card"><h3>Contato</h3><p style={{ margin: 0 }}>{d.contactName}{d.contactRole ? `, ${d.contactRole}` : ""}<br />{d.contactEmail}{d.contactPhone ? ` · ${d.contactPhone}` : ""}{payload.document && <><br />{d.profile === "PJ" ? "CNPJ" : "CPF"} {payload.document}</>}</p></div>
        {extras.map(({ service, fields }) => <div className="card" key={service}><h3>{SERVICE_BY_KEY[service].label}</h3><dl className="grid2" style={{ margin: 0 }}>{fields.map((f) => <div key={f.key}><dt className="small muted">{f.label}</dt><dd style={{ margin: 0 }}>{payload.details?.[service]?.[f.key] || "—"}</dd></div>)}</dl></div>)}
        {Object.keys(payload.kyc ?? {}).length > 0 && <div className="card"><h3>KYC PJ</h3>{KYC_PJ_SECTIONS.map((s) => <div key={s.key} style={{ marginBottom: 12 }}><p className="eyebrow" style={{ margin: "0 0 4px" }}>{s.title}</p><dl className="grid2" style={{ margin: 0 }}>{s.fields.filter((f) => payload.kyc[f.key]).map((f) => <div key={f.key}><dt className="small muted">{f.label}</dt><dd style={{ margin: 0 }}>{payload.kyc[f.key]}</dd></div>)}</dl></div>)}</div>}
        {Object.keys(payload.fidc ?? {}).length > 0 && <div className="card"><h3>Questionário FIDC</h3><dl className="grid2" style={{ margin: 0 }}>{FIDC_FIELDS.filter((f) => payload.fidc[f.key]).map((f) => <div key={f.key}><dt className="small muted">{f.label}</dt><dd style={{ margin: 0 }}>{payload.fidc[f.key]}</dd></div>)}</dl></div>}
        {payload.notes && <div className="card"><h3>Observações do cliente</h3><p style={{ margin: 0 }}>{payload.notes}</p></div>}
      </div>}

      {tab === "interno" && <div className="card"><h3>Controle interno</h3>
        <div className="grid2"><Field label="Responsável pela conferência"><input value={assignee} onChange={(e) => setAssignee(e.target.value)} /></Field>
          <Field label="Assessor que vai atender">
            {isMaster ? (
              <select value={q.data.demand.assessorId ?? ""} disabled={assign.isPending} onChange={(e) => { const chosen = e.target.value ? Number(e.target.value) : null; assign.mutate({ id, assessorId: chosen }, { onSuccess: (r) => t.show(r.changed ? (chosen ? "Atribuída. A pessoa foi avisada por e-mail." : "Atribuição removida.") : "Sem mudança."), onError: (x) => t.show(x.message) }); }}>
                <option value="">Sem atribuição</option>
                {(staff.data ?? []).map((u) => <option key={u.id} value={u.id}>{u.name} ({(ROLE_SHORT[u.role] ?? u.role).toLowerCase()})</option>)}
              </select>
            ) : <input readOnly value={q.data.assessorName ?? "Sem atribuição"} />}
          </Field></div>
        <Field label="Pendências e encaminhamento" style={{ marginTop: 12 }}><textarea value={notes} onChange={(e) => setNotes(e.target.value)} /></Field>
        <div style={{ marginTop: 14 }}><button className="btn primary" onClick={() => saveNotes.mutate({ id, notes, assignee }, { onSuccess: () => t.show("Anotações salvas.") })}>Salvar</button></div></div>}
      {t.node}
    </>
  );
}
