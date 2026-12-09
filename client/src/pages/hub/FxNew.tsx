import { useState } from "react";
import { Link, useLocation } from "wouter";
import { trpc, errMsg } from "../../lib/trpc";
import { Field } from "../../components/ui";
import { FX_PURPOSES } from "@shared/products";
import { parseNum } from "@shared/format";

export default function FxNew() {
  const [, go] = useLocation();
  const ov = trpc.hub.overview.useQuery();
  const cur = trpc.hub.currencies.useQuery();
  const [f, setF] = useState({ clientId: 0, direction: "saida" as "saida" | "entrada", currency: "USD", amount: "", purpose: FX_PURPOSES[0] as string, target: "", consent: false, share: true });
  const [err, setErr] = useState("");
  const m = trpc.hub.createFxInquiry.useMutation({ onSuccess: (r) => go(`/hub/consulta/${r.id}`), onError: (e) => setErr(errMsg(e)) });
  const clients = ov.data?.clients ?? [];
  const clientId = f.clientId || clients[0]?.id || 0;
  const isPro = ov.data && ov.data.role !== "cliente";
  const amount = parseNum(f.amount);
  const submit = (e: React.FormEvent) => {
    e.preventDefault(); setErr("");
    if (!clientId) return setErr("Escolha o cliente.");
    if (!(amount > 0)) return setErr("Informe um valor maior que zero.");
    const target = f.target ? parseNum(f.target) : null; if (f.target && !(target! > 0)) return setErr("O custo-alvo precisa ser um número válido.");
    m.mutate({ clientId, direction: f.direction, currency: f.currency as any, amountForeign: amount, purpose: f.purpose, targetEffectiveRate: target, consent: f.consent as true, shareWithClient: f.share });
  };
  if (ov.isLoading) return null;
  if (!ov.data) return <div className="narrow page-head"><p>Entre para fazer uma consulta.</p><Link href="/entrar" className="btn primary">Entrar</Link></div>;
  return (
    <div className="narrow">
      <div className="page-head"><Link href="/hub" className="small">← Hub</Link><h1 className="page-title">Nova consulta de câmbio</h1><p className="muted">Informe o que você precisa. A mesma consulta vai para todos os parceiros ativos e as ofertas voltam lado a lado, com o mesmo valor e a mesma finalidade.</p></div>
      <form className="card stack" onSubmit={submit}>
        {isPro && <Field label="Cliente"><select value={clientId} onChange={(e) => setF({ ...f, clientId: Number(e.target.value) })}>{clients.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></Field>}
        <div className="seg" role="radiogroup" aria-label="Tipo de operação">
          {([["saida", "Enviar dinheiro ao exterior"], ["entrada", "Receber do exterior"]] as const).map(([k, l]) => <button type="button" key={k} role="radio" aria-checked={f.direction === k} className={f.direction === k ? "on" : ""} onClick={() => setF({ ...f, direction: k })}>{l}</button>)}
        </div>
        <div className="grid2">
          <Field label="Moeda"><select value={f.currency} onChange={(e) => setF({ ...f, currency: e.target.value })}>{(cur.data ?? ["USD"]).map((c) => <option key={c}>{c}</option>)}</select></Field>
          <Field label={`Valor em ${f.currency}`}><input inputMode="decimal" placeholder="10.000,00" value={f.amount} onChange={(e) => setF({ ...f, amount: e.target.value })} /></Field>
        </div>
        <Field label="Finalidade"><select value={f.purpose} onChange={(e) => setF({ ...f, purpose: e.target.value })}>{FX_PURPOSES.map((p) => <option key={p}>{p}</option>)}</select></Field>
        <Field label="Custo-alvo por unidade (opcional)" hint={`Em reais por ${f.currency}, já com tarifas e tributos. Ajuda a ordenar as ofertas e pode virar alerta.`}><input inputMode="decimal" placeholder="5,40" value={f.target} onChange={(e) => setF({ ...f, target: e.target.value })} /></Field>
        {isPro && <label className="check"><input type="checkbox" checked={f.share} onChange={(e) => setF({ ...f, share: e.target.checked })} /><span><b>Compartilhar com o cliente agora</b><br /><span className="muted small">Desmarque para comparar antes. O cliente só vê depois que você compartilhar.</span></span></label>}
        <label className={`check ${f.consent ? "on" : ""}`}><input type="checkbox" checked={f.consent} onChange={(e) => setF({ ...f, consent: e.target.checked })} /><span><b>Autorizo consultar os parceiros</b><br /><span className="muted small">Serão enviados somente: produto, direção, moeda, valor e finalidade. Documentos e cadastro só seguem quando você pedir a proposta formal.</span></span></label>
        {err && <p className="err" role="alert">{err}</p>}
        <button className="btn primary lg" disabled={m.isPending}>{m.isPending ? "Consultando parceiros…" : "Ver ofertas"}</button>
      </form>
    </div>
  );
}
