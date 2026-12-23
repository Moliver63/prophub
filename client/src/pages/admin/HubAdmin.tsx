import { useState } from "react";
import { Link } from "wouter";
import { trpc, errMsg } from "../../lib/trpc";
import { Field, useToast } from "../../components/ui";
import { StatusPill, ago, dt } from "../hub/parts";
import { num } from "@shared/format";
import { ConnectionPanel, ApiHealth, MODE_LABEL } from "./Connectors";
import { usePartnerMail } from "./PartnerMail";
import { CustomsReport } from "../hub/Customs";

export function CambioDesk() {
  const q = trpc.hub.adminInquiries.useQuery(undefined, { refetchInterval: 15000 });
  const run = trpc.hub.runAlerts.useMutation({ onSuccess: (r) => toast.show(`${r.checked} regras avaliadas, ${r.fired} disparadas, ${r.noQuote} sem cotação automática.`) });
  const toast = useToast();
  const rows = q.data ?? [];
  const pend = rows.filter((r) => r.pendencias.length);
  const [only, setOnly] = useState(false);
  const waiting = rows.filter((r) => r.status === "aguardando_cotacao");
  const shown = only ? waiting : rows;
  return (
    <div>
      <div className="row between"><h1 className="h2">Câmbio do hub</h1><button className="btn sm" onClick={() => run.mutate()}>Avaliar alertas agora</button></div>
      {waiting.length > 0 && <div className="home-alert" role="status" style={{ margin: "0 0 16px" }}><b>{waiting.length} {waiting.length === 1 ? "pedido aguardando cotação" : "pedidos aguardando cotação"} da equipe.</b> Abra o pedido para preencher taxa, IOF, tarifas, prazo e validade. <button type="button" className="linkbtn" onClick={() => setOnly(!only)}>{only ? "Ver todas as consultas" : "Mostrar só esses"}</button></div>}
      <div className="kpis"><div className="kpi"><span className="v">{waiting.length}</span><span className="l">Aguardando cotação</span></div><div className="kpi"><span className="v">{rows.length}</span><span className="l">Consultas</span></div><div className="kpi"><span className="v">{pend.length}</span><span className="l">Com etapa manual pendente</span></div><div className="kpi"><span className="v">{rows.filter((r) => r.status === "aguardando_confirmacao" || r.status === "proposta_enviada" || r.status === "confirmada_cliente").length}</span><span className="l">Em confirmação</span></div><div className="kpi"><span className="v">{rows.filter((r) => ["contratada", "liquidada"].includes(r.status)).length}</span><span className="l">Contratadas</span></div></div>
      <div className="tablewrap"><table><thead><tr><th>Protocolo</th><th>Cliente</th><th>Operação</th><th>Situação</th><th>O que falta</th><th>Criada</th></tr></thead><tbody>
        {shown.map((r) => { const p = r.params as any; return <tr key={r.id}><td><Link href={`/hub/consulta/${r.id}`}>{r.protocol}</Link>{r.manual && <span className="muted small"><br />Pedido à equipe</span>}</td><td>{r.client}</td><td>{p.direction === "saida" ? "Envio" : "Recebimento"} {p.currency} {num(p.amountForeign)}</td><td><StatusPill s={r.status} /></td><td className="small">{r.pendencias.length ? r.pendencias.map((t, i) => <div key={i}>{t}</div>) : <span className="muted">Nada pendente</span>}</td><td className="muted">{ago(r.createdAt as any)}</td></tr>; })}
        {rows.length === 0 && <tr><td colSpan={6} className="muted">Nenhuma consulta ainda.</td></tr>}
      </tbody></table></div>
      <CustomsReport />
      {toast.node}
    </div>
  );
}

const KIND_LABEL: Record<string, string> = { corretora_cambio: "Corretora de câmbio", banco: "Banco", seguradora: "Seguradora", credito: "Crédito", parceiro_b2b: "Parceiro B2B", outro: "Outro" };
const ROLE_LABEL: Record<string, string> = { instituicao: "Instituição financeira", parceiro: "Parceiro comercial" };
const blank = { id: undefined as number | undefined, name: "", kind: "corretora_cambio", roles: ["instituicao"] as string[], document: "", email: "", phone: "", connectorMode: "manual", active: false, spreadPct: "", feeBrl: "0", feeForeign: "0", settlementDays: "1", validityMinutes: "15", cutoff: "" };

/** Cadastro único: instituições financeiras (origem das cotações) e parceiros comerciais (comissões). */
export function PartnersAdmin({ isMaster }: { isMaster: boolean }) {
  const mail = usePartnerMail("cadastro");
  const q = trpc.hub.partnersList.useQuery(); const utils = trpc.useUtils(); const toast = useToast();
  const [f, setF] = useState<typeof blank | null>(null); const [err, setErr] = useState("");
  const [role, setRole] = useState<"todos" | "instituicao" | "parceiro">("todos");
  const [tab, setTab] = useState<"cadastros" | "saude">("cadastros");
  const [conn, setConn] = useState<number | null>(null);
  const [newInst, setNewInst] = useState<{ name: string; kind: string } | null>(null);
  const create = trpc.hub.savePartner.useMutation({ onSuccess: async (r) => { await utils.hub.partnersList.invalidate(); setNewInst(null); setConn(r.id); }, onError: (e) => setErr(errMsg(e)) });
  const save = trpc.hub.savePartner.useMutation({ onSuccess: () => { setF(null); utils.hub.partnersList.invalidate(); toast.show("Cadastro salvo."); }, onError: (e) => setErr(errMsg(e)) });
  type P = NonNullable<typeof q.data>[number];
  const edit = (p: P) => { const c = (p.config.cambio ?? {}) as any; setErr(""); setF({ id: p.id, name: p.name, kind: p.kind, roles: (p.roles ?? ["instituicao"]) as string[], document: p.document ?? "", email: p.email ?? "", phone: p.phone ?? "", connectorMode: p.connectorMode, active: p.active, spreadPct: c.spreadPct != null ? String(c.spreadPct) : "", feeBrl: String(c.feeBrl ?? 0), feeForeign: String(c.feeForeign ?? 0), settlementDays: String(c.settlementDays ?? 1), validityMinutes: String(c.validityMinutes ?? 15), cutoff: c.cutoff ?? "" }); setConn(null); setNewInst(null); };
  const n = (s: string) => Number(String(s).replace(",", "."));
  const set = (k: string) => (e: any) => setF({ ...f!, [k]: e.target.value });
  const toggleRole = (r: string) => setF({ ...f!, roles: f!.roles.includes(r) ? f!.roles.filter((x) => x !== r) : [...f!.roles, r] });
  const rows = (q.data ?? []).filter((p) => role === "todos" || (p.roles ?? []).includes(role));
  const isInst = !!f?.roles.includes("instituicao");
  return (
    <div>
      <div className="row between"><h1 className="h2">Instituições e parceiros</h1><div className="row">{isMaster && <button className="btn primary sm" onClick={() => { setErr(""); setF(null); setConn(null); setTab("cadastros"); setNewInst({ name: "", kind: "corretora_cambio" }); }}>Nova instituição (guiado)</button>}<button className="btn sm" onClick={() => { setErr(""); setConn(null); setNewInst(null); setTab("cadastros"); setF({ ...blank }); }}>Novo cadastro</button></div></div>
      <div className="seg" role="tablist" style={{ margin: "12px 0" }}>{([["cadastros", "Cadastros"], ["saude", "Saúde das APIs"]] as const).map(([k, l]) => <button key={k} type="button" role="tab" aria-selected={tab === k} className={tab === k ? "on" : ""} onClick={() => setTab(k)}>{l}</button>)}</div>
      {tab === "saude" ? <ApiHealth /> : <>
      {newInst && <form className="card" style={{ marginBottom: 16 }} onSubmit={(e) => { e.preventDefault(); setErr(""); create.mutate({ name: newInst.name, kind: newInst.kind as any, roles: ["instituicao"], connectorMode: "manual", active: false, cambio: { spreadPct: 0, feeBrl: 0, feeForeign: 0, settlementDays: 1, validityMinutes: 15 } }); }}>
        <h3>Nova instituição</h3>
        <p className="small muted">Ela nasce inativa. Na próxima tela você escolhe o modo, preenche, testa e ativa.</p>
        <div className="grid3"><Field label="Nome"><input autoFocus value={newInst.name} onChange={(e) => setNewInst({ ...newInst, name: e.target.value })} /></Field><Field label="Tipo"><select value={newInst.kind} onChange={(e) => setNewInst({ ...newInst, kind: e.target.value })}>{Object.entries(KIND_LABEL).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></Field></div>
        {err && <p className="err" role="alert">{err}</p>}
        <div className="row" style={{ marginTop: 12 }}><button className="btn primary" disabled={create.isPending}>Continuar</button><button type="button" className="btn" onClick={() => setNewInst(null)}>Cancelar</button></div>
      </form>}
      {conn != null && (() => { const p = q.data?.find((x) => x.id === conn); return p ? <ConnectionPanel key={p.id} partner={p as any} onClose={() => setConn(null)} /> : null; })()}
      <p className="muted small">Cadastro único. <b>Instituição financeira</b> é a origem das cotações: aparece na proposta da equipe, no Boletador e, se ativa, nas consultas automáticas. <b>Parceiro comercial</b> indica clientes e recebe comissão pelas regras em Alíquotas e comissões. Um cadastro pode ter os dois papéis. Os itens trazidos da Base CRM chegam inativos e marcados com a origem.</p>
      <div className="seg" role="radiogroup" style={{ marginBottom: 12 }}>{(["todos", "instituicao", "parceiro"] as const).map((k) => <button key={k} type="button" role="radio" aria-checked={role === k} className={role === k ? "on" : ""} onClick={() => setRole(k)}>{k === "todos" ? "Todos" : ROLE_LABEL[k]}</button>)}</div>
      {mail.bar}
      <div className="tablewrap"><table><thead><tr>{mail.enabled && <th aria-label="Selecionar"></th>}<th>Nome</th><th>Papéis</th><th>Tipo</th><th>Modo</th><th>Tarifa</th><th>Status</th><th></th></tr></thead><tbody>
        {rows.map((p) => { const c = (p.config.cambio ?? {}) as any; const inst = (p.roles ?? []).includes("instituicao"); return <tr key={p.id}>
          {mail.enabled && <td>{mail.check(p.id, p.name)}</td>}
          <td><b>{p.name}</b>{p.demo && <span className="pill warn" style={{ marginLeft: 8 }}>demonstração</span>}{p.config.origin === "crm" && <span className="muted small"><br />Veio da Base CRM</span>}</td>
          <td className="small">{(p.roles ?? []).map((r) => ROLE_LABEL[r] ?? r).join(" · ")}</td>
          <td>{KIND_LABEL[p.kind] ?? p.kind}</td>
          <td>{inst ? MODE_LABEL[p.connectorMode] ?? p.connectorMode : "—"}</td>
          <td className="num">{inst ? `R$ ${num(c.feeBrl ?? 0, 2)}${c.feeForeign ? ` + ${num(c.feeForeign, 2)}` : ""}` : "—"}</td>
          <td><span className={`pill ${p.active ? "ok" : ""}`}>{p.active ? "Ativo" : "Inativo"}</span></td>
          <td><button className="linkbtn" onClick={() => edit(p)}>Editar</button>{isMaster && inst && <><br /><button className="linkbtn" onClick={() => { setF(null); setNewInst(null); setConn(p.id); }}>Conexão</button></>}{mail.enabled && <><br />{mail.link(p.id)}</>}</td></tr>; })}
        {rows.length === 0 && <tr><td colSpan={mail.enabled ? 8 : 7} className="muted">Nenhum cadastro neste filtro.</td></tr>}
      </tbody></table></div>
      {f && (
        <form className="card" style={{ marginTop: 20 }} onSubmit={(e) => { e.preventDefault(); setErr(""); if (isInst && f.connectorMode === "parametrizado" && f.spreadPct.trim() === "") return setErr("Informe o spread para simular com as condições cadastradas."); save.mutate({ id: f.id, name: f.name, kind: f.kind as any, roles: f.roles as any, document: f.document || null, email: f.email || null, phone: f.phone || null, connectorMode: f.connectorMode as any, active: f.active, cambio: { spreadPct: f.spreadPct.trim() === "" ? 0 : n(f.spreadPct), feeBrl: n(f.feeBrl), feeForeign: n(f.feeForeign), settlementDays: Number(f.settlementDays), validityMinutes: Number(f.validityMinutes), cutoff: f.cutoff || undefined } }); }}>
          <h3>{f.id ? "Editar cadastro" : "Novo cadastro"}</h3>
          <fieldset className="row" style={{ border: 0, padding: 0, margin: "0 0 12px" }}><legend className="small muted" style={{ marginBottom: 6 }}>Papéis</legend>
            {Object.entries(ROLE_LABEL).map(([k, l]) => <label key={k} className={`check ${f.roles.includes(k) ? "on" : ""}`}><input type="checkbox" checked={f.roles.includes(k)} onChange={() => toggleRole(k)} /><span>{l}</span></label>)}
          </fieldset>
          <div className="grid3">
            <Field label="Nome"><input value={f.name} onChange={set("name")} /></Field>
            <Field label="Tipo"><select value={f.kind} onChange={set("kind")}>{Object.entries(KIND_LABEL).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></Field>
            <Field label="CNPJ/CPF (opcional)"><input value={f.document} onChange={set("document")} /></Field>
            <Field label="E-mail (opcional)"><input value={f.email} onChange={set("email")} /></Field>
            <Field label="Telefone (opcional)"><input value={f.phone} onChange={set("phone")} /></Field>
            <label className="check" style={{ alignSelf: "end" }}><input type="checkbox" checked={f.active} onChange={(e) => setF({ ...f, active: e.target.checked })} /><span>{isInst ? "Ativa nas consultas automáticas" : "Ativo"}</span></label>
          </div>
          {isInst && <>
            <p className="eyebrow" style={{ margin: "16px 0 8px" }}>Condições da instituição</p>
            <p className="muted small">Modo de conexão: <b>{MODE_LABEL[f.connectorMode]}</b>. O Master altera em <b>Conexão</b>. IOF e IR valem por finalidade, na tabela de alíquotas.</p>
            {f.connectorMode === "parametrizado" && <div className="grid3">
              <Field label="Spread sobre a referência (%)"><input value={f.spreadPct} onChange={set("spreadPct")} /></Field>
              <Field label="Tarifa em R$"><input value={f.feeBrl} onChange={set("feeBrl")} /></Field>
              <Field label="Tarifa em moeda estrangeira"><input value={f.feeForeign} onChange={set("feeForeign")} /></Field>
              <Field label="Prazo (D+)"><input value={f.settlementDays} onChange={set("settlementDays")} /></Field>
              <Field label="Validade da simulação (min)"><input value={f.validityMinutes} onChange={set("validityMinutes")} /></Field>
              <Field label="Horário-limite (HH:MM)"><input value={f.cutoff} onChange={set("cutoff")} placeholder="15:30" /></Field>
            </div>}
          </>}
          {err && <p className="err" role="alert">{err}</p>}
          <div className="row" style={{ marginTop: 16 }}><button className="btn primary" disabled={save.isPending}>Salvar</button><button type="button" className="btn" onClick={() => setF(null)}>Cancelar</button></div>
        </form>
      )}
      </>}
      {mail.node}
      {toast.node}
    </div>
  );
}

const STATE: Record<string, [string, string]> = { ativo: ["Ativo", "ok"], adaptador: ["Adaptador pronto", "brass"], planejado: ["Planejado", ""] };
export function Ecosystem() {
  const q = trpc.hub.outbox.useQuery(undefined, { refetchInterval: 10000 }); const utils = trpc.useUtils(); const toast = useToast();
  const proc = trpc.hub.processOutbox.useMutation({ onSuccess: (r) => { utils.hub.outbox.invalidate(); toast.show(`${r.delivered} entregues, ${r.failed} com falha.`); } });
  const retry = trpc.hub.retryOutbox.useMutation({ onSuccess: () => utils.hub.outbox.invalidate() });
  const reg = q.data?.registry ?? []; const groups = [...new Set(reg.map((r) => r.group))];
  return (
    <div>
      <h1 className="h2">Ecossistema e integrações</h1>
      <p className="muted small">Estado real de cada conexão. “Adaptador pronto” significa que o contrato e o código existem, mas falta o endpoint ou a credencial do parceiro. “Planejado” ainda não tem código.</p>
      {groups.map((g) => <div key={g} style={{ marginBottom: 20 }}><h3 className="h3">{g}</h3><div className="tablewrap"><table><tbody>{reg.filter((r) => r.group === g).map((r) => <tr key={r.key}><td style={{ width: "30%" }}><b>{r.label}</b></td><td style={{ width: 150 }}><span className={`pill ${STATE[r.state][1]}`}>{STATE[r.state][0]}</span></td><td className="muted">{r.how}</td></tr>)}</tbody></table></div></div>)}
      <div className="row between" style={{ marginTop: 28 }}><h3 className="h3" style={{ margin: 0 }}>Fila de eventos para CRM, ERP e automações</h3><button className="btn sm" onClick={() => proc.mutate()}>Processar agora</button></div>
      <p className="muted small">Cada evento vai assinado (HMAC) para os webhooks cadastrados, com até 5 tentativas. Quem falhou fica aqui para reenvio. Cadastre os webhooks em Integrações.</p>
      <div className="tablewrap"><table><thead><tr><th>Evento</th><th>Situação</th><th className="n">Tentativas</th><th>Erro</th><th>Quando</th><th></th></tr></thead><tbody>
        {(q.data?.rows ?? []).map((o) => <tr key={o.id}><td>{o.event}</td><td><span className={`pill ${o.status === "entregue" ? "ok" : o.status === "falhou" ? "bad" : "warn"}`}>{o.status}</span></td><td className="n">{o.attempts}</td><td className="muted small">{o.lastError ?? ""}</td><td className="muted">{dt(o.createdAt as any)}</td><td>{o.status !== "entregue" && <button className="linkbtn" onClick={() => retry.mutate({ id: o.id })}>Reenviar</button>}</td></tr>)}
        {(q.data?.rows ?? []).length === 0 && <tr><td colSpan={6} className="muted">Nenhum evento na fila. Eles aparecem quando existe um webhook ativo que assina o evento.</td></tr>}
      </tbody></table></div>
      {toast.node}
    </div>
  );
}
