import { Link } from "wouter";
import { trpc } from "../../lib/trpc";
import { STAGES, SERVICE_BY_KEY } from "@shared/catalog";
import { brl } from "@shared/format";

/** Operação do site: funil das demandas, faturamento e comissões. Aparece no topo do Dashboard Gestão. */
export default function Dashboard({ embedded = false }: { embedded?: boolean }) {
  const q = trpc.admin.dashboard.useQuery();
  const d = q.data;
  if (!d) return <p className="muted">Carregando…</p>;
  const max = Math.max(1, ...d.monthly.map((m: any) => m.net));
  const smax = Math.max(1, ...d.byService.map((s: any) => s.n));
  return (
    <>
      {embedded ? <div className="row between"><div><h2>Operação do site</h2><p className="muted">Demandas, fechamentos e comissões registrados no Hub.</p></div></div> : <><h1>Painel do hub</h1><p className="sub">Visão geral do funil, dos fechamentos e das comissões.</p></>}
      <div className="kpis">
        <div className="kpi"><span className="v">{d.demands}</span><span className="l">Demandas no total</span></div>
        <div className="kpi"><span className="v">{brl(d.pipelineAmount)}</span><span className="l">Volume pedido nas demandas</span></div>
        <div className="kpi"><span className="v">{brl(d.net)}</span><span className="l">Margem antes das comissões ({d.closings} fechamentos)</span></div>
        <div className="kpi"><span className="v">{brl(d.resultAfterCommissions)}</span><span className="l">Resultado após comissões</span></div>
        <div className="kpi"><span className="v">{brl(d.commissionsDue.value)}</span><span className="l">Comissões a pagar ({d.commissionsDue.n})</span></div>
      </div>
      <div className="grid2" style={{ alignItems: "start" }}>
        <div className="card"><h3>Funil por etapa</h3>
          {STAGES.map((s) => { const n = d.counts.find((c: any) => c.stage === s.key)?.n ?? 0; return <div className="hbar" key={s.key}><span>{s.label}</span><i style={{ width: `${(n / Math.max(1, d.demands)) * 100}%`, minWidth: n ? 6 : 0 }} /><b className="num right">{n}</b></div>; })}
          <p style={{ margin: "12px 0 0" }}><Link href="/admin/crm/pipeline?v=site">Abrir demandas no Pipeline</Link></p></div>
        <div className="card"><h3>Demandas por serviço</h3>
          {d.byService.length === 0 && <p className="muted">Sem dados.</p>}
          {d.byService.map((s: any) => <div className="hbar" key={s.service}><span>{SERVICE_BY_KEY[s.service as keyof typeof SERVICE_BY_KEY]?.label ?? s.service}</span><i style={{ width: `${(s.n / smax) * 100}%`, background: "var(--navy-800)" }} /><b className="num right">{s.n}</b></div>)}</div>
      </div>
      <div className="card" style={{ marginTop: 16 }}><h3>Margem por mês (antes das comissões)</h3>
        {d.monthly.length === 0 ? <p className="muted">Sem fechamentos registrados.</p> : <div className="bars" role="img" aria-label="Margem mensal antes das comissões">{d.monthly.map((m: any) => <div className="b" key={m.month}><span className="num">{brl(m.net).replace(/\s/g, " ")}</span><i style={{ height: `${(m.net / max) * 100}px` }} /><span>{m.month.slice(5)}/{m.month.slice(2, 4)}</span></div>)}</div>}</div>
      <p className="small muted" style={{ marginTop: 16 }}>Indicadores: {d.indicators.a} ativo(s), {d.indicators.n} aguardando aprovação.</p>
    </>
  );
}
