import { useLayers } from "../../lib/layers";
import { NO_PICK, matchesPick, pipeLayer, pipeOptions, type PipeLayer, type PipePick } from "@shared/layers";
import { useId, useMemo, useRef, useState } from "react";
import { Link, useLocation } from "wouter";
import { trpc, errMsg } from "../../lib/trpc";
import { brl, dateBR, fx } from "@shared/format";
import { SHEET_KINDS } from "@shared/crmsheet";
import { siteLink, type EditableKind } from "@shared/crmsync";
import { CrmEditor, SourceTag } from "./CrmEditor";
import { usePartnerMail } from "./PartnerMail";
import { PIPE_STAGES, pipeWorkflowStage, pipeMatchesStatus, isDate, monthLabel, FINANCE_METRICS, financeAggregate, goalRows, goalTotals, scorecardRating, type GoalArea } from "@shared/crmview";
import { brand } from "@shared/brand";

type Rec = { id: number; ref: string; line: number | null; name: string | null; data: Record<string, any>; source?: string; manualKeys?: string[]; updatedBy?: string | null; updatedAt?: string | Date | null };
/** Criar e editar registros num tipo da planilha. `edit(rec)` abre o formulário; `newBtn` vai no cabeçalho da aba. */
function useEditor(kind: EditableKind) {
  const me = trpc.auth.me.useQuery();
  const [state, setState] = useState<{ rec: Rec | null } | null>(null);
  const node = state && <CrmEditor kind={kind} rec={state.rec} master={me.data?.role === "master"} onClose={() => setState(null)} />;
  const newBtn = <button type="button" className="btn primary sm" onClick={() => setState({ rec: null })}>Novo</button>;
  return { node, newBtn, edit: (rec: Rec) => setState({ rec }) };
}
const Head = ({ title, children }: { title: string; children: React.ReactNode }) => <div className="row between"><h2>{title}</h2>{children}</div>;
const nf = (v: unknown, d = 0) => typeof v === "number" && Number.isFinite(v) ? new Intl.NumberFormat("pt-BR", { minimumFractionDigits: d, maximumFractionDigits: d }).format(v) : "—";
const money = (v: unknown) => typeof v === "number" && Number.isFinite(v) ? brl(v) : "—";
const day = (v: unknown) => isDate(v) ? dateBR(v.slice(0, 10) + "T12:00:00") : v ? String(v) : "—";
const pct = (v: unknown) => typeof v === "number" ? nf(v * 100, 2) + "%" : "—";
const PAGE = 50;
const TITLES: Record<string, string> = { dashboard: "Dashboard Gestão", clientes: "Base de Clientes", pipeline: "Pipeline", cambio: "Câmbios Fechados", outras: "Demais operações", mfo: "MFO Clientes", financeiro: "Financeiro", parceiros: "Parceiros", leads: "Leads", importar: "Base e revisão" };


export default function Crm({ canImport }: { canImport: boolean }) {
  const [loc] = useLocation();
  const tab = loc.split("/")[3] || "dashboard";
  const ov = trpc.crm.overview.useQuery();
  const total = Object.values(ov.data?.counts ?? {}).reduce((s, n) => s + n, 0);
  return (
    <div className="crm">
      {/* Nas abas cujo cartão já traz o mesmo título, o h1 fica só para leitores de tela. */}
      <div className="row between"><div><h1 className={tab === "dashboard" || tab === "importar" ? undefined : "sr-only"}>{TITLES[tab] ?? "Base CRM"}</h1>{(tab === "dashboard" || tab === "importar") && <p className="sub">{ov.data?.last ? `Base importada de ${ov.data.last.source} em ${dateBR(ov.data.last.at)}.` : "Nenhuma base importada ainda."}</p>}</div></div>
      {ov.isSuccess && total === 0 && tab === "dashboard" ? <div className="card"><h2>Sem dados</h2><p className="muted">{canImport ? <>Importe o arquivo do CRM em <Link href="/admin/crm/importar">Importar base</Link>.</> : "Peça ao Master para importar a base ou liberar a importação para você."}</p></div> : <TabBody tab={tab} canImport={canImport} counts={ov.data?.counts ?? {}} />}
    </div>
  );
}

function TabBody({ tab, canImport, counts }: { tab: string; canImport: boolean; counts: Record<string, number> }) {
  switch (tab) {
    case "clientes": return <Clientes />;
    case "pipeline": return <Pipeline />;
    case "cambio": return <Cambio />;
    case "outras": return <Outras />;
    case "mfo": return <Mfo />;
    case "financeiro": return <Financeiro />;
    case "parceiros": return <Parceiros />;
    case "leads": return <Leads />;
    case "importar": return canImport ? <Importar counts={counts} /> : <div className="card"><h2>Importar base</h2><p className="muted">Você não tem permissão para importar. Peça ao Master em Equipe e acessos.</p></div>;
    default: return <Metas />;
  }
}

/* ---------- peças comuns ---------- */
function useRecs(kind: any, q: string, filters: Record<string, string>, page: number, extra: { from?: string; to?: string; dated?: "yes" | "no" } = {}, limit = PAGE) {
  const clean = Object.fromEntries(Object.entries(filters).filter(([, v]) => v)) as any;
  return trpc.crm.list.useQuery({ kind, q: q || undefined, filters: clean, from: extra.from || undefined, to: extra.to || undefined, dated: extra.dated, offset: page * limit, limit }, { placeholderData: (p) => p });
}
function Facet({ kind, k, label, value, onChange }: { kind: any; k: any; label: string; value: string; onChange: (v: string) => void }) {
  const f = trpc.crm.facets.useQuery({ kind, key: k });
  return <label>{label}<select value={value} onChange={(e) => onChange(e.target.value)}><option value="">Todos</option>{(f.data ?? []).map((v) => <option key={v}>{v}</option>)}</select></label>;
}
function Pager({ total, page, set, limit = PAGE }: { total: number; page: number; set: (p: number) => void; limit?: number }) {
  const pages = Math.max(1, Math.ceil(total / limit));
  return <div className="row between pager"><span className="small muted">{nf(total)} registros · página {page + 1} de {pages}</span><span className="row"><button className="btn" disabled={page === 0} onClick={() => set(page - 1)}>Anterior</button><button className="btn" disabled={page + 1 >= pages} onClick={() => set(page + 1)}>Próxima</button></span></div>;
}
const Search = ({ q, set, ph }: { q: string; set: (v: string) => void; ph: string }) => <label>Busca<input className="control" value={q} placeholder={ph} onChange={(e) => set(e.target.value)} /></label>;
const Metric = ({ label, v }: { label: string; v: React.ReactNode }) => <div className="kpi"><span className="v">{v}</span><span className="l">{label}</span></div>;
const Empty = ({ t = "Nada encontrado para este filtro." }) => <p className="empty">{t}</p>;
function useFilters<T extends Record<string, string>>(init: T) {
  const [f, setF] = useState(init); const [page, setPage] = useState(0);
  return { f, page, setPage, set: (k: keyof T, v: string) => { setF({ ...f, [k]: v }); setPage(0); } };
}

/* ---------- Metas e resultados ---------- */
function Metas() {
  const d = trpc.crm.dataset.useQuery({ key: "dashboard" }); const s = trpc.crm.dataset.useQuery({ key: "scorecard" });
  const areas = (d.data?.payload ?? []) as GoalArea[];
  const years = [...new Set(areas.flatMap((a) => Object.keys(a.years ?? {})))].sort().reverse();
  const [year, setYear] = useState("");
  const y = year || years.find((x) => x === "2026") || years[0] || "";
  const rows = goalRows(areas, y); const t = goalTotals(rows);
  const hit = rows.filter((r) => r.attainment != null && r.attainment >= 1).length, comparable = rows.filter((r) => r.attainment != null);
  const scale = Math.max(1.1, ...comparable.map((r) => r.attainment!));
  const sc = (s.data?.payload ?? []) as { name: string; values: (number | null)[] }[];
  if (!areas.length) return <Empty t="Sem metas importadas." />;
  return (<>
    <section className="card"><div className="row between"><div><h2>Resultados e metas</h2><p className="muted">Resultado registrado de cada área frente à meta anual da planilha METAS.</p></div><label>Ano<select value={y} onChange={(e) => setYear(e.target.value)}>{years.map((v) => <option key={v}>{v}</option>)}</select></label></div></section>
    <div className="kpis"><Metric label="Meta anual total" v={money(t.target)} /><Metric label="Resultado total informado" v={money(t.actual)} /><Metric label="Percentual da meta total" v={pct(t.attainment)} /><Metric label="Resultado − meta total" v={money(t.difference)} /></div>
    <div className="kpis"><Metric label="Áreas acompanhadas" v={rows.length} /><Metric label="Metas atingidas no período informado" v={`${hit} de ${comparable.length}`} /><Metric label="Áreas sem comparação com a meta" v={rows.length - comparable.length} /></div>
    {y === "2026" && sc.length > 0 && <section className="card"><h3>Scorecard dos sócios em 2026</h3><p className="muted small">Rating 4 abaixo de 80%. Rating 3 de 80% a 100%. Rating 2 acima de 100%. Rating 1 acima de 100% no scorecard e com pelo menos 100% em Demais áreas. O traço indica célula sem valor. Ratings 5 e 6, histórico por semestre e regras de permanência ficam na aba Partnership, só do Master.</p>
      <div className="tablewrap"><table><thead><tr><th>Sócio</th><th className="n">Scorecard</th><th className="n">Rating 2026</th><th className="n">Sua área</th><th className="n">Demais áreas</th><th className="n">Gestão</th></tr></thead><tbody>{sc.map(({ name, values: [score, , own, other, mgmt] }) => <tr key={name}><th scope="row">{name}</th><td className="n"><b>{pct(score)}</b></td><td className="n">{nf(scorecardRating(score, other))}</td><td className="n">{pct(own)}</td><td className="n">{pct(other)}</td><td className="n">{pct(mgmt)}</td></tr>)}</tbody></table></div></section>}
    <section className="card"><h3>Desempenho por área em {y}</h3><p className="muted small">Valores em reais. O traço nas barras marca 100% da meta anual.</p>
      <div className="tablewrap"><table><thead><tr><th>Área</th><th className="n">Meta anual</th><th className="n">Resultado informado</th><th>Período do resultado</th><th>% da meta</th><th className="n">Resultado − meta</th></tr></thead><tbody>
        {rows.map((r) => <tr key={r.area}><th scope="row">{r.area}</th><td className="n">{typeof r.target === "number" ? money(r.target) : "Sem meta informada"}{typeof r.target === "number" && r.target <= 0 && <span className="sub">Sem meta positiva</span>}</td><td className="n">{typeof r.actual === "number" ? money(r.actual) : "Sem resultado informado"}</td><td>{r.period || "—"}</td>
          <td><span className="goals-ratio">{pct(r.attainment)}</span>{r.attainment != null && <span aria-hidden className={`goals-track${r.attainment >= 1 ? " hit" : ""}`} style={{ ["--target" as any]: `${100 / scale}%` }}><span className="goals-fill" style={{ width: `${100 * Math.max(0, r.attainment) / scale}%` }} /></span>}</td>
          <td className={`n ${(r.difference ?? 0) > 0 ? "gain" : (r.difference ?? 0) < 0 ? "gap" : ""}`}>{r.difference == null ? "—" : money(r.difference)}</td></tr>)}
      </tbody><tfoot><tr><th scope="row">Total das áreas</th><td className="n">{money(t.target)}</td><td className="n">{money(t.actual)}</td><td colSpan={2} /><td className="n">{money(t.difference)}</td></tr></tfoot></table></div>
      <details className="summary"><summary>Fonte e critérios de comparação</summary><p className="small muted">{d.data?.source}, aba METAS. O percentual e a diferença são calculados quando existe resultado e uma meta maior que zero.</p><div className="tablewrap"><table><thead><tr><th>Área</th><th>Bloco de origem</th><th>Célula da meta</th><th>Célula do resultado</th></tr></thead><tbody>{rows.map((r) => <tr key={r.area}><th scope="row">{r.area}</th><td>{r.block}</td><td>{r.refs?.[0]}</td><td>{r.refs?.[1]}</td></tr>)}</tbody></table></div></details></section>
  </>);
}

/* ---------- Base de clientes ---------- */
function Clientes() {
  const { f, page, setPage, set } = useFilters({ q: "", status: "", type: "" });
  const r = useRecs("client", f.q, { status: f.status, type: f.type }, page);
  const [open, setOpen] = useState<Rec | null>(null); const ed = useEditor("client");
  return (<section className="card"><Head title="Base de clientes">{ed.newBtn}</Head><p className="muted">Cadastro {brand.short} na ordem da planilha. Quem fecha negócio pelo site entra aqui automaticamente. Clique em um cliente para ver todos os campos e editar.</p>
    <div className="tools"><Search q={f.q} set={(v) => set("q", v)} ph="Nome, documento, e-mail ou responsável" /><Facet kind="client" k="status" label="Status" value={f.status} onChange={(v) => set("status", v)} /><Facet kind="client" k="type" label="Tipo" value={f.type} onChange={(v) => set("type", v)} /></div>
    <div className="tablewrap"><table><thead><tr><th>Cliente</th><th>Grupo / atuação</th><th>Responsável</th><th>Contato</th><th>Operado</th><th>Banco</th><th>Status</th></tr></thead><tbody>
      {(r.data?.rows ?? []).map((c) => { const d = c.data; return <tr key={c.id}><td className="name"><button className="linkbtn" onClick={() => setOpen(c)}><b>{d.name}</b></button><SourceTag r={c} /><span className="sub">{d.doc || "sem documento"}{c.line != null && ` · linha ${c.line}`}</span></td><td>{d.group || "—"}<span className="sub">{d.activity || ""}</span></td><td>{d.commercial || d.internal || "—"}<span className="sub">{[d.finder && "Indicador: " + d.finder, d.advisor && "Assessor: " + d.advisor].filter(Boolean).join(" · ")}</span></td><td>{d.contact || "—"}<span className="sub">{[d.phone, d.email].filter(Boolean).join(" · ")}</span></td><td>{d.operated || "—"}</td><td>{d.bank || d.bank2 || "—"}<span className="sub">{d.account}</span></td><td>{d.status ? <span className={`pill ${/aprov/i.test(d.status) ? "ok" : "warn"}`}>{d.status}</span> : "—"}</td></tr>; })}
    </tbody></table></div>{r.data && !r.data.rows.length && <Empty />}<Pager total={r.data?.total ?? 0} page={page} set={setPage} />
    {ed.node}
    {open && <Detail title={open.name ?? ""} rec={open} onEdit={() => { ed.edit(open); setOpen(null); }} onClose={() => setOpen(null)} rows={[["Documento", open.data.doc], ["Grupo econômico", open.data.group], ["Atuação", open.data.activity], ["Comercial", open.data.commercial], ["Interno", open.data.internal], ["Indicador", open.data.finder], ["Assessor", open.data.advisor], ["Contato", open.data.contact], ["Celular", open.data.phone], ["E-mail", open.data.email], ["Produto já operado", open.data.operated], ["Banco", open.data.bank], ["Banco (2)", open.data.bank2], ["Conta", open.data.account], ["Produto", open.data.product], ["IBAN", open.data.iban], ["Status", open.data.status], ["Renovação da linha", open.data.renewal], ["Renovação da linha (2)", open.data.renewal2], ["Data de aprovação", open.data.approvedOn], ["Observações de contato comercial", open.data.notes]]} />}
  </section>);
}
function Detail({ title, rows, onClose, rec, onEdit }: { title: string; rows: [string, unknown][]; onClose: () => void; rec?: Rec; onEdit?: () => void }) {
  const link = rec ? siteLink(rec.ref) : null;
  return <div className="crm-modal" role="dialog" aria-modal="true" aria-label={title} onClick={onClose}><div className="card" onClick={(e) => e.stopPropagation()}><div className="row between"><h2>{title}{rec && <SourceTag r={rec} />}</h2><span className="row">{link && <Link href={link} className="btn">Abrir no hub</Link>}{onEdit && <button className="btn primary" onClick={onEdit}>Editar</button>}<button className="btn" onClick={onClose} autoFocus>Fechar</button></span></div>
    <dl className="crm-dl">{rows.filter(([, v]) => v != null && v !== "").map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{String(v)}</dd></div>)}</dl></div></div>;
}

/* ---------- Pipeline: filtros por camada ---------- */
function PipeLayers({ all, pick, set }: { all: PipeLayer[]; pick: PipePick; set: (k: PipePick) => void }) {
  const o = useMemo(() => pipeOptions(all, pick), [all, pick]);
  const btn = (key: string, on: boolean, label: string, n: number, to: PipePick) => <button key={key} type="button" aria-pressed={on} className={`btn ${on ? "dark" : ""}`} onClick={() => set(to)}>{label} <span className="pipe-count">{n}</span></button>;
  const person = (k: PipePick["person"], label: string, n: number) => btn(k || "all", pick.person === k, label, n, { person: k, family: "", product: "" });
  return <div className="pipe-layers">
    <div className="pipe-areas" role="group" aria-label="Pessoa">{person("", "Todas", o.people.all)}{person("PF", "Pessoa física", o.people.PF)}{person("PJ", "Pessoa jurídica", o.people.PJ)}{person("sem", "Não informada", o.people.sem)}</div>
    <div className="pipe-areas" role="group" aria-label="Família">{btn("all", !pick.family, "Todas as famílias", o.inPerson, { ...pick, family: "", product: "" })}{o.families.map((f) => btn(f.key, pick.family === f.key, f.label, f.n, { ...pick, family: f.key, product: "" }))}</div>
    {pick.family && o.products.length > 1 && <label className="pipe-product">Produto<select value={pick.product} onChange={(e) => set({ ...pick, product: e.target.value })}><option value="">Todos</option>{o.products.map((x) => <option key={x.key} value={x.key}>{x.label} ({x.n})</option>)}</select></label>}
  </div>;
}

/* ---------- Pipeline ---------- */
function Pipeline() {
  const [q, setQ] = useState(""); const [area, setArea] = useState(""); const [status, setStatus] = useState("open"); const [mode, setMode] = useState<"board" | "list">("board");
  const layers = useLayers(); const [pick, setPick] = useState<PipePick>(NO_PICK);
  const all = trpc.crm.list.useQuery({ kind: "pipe", q: q || undefined, offset: 0, limit: 500 }); const more = trpc.crm.list.useQuery({ kind: "pipe", q: q || undefined, offset: 500, limit: 500 });
  const [open, setOpen] = useState<Rec | null>(null); const ed = useEditor("pipe");
  const recs = [...(all.data?.rows ?? []), ...(more.data?.rows ?? [])] as Rec[];
  const areas = useMemo(() => { const m = new Map<string, number>(); recs.forEach((r) => m.set(r.data.area, (m.get(r.data.area) ?? 0) + 1)); return [...m]; }, [recs.length]);
  const people = trpc.crm.pipePeople.useQuery(undefined, { enabled: layers.on });
  const layerOf = useMemo(() => new Map(layers.on ? recs.map((r) => [r.id, pipeLayer(r.data, people.data?.[r.id] ?? null)] as const) : []), [layers.on, all.data, more.data, people.data]);
  const layerList = useMemo(() => [...layerOf.values()], [layerOf]);
  const rows = recs.filter((r) => (layers.on ? matchesPick(layerOf.get(r.id)!, pick) : !area || r.data.area === area) && pipeMatchesStatus(r.data, status));
  const stages = status === "closed" ? ["Encerrado / declinado"] : status === "all" ? PIPE_STAGES : PIPE_STAGES.slice(0, -1);
  const amount = (d: any) => typeof d.value === "number" ? (d.currency ? `${d.currency} ${typeof d.value === "number" ? fx(d.value, d.currency) : ""}` : d.area === "Câmbio" ? nf(d.value, 2) : money(d.value)) : d.value;
  return (<section className="card crm-pipe"><div className="row between"><h2>Pipeline</h2><span className="row">{ed.newBtn}<span className="seg"><button className={mode === "board" ? "on" : ""} aria-pressed={mode === "board"} onClick={() => setMode("board")}>Quadro</button><button className={mode === "list" ? "on" : ""} aria-pressed={mode === "list"} onClick={() => setMode("list")}>Lista</button></span></span></div>
    {layers.on ? <PipeLayers all={layerList} pick={pick} set={setPick} /> : <div className="pipe-areas"><button className={`btn ${!area ? "dark" : ""}`} onClick={() => setArea("")}>Todas <span className="pipe-count">{recs.length}</span></button>{areas.map(([a, n]) => <button key={a} className={`btn ${area === a ? "dark" : ""}`} onClick={() => setArea(a)}>{a} <span className="pipe-count">{n}</span></button>)}</div>}
    <div className="tools"><Search q={q} set={setQ} ph="Cliente, produto ou parceiro" /><label>Situação<select value={status} onChange={(e) => setStatus(e.target.value)}><option value="open">Abertas</option><option value="all">Todas</option><option value="done">Finalizadas</option><option value="closed">Encerradas / declinadas</option></select></label></div>
    <p className="muted small">{rows.length} oportunidades</p>
    {mode === "board" ? <div className="pipe-board">{stages.map((s) => { const items = rows.filter((r) => pipeWorkflowStage(r.data) === s); return <section key={s} className="pipe-lane"><div className="pipe-lane-head"><h3>{s}</h3><span className="pipe-count">{items.length}</span></div>{items.length === 0 ? <p className="pipe-empty">Nenhuma oportunidade.</p> : <ul>{items.map((r) => { const d = r.data; const o = d.origin || d.finder || d.partner; return <li key={r.id}><button className="pipe-card" onClick={() => setOpen(r)}><b>{d.name}<SourceTag r={r} /></b><span>{[d.product, d.area].filter(Boolean).join(" · ")}</span>{o && <span>Originador / Parceiro · {o}</span>}{amount(d) && <span className="pipe-card-value">{amount(d)}</span>}{isDate(d.date) && <time>Entrada em {day(d.date)}</time>}</button></li>; })}</ul>}</section>; })}</div>
      : <div className="tablewrap"><table><thead><tr><th>Cliente</th><th>Área</th><th>Produto</th><th>Entrada</th><th>Etapa</th><th className="n">Valor</th><th>Parceiro</th><th>Responsável</th></tr></thead><tbody>{rows.map((r) => { const d = r.data; return <tr key={r.id}><td className="name"><button className="linkbtn" onClick={() => setOpen(r)}>{d.name}</button><SourceTag r={r} /></td><td>{d.area}{r.line != null && <span className="sub">linha {r.line}</span>}</td><td>{d.product || "—"}</td><td>{day(d.date)}</td><td>{pipeWorkflowStage(d)}<span className="sub">{d.stage}</span></td><td className="n">{amount(d) || "—"}{typeof d.usd === "number" && <span className="sub">USD {nf(d.usd, 2)}</span>}</td><td>{d.partner || "—"}</td><td>{d.owner || "—"}</td></tr>; })}</tbody></table></div>}
    {ed.node}
    {open && <Detail title={open.data.name} rec={open} onEdit={() => { ed.edit(open); setOpen(null); }} onClose={() => setOpen(null)} rows={[["Área", open.data.area], ["Linha na planilha", open.line], ["Etapa (planilha)", open.data.stage], ["Etapa do workflow", pipeWorkflowStage(open.data)], ["Produto", open.data.product], ["Valor", amount(open.data)], ["Parceiro / instituição", open.data.partner], ["Indicador", open.data.finder], ["Originador", open.data.origin], ["Responsável", open.data.owner], ["Entrada", isDate(open.data.date) ? day(open.data.date) : ""], ["Andamento", open.data.details]]} />}
  </section>);
}

/* ---------- Câmbios fechados ---------- */
function Cambio() {
  const { f, page, setPage, set } = useFilters({ q: "", year: "", currency: "", side: "", bank: "", from: "", to: "", dated: "yes" });
  const r = useRecs("cambio", f.q, { year: f.year, currency: f.currency, side: f.side, bank: f.bank }, page, { from: f.from, to: f.to, dated: f.dated as "yes" | "no" });
  const ed = useEditor("cambio");
  return (<section className="card"><Head title="Câmbios fechados">{ed.newBtn}</Head><p className="muted">Operações da planilha, do hub de câmbio e dos fechamentos registrados no painel, da mais recente para a mais antiga. Linhas sem data ficam no fim.</p>
    <div className="tools"><Search q={f.q} set={(v) => set("q", v)} ph="Cliente, banco ou originador" /><Facet kind="cambio" k="year" label="Ano" value={f.year} onChange={(v) => set("year", v)} /><Facet kind="cambio" k="currency" label="Moeda" value={f.currency} onChange={(v) => set("currency", v)} /><Facet kind="cambio" k="side" label="Tipo" value={f.side} onChange={(v) => set("side", v)} /><Facet kind="cambio" k="bank" label="Banco" value={f.bank} onChange={(v) => set("bank", v)} />
      <label>Situação<select value={f.dated} onChange={(e) => set("dated", e.target.value)}><option value="yes">Fechados (com data)</option><option value="no">Pipe e sem data</option></select></label><label>De<input type="date" value={f.from} onChange={(e) => set("from", e.target.value)} /></label><label>Até<input type="date" value={f.to} onChange={(e) => set("to", e.target.value)} /></label></div>
    <div className="kpis"><Metric label="Operações no filtro" v={nf(r.data?.total)} /><Metric label="Volume em R$" v={money(r.data?.sums?.total)} /><Metric label="Receita líquida" v={money(r.data?.sums?.net)} /></div>
    <div className="tablewrap"><table><thead><tr><th>Data</th><th>Cliente</th><th>Banco / originador</th><th>Tipo</th><th>Moeda</th><th className="n">Quantidade</th><th className="n">Tx fechamento</th><th className="n">Tx cobertura</th><th className="n">Total (R$)</th><th className="n">Receita líquida</th></tr></thead><tbody>
      {(r.data?.rows ?? []).map((x) => { const d = x.data; return <tr key={x.id}><td className="nowrap">{day(d.date)}{x.line != null && <span className="sub">linha {x.line}</span>}</td><td className="name"><button className="linkbtn" onClick={() => ed.edit(x)}>{d.name}</button><SourceTag r={x} /></td><td>{d.bank || "—"}<span className="sub">{d.origin}</span></td><td>{d.side || "—"}</td><td>{d.currency || "—"}</td><td className="n">{typeof d.quantity === "number" ? fx(d.quantity, d.currency || "BRL") : "—"}</td><td className="n">{nf(d.rate, 4)}</td><td className="n">{nf(d.coverage, 4)}</td><td className="n">{money(d.total)}</td><td className="n">{money(d.net)}</td></tr>; })}
    </tbody></table></div>{r.data && !r.data.rows.length && <Empty />}<Pager total={r.data?.total ?? 0} page={page} set={setPage} />{ed.node}</section>);
}

/* ---------- Demais operações ---------- */
function Outras() {
  const { f, page, setPage, set } = useFilters({ q: "", product: "", year: "", origin: "" });
  const r = useRecs("other", f.q, { product: f.product, year: f.year, origin: f.origin }, page);
  const ed = useEditor("other");
  return (<section className="card"><Head title="Demais operações">{ed.newBtn}</Head><p className="muted">Corban, consultoria, seguros e outras linhas fora do câmbio. Datas como PIPE ou FECHADO vêm assim da planilha.</p>
    <div className="tools"><Search q={f.q} set={(v) => set("q", v)} ph="Cliente, empresa, banco ou originador" /><Facet kind="other" k="product" label="Produto" value={f.product} onChange={(v) => set("product", v)} /><Facet kind="other" k="year" label="Ano" value={f.year} onChange={(v) => set("year", v)} /><Facet kind="other" k="origin" label="Originador" value={f.origin} onChange={(v) => set("origin", v)} /></div>
    <div className="kpis"><Metric label="Operações no filtro" v={nf(r.data?.total)} /><Metric label="Receita bruta" v={money(r.data?.sums?.gross)} /><Metric label="Receita líquida" v={money(r.data?.sums?.net)} /></div>
    <div className="tablewrap"><table><thead><tr><th>Data de referência</th><th>Cliente</th><th>Produto</th><th>Empresa / banco</th><th>Originador</th><th className="n">Quantidade</th><th className="n">Receita bruta</th><th className="n">Receita líquida</th><th>Situação</th></tr></thead><tbody>
      {(r.data?.rows ?? []).map((x) => { const d = x.data; const dated = isDate(d.date); const st = dated ? (d.date > new Date().toISOString().slice(0, 10) ? "Data futura" : "Com data") : /^pipe$/i.test(d.date) ? "Pipeline" : /^fechado$/i.test(d.date) ? "Fechado sem data" : "A conferir"; return <tr key={x.id}><td className="nowrap">{day(d.date)}<span className="sub">linha {d.row}</span></td><td className="name"><button className="linkbtn" onClick={() => ed.edit(x)}>{d.name}</button><SourceTag r={x} /></td><td>{d.product}</td><td>{d.company || "—"}<span className="sub">{d.bank}</span></td><td>{d.origin || "—"}</td><td className="n">{typeof d.quantity === "number" ? fx(d.quantity, d.currency || "BRL") : "—"}</td><td className="n">{money(d.gross)}</td><td className="n">{money(d.net)}</td><td><span className={`pill ${st === "Com data" ? "" : "warn"}`}>{st}</span></td></tr>; })}
    </tbody></table></div>{r.data && !r.data.rows.length && <Empty />}<Pager total={r.data?.total ?? 0} page={page} set={setPage} />{ed.node}</section>);
}

/* ---------- MFO clientes ---------- */
function Mfo() {
  const [q, setQ] = useState(""); const p = trpc.crm.positions.useQuery({ q: q || undefined }); const m = trpc.crm.dataset.useQuery({ key: "positionMonths" });
  const months = ((m.data?.payload ?? []) as string[]); const [last, setLast] = useState(12);
  const idx = months.map((_, i) => i).slice(-last);
  const rows = p.data ?? [];
  const totals = idx.map((i) => rows.reduce<number | null>((s, r) => typeof r.values[i] === "number" ? (s ?? 0) + (r.values[i] as number) : s, null));
  const [assets, setAssets] = useState<string | null>(null);
  return (<section className="card crm-sticky"><h2>MFO clientes</h2><p className="muted">Fonte · aba EOP CVM. O total soma as posições dos clientes filtrados por competência.</p>
    <div className="tools"><Search q={q} set={setQ} ph="Cliente ou responsável" /><label>Competências<select value={last} onChange={(e) => setLast(Number(e.target.value))}>{[6, 12, 24, months.length].filter((v, i, a) => v > 0 && a.indexOf(v) === i).map((v) => <option key={v} value={v}>Últimas {v}</option>)}</select></label></div>
    <h3>Posição mensal dos clientes em BRL</h3>
    <div className="tablewrap"><table><thead><tr><th>Cliente</th><th>Originação</th>{idx.map((i) => <th key={i} className="n">{monthLabel(months[i])}</th>)}</tr></thead><tbody>
      {rows.map((r) => <tr key={r.name}><th scope="row">{r.name}<span className="sub"><button className="linkbtn small" onClick={() => setAssets(r.name)}>Ver ativos</button></span></th><td>{r.origins.join(" / ") || "—"}</td>{idx.map((i) => <td key={i} className="n">{typeof r.values[i] === "number" ? nf(r.values[i] as number, 2) : "—"}</td>)}</tr>)}
    </tbody><tfoot><tr><th scope="row">Total do filtro</th><td />{totals.map((t, i) => <td key={i} className="n">{t == null ? "—" : nf(t, 2)}</td>)}</tr></tfoot></table></div>{!rows.length && <Empty t="Nenhuma posição encontrada." />}
    {assets && <MfoAssets name={assets} months={months} idx={idx} onClose={() => setAssets(null)} />}</section>);
}
function MfoAssets({ name, months, idx, onClose }: { name: string; months: string[]; idx: number[]; onClose: () => void }) {
  const r = trpc.crm.list.useQuery({ kind: "position_asset", q: name, offset: 0, limit: 200 });
  const rows = (r.data?.rows ?? []).filter((x) => String(x.data.name).toUpperCase() === name.toUpperCase());
  return <div className="crm-modal" role="dialog" aria-modal="true" onClick={onClose}><div className="card wide" onClick={(e) => e.stopPropagation()}><div className="row between"><h2>Ativos vinculados · {name}</h2><button className="btn" onClick={onClose} autoFocus>Fechar</button></div>
    <div className="tablewrap crm-sticky"><table><thead><tr><th>Ativo</th><th>Classe / fonte</th><th>Código</th>{idx.map((i) => <th key={i} className="n">{monthLabel(months[i])}</th>)}</tr></thead><tbody>{rows.map((x) => <tr key={x.id}><th scope="row">{x.data.asset}<span className="sub">Linha {x.data.line}</span></th><td>{x.data.assetClass || "—"}</td><td>{x.data.code ?? "—"}</td>{idx.map((i) => <td key={i} className="n">{typeof x.data.values[i] === "number" ? nf(x.data.values[i], 2) : "—"}</td>)}</tr>)}</tbody></table></div>{!rows.length && <Empty t="Nenhum ativo vinculado." />}</div></div>;
}

/* ---------- Financeiro ---------- */
function Financeiro() {
  const d = trpc.crm.dataset.useQuery({ key: "finance" });
  const fin = (d.data?.payload ?? {}) as Record<string, { ref: string; records: Record<string, (number | null)[]> }>;
  const entities = Object.keys(fin);
  const months = useMemo(() => [...new Set(entities.flatMap((e) => Object.keys(fin[e].records)))].sort().reverse(), [d.data]);
  const [month, setMonth] = useState(""); const [ent, setEnt] = useState("");
  const m = month || (entities.length ? (fin[entities[0]].ref ?? "").slice(0, 7) : "") || months[0] || "";
  const site = <SiteRevenue />;
  if (!entities.length) return (<section className="card"><h2>Financeiro</h2>{site}<Empty t="Sem dados financeiros importados da planilha." /></section>);
  const list = ent ? [ent] : entities;
  const rows: [string, (number | null)[]][] = list.map((e) => [e, fin[e].records[m] ?? []]);
  const history = Array.from({ length: 36 }, (_, i) => { const [y, mo] = m.split("-").map(Number); const p = new Date(Date.UTC(y, mo - 36 + i, 1)).toISOString().slice(0, 7); return { p, v: FINANCE_METRICS.map((_, k) => financeAggregate(list.map((e) => [e, fin[e].records[p] ?? []] as [string, (number | null)[]]), k)) }; });
  return (<section className="card crm-sticky"><h2>Financeiro</h2><p className="muted">Faturamento, fluxo de caixa, saldo em conta e aplicações por empresa do grupo. O faturamento consolidado não soma a Holding.</p>
    {site}<div className="tools"><label>Empresa<select value={ent} onChange={(e) => setEnt(e.target.value)}><option value="">Todas</option>{entities.map((e) => <option key={e}>{e}</option>)}</select></label><label>Competência<select value={m} onChange={(e) => setMonth(e.target.value)}>{months.map((x) => <option key={x} value={x}>{monthLabel(x)}</option>)}</select></label></div>
    <div className="kpis">{FINANCE_METRICS.map((k, i) => <Metric key={k} label={k} v={money(financeAggregate(rows, i))} />)}</div>
    <div className="tablewrap"><table><thead><tr><th>Empresa</th>{FINANCE_METRICS.map((k) => <th key={k} className="n">{k}</th>)}</tr></thead><tbody>{rows.map(([e, r]) => <tr key={e}><th scope="row">{e}</th>{FINANCE_METRICS.map((_, i) => <td key={i} className={`n ${(r[i] ?? 0) < 0 ? "gap" : ""}`}>{typeof r[i] === "number" ? money(r[i]) : "—"}</td>)}</tr>)}</tbody></table></div>
    <h3>Evolução em 36 meses</h3><div className="finance-charts">{FINANCE_METRICS.map((k, i) => <Chart key={k} title={k} pts={history.map((h) => ({ p: h.p, v: h.v[i] }))} />)}</div></section>);
}
/** Fechamentos lançados no site e liquidações do hub, por mês. Vem direto dos fechamentos, sem depender da planilha. */
function SiteRevenue() {
  const q = trpc.admin.revenueMonthly.useQuery();
  const rows = q.data ?? [];
  return (<><h3>Fechamentos do site, por mês</h3><p className="muted">Receita, margem e comissões dos fechamentos lançados em Fechamentos e gerados na liquidação do hub de câmbio.</p>
    {rows.length === 0 ? <p className="empty">Nenhum fechamento lançado ainda.</p> : <div className="tablewrap"><table><thead><tr><th>Mês</th><th className="n">Fechamentos</th><th className="n">Receita</th><th className="n">Margem</th><th className="n">Comissões</th><th className="n">Resultado após comissões</th></tr></thead><tbody>{rows.map((r) => <tr key={r.month}><th scope="row">{monthLabel(r.month)}</th><td className="n">{r.n}</td><td className="n">{brl(r.revenue)}</td><td className="n">{brl(r.margin)}</td><td className="n">{brl(r.commissions)}</td><td className="n">{brl(r.result)}</td></tr>)}</tbody></table></div>}</>);
}
function Chart({ title, pts }: { title: string; pts: { p: string; v: number | null }[] }) {
  const valid = pts.map((x) => x.v).filter((v): v is number => typeof v === "number");
  if (!valid.length) return <section className="finance-chart"><h4>{title}</h4><p className="empty">Sem valores no período.</p></section>;
  const L = 56, R = 530, T = 17, B = 153, min = Math.min(0, ...valid), max = Math.max(0, ...valid), span = max - min || 1;
  const x = (i: number) => L + (i * (R - L)) / (pts.length - 1), y = (v: number) => B - ((v - min) / span) * (B - T);
  let path = "", pen = false; pts.forEach((pt, i) => { if (pt.v == null) { pen = false; return; } path += `${pen ? "L" : "M"}${x(i).toFixed(1)} ${y(pt.v).toFixed(1)}`; pen = true; });
  return <section className="finance-chart"><h4>{title}</h4><svg viewBox="0 0 540 175" role="img" aria-label={`${title}, últimos 36 meses`}><line className="gridline" x1={L} x2={R} y1={T} y2={T} /><line className="zero" x1={L} x2={R} y1={y(0)} y2={y(0)} /><text x={L - 6} y={T + 4} textAnchor="end">{nf(max)}</text><text x={L - 6} y={B + 4} textAnchor="end">{nf(min)}</text><text x={L} y={170}>{monthLabel(pts[0].p)}</text><text x={R} y={170} textAnchor="end">{monthLabel(pts[pts.length - 1].p)}</text><path d={path} />{pts.map((pt, i) => pt.v != null && <circle key={i} cx={x(i)} cy={y(pt.v)} r={3}><title>{`${monthLabel(pt.p)}: ${money(pt.v)}`}</title></circle>)}</svg></section>;
}

/* ---------- Parceiros ---------- */
function Parceiros() {
  // ids são únicos na base, então a seleção vale entre Parceiros B2B e Instituições
  const [view, setView] = useState<"b2b" | "inst" | "acesso">("b2b"); const [q, setQ] = useState(""); const [open, setOpen] = useState<Rec | null>(null);
  const kind = view === "b2b" ? "partner" : view === "inst" ? "institution" : "partner_access";
  const r = trpc.crm.list.useQuery({ kind, q: q || undefined, offset: 0, limit: 200 });
  const ref = trpc.crm.list.useQuery({ kind: "referral", offset: 0, limit: 50 });
  const rows = r.data?.rows ?? []; const ed = useEditor("partner");
  const mail = usePartnerMail("base");
  return (<section className="card"><Head title="Parceiros">{view === "b2b" ? ed.newBtn : null}</Head><p className="muted">Parceiros B2B (MOU), instituições financeiras e acessos de parceiros.</p>
    <div className="row between"><span className="seg"><button className={view === "b2b" ? "on" : ""} onClick={() => setView("b2b")}>Parceiros B2B</button><button className={view === "inst" ? "on" : ""} onClick={() => setView("inst")}>Instituições</button><button className={view === "acesso" ? "on" : ""} onClick={() => setView("acesso")}>Acessos e indicações</button></span><Search q={q} set={setQ} ph="Buscar" /></div>
    {view !== "acesso" && mail.bar}
    {view === "b2b" && <div className="tablewrap"><table><thead><tr>{mail.enabled && <th aria-label="Selecionar"></th>}<th>Parceiro</th><th>CPF / CNPJ</th><th>MOU</th><th className="n">Comissão</th><th>Contato</th><th>Originador / gestor</th><th>Banco</th>{mail.enabled && <th>E-mail</th>}</tr></thead><tbody>{rows.map((x) => { const d = x.data; return <tr key={x.id}>{mail.enabled && <td>{mail.check(x.id, d.name)}</td>}<td className="name"><button className="linkbtn" onClick={() => setOpen(x)}><b>{d.name}</b></button><SourceTag r={x} />{x.line != null && <span className="sub">linha {x.line}</span>}</td><td>{d.doc || "—"}</td><td>{d.contract ? <span className={`pill ${/^sim$/i.test(d.contract) ? "ok" : "warn"}`}>{d.contract}</span> : "—"}</td><td className="n">{typeof d.commission === "number" ? pct(d.commission) : d.commission ?? "—"}</td><td>{d.contact || "—"}<span className="sub">{[d.phone, d.email].filter(Boolean).join(" · ")}</span></td><td>{[d.origin, d.manager].filter(Boolean).join(" / ") || "—"}</td><td>{d.bank || "—"}<span className="sub">{[d.agency, d.account].filter(Boolean).join(" / ")}</span></td>{mail.enabled && <td>{mail.link(x.id)}</td>}</tr>; })}</tbody></table></div>}
    {view === "inst" && <div className="tablewrap"><table><thead><tr>{mail.enabled && <th aria-label="Selecionar"></th>}<th>Instituição</th><th>Tipo</th><th>Produtos</th><th>Status</th><th className="n">Porte (R$)</th><th>Contato</th><th>Confiança do dado</th>{mail.enabled && <th>E-mail</th>}</tr></thead><tbody>{rows.map((x) => { const d = x.data; const sr = d.sourceRow ?? []; return <tr key={x.id}>{mail.enabled && <td>{mail.check(x.id, d.name)}</td>}<td className="name"><button className="linkbtn" onClick={() => setOpen(x)}><b>{d.name}</b></button></td><td>{d.kind || "—"}</td><td className="partner-wrap">{(d.products ?? []).slice(1, 6).join(", ") || "—"}</td><td>{sr[4] || "—"}</td><td className="n">{sr[5] != null ? `${nf(sr[5])} a ${nf(sr[6])}` : "—"}</td><td>{d.contact || "—"}<span className="sub">{[d.email, d.phone].filter(Boolean).join(" · ")}</span></td><td>{sr[15] || "—"}</td>{mail.enabled && <td>{mail.link(x.id)}</td>}</tr>; })}</tbody></table></div>}
    {view === "acesso" && <><div className="tablewrap"><table><thead><tr><th>Nome</th><th>CPF/CNPJ</th><th>Instituição</th><th>Função</th><th>E-mail</th><th>Status</th><th>Link</th></tr></thead><tbody>{rows.map((x) => <tr key={x.id}>{(x.data.cells as any[]).map((c, i) => <td key={i} className="partner-wrap">{i === 6 && c ? <a href={String(c)} target="_blank" rel="noopener noreferrer">Abrir</a> : c ?? "—"}</td>)}</tr>)}</tbody></table></div>
      <h3>Indicações</h3><div className="tablewrap"><table><thead><tr><th>Nome</th><th>Contato</th><th>Indicador</th><th>Demanda</th><th>Gestor</th><th>Status</th></tr></thead><tbody>{(ref.data?.rows ?? []).map((x) => <tr key={x.id}>{(x.data.cells as any[]).map((c, i) => <td key={i}>{c ?? "—"}</td>)}</tr>)}</tbody></table></div></>}
    {!rows.length && <Empty />}
    {ed.node}
    {mail.node}
    {open && <Detail title={open.name ?? ""} rec={view === "b2b" ? open : undefined} onEdit={view === "b2b" ? () => { ed.edit(open); setOpen(null); } : undefined} onClose={() => setOpen(null)} rows={view === "b2b" ? [["CPF / CNPJ", open.data.doc], ["MOU", open.data.contract], ["Comissão", open.data.commission], ["Contato", open.data.contact], ["Originador", open.data.origin], ["Gestor", open.data.manager], ["Telefone", open.data.phone], ["E-mail", open.data.email], ["Banco", open.data.bank], ["Agência", open.data.agency], ["Conta", open.data.account], ["PIX", open.data.pix], ["Nota fiscal", open.data.invoice], ["Valor", open.data.value], ["Comentários", open.data.comments]] : [["Tipo", open.data.kind], ["Produtos", (open.data.products ?? []).join(" | ")], ["Contato", open.data.contact], ["E-mail", open.data.email], ["Telefone", open.data.phone], ["Contrato formalizado", open.data.contract], ["Faturamento alvo do cliente (R$)", open.data.clientTarget], ["Fontes", (open.data.sources ?? []).join(" | ")], ...((open.data.bankProfiles?.[0]?.fields ?? []) as any[]).map((f): [string, unknown] => [f.label, [f.value, f.comment].filter((v) => v != null && v !== "" && v !== "-").join(" · ")])]} />}
  </section>);
}

/* ---------- Leads (contatos) ---------- */
function Leads() {
  const { f, page, setPage, set } = useFilters({ q: "" });
  const r = useRecs("contact", f.q, {}, page); const ed = useEditor("contact");
  return (<section className="card"><Head title="Leads">{ed.newBtn}</Head><p className="muted">Contatos comerciais da base e quem chegou pelo site (demandas e hub de câmbio), para campanhas e prospecção.</p><div className="tools"><Search q={f.q} set={(v) => set("q", v)} ph="Empresa, contato ou e-mail" /></div>
    <div className="tablewrap"><table><thead><tr><th>Empresa</th><th>Contato</th><th>E-mail</th><th>Telefone</th><th>Interesse</th><th>Status</th></tr></thead><tbody>{(r.data?.rows ?? []).map((x) => <tr key={x.id}><td className="name"><button className="linkbtn" onClick={() => ed.edit(x)}>{x.data.company || "—"}</button><SourceTag r={x} /></td><td>{x.data.contact || "—"}</td><td className="mail">{x.data.email ? <a href={`mailto:${x.data.email}`}>{x.data.email}</a> : "—"}</td><td>{x.data.phone || "—"}</td><td>{x.data.product || "—"}<span className="sub">{x.data.origin}</span></td><td>{x.data.status ? <span className={`pill ${/cliente/i.test(x.data.status) ? "ok" : ""}`}>{x.data.status}</span> : "—"}</td></tr>)}</tbody></table></div>{r.data && !r.data.rows.length && <Empty />}<Pager total={r.data?.total ?? 0} page={page} set={setPage} />{ed.node}</section>);
}

/* ---------- Importar (Master) ---------- */
const MODE_HELP = { merge: "Acrescentar e atualizar: registros novos entram, os que já existem recebem só os campos preenchidos. Nada é apagado.", replace: "Substituir tudo: apaga todos os registros deste tipo e grava só o que está no arquivo." };
type Mode = "merge" | "replace";
function ModePick({ mode, set }: { mode: Mode; set: (m: Mode) => void }) {
  const g = useId();
  return <fieldset className="crm-mode"><legend>O que fazer com o que já existe</legend>
    {(["merge", "replace"] as Mode[]).map((m) => <label key={m} className="inline"><input type="radio" name={g} checked={mode === m} onChange={() => set(m)} /><span><b>{m === "merge" ? "Acrescentar e atualizar (recomendado)" : "Substituir tudo"}</b><span className="sub">{MODE_HELP[m]}</span></span></label>)}</fieldset>;
}
async function post(url: string, fd: FormData) {
  const res = await fetch(url, { method: "POST", body: fd, credentials: "include" });
  const j = await res.json().catch(() => ({})); if (!res.ok) throw new Error(j.error || "Falha na importação."); return j;
}
const SUMMARY: [string, string][] = [["novos", "Novos"], ["atualizados", "Atualizados"], ["iguais", "Sem mudança"], ["removidos", "Removidos"], ["comErro", "Com erro"]];

function Importar({ counts }: { counts: Record<string, number> }) {
  const utils = trpc.useUtils();
  const LABEL: Record<string, string> = { client: "Clientes", pipe: "Pipeline", cambio: "Câmbios fechados", other: "Demais operações", contact: "Leads", partner: "Parceiros B2B", partner_access: "Acessos de parceiros", referral: "Indicações", institution: "Instituições", position: "Posições MFO", position_asset: "Ativos MFO" };
  return (<>
    <section className="card"><h2>Na base agora</h2><div className="kpis">{Object.entries(LABEL).map(([k, l]) => <Metric key={k} label={l} v={nf(counts[k] ?? 0)} />)}</div></section>
    <SheetImport onDone={() => utils.crm.invalidate()} />
    <FileImport onDone={() => utils.crm.invalidate()} />
  </>);
}

/** Planilha .xlsx de uma aba: lê, mapeia as colunas, simula e só então grava. */
function SheetImport({ onDone }: { onDone: () => void }) {
  const input = useRef<HTMLInputElement>(null);
  const [kind, setKind] = useState("client"); const [mode, setMode] = useState<Mode>("merge");
  const [head, setHead] = useState<{ headers: string[]; mapping: Record<string, number>; sample: unknown[][]; total: number } | null>(null);
  const [map, setMap] = useState<Record<string, number>>({}); const [sim, setSim] = useState<any>(null); const [done, setDone] = useState(""); const [err, setErr] = useState(""); const [busy, setBusy] = useState(false);
  const spec = SHEET_KINDS.find((k) => k.kind === kind)!;
  const reset = () => { setHead(null); setSim(null); setDone(""); setErr(""); };
  const form = (step: string) => { const f = input.current?.files?.[0]; if (!f) throw new Error("Escolha a planilha .xlsx."); const fd = new FormData(); fd.append("file", f); fd.append("kind", kind); fd.append("step", step); fd.append("mode", mode); fd.append("mapping", JSON.stringify(map)); return fd; };
  const run = async (fn: () => Promise<void>) => { setBusy(true); setErr(""); try { await fn(); } catch (e) { setErr(errMsg(e)); } finally { setBusy(false); } };
  const read = () => run(async () => { setSim(null); setDone(""); const j = await post("/api/admin/crm-sheet", form("headers")); setHead(j); setMap(j.mapping); });
  const simulate = () => run(async () => { setDone(""); setSim(await post("/api/admin/crm-sheet", form("preview"))); });
  const commit = () => run(async () => {
    if (mode === "replace" && !window.confirm(`Substituir tudo apaga os ${nf(sim?.removidos ?? 0)} registros atuais de "${spec.label}". Continuar?`)) return;
    const j = await post("/api/admin/crm-sheet", form("commit")); setDone(`Gravado: ${j.novos} novos, ${j.atualizados} atualizados${j.removidos ? `, ${j.removidos} removidos` : ""}.`); setSim(null); onDone();
  });
  const missing = spec.fields.filter((f) => f.required && !(map[f.key] >= 0));
  return (<section className="card"><h2>Importar planilha (.xlsx)</h2>
    <p className="muted">Atualize uma aba por vez com uma planilha sua. A primeira linha precisa ser o cabeçalho. O sistema sugere o mapeamento das colunas e mostra o resultado antes de gravar. Lê a primeira aba do arquivo, até 20 mil linhas.</p>
    <div className="tools"><label>Tipo de dado<select value={kind} onChange={(e) => { setKind(e.target.value); reset(); }}>{SHEET_KINDS.map((k) => <option key={k.kind} value={k.kind}>{k.label}</option>)}</select></label>
      <label>Planilha<input ref={input} type="file" accept=".xlsx" onChange={reset} /></label><button className="btn" disabled={busy} onClick={read}>Ler planilha</button></div>
    {head && <>
      <h3>Colunas ({nf(head.total)} linhas)</h3><p className="muted small">Confira para cada campo qual coluna da planilha alimenta. Campos com * são obrigatórios.</p>
      <div className="crm-map">{spec.fields.map((f) => <label key={f.key}>{f.label}{f.required ? " *" : ""}<select value={map[f.key] ?? -1} onChange={(e) => { setMap({ ...map, [f.key]: Number(e.target.value) }); setSim(null); }}><option value={-1}>(não importar)</option>{head.headers.map((h, i) => <option key={i} value={i}>{h || `Coluna ${i + 1}`}</option>)}</select></label>)}</div>
      <details className="summary"><summary>Primeiras linhas da planilha</summary><div className="tablewrap"><table><thead><tr>{head.headers.map((h, i) => <th key={i}>{h}</th>)}</tr></thead><tbody>{head.sample.map((r, i) => <tr key={i}>{r.map((c, j) => <td key={j}>{c == null ? "" : String(c)}</td>)}</tr>)}</tbody></table></div></details>
      <ModePick mode={mode} set={(m) => { setMode(m); setSim(null); }} />
      <div className="tools"><button className="btn" disabled={busy || missing.length > 0} onClick={simulate}>Simular (não grava)</button>{missing.length > 0 && <span className="small muted">Mapeie: {missing.map((f) => f.label).join(", ")}</span>}</div></>}
    {sim && <><h3>Resultado da simulação</h3><div className="kpis">{SUMMARY.map(([k, l]) => <Metric key={k} label={l} v={nf(sim[k])} />)}</div>
      {sim.errors?.length > 0 && <div className="tablewrap"><table><thead><tr><th>Linha</th><th>Problema</th></tr></thead><tbody>{sim.errors.map((e: any) => <tr key={e.row}><td className="n">{e.row}</td><td>{e.message}</td></tr>)}</tbody></table></div>}
      {sim.comErro > 0 && <p className="muted small">Linhas com erro não são importadas. As demais seguem.</p>}
      <div className="tools"><button className="btn dark" disabled={busy || (sim.novos + sim.atualizados === 0 && mode === "merge")} onClick={commit}>{busy ? "Gravando…" : "Gravar no banco"}</button></div></>}
    {done && <p role="status" className="pill ok">{done}</p>}{err && <p role="alert" className="pill bad">{err}</p>}</section>);
}

/** Arquivo completo do CRM de origem (.html ou .json). */
function FileImport({ onDone }: { onDone: () => void }) {
  const input = useRef<HTMLInputElement>(null); const [mode, setMode] = useState<Mode>("merge");
  const [busy, setBusy] = useState(false); const [msg, setMsg] = useState(""); const [err, setErr] = useState("");
  const send = async () => {
    const file = input.current?.files?.[0]; if (!file) return setErr("Escolha o arquivo.");
    if (mode === "replace" && !window.confirm("Substituir tudo apaga todos os registros dos tipos presentes no arquivo e grava só o que veio nele. Continuar?")) return;
    setBusy(true); setErr(""); setMsg("");
    try {
      const fd = new FormData(); fd.append("file", file); fd.append("mode", mode);
      const j = await post("/api/admin/crm-import", fd);
      const r = Object.values(j.result as Record<string, { novos: number; atualizados: number }>).reduce((a, x) => ({ n: a.n + x.novos, u: a.u + x.atualizados }), { n: 0, u: 0 });
      setMsg(`Importado de ${j.source}: ${nf(r.n)} novos, ${nf(r.u)} atualizados.`); onDone();
    } catch (e) { setErr(errMsg(e)); } finally { setBusy(false); }
  };
  return (<section className="card"><h2>Importar arquivo completo do CRM</h2>
    <p className="muted">Envie o <b>.html</b> da Plataforma {brand.company} (ou um <b>.json</b> com os blocos). Metas, financeiro e cabeçalhos são sempre atualizados pela versão do arquivo. O arquivo tem dados pessoais: passa só pela memória do servidor e vai direto ao banco.</p>
    <div className="tools"><label>Arquivo<input ref={input} type="file" accept=".html,.htm,.json" /></label></div>
    <ModePick mode={mode} set={setMode} />
    <div className="tools"><button className="btn dark" disabled={busy} onClick={send}>{busy ? "Importando…" : "Importar para o banco"}</button></div>
    {msg && <p role="status" className="pill ok">{msg}</p>}{err && <p role="alert" className="pill bad">{err}</p>}</section>);
}
