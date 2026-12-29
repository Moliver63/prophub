import { useState } from "react";
import { trpc, errMsg } from "../../lib/trpc";
import { Field, useToast } from "../../components/ui";
import { num, parseNum } from "@shared/format";
import { dt } from "../hub/parts";
import { FX_PURPOSES } from "@shared/products";

const DIR: Record<string, string> = { saida: "Envio ao exterior", entrada: "Recebimento do exterior" };

/** Alíquotas por finalidade, regras de comissão e quem trouxe cada cliente do hub. */
export default function RatesAdmin({ isMaster }: { isMaster: boolean }) {
  const toast = useToast();
  return (
    <div>
      <h1 className="h2">Alíquotas e comissões</h1>
      <p className="muted small">Tudo aqui é preenchido pela equipe. O sistema não traz alíquota nem percentual pronto. Cada alteração fica na auditoria com o valor anterior, o novo e quem mudou.</p>
      <TaxRates toast={toast.show} isMaster={isMaster} />
      <BankTaxRates toast={toast.show} isMaster={isMaster} />
      <Rules toast={toast.show} isMaster={isMaster} />
      <Referrals toast={toast.show} isMaster={isMaster} />
      {toast.node}
    </div>
  );
}

function TaxRates({ toast, isMaster }: { toast: (m: string) => void; isMaster: boolean }) {
  const q = trpc.hub.taxRates.useQuery(); const utils = trpc.useUtils();
  const blank = { purpose: "", direction: "saida", iof: "", ir: "0", note: "", active: true };
  const [f, setF] = useState<typeof blank | null>(null); const [err, setErr] = useState("");
  const save = trpc.hub.saveTaxRate.useMutation({ onSuccess: () => { setF(null); utils.hub.taxRates.invalidate(); utils.hub.pending.invalidate(); toast("Alíquota salva."); }, onError: (e) => setErr(errMsg(e)) });
  const set = (k: string) => (e: any) => setF({ ...f!, [k]: e.target.value });
  return (
    <section style={{ marginTop: 24 }}>
      <div className="row between"><h2 className="h3" style={{ margin: 0 }}>IOF e IR por finalidade</h2>{isMaster && <button className="btn sm primary" onClick={() => { setErr(""); setF({ ...blank }); }}>Nova alíquota</button>}</div>
      <p className="muted small">A finalidade escolhida pelo cliente puxa a alíquota daqui na consulta automática, na proposta da equipe e no Boletador. Sem alíquota cadastrada, a consulta automática pula a simulação e, com a trava do IOF/IR ligada, a proposta e o fechamento ficam bloqueados. As finalidades sugeridas são as mesmas do formulário do cliente.</p>
      <div className="tablewrap"><table><thead><tr><th>Finalidade</th><th>Sentido</th><th>IOF</th><th>IR</th><th>Observação</th><th>Atualizado</th><th>Status</th><th></th></tr></thead><tbody>
        {(q.data ?? []).map((t) => <tr key={t.id}><td><b>{t.purpose}</b></td><td>{DIR[t.direction]}</td><td className="num">{num(t.iofPct, 2)}%</td><td>{t.irPct ? `${t.irPct}%` : "Sem IR"}</td><td className="small">{t.note ?? ""}</td><td className="small muted">{t.updatedBy}<br />{dt(t.updatedAt as any)}</td><td><span className={`pill ${t.active ? "ok" : ""}`}>{t.active ? "Ativa" : "Inativa"}</span></td>
          <td>{isMaster && <button className="linkbtn" onClick={() => { setErr(""); setF({ purpose: t.purpose, direction: t.direction, iof: num(t.iofPct, 2), ir: String(t.irPct), note: t.note ?? "", active: t.active }); }}>Editar</button>}</td></tr>)}
        {!q.data?.length && <tr><td colSpan={8} className="muted">Nenhuma alíquota cadastrada ainda.</td></tr>}
      </tbody></table></div>
      {f && <form className="card" style={{ marginTop: 12 }} onSubmit={(e) => { e.preventDefault(); setErr(""); const iof = f.iof.trim() === "" ? NaN : parseNum(f.iof); if (!(iof >= 0)) return setErr("Informe o IOF em %."); save.mutate({ purpose: f.purpose, direction: f.direction as any, iofPct: iof, irPct: Number(f.ir) as 0 | 15 | 25, note: f.note || null, active: f.active }); }}>
        <div className="grid3">
          <Field label="Finalidade" hint="Escolha da lista do formulário do cliente ou digite outra."><input list="fx-purposes" value={f.purpose} onChange={set("purpose")} maxLength={80} /><datalist id="fx-purposes">{FX_PURPOSES.map((x) => <option key={x} value={x} />)}</datalist></Field>
          <Field label="Sentido"><select value={f.direction} onChange={set("direction")}><option value="saida">{DIR.saida}</option><option value="entrada">{DIR.entrada}</option></select></Field>
          <Field label="IOF (%)"><input inputMode="decimal" value={f.iof} onChange={set("iof")} /></Field>
          <Field label="IR"><select value={f.ir} onChange={set("ir")}><option value="0">Sem IR</option><option value="15">15%</option><option value="25">25%</option></select></Field>
          <Field label="Observação e base legal (opcional)" className="full"><input value={f.note} onChange={set("note")} maxLength={300} /></Field>
          <label className="check"><input type="checkbox" checked={f.active} onChange={(e) => setF({ ...f, active: e.target.checked })} /><span>Ativa</span></label>
        </div>
        {err && <p className="err" role="alert">{err}</p>}
        <div className="row" style={{ marginTop: 12 }}><button className="btn primary sm" disabled={save.isPending}>Salvar</button><button type="button" className="btn sm" onClick={() => setF(null)}>Cancelar</button></div>
      </form>}
    </section>
  );
}

/** Alíquota própria de cada instituição. Vem antes da tabela geral; sem linha aqui, vale a geral. */
function BankTaxRates({ toast, isMaster }: { toast: (m: string) => void; isMaster: boolean }) {
  const q = trpc.hub.bankTaxRates.useQuery(); const insts = trpc.hub.institutions.useQuery(); const utils = trpc.useUtils();
  const blank = { partnerId: "", purpose: "", direction: "saida", iof: "", ir: "0", note: "", active: true, edit: false };
  const [f, setF] = useState<typeof blank | null>(null); const [err, setErr] = useState("");
  const save = trpc.hub.saveBankTaxRate.useMutation({ onSuccess: () => { setF(null); utils.hub.bankTaxRates.invalidate(); utils.hub.pending.invalidate(); toast("Alíquota da instituição salva."); }, onError: (e) => setErr(errMsg(e)) });
  const set = (k: string) => (e: any) => setF({ ...f!, [k]: e.target.value });
  return (
    <section style={{ marginTop: 36 }}>
      <div className="row between"><h2 className="h3" style={{ margin: 0 }}>IOF e IR por instituição</h2>{isMaster && <button className="btn sm primary" onClick={() => { setErr(""); setF({ ...blank }); }}>Nova alíquota do banco</button>}</div>
      <p className="muted small">Use quando o banco repassa um percentual diferente do geral. A linha do banco vale primeiro; sem ela, vale a tabela acima. No envio os impostos somam ao valor; no recebimento, descontam.</p>
      <div className="tablewrap"><table><thead><tr><th>Instituição</th><th>Finalidade</th><th>Sentido</th><th>IOF</th><th>IR</th><th>Observação</th><th>Atualizado</th><th>Status</th><th></th></tr></thead><tbody>
        {(q.data ?? []).map((t) => <tr key={t.id}><td><b>{t.institution}</b></td><td>{t.purpose}</td><td>{DIR[t.direction]}</td><td className="num">{num(t.iofPct, 3)}%</td><td>{t.irPct ? `${t.irPct}%` : "Sem IR"}</td><td className="small">{t.note ?? ""}</td><td className="small muted">{t.updatedBy}<br />{dt(t.updatedAt as any)}</td><td><span className={`pill ${t.active ? "ok" : ""}`}>{t.active ? "Ativa" : "Inativa"}</span></td>
          <td>{isMaster && <button className="linkbtn" onClick={() => { setErr(""); setF({ partnerId: String(t.partnerId), purpose: t.purpose, direction: t.direction, iof: num(t.iofPct, 3), ir: String(t.irPct), note: t.note ?? "", active: t.active, edit: true }); }}>Editar</button>}</td></tr>)}
        {!q.data?.length && <tr><td colSpan={9} className="muted">Nenhum banco com alíquota própria. Vale a tabela geral para todos.</td></tr>}
      </tbody></table></div>
      {f && <form className="card" style={{ marginTop: 12 }} onSubmit={(e) => { e.preventDefault(); setErr(""); if (!f.partnerId) return setErr("Escolha a instituição."); const iof = f.iof.trim() === "" ? NaN : parseNum(f.iof); if (!(iof >= 0)) return setErr("Informe o IOF em %."); save.mutate({ partnerId: Number(f.partnerId), purpose: f.purpose, direction: f.direction as any, iofPct: iof, irPct: Number(f.ir) as 0 | 15 | 25, note: f.note || null, active: f.active }); }}>
        <div className="grid3">
          <Field label="Instituição"><select value={f.partnerId} onChange={set("partnerId")} disabled={f.edit}><option value="">Escolha…</option>{(insts.data ?? []).map((i) => <option key={i.id} value={i.id}>{i.name}{i.active ? "" : " (inativa)"}</option>)}</select></Field>
          <Field label="Finalidade"><input list="fx-purposes-bank" value={f.purpose} onChange={set("purpose")} maxLength={80} readOnly={f.edit} /><datalist id="fx-purposes-bank">{FX_PURPOSES.map((x) => <option key={x} value={x} />)}</datalist></Field>
          <Field label="Sentido"><select value={f.direction} onChange={set("direction")} disabled={f.edit}><option value="saida">{DIR.saida}</option><option value="entrada">{DIR.entrada}</option></select></Field>
          <Field label="IOF (%)"><input inputMode="decimal" value={f.iof} onChange={set("iof")} /></Field>
          <Field label="IR"><select value={f.ir} onChange={set("ir")}><option value="0">Sem IR</option><option value="15">15%</option><option value="25">25%</option></select></Field>
          <Field label="Observação (opcional)"><input value={f.note} onChange={set("note")} maxLength={300} /></Field>
          <label className="check"><input type="checkbox" checked={f.active} onChange={(e) => setF({ ...f, active: e.target.checked })} /><span>Ativa</span></label>
        </div>
        {err && <p className="err" role="alert">{err}</p>}
        <div className="row" style={{ marginTop: 12 }}><button className="btn primary sm" disabled={save.isPending}>Salvar</button><button type="button" className="btn sm" onClick={() => setF(null)}>Cancelar</button></div>
      </form>}
    </section>
  );
}

function Rules({ toast, isMaster }: { toast: (m: string) => void; isMaster: boolean }) {
  const q = trpc.hub.commissionRules.useQuery(); const parties = trpc.hub.commissionParties.useQuery(); const utils = trpc.useUtils();
  const blank = { id: undefined as number | undefined, partyType: "parceiro", partyId: "", product: "*", pct: "", base: "margem_operacional", contractRef: "", active: true };
  const [f, setF] = useState<typeof blank | null>(null); const [err, setErr] = useState("");
  const save = trpc.hub.saveCommissionRule.useMutation({ onSuccess: () => { setF(null); utils.hub.commissionRules.invalidate(); toast("Regra salva."); }, onError: (e) => setErr(errMsg(e)) });
  const set = (k: string) => (e: any) => setF({ ...f!, [k]: e.target.value });
  const bases = q.data?.bases ?? {};
  const list = f?.partyType === "indicador" ? parties.data?.indicators ?? [] : parties.data?.partners ?? [];
  return (
    <section style={{ marginTop: 36 }}>
      <div className="row between"><h2 className="h3" style={{ margin: 0 }}>Regras de comissão</h2>{isMaster && <button className="btn sm primary" onClick={() => { setErr(""); setF({ ...blank }); }}>Nova regra</button>}</div>
      <p className="muted small">Uma regra por parte e produto. Produto <b>*</b> vale para todos; uma regra de produto específico tem prioridade. Contrato novo usa a <b>margem operacional antes das comissões</b>: cada comissão é calculada sobre a mesma margem, sem desconto de outra comissão. Os contratos antigos de indicadores continuam sobre o resultado líquido.{!isMaster && " Só o master altera regras."}</p>
      <div className="tablewrap"><table><thead><tr><th>Parte</th><th>Produto</th><th>Percentual</th><th>Base</th><th>Contrato</th><th>Responsável</th><th>Status</th><th></th></tr></thead><tbody>
        {(q.data?.rules ?? []).map((r) => <tr key={r.id}>
          <td><b>{r.partyName ?? "—"}</b><span className="muted small"><br />{r.partyType === "indicador" ? "Indicador" : "Parceiro comercial"}</span></td>
          <td>{r.product === "*" ? "Todos" : r.product}</td><td className="num">{num(r.pct, 2)}%</td><td className="small">{(bases as any)[r.base] ?? r.base}</td><td className="small">{r.contractRef ?? ""}</td>
          <td className="small muted">{r.updatedBy ?? r.createdBy}<br />{dt((r.updatedAt ?? r.createdAt) as any)}</td>
          <td><span className={`pill ${r.active ? "ok" : ""}`}>{r.active ? "Ativa" : "Inativa"}</span></td>
          <td>{isMaster && <button className="linkbtn" onClick={() => { setErr(""); setF({ id: r.id, partyType: r.partyType, partyId: String(r.partyType === "indicador" ? r.indicatorId : r.partnerId), product: r.product, pct: num(r.pct, 2), base: r.base, contractRef: r.contractRef ?? "", active: r.active }); }}>Editar</button>}</td>
        </tr>)}
        {!q.data?.rules.length && <tr><td colSpan={8} className="muted">Nenhuma regra cadastrada.</td></tr>}
      </tbody></table></div>
      {f && <form className="card" style={{ marginTop: 12 }} onSubmit={(e) => { e.preventDefault(); setErr(""); const pct = f.pct.trim() === "" ? NaN : parseNum(f.pct); if (!f.partyId) return setErr("Escolha a parte."); if (!(pct >= 0 && pct <= 100)) return setErr("Percentual entre 0 e 100."); save.mutate({ id: f.id, partyType: f.partyType as any, partyId: Number(f.partyId), product: f.product.trim() || "*", pct, base: f.base as any, contractRef: f.contractRef || null, active: f.active }); }}>
        <div className="grid3">
          <Field label="Tipo de parte"><select value={f.partyType} onChange={(e) => setF({ ...f, partyType: e.target.value, partyId: "" })} disabled={!!f.id}><option value="parceiro">Parceiro comercial</option><option value="indicador">Indicador</option></select></Field>
          <Field label="Parte"><select value={f.partyId} onChange={set("partyId")} disabled={!!f.id}><option value="">Escolha…</option>{list.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></Field>
          <Field label="Produto" hint="* para todos. Ex.: Câmbio"><input value={f.product} onChange={set("product")} maxLength={60} /></Field>
          <Field label="Percentual (%)"><input inputMode="decimal" value={f.pct} onChange={set("pct")} /></Field>
          <Field label="Base de cálculo"><select value={f.base} onChange={set("base")}>{Object.entries(bases).map(([k, l]) => <option key={k} value={k}>{l as string}</option>)}</select></Field>
          <Field label="Contrato ou referência (opcional)"><input value={f.contractRef} onChange={set("contractRef")} maxLength={160} /></Field>
          <label className="check"><input type="checkbox" checked={f.active} onChange={(e) => setF({ ...f, active: e.target.checked })} /><span>Ativa</span></label>
        </div>
        {err && <p className="err" role="alert">{err}</p>}
        <div className="row" style={{ marginTop: 12 }}><button className="btn primary sm" disabled={save.isPending}>Salvar</button><button type="button" className="btn sm" onClick={() => setF(null)}>Cancelar</button></div>
      </form>}
    </section>
  );
}

function Referrals({ toast, isMaster }: { toast: (m: string) => void; isMaster: boolean }) {
  const q = trpc.hub.clientsReferral.useQuery(); const parties = trpc.hub.commissionParties.useQuery(); const utils = trpc.useUtils();
  const m = trpc.hub.setClientReferral.useMutation({ onSuccess: () => { utils.hub.clientsReferral.invalidate(); toast("Origem do cliente salva."); }, onError: (e) => toast(errMsg(e)) });
  const [filter, setFilter] = useState("");
  const rows = (q.data ?? []).filter((c) => !filter || c.name.toLowerCase().includes(filter.toLowerCase()));
  return (
    <section style={{ marginTop: 36 }}>
      <h2 className="h3">Quem trouxe cada cliente do hub</h2>
      <p className="muted small">Na liquidação, o fechamento calcula a comissão do indicador e do parceiro ligados ao cliente, pela regra de cada um.{!isMaster && " Só o master altera quem recebe a comissão."}</p>
      <Field label="Buscar cliente" style={{ maxWidth: 320 }}><input value={filter} onChange={(e) => setFilter(e.target.value)} /></Field>
      <div className="tablewrap"><table><thead><tr><th>Cliente</th><th>Indicador</th><th>Parceiro comercial</th></tr></thead><tbody>
        {rows.map((c) => <tr key={c.id}><td><b>{c.name}</b> <span className="muted small">{c.type}</span></td>
          <td><select className="sel" disabled={!isMaster} value={c.indicatorId ?? ""} onChange={(e) => m.mutate({ clientId: c.id, indicatorId: e.target.value ? Number(e.target.value) : null, referralPartnerId: c.referralPartnerId })}><option value="">Nenhum</option>{(parties.data?.indicators ?? []).map((i) => <option key={i.id} value={i.id}>{i.name}</option>)}</select></td>
          <td><select className="sel" disabled={!isMaster} value={c.referralPartnerId ?? ""} onChange={(e) => m.mutate({ clientId: c.id, indicatorId: c.indicatorId, referralPartnerId: e.target.value ? Number(e.target.value) : null })}><option value="">Nenhum</option>{(parties.data?.partners ?? []).map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></td></tr>)}
        {!rows.length && <tr><td colSpan={3} className="muted">Nenhum cliente.</td></tr>}
      </tbody></table></div>
    </section>
  );
}
