import { useState } from "react";
import { Link } from "wouter";
import { trpc, errMsg } from "../../lib/trpc";
import { Field, useToast } from "../../components/ui";
import { StatusPill, ago, dt } from "../hub/parts";
import { num } from "@shared/format";

export function CambioDesk() {
  const q = trpc.hub.adminInquiries.useQuery(undefined, { refetchInterval: 15000 });
  const run = trpc.hub.runAlerts.useMutation({ onSuccess: (r) => toast.show(`${r.checked} regras avaliadas, ${r.fired} disparadas.`) });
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
      {toast.node}
    </div>
  );
}

const blank = { id: undefined as number | undefined, name: "", kind: "corretora_cambio" as any, connectorMode: "parametrizado" as any, active: true, spreadPct: "1", feeBrl: "0", feeForeign: "0", iofPct: "0.38", irPct: "0", settlementDays: "1", validityMinutes: "15", cutoff: "", httpUrl: "", httpSecret: "" };

export function PartnersAdmin() {
  const q = trpc.hub.partnersList.useQuery(); const utils = trpc.useUtils(); const toast = useToast();
  const [f, setF] = useState<typeof blank | null>(null); const [err, setErr] = useState("");
  const save = trpc.hub.savePartner.useMutation({ onSuccess: () => { setF(null); utils.hub.partnersList.invalidate(); toast.show("Parceiro salvo."); }, onError: (e) => setErr(errMsg(e)) });
  const edit = (p: NonNullable<typeof q.data>[number]) => { const c = (p.config.cambio ?? {}) as any; setErr(""); setF({ id: p.id, name: p.name, kind: p.kind, connectorMode: p.connectorMode, active: p.active, spreadPct: String(c.spreadPct ?? 1), feeBrl: String(c.feeBrl ?? 0), feeForeign: String(c.feeForeign ?? 0), iofPct: String(c.iofPct ?? 0.38), irPct: String(c.irPct ?? 0), settlementDays: String(c.settlementDays ?? 1), validityMinutes: String(c.validityMinutes ?? 15), cutoff: c.cutoff ?? "", httpUrl: p.config.http?.url ?? "", httpSecret: "" }); };
  const n = (s: string) => Number(String(s).replace(",", "."));
  const set = (k: string) => (e: any) => setF({ ...f!, [k]: e.target.value });
  return (
    <div>
      <div className="row between"><h1 className="h2">Instituições financeiras</h1><button className="btn primary sm" onClick={() => { setErr(""); setF({ ...blank }); }}>Nova instituição</button></div>
      <p className="muted small">Cada instituição entra por um de três modos: <b>parametrizado</b> (simulação com as condições cadastradas), <b>manual</b> (a equipe lança a proposta recebida) ou <b>API</b> (consulta assinada, resposta vira proposta formal). Os valores abaixo são os que você cadastrar. Nada aqui vem de fonte externa.</p>
      <div className="tablewrap"><table><thead><tr><th>Parceiro</th><th>Tipo</th><th>Modo</th><th>Spread</th><th>Prazo</th><th>Status</th><th></th></tr></thead><tbody>
        {(q.data ?? []).map((p) => { const c = (p.config.cambio ?? {}) as any; return <tr key={p.id}><td><b>{p.name}</b>{p.demo && <span className="pill warn" style={{ marginLeft: 8 }}>demonstração</span>}</td><td>{p.kind.replace("_", " ")}</td><td>{p.connectorMode}</td><td>{c.spreadPct ?? "—"}%</td><td>D+{c.settlementDays ?? "—"}</td><td><span className={`pill ${p.active ? "ok" : ""}`}>{p.active ? "Ativo" : "Inativo"}</span></td><td><button className="linkbtn" onClick={() => edit(p)}>Editar</button></td></tr>; })}
      </tbody></table></div>
      {f && (
        <form className="card" style={{ marginTop: 20 }} onSubmit={(e) => { e.preventDefault(); setErr(""); save.mutate({ id: f.id, name: f.name, kind: f.kind, connectorMode: f.connectorMode, active: f.active, cambio: { spreadPct: n(f.spreadPct), feeBrl: n(f.feeBrl), feeForeign: n(f.feeForeign), iofPct: n(f.iofPct), irPct: Number(f.irPct) as 0 | 15 | 25, settlementDays: Number(f.settlementDays), validityMinutes: Number(f.validityMinutes), cutoff: f.cutoff || undefined }, httpUrl: f.httpUrl || undefined, httpSecret: f.httpSecret || undefined }); }}>
          <h3>{f.id ? "Editar instituição" : "Nova instituição"}</h3>
          <div className="grid3">
            <Field label="Nome"><input value={f.name} onChange={set("name")} /></Field>
            <Field label="Tipo"><select value={f.kind} onChange={set("kind")}><option value="corretora_cambio">Corretora de câmbio</option><option value="banco">Banco</option></select></Field>
            <Field label="Modo"><select value={f.connectorMode} onChange={set("connectorMode")}><option value="parametrizado">Parametrizado (simulação)</option><option value="manual">Manual (equipe lança)</option><option value="http">API (HTTP assinado)</option></select></Field>
            <Field label="Spread sobre a referência (%)"><input value={f.spreadPct} onChange={set("spreadPct")} /></Field>
            <Field label="Tarifa em R$"><input value={f.feeBrl} onChange={set("feeBrl")} /></Field>
            <Field label="Tarifa em moeda estrangeira"><input value={f.feeForeign} onChange={set("feeForeign")} /></Field>
            <Field label="IOF (%)" hint="Confirme a alíquota vigente para a finalidade."><input value={f.iofPct} onChange={set("iofPct")} /></Field>
            <Field label="IR"><select value={f.irPct} onChange={set("irPct")}><option value="0">Sem IR</option><option value="15">15%</option><option value="25">25%</option></select></Field>
            <Field label="Prazo (D+)"><input value={f.settlementDays} onChange={set("settlementDays")} /></Field>
            <Field label="Validade da simulação (min)"><input value={f.validityMinutes} onChange={set("validityMinutes")} /></Field>
            <Field label="Horário-limite (HH:MM)"><input value={f.cutoff} onChange={set("cutoff")} placeholder="15:30" /></Field>
            <label className="check" style={{ alignSelf: "end" }}><input type="checkbox" checked={f.active} onChange={(e) => setF({ ...f, active: e.target.checked })} /><span>Ativo nas consultas</span></label>
            {f.connectorMode === "http" && <><Field label="URL da API do parceiro"><input value={f.httpUrl} onChange={set("httpUrl")} placeholder="https://…" /></Field><Field label="Segredo de assinatura" hint={f.id ? "Deixe vazio para manter o atual." : "Mínimo 16 caracteres. Não será exibido depois."}><input type="password" value={f.httpSecret} onChange={set("httpSecret")} autoComplete="off" /></Field></>}
          </div>
          {err && <p className="err" role="alert">{err}</p>}
          <div className="row" style={{ marginTop: 16 }}><button className="btn primary" disabled={save.isPending}>Salvar</button><button type="button" className="btn" onClick={() => setF(null)}>Cancelar</button></div>
        </form>
      )}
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
