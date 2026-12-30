import { useState } from "react";
import { Link, useLocation } from "wouter";
import { trpc, errMsg } from "../../lib/trpc";
import { DynamicField, Field } from "../../components/ui";
import { PersonChoice } from "../../components/LayerPicker";
import { useLayers } from "../../lib/layers";
import { PERSON_LABEL, fxFields } from "@shared/layers";
import type { Profile } from "@shared/catalog";
import { FX_PURPOSES } from "@shared/products";
import { parseAmount, parseNum } from "@shared/format";
import { MANUAL_REGISTERED } from "@shared/fxmanual";

const newKey = () => (typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(36).slice(2, 12)}`);

export default function FxNew() {
  const [, go] = useLocation();
  const ov = trpc.hub.overview.useQuery();
  const cur = trpc.hub.currencies.useQuery();
  const [f, setF] = useState({ clientId: 0, direction: "saida" as "saida" | "entrada", currency: "USD", amount: "", purpose: FX_PURPOSES[0] as string, target: "", consent: false, share: true });
  const [err, setErr] = useState("");
  // Camadas (FEATURE_CAMADAS): pessoa física ou jurídica antes do resto, com os campos que a demanda já tem.
  const layers = useLayers();
  const [person, setPerson] = useState<Profile | null>(null);
  const [details, setDetails] = useState<Record<string, string>>({});
  const layer = layers.on && person ? { profile: person, details } : {};
  // Sem ofertas: os dados ficam no formulário e o cliente pode pedir cotação à equipe.
  const [noOffers, setNoOffers] = useState<string | null>(null);
  const [sent, setSent] = useState<{ id: number; protocol: string } | null>(null);
  const [key, setKey] = useState(newKey);
  const m = trpc.hub.createFxInquiry.useMutation({ onSuccess: (r) => { if (r.noOffers) setNoOffers(r.message); else go(`/hub/consulta/${r.id}`); }, onError: (e) => setErr(errMsg(e)) });
  const manual = trpc.hub.requestManualQuote.useMutation({ onSuccess: (r) => setSent({ id: r.id, protocol: r.protocol }), onError: (e) => setErr(errMsg(e)) });
  /** Qualquer mudança nos dados vale como novo pedido (nova chave); clique repetido no mesmo pedido reaproveita a chave. */
  const edit = (patch: Partial<typeof f>) => { setF({ ...f, ...patch }); if (sent || noOffers) { setSent(null); setNoOffers(null); setKey(newKey()); } };
  const clients = ov.data?.clients ?? [];
  const clientId = f.clientId || clients[0]?.id || 0;
  const isPro = ov.data && ov.data.role !== "cliente";
  const amount = parseAmount(f.amount);
  const target = f.target ? parseNum(f.target) : null;
  const check = () => {
    if (layers.on && !person) return "Escolha pessoa física ou jurídica.";
    if (!clientId) return "Escolha o cliente.";
    if (!(amount > 0)) return "Informe um valor maior que zero.";
    if (f.target && !(target! > 0)) return "A cotação-alvo precisa ser um número válido.";
    return "";
  };
  const askTeam = () => {
    setErr(""); const c = check(); if (c) return setErr(c);
    if (manual.isPending || sent) return;
    manual.mutate({ clientId, direction: f.direction, currency: f.currency as any, amountForeign: amount, purpose: f.purpose, targetEffectiveRate: target, requestKey: key, ...layer });
  };
  const submit = (e: React.FormEvent) => {
    e.preventDefault(); setErr("");
    const c = check(); if (c) return setErr(c);
    m.mutate({ clientId, direction: f.direction, currency: f.currency as any, amountForeign: amount, purpose: f.purpose, targetEffectiveRate: target, consent: f.consent as true, shareWithClient: f.share, ...layer });
  };
  if (ov.isLoading) return null;
  if (!ov.data) return <div className="narrow page-head"><p>Entre para fazer uma consulta.</p><Link href="/entrar" className="btn primary">Entrar</Link></div>;
  return (
    <div className="narrow">
      <div className="page-head"><Link href="/hub" className="small">← Hub</Link><h1 className="page-title">Nova consulta de câmbio</h1><p className="muted">Informe o que você precisa. A mesma consulta vai para todos os parceiros ativos e as ofertas voltam lado a lado, com o mesmo valor e a mesma finalidade.</p></div>
      <form className="card stack" onSubmit={submit}>
        {isPro && <Field label="Cliente"><select value={clientId} onChange={(e) => edit({ clientId: Number(e.target.value) })}>{clients.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></Field>}
        {layers.on && <PersonChoice value={person} onChange={(p) => { if (p !== person) { setPerson(p); setDetails({}); edit({}); } }} />}
        {(!layers.on || person) && <>
        <div className="seg" role="radiogroup" aria-label="Tipo de operação">
          {([["saida", "Enviar dinheiro ao exterior"], ["entrada", "Receber do exterior"]] as const).map(([k, l]) => <button type="button" key={k} role="radio" aria-checked={f.direction === k} className={f.direction === k ? "on" : ""} onClick={() => edit({ direction: k })}>{l}</button>)}
        </div>
        <div className="grid2">
          <Field label="Moeda"><select value={f.currency} onChange={(e) => edit({ currency: e.target.value })}>{(cur.data ?? ["USD"]).map((c) => <option key={c}>{c}</option>)}</select></Field>
          <Field label={`Valor em ${f.currency}`}><input inputMode="decimal" placeholder={f.currency === "BRL" ? "10.000,00" : "10,000.00"} value={f.amount} onChange={(e) => edit({ amount: e.target.value })} /></Field>
        </div>
        <Field label="Finalidade"><select value={f.purpose} onChange={(e) => edit({ purpose: e.target.value })}>{FX_PURPOSES.map((p) => <option key={p}>{p}</option>)}</select></Field>
        <Field label="Cotação-alvo (opcional)" hint={`Sua meta em reais por ${f.currency}. É só uma referência: a taxa da proposta vem dos parceiros ou da equipe, e o total depende dela e dos custos. Pode ficar abaixo da PTAX.`}><input inputMode="decimal" placeholder="5,40" value={f.target} onChange={(e) => edit({ target: e.target.value })} /></Field>
        {layers.on && person && <details className="layer-more"><summary>Dados de {PERSON_LABEL[person].toLowerCase()} (opcional)</summary>
          <p className="muted small">Adiantar estes dados ajuda a mesa. Eles ficam com a equipe e não vão na consulta aos parceiros.</p>
          <div className="grid2">{fxFields(person).map((x) => <DynamicField key={`${person}-${x.key}`} f={x} value={details[x.key] ?? ""} onChange={(v) => { setDetails((d) => ({ ...d, [x.key]: v })); edit({}); }} />)}</div></details>}
        {isPro && <label className="check"><input type="checkbox" checked={f.share} onChange={(e) => setF({ ...f, share: e.target.checked })} /><span><b>Compartilhar com o cliente agora</b><br /><span className="muted small">Desmarque para comparar antes. O cliente só vê depois que você compartilhar.</span></span></label>}
        <label className={`check ${f.consent ? "on" : ""}`}><input type="checkbox" checked={f.consent} onChange={(e) => setF({ ...f, consent: e.target.checked })} /><span><b>Autorizo consultar os parceiros</b><br /><span className="muted small">Serão enviados somente: produto, direção, moeda, valor e finalidade. Documentos e cadastro só seguem quando você pedir a proposta formal.</span></span></label>
        {err && <p className="err" role="alert">{err}</p>}
        {noOffers && !sent && (
          <div className="banner warn" role="status">
            <p style={{ margin: "0 0 12px" }}>{noOffers}</p>
            <button type="button" className="btn primary" disabled={manual.isPending} onClick={askTeam}>{manual.isPending ? "Enviando…" : "Solicitar cotação à equipe"}</button>
          </div>
        )}
        {sent && (
          <div className="banner ok" role="status">
            <p style={{ margin: "0 0 12px" }}><b>{MANUAL_REGISTERED}</b> Protocolo {sent.protocol}.</p>
            <Link href={`/hub/consulta/${sent.id}`} className="btn sm">Acompanhar solicitação</Link>
          </div>
        )}
        {!noOffers && !sent && <button className="btn primary lg" disabled={m.isPending}>{m.isPending ? "Consultando parceiros…" : "Ver ofertas"}</button>}
        </>}
      </form>
    </div>
  );
}
