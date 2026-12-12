import { useState } from "react";
import { Link } from "wouter";
import { trpc, errMsg } from "../../lib/trpc";
import { Field, useToast } from "../../components/ui";
import { ago } from "./parts";
import { brl, fx, num, parseAmount, parseNum } from "@shared/format";
import { FX_PURPOSES } from "@shared/products";

export default function Alerts() {
  const ov = trpc.hub.overview.useQuery();
  const [cid, setCid] = useState(0);
  const clients = ov.data?.clients ?? []; const clientId = cid || clients[0]?.id || 0;
  const cur = trpc.hub.currencies.useQuery();
  const list = trpc.hub.alerts.useQuery({ clientId }, { enabled: !!clientId });
  const utils = trpc.useUtils(); const toast = useToast();
  const inv = () => utils.hub.alerts.invalidate();
  const create = trpc.hub.createAlert.useMutation({ onSuccess: () => { inv(); toast.show("Alerta criado."); }, onError: (e) => setErr(errMsg(e)) });
  const toggle = trpc.hub.toggleAlert.useMutation({ onSuccess: inv });
  const del = trpc.hub.deleteAlert.useMutation({ onSuccess: inv });
  const upd = trpc.hub.updateAlert.useMutation({ onSuccess: () => { inv(); toast.show("Alerta atualizado."); }, onError: (e) => toast.show(errMsg(e)) });
  const setPrefs = trpc.hub.setPreferences.useMutation({ onSuccess: () => { utils.hub.overview.invalidate(); toast.show("Preferências salvas."); }, onError: (e) => toast.show(errMsg(e)) });
  const [err, setErr] = useState("");
  const [f, setF] = useState({ currency: "USD", direction: "saida" as "saida" | "entrada", purpose: FX_PURPOSES[0] as string, amount: "", target: "", app: true, email: true, whatsapp: false, nc: true, na: true });
  const client = clients.find((c) => c.id === clientId); const pr = (client?.preferences ?? {}) as any;
  const [pf, setPf] = useState<{ priority: string; max: string; target: string } | null>(null);
  const prefs = pf ?? { priority: pr.priority ?? "custo", max: pr.maxSettlementDays != null ? String(pr.maxSettlementDays) : "", target: pr.targetEffectiveRate ? String(pr.targetEffectiveRate).replace(".", ",") : "" };
  if (ov.isLoading) return null;
  if (!ov.data) return <div className="narrow page-head"><Link href="/entrar" className="btn primary">Entrar</Link></div>;
  const submit = (e: React.FormEvent) => {
    e.preventDefault(); setErr("");
    const a = parseAmount(f.amount), t = parseNum(f.target);
    if (!(a > 0) || !(t > 0)) return setErr("Preencha valor e custo-alvo com números válidos.");
    const channels = [f.app && "app", f.email && "email", f.whatsapp && "whatsapp"].filter(Boolean) as ("app" | "email" | "whatsapp")[];
    if (!channels.length) return setErr("Escolha ao menos um canal.");
    create.mutate({ clientId, currency: f.currency as any, direction: f.direction, amountForeign: a, targetEffectiveRate: t, purpose: f.purpose, channels, notifyClient: f.nc, notifyAdvisor: f.na });
  };
  return (
    <div className="wrap hub">
      <div className="page-head"><Link href="/hub" className="small">← Hub</Link><h1 className="page-title">Alertas e preferências</h1><p className="muted">Você escolhe o que quer acompanhar, quem avisar e por qual canal.</p></div>
      {clients.length > 1 && <Field label="Cliente" style={{ maxWidth: 360, marginBottom: 20 }}><select value={clientId} onChange={(e) => { setCid(Number(e.target.value)); setPf(null); }}>{clients.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></Field>}
      <div className="grid2" style={{ alignItems: "start" }}>
        <section>
          <form className="card stack" onSubmit={submit}>
            <h3>Avisar quando a cotação chegar no meu custo-alvo</h3>
            <div className="grid2">
              <Field label="Operação"><select value={f.direction} onChange={(e) => setF({ ...f, direction: e.target.value as any })}><option value="saida">Enviar ao exterior</option><option value="entrada">Receber do exterior</option></select></Field>
              <Field label="Moeda"><select value={f.currency} onChange={(e) => setF({ ...f, currency: e.target.value })}>{(cur.data ?? ["USD"]).map((c) => <option key={c}>{c}</option>)}</select></Field>
              <Field label="Finalidade" hint="Define IOF e IR da simulação."><select value={f.purpose} onChange={(e) => setF({ ...f, purpose: e.target.value })}>{FX_PURPOSES.map((x) => <option key={x}>{x}</option>)}</select></Field>
              <Field label="Valor"><input inputMode="decimal" value={f.amount} onChange={(e) => setF({ ...f, amount: e.target.value })} placeholder="50.000,00" /></Field>
              <Field label="Custo-alvo por unidade (R$)" hint="Com tarifas e tributos."><input inputMode="decimal" value={f.target} onChange={(e) => setF({ ...f, target: e.target.value })} placeholder="5,40" /></Field>
            </div>
            <fieldset className="chk"><legend className="lab">Canais</legend>
              <label><input type="checkbox" checked={f.app} onChange={(e) => setF({ ...f, app: e.target.checked })} /> No hub</label>
              <label><input type="checkbox" checked={f.email} onChange={(e) => setF({ ...f, email: e.target.checked })} /> E-mail</label>
              <label><input type="checkbox" checked={f.whatsapp} onChange={(e) => setF({ ...f, whatsapp: e.target.checked })} /> WhatsApp <span className="muted small">(depende de modelo aprovado pela Meta, ainda não ativo)</span></label>
            </fieldset>
            <fieldset className="chk"><legend className="lab">Quem recebe</legend>
              <label><input type="checkbox" checked={f.nc} onChange={(e) => setF({ ...f, nc: e.target.checked })} /> Cliente</label>
              <label><input type="checkbox" checked={f.na} onChange={(e) => setF({ ...f, na: e.target.checked })} /> Assessor</label>
            </fieldset>
            <p className="muted small" style={{ margin: 0 }}>O hub confere a cotação a cada poucos minutos e mostra aqui quanto falta para a sua meta. A meta pode ficar abaixo da PTAX do dia. Quando ela é atingida, o hub abre uma <b>simulação</b> com o melhor parceiro e envia o link. Não é oferta firme: para travar, peça a proposta formal.</p>
            {err && <p className="err" role="alert">{err}</p>}
            <button className="btn primary" disabled={create.isPending}>Criar alerta</button>
          </form>
          <div className="card" style={{ marginTop: 16 }}><h3>Em breve</h3><p className="muted small" style={{ margin: 0 }}>Alerta de caixa apertado em 30 dias, com simulação de crédito, chega junto com o planejamento financeiro. Ele usa esta mesma estrutura de regras e avisos.</p></div>
        </section>
        <section>
          <h3 className="h3">Seus alertas</h3>
          {(list.data ?? []).length === 0 ? <p className="muted">Nenhum alerta criado.</p> : <div className="stack">{list.data!.map((a) => { const p = a.params as any; return (
            <div key={a.id} className="card alert-row">
              <div><b>{p.direction === "saida" ? "Envio" : "Recebimento"} de {p.currency} {fx(p.amountForeign, p.currency)}</b><br /><span className="muted small">Alvo {brl(p.targetEffectiveRate)} por {p.currency} · {a.channels.join(", ")} · {p.purpose ?? "sem finalidade"} · {a.lastTriggeredAt ? `disparou ${ago(a.lastTriggeredAt as any)}` : "ainda não disparou"}</span>
                {a.lastNote && <p className={`small alert-status ${a.lastStatus ?? ""}`} style={{ margin: "6px 0 0" }}>{a.lastNote}{a.lastCheckedAt ? <span className="muted"> · verificado {ago(a.lastCheckedAt as any)}</span> : null}</p>}
                {!p.purpose && <div className="row" style={{ marginTop: 8, gap: 8 }}><select aria-label="Finalidade do alerta" defaultValue="" onChange={(e) => e.target.value && upd.mutate({ id: a.id, purpose: e.target.value, targetEffectiveRate: p.targetEffectiveRate })}><option value="" disabled>Escolha a finalidade para ativar a cotação</option>{FX_PURPOSES.map((x) => <option key={x}>{x}</option>)}</select></div>}
              </div>
              <div className="row"><button className="btn sm" onClick={() => toggle.mutate({ id: a.id, active: !a.active })}>{a.active ? "Pausar" : "Reativar"}</button><button className="btn sm" onClick={() => del.mutate({ id: a.id })}>Excluir</button></div>
            </div>); })}</div>}
          <form className="card stack" style={{ marginTop: 24 }} onSubmit={(e) => { e.preventDefault(); setPrefs.mutate({ clientId, prefs: { priority: prefs.priority as any, maxSettlementDays: prefs.max === "" ? null : Number(prefs.max), targetEffectiveRate: prefs.target ? parseNum(prefs.target) : null } }); }}>
            <h3>Como ordenar as ofertas para {client?.name ?? "este cliente"}</h3>
            <Field label="O que pesa mais"><select value={prefs.priority} onChange={(e) => setPf({ ...prefs, priority: e.target.value })}><option value="custo">Custo final</option><option value="equilibrado">Custo e prazo</option><option value="prazo">Prazo de liquidação</option></select></Field>
            <Field label="Prazo máximo aceito (D+)" hint="Ofertas acima disso descem na lista."><input inputMode="numeric" value={prefs.max} onChange={(e) => setPf({ ...prefs, max: e.target.value })} /></Field>
            <Field label="Custo-alvo padrão (R$ por unidade)"><input inputMode="decimal" value={prefs.target} onChange={(e) => setPf({ ...prefs, target: e.target.value })} /></Field>
            <button className="btn">Salvar preferências</button>
          </form>
        </section>
      </div>
      {toast.node}
    </div>
  );
}
