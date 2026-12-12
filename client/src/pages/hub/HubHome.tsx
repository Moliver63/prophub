import { useState } from "react";
import { Link, useLocation, useSearch } from "wouter";
import { useModules } from "../../lib/modules";
import { Indicator, MyRequests, WaitingScreen } from "../Portal";
import { trpc, errMsg } from "../../lib/trpc";
import { Field, useToast } from "../../components/ui";
import { StatusPill, ago } from "./parts";
import { fx, num } from "@shared/format";
import { MyDemandsCard } from "./MyDemands";
import { VerifyBanner } from "../../components/VerifyBanner";

/**
 * Área única do cliente (antes /portal e /hub): solicitações, câmbio, alertas, avisos e, para indicadores, o painel do indicador.
 * Cada perfil vê só o que é dele; o servidor confere tudo de novo.
 */
export default function HubHome() {
  const [, go] = useLocation();
  const me = trpc.auth.me.useQuery();
  const mods = useModules();
  const search = new URLSearchParams(useSearch());
  const waiting = !!me.data && me.data.role === "cliente" && !me.data.approved;
  const fxOn = mods.show("site_hub_cliente") && !!me.data && !waiting && ["cliente", "assessor", "master", "analista"].includes(me.data.role);
  const ov = trpc.hub.overview.useQuery(undefined, { enabled: fxOn });
  const notes = trpc.hub.notifications.useQuery(undefined, { enabled: !!me.data && !waiting && me.data.role !== "indicador" });
  const utils = trpc.useUtils();
  const read = trpc.hub.readNotifications.useMutation({ onSuccess: () => utils.hub.notifications.invalidate() });
  const toast = useToast();
  if (me.isLoading) return null;
  if (waiting) return <WaitingScreen />;
  if (!me.data) return <div className="narrow page-head"><h1 className="page-title">Hub financeiro</h1><p className="muted">Entre para consultar, comparar e acompanhar suas operações.</p><Link href="/entrar" className="btn primary">Entrar</Link></div>;
  const d = ov.data; const unread = (notes.data ?? []).filter((n) => !n.readAt);
  const role = me.data!.role;
  const isPro = ["assessor", "master", "analista"].includes(role);
  if (role === "indicador") return (
    <div className="wrap hub">
      <div className="page-head"><span className="eyebrow">Minha área</span><h1 className="page-title">Olá, {me.data!.name.split(" ")[0]}.</h1></div>
      <VerifyBanner />
      <Indicator />
      <MyRequests initial={search.get("protocolo") ?? ""} />
    </div>
  );
  return (
    <div className="wrap hub">
      <div className="page-head row between">
        <div><span className="eyebrow">{role === "assessor" ? "Área do assessor" : "Minha área"}</span><h1 className="page-title">{isPro ? "Operações e consultas" : `Olá, ${me.data!.name.split(" ")[0]}.`}</h1></div>
        <div className="row">{fxOn && <><Link href="/hub/alertas" className="btn">Alertas e preferências</Link><Link href="/hub/cambio/nova" className="btn primary">Nova consulta de câmbio</Link></>}<Link href="/conta" className="btn">Minha conta</Link></div>
      </div>
      {["master", "analista"].includes(role) && <p className="banner" role="status">Esta é a área de clientes e assessores. O seu painel é o da equipe: <Link href="/admin">abrir painel</Link>.</p>}
      <VerifyBanner />
      {!isPro && <MyRequests initial={search.get("protocolo") ?? ""} />}
      {d && !isPro && d.clients.length === 0 && <p className="banner" role="status">Assim que você confirmar o e-mail, o seu cadastro com a equipe Propósito aparece aqui.</p>}
      {d && (
        <div className="hub-products" aria-label="Produtos">
          {d.products.map((p) => p.active
            ? <Link key={p.key} href="/hub/cambio/nova" className="hp on"><b>{p.label}</b><span>Compare propostas, peça a formal e acompanhe até a liquidação.</span><em>Ativo</em></Link>
            : <div key={p.key} className="hp"><b>{p.label}</b><span>Usa o mesmo cadastro, as mesmas notificações e o mesmo acompanhamento.</span><em>{p.next}</em></div>)}
        </div>
      )}
      {isPro && <MyDemandsCard />}
      {fxOn && <div className="hub-cols">
        <section>
          <h2 className="h3">Consultas e operações</h2>
          {ov.isLoading ? <p className="muted">Carregando…</p> : (d?.inquiries.length ?? 0) === 0
            ? <div className="card"><p style={{ margin: 0 }}>Nenhuma consulta ainda. Informe o valor e a moeda e veja as ofertas lado a lado.</p></div>
            : <div className="tablewrap"><table><thead><tr><th>Protocolo</th><th>Operação</th><th className="n">Valor</th><th>Situação</th><th>Criada</th></tr></thead><tbody>
              {d!.inquiries.map((i) => { const p = i.params as any; return (
                <tr key={i.id} className="clickable" onClick={() => go(`/hub/consulta/${i.id}`)}>
                  <td><Link href={`/hub/consulta/${i.id}`}>{i.protocol}</Link></td>
                  <td>{p.direction === "saida" ? "Envio" : "Recebimento"} · {p.currency}{p.purpose ? <span className="muted small"><br />{p.purpose}</span> : null}</td>
                  <td className="n">{p.currency} {fx(p.amountForeign, p.currency)}</td><td><StatusPill s={i.status} /></td><td className="muted">{ago(i.createdAt as any)}</td>
                </tr>); })}
            </tbody></table></div>}
          {isPro && <NewClient onDone={() => { utils.hub.overview.invalidate(); toast.show("Cliente cadastrado."); }} />}
        </section>
        <aside>
          <div className="row between"><h2 className="h3">Avisos</h2>{unread.length > 0 && <button className="linkbtn small" onClick={() => read.mutate()}>Marcar como lidos</button>}</div>
          <div className="notes">
            {(notes.data ?? []).length === 0 && <p className="muted small">Quando algo mudar numa operação ou um alerta disparar, aparece aqui.</p>}
            {(notes.data ?? []).slice(0, 8).map((n) => (
              <Link key={n.id} href={n.link ?? "/hub"} className={`note ${n.readAt ? "" : "new"}`}><b>{n.title}</b><span>{n.body}</span><em>{ago(n.createdAt as any)}</em></Link>
            ))}
          </div>
        </aside>
      </div>}
      {toast.node}
    </div>
  );
}

function NewClient({ onDone }: { onDone: () => void }) {
  const [open, setOpen] = useState(false);
  const [f, setF] = useState({ type: "PJ" as "PF" | "PJ", name: "", email: "", phone: "" });
  const [err, setErr] = useState("");
  const m = trpc.hub.createClient.useMutation({ onSuccess: () => { setOpen(false); setF({ type: "PJ", name: "", email: "", phone: "" }); onDone(); }, onError: (e) => setErr(errMsg(e)) });
  if (!open) return <p style={{ marginTop: 16 }}><button className="linkbtn" onClick={() => setOpen(true)}>Cadastrar cliente</button></p>;
  return (
    <form className="card" style={{ marginTop: 16 }} onSubmit={(e) => { e.preventDefault(); setErr(""); m.mutate(f); }}>
      <h3>Novo cliente</h3>
      <div className="grid2">
        <Field label="Tipo"><select value={f.type} onChange={(e) => setF({ ...f, type: e.target.value as any })}><option value="PJ">Empresa</option><option value="PF">Pessoa física</option></select></Field>
        <Field label="Nome ou razão social"><input value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></Field>
        <Field label="E-mail"><input type="email" value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} /></Field>
        <Field label="WhatsApp com DDD"><input value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value })} /></Field>
      </div>
      {err && <p className="err" role="alert">{err}</p>}
      <div className="row" style={{ marginTop: 16 }}><button className="btn primary" disabled={m.isPending}>Salvar</button><button type="button" className="btn" onClick={() => setOpen(false)}>Cancelar</button></div>
    </form>
  );
}
