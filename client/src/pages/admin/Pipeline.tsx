import { useState } from "react";
import { Link } from "wouter";
import { useToast } from "../../components/ui";
import { trpc } from "../../lib/trpc";
import { STAGES, SERVICE_BY_KEY } from "@shared/catalog";
import { brl } from "@shared/format";

export default function Pipeline() {
  const q = trpc.admin.pipeline.useQuery();
  const utils = trpc.useUtils();
  const t = useToast();
  const move = trpc.admin.moveStage.useMutation({ onSuccess: (r) => { utils.admin.pipeline.invalidate(); if (r.needsClosing) t.show("Etapa atualizada. Esta demanda ainda não tem fechamento lançado, então não entra no faturamento. Lance em Fechamentos."); } });
  const [over, setOver] = useState("");
  const [drag, setDrag] = useState<number | null>(null);
  const [filter, setFilter] = useState("");
  const rows = (q.data ?? []).filter((r) => !filter || `${r.name ?? ""} ${r.contact} ${r.protocol}`.toLowerCase().includes(filter.toLowerCase()));
  return (
    <>
      <div className="row between"><div><h2>Demandas do site</h2><p className="muted" style={{ marginBottom: 12 }}>Demandas abertas pelo site, com documentos e responsável. Arraste os cartões entre as etapas ou use o seletor.</p></div>
        <input style={{ width: 240 }} placeholder="Buscar cliente ou protocolo" value={filter} onChange={(e) => setFilter(e.target.value)} aria-label="Buscar" /></div>
      <div className="kanban">
        {STAGES.map((s) => {
          const items = rows.filter((r) => r.stage === s.key);
          return (
            <section key={s.key} className={`col ${over === s.key ? "over" : ""}`} onDragOver={(e) => { e.preventDefault(); setOver(s.key); }} onDragLeave={() => setOver("")} onDrop={() => { setOver(""); if (drag != null) move.mutate({ id: drag, stage: s.key }); setDrag(null); }} aria-label={s.label}>
              <h3><span>{s.label}</span><span className="num">{items.length}</span></h3>
              {items.map((r) => (
                <div key={r.id} className="dcard" draggable onDragStart={() => setDrag(r.id)}>
                  <Link href={`/admin/demanda/${r.id}`} style={{ textDecoration: "none", color: "inherit" }}><b>{r.name || r.contact}</b></Link>
                  <span className="small muted">{(r.services as string[]).map((x) => SERVICE_BY_KEY[x as keyof typeof SERVICE_BY_KEY]?.label ?? x).join(", ")} · {r.profile}</span>
                  <div className="m"><span className="num">{r.amount ? brl(Number(r.amount)) : "sem valor"}</span>{r.indicatorId && <span className="pill brass">Indicado</span>}</div>
                  <span className="small muted">{r.assessorName ? `Atende: ${r.assessorName}` : "Sem responsável"}</span>
                  <select aria-label="Mover para" style={{ marginTop: 8, minHeight: 32, padding: "4px 8px", fontSize: 12.5 }} value={r.stage} onChange={(e) => move.mutate({ id: r.id, stage: e.target.value })}>{STAGES.map((x) => <option key={x.key} value={x.key}>{x.label}</option>)}</select>
                </div>))}
            </section>);
        })}
      </div>
    </>
  );
}
