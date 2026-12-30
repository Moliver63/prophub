import { useState } from "react";
import { trpc, errMsg } from "../../lib/trpc";
import { Button, useToast } from "../../components/ui";
import {
  COMMISSION_SPLITS, DISTRIBUTION, SCORECARD_WEIGHTS, RATINGS, GOVERNANCE, BANDS, PARTNERSHIP_SOURCE,
  bandCounts, partnerFlags, share3, capitalTotal, type RatingTable, type CapitalTable,
} from "@shared/partnership";
import { brand } from "@shared/brand";

const pct = (v: number | null | undefined, d = 2) => (v == null ? "—" : `${v.toLocaleString("pt-BR", { minimumFractionDigits: d, maximumFractionDigits: d })}%`);
const when = (iso?: string) => (iso ? new Date(iso).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" }) : "");

/** Modelo do partnership (regras fixas) e as duas tabelas de pessoas, coladas pelo Master. Só o Master abre. */
export default function Partnership() {
  const toast = useToast();
  const q = trpc.partnership.get.useQuery();
  return (
    <div>
      <h1 className="h2">Partnership</h1>
      <p className="muted small">Regras do modelo de sociedade do Grupo, histórico de ratings do scorecard e composição acionária da Holding. Uso interno, só o perfil Master vê esta aba. Fonte das regras: {PARTNERSHIP_SOURCE}.</p>
      <Model />
      {q.isLoading ? <p className="muted">Carregando…</p> : <>
        <Ratings data={q.data?.ratings} toast={toast.show} />
        <Capital data={q.data?.capital} toast={toast.show} />
      </>}
      <section className="card" style={{ marginTop: 24 }}>
        <h2 className="h3" style={{ marginTop: 0 }}>Como o modelo se aplica em cada ciclo</h2>
        <ol className="small">{GOVERNANCE.map((g) => <li key={g.step} style={{ marginBottom: 6 }}><b>{g.step}.</b> {g.what}</li>)}</ol>
      </section>
      {toast.node}
    </div>
  );
}

function Model() {
  return (<>
    <section className="card" style={{ marginTop: 16 }}>
      <h2 className="h3" style={{ marginTop: 0 }}>Comissão por operação</h2>
      <p className="muted small">Parte de quem originou a relação com o cliente, de quem geriu a entrega e do Grupo, por linha de negócio.</p>
      <div className="tablewrap"><table><thead><tr><th>Linha de negócio</th><th className="n">Originador</th><th className="n">Gestor</th><th className="n">{brand.company}</th></tr></thead>
        <tbody>{COMMISSION_SPLITS.map((l) => <tr key={l.key}><th scope="row">{l.label}</th><td className="n">{l.originator}%</td><td className="n">{l.manager}%</td><td className="n">{l.firm}%</td></tr>)}</tbody></table></div>
    </section>
    <div className="grid2" style={{ marginTop: 16 }}>
      <section className="card">
        <h2 className="h3" style={{ marginTop: 0 }}>Distribuição de resultados</h2>
        <ul className="small">
          <li>{DISTRIBUTION.monthly}</li>
          <li>{DISTRIBUTION.fixedPay}</li>
          <li>Semestral, em {DISTRIBUTION.semiannual.months.join(" e ")}: {DISTRIBUTION.semiannual.byResult}% conforme o resultado gerado e {DISTRIBUTION.semiannual.byEquity}% conforme a participação no capital.</li>
          <li>Os dividendos pagos são líquidos de imposto.</li>
          <li>{DISTRIBUTION.reserveNote}</li>
        </ul>
      </section>
      <section className="card">
        <h2 className="h3" style={{ marginTop: 0 }}>Scorecard semestral</h2>
        <div className="kpis" style={{ marginBottom: 12 }}>{SCORECARD_WEIGHTS.map((w) => <div key={w.key} className="kpi"><span className="v">{w.weight}%</span><span className="l">{w.label}</span></div>)}</div>
        <p className="muted small" style={{ margin: 0 }}>Os sócios definem os ratings no fechamento do semestre e participam da análise do ano e do orçamento seguinte na primeira quinzena de dezembro.</p>
      </section>
    </div>
    <section className="card" style={{ marginTop: 16 }}>
      <h2 className="h3" style={{ marginTop: 0 }}>Ratings e encaminhamento</h2>
      <div className="tablewrap"><table><thead><tr><th className="n">Rating</th><th>Leitura</th><th>Encaminhamento</th></tr></thead>
        <tbody>{RATINGS.map((r) => <tr key={r.rating}><td className="n"><b>{r.rating}</b></td><td>{r.label}</td><td className="small">{r.action}</td></tr>)}</tbody></table></div>
      <p className="muted small">Ratings 1 e 2 recorrentes tornam o sócio elegível à análise de aumento de participação, com deliberação da maioria dos sócios e formalização da transferência.</p>
    </section>
  </>);
}

/** Caixa para colar a tabela, conferir e gravar. */
function Paste({ table, hint, onSaved, toast, hasData }: { table: "ratings" | "capital"; hint: string; onSaved: () => void; toast: (m: string) => void; hasData: boolean }) {
  const [open, setOpen] = useState(!hasData);
  const [text, setText] = useState("");
  const [check, setCheck] = useState<{ ok: boolean; msg: string; warnings: string[] } | null>(null);
  const preview = trpc.partnership.preview.useMutation({
    onSuccess: (r: any) => setCheck(r.ok
      ? { ok: true, msg: table === "ratings" ? `${r.value.partners.length} sócios em ${r.value.semesters.length} semestres.` : `${r.value.rows.length} acionistas em ${r.value.columns.length} posições.`, warnings: r.warnings }
      : { ok: false, msg: r.error, warnings: [] }),
    onError: (e) => setCheck({ ok: false, msg: errMsg(e), warnings: [] }),
  });
  const save = trpc.partnership.save.useMutation({ onSuccess: () => { setText(""); setCheck(null); setOpen(false); onSaved(); toast("Tabela gravada."); }, onError: (e) => setCheck({ ok: false, msg: errMsg(e), warnings: [] }) });
  if (!open) return <button type="button" className="btn sm" onClick={() => setOpen(true)}>Colar tabela atualizada</button>;
  return (
    <div className="card" style={{ marginTop: 12 }}>
      <label className="small" htmlFor={`paste-${table}`}><b>Cole a tabela</b> <span className="muted">{hint}</span></label>
      <textarea id={`paste-${table}`} rows={8} value={text} onChange={(e) => { setText(e.target.value); setCheck(null); }} style={{ width: "100%", fontFamily: "ui-monospace, monospace", fontSize: 13, marginTop: 6 }} spellCheck={false} />
      {check && <p className={check.ok ? "small" : "err"} role="status">{check.msg}{check.warnings.map((w) => <span key={w} className="muted" style={{ display: "block" }}>{w}</span>)}</p>}
      <div className="row" style={{ gap: 8, marginTop: 8 }}>
        <Button type="button" className="btn sm" loading={preview.isPending} disabled={!text.trim()} onClick={() => preview.mutate({ table, text })}>Conferir</Button>
        <Button type="button" className="btn sm primary" loading={save.isPending} disabled={!check?.ok} onClick={() => save.mutate({ table, text })}>Gravar</Button>
        {hasData && <button type="button" className="btn sm ghost" onClick={() => { setOpen(false); setText(""); setCheck(null); }}>Cancelar</button>}
      </div>
    </div>
  );
}

function Ratings({ data, toast }: { data?: RatingTable & { updatedAt?: string; updatedBy?: string }; toast: (m: string) => void }) {
  const utils = trpc.useUtils();
  const counts = data ? bandCounts(data) : [];
  const last = data ? data.semesters.length - 1 : -1;
  const s3 = data && last >= 0 ? share3(data, last) : null;
  const flagged = data ? data.partners.map((p) => ({ name: p.name, flags: partnerFlags(p.ratings, data.semesters) })).filter((x) => x.flags.length) : [];
  return (
    <section style={{ marginTop: 24 }}>
      <div className="row between"><h2 className="h3" style={{ margin: 0 }}>Histórico de ratings</h2>{data?.updatedAt && <span className="muted small">Gravado em {when(data.updatedAt)} por {data.updatedBy}</span>}</div>
      {!data && <p className="muted small">Nenhum histórico gravado ainda.</p>}
      {data && <>
        <div className="tablewrap"><table><thead><tr><th>Sócio</th>{data.semesters.map((s) => <th key={s} className="n">{s}</th>)}</tr></thead>
          <tbody>{data.partners.map((p) => <tr key={p.name}><th scope="row">{p.name}</th>{p.ratings.map((r, j) => <td key={j} className="n">{r ?? <span className="muted">—</span>}</td>)}</tr>)}</tbody></table></div>
        <h3 className="h3" style={{ fontSize: 16, marginTop: 16 }}>Sócios por faixa</h3>
        <p className="muted small">Contagem feita a partir da tabela acima.{s3 != null && ` No ${data.semesters[last]}, ${Math.round(s3 * 100)}% dos sócios avaliados estão no rating 3; o modelo espera cerca de 60%.`}</p>
        <div className="tablewrap"><table><thead><tr><th>Faixa</th>{counts.map((c) => <th key={c.semester} className="n">{c.semester}</th>)}</tr></thead>
          <tbody>{BANDS.map((b) => <tr key={b.key}><th scope="row">{b.label}</th>{counts.map((c) => <td key={c.semester} className="n">{c.bands[b.key]}</td>)}</tr>)}</tbody>
          <tfoot><tr><th scope="row">Total com registro</th>{counts.map((c) => <td key={c.semester} className="n">{c.total}</td>)}</tr></tfoot></table></div>
        {flagged.length > 0 && <div className="card" style={{ marginTop: 12 }}><h3 className="h3" style={{ fontSize: 16, marginTop: 0 }}>Pontos de atenção pelas regras do scorecard</h3>
          <ul className="small">{flagged.map((x) => <li key={x.name}><b>{x.name}:</b> {x.flags.map((f) => f.text).join(" ")}</li>)}</ul>
          <p className="muted small" style={{ marginBottom: 0 }}>Os alertas só aplicam as regras do modelo. A decisão sobre rating, participação ou saída é dos sócios.</p></div>}
      </>}
      <div style={{ marginTop: 12 }}><Paste table="ratings" hasData={!!data} toast={toast} onSaved={() => utils.partnership.get.invalidate()} hint="Primeira linha: título e semestres (2S2023, 1S2024…). Depois, uma linha por sócio. NA ou vazio = sem registro. Dá para copiar direto da tabela do PowerPoint ou do Excel." /></div>
    </section>
  );
}

function Capital({ data, toast }: { data?: CapitalTable & { updatedAt?: string; updatedBy?: string }; toast: (m: string) => void }) {
  const utils = trpc.useUtils();
  return (
    <section style={{ marginTop: 24 }}>
      <div className="row between"><h2 className="h3" style={{ margin: 0 }}>Composição acionária da Holding</h2>{data?.updatedAt && <span className="muted small">Gravado em {when(data.updatedAt)} por {data.updatedBy}</span>}</div>
      {!data && <p className="muted small">Nenhuma composição gravada ainda.</p>}
      {data && <div className="tablewrap"><table><thead><tr><th>Acionista</th>{data.columns.map((c) => <th key={c} className="n">{c}</th>)}{data.columns.length === 2 && <th className="n">Variação</th>}</tr></thead>
        <tbody>{data.rows.map((r) => <tr key={r.holder}><th scope="row">{r.holder}</th>{r.values.map((v, j) => <td key={j} className="n">{pct(v)}</td>)}
          {data.columns.length === 2 && <td className="n">{(() => { const d = (r.values[1] ?? 0) - (r.values[0] ?? 0); return Math.abs(d) < 0.005 ? "—" : `${d > 0 ? "+" : ""}${d.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} p.p.`; })()}</td>}</tr>)}</tbody>
        <tfoot><tr><th scope="row">Total</th>{data.columns.map((c, j) => <td key={c} className="n">{pct(capitalTotal(data.rows, j))}</td>)}{data.columns.length === 2 && <td />}</tr></tfoot></table></div>}
      <div style={{ marginTop: 12 }}><Paste table="capital" hasData={!!data} toast={toast} onSaved={() => utils.partnership.get.invalidate()} hint="Primeira linha: Acionista e as posições (ex.: Posição anterior, Desenho de dez/2026). Percentuais como 69,89%. Traço = ausente. A linha Total é recalculada." /></div>
    </section>
  );
}
