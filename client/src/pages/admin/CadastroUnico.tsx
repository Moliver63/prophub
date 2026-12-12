import { useState } from "react";
import { trpc, errMsg } from "../../lib/trpc";
import { Button, useToast } from "../../components/ui";
import { dateBR } from "@shared/format";

type Party = { id: number; name: string; document: string | null; email: string | null; phone: string | null; status: string; origin: string; hasLogin?: boolean; roles?: string[] };
const ORIGIN: Record<string, string> = { hub: "Hub", conta: "Conta do site", base_crm: "Base CRM", site: "Site", equipe: "Equipe" };
const REASON: Record<string, string> = { email: "mesmo e-mail", nome: "mesmo nome", documento: "mesmo documento" };

/**
 * Cadastro único em Base e revisão: prévia e execução da consolidação, sugestões de duplicidade
 * (nada é unido sozinho) e mesclas recentes com desfazer. Só o Master executa.
 */
export function CadastroUnico({ master }: { master: boolean }) {
  const utils = trpc.useUtils(); const t = useToast();
  const cons = trpc.crm.consolidate.useMutation();
  const sug = trpc.crm.suggestions.useQuery();
  const merges = trpc.crm.merges.useQuery(undefined, { enabled: master });
  const merge = trpc.crm.mergeClients.useMutation();
  const reject = trpc.crm.rejectSuggestion.useMutation();
  const undo = trpc.crm.undoMerge.useMutation();
  const [prev, setPrev] = useState<Awaited<ReturnType<typeof cons.mutateAsync>> | null>(null);
  const [done, setDone] = useState<Awaited<ReturnType<typeof cons.mutateAsync>> | null>(null);
  const refresh = () => Promise.all([utils.crm.invalidate(), utils.hub.invalidate()]);
  const act = (fn: () => Promise<unknown>, ok: string) => async () => { try { await fn(); await refresh(); t.show(ok); } catch (e) { t.show(errMsg(e)); } };
  const rep = done ?? prev;
  return (<>
    <section className="card" aria-labelledby="cu-h">
      <h2 id="cu-h">Cadastro único de clientes e parceiros</h2>
      <p className="muted">Cada cliente e cada instituição existe uma vez. A identidade é o CPF/CNPJ válido; sem documento o cadastro fica provisório. Registros com o mesmo e-mail ou nome não são unidos sozinhos: aparecem abaixo para você decidir.</p>
      {master ? <div className="row" style={{ gap: 8, flexWrap: "wrap" }}>
        <Button type="button" loading={cons.isPending && !prev} onClick={async () => { try { setDone(null); setPrev(await cons.mutateAsync({ dryRun: true })); } catch (e) { t.show(errMsg(e)); } }}>Ver prévia da consolidação</Button>
        {prev && !done && <Button className="primary" type="button" loading={cons.isPending} onClick={async () => { try { setDone(await cons.mutateAsync({ dryRun: false })); await refresh(); t.show("Consolidação feita. Nada foi apagado."); } catch (e) { t.show(errMsg(e)); } }}>Executar consolidação</Button>}
      </div> : <p className="small muted">Só o Master executa a consolidação.</p>}
      {rep && <div className="cu-report" role="status">
        <p className="small"><b>{done ? "Resultado" : "Prévia (nada foi alterado)"}</b>{done ? ` · lote ${done.clientes.batch}` : ""}</p>
        <div className="kpis">
          <div className="kpi"><span className="v">{rep.clientes.baseCrm.total}</span><span className="l">Registros na Base de Clientes</span></div>
          <div className="kpi"><span className="v">{rep.clientes.baseCrm.vinculadosPorDocumento}</span><span className="l">Ligados a cliente existente pelo CPF/CNPJ</span></div>
          <div className="kpi"><span className="v">{rep.clientes.baseCrm.novosClientes}</span><span className="l">Viram cliente no cadastro único</span></div>
          <div className="kpi"><span className="v">{rep.clientes.hubClients.duplicadosPorDocumento}</span><span className="l">Clientes do Hub com documento repetido</span></div>
          <div className="kpi"><span className="v">{rep.clientes.semRegistroNaBase}</span><span className="l">Clientes do Hub que entram na Base</span></div>
          <div className="kpi"><span className="v">{rep.clientes.fechamentosVinculados}</span><span className="l">Fechamentos ligados ao cliente</span></div>
          <div className="kpi"><span className="v">{rep.parceiros.baseCrm.vinculadosPorDocumento + rep.parceiros.baseCrm.novosCadastros}</span><span className="l">Parceiros e instituições da Base ligados ao cadastro único</span></div>
          {done && <div className="kpi"><span className="v">{done.clientes.sugestoes + done.parceiros.sugestoes}</span><span className="l">Possíveis duplicidades para revisar</span></div>}
        </div>
      </div>}
    </section>

    <section className="card" aria-labelledby="sg-h" style={{ marginTop: 16 }}>
      <h2 id="sg-h">Possíveis duplicidades <span className="pill warn">{sug.data?.length ?? 0}</span></h2>
      <p className="muted small">Mesclar junta tudo (consultas, alertas, documentos, propostas, fechamentos e registros da Base) no cadastro da direita. Nada é apagado e a mescla pode ser desfeita.</p>
      {(sug.data ?? []).length === 0 ? <p className="empty">Nenhuma pendência.</p> : <div className="tablewrap"><table><thead><tr><th>Tipo</th><th>Motivo</th><th>Cadastro que sai</th><th>Cadastro que fica</th><th /></tr></thead><tbody>
        {sug.data!.map((s) => <tr key={s.id}>
          <td>{s.kind === "client" ? "Cliente" : "Parceiro"}</td>
          <td>{s.reason.split(", ").map((r) => REASON[r] ?? r).join(", ")}</td>
          <td><PartyCell p={s.source as Party} /></td><td><PartyCell p={s.target as Party} /></td>
          <td className="n">{master && <><Button className="sm primary" type="button" loading={merge.isPending} onClick={act(() => merge.mutateAsync({ kind: s.kind, sourceId: s.source.id, targetId: s.target.id }), "Cadastros mesclados.")}>Mesclar</Button> <button className="btn sm" type="button" onClick={act(() => reject.mutateAsync({ id: s.id }), "Marcados como cadastros diferentes.")}>São diferentes</button></>}</td>
        </tr>)}
      </tbody></table></div>}
    </section>

    {master && (merges.data ?? []).length > 0 && <section className="card" style={{ marginTop: 16 }} aria-labelledby="mg-h">
      <h2 id="mg-h">Mesclas recentes</h2>
      <div className="tablewrap"><table><thead><tr><th>Quando</th><th>Tipo</th><th>Quem</th><th>Cadastros</th><th /></tr></thead><tbody>
        {merges.data!.map((m) => <tr key={m.id}><td>{dateBR(m.at as any)}</td><td>{m.kind === "client" ? "Cliente" : "Parceiro"}</td><td>{m.actor}</td><td className="small">#{m.sourceId} → #{m.targetId}</td>
          <td className="n">{m.undone ? <span className="pill">desfeita</span> : <button className="btn sm" type="button" onClick={act(() => undo.mutateAsync({ auditId: m.id }), "Mescla desfeita.")}>Desfazer</button>}</td></tr>)}
      </tbody></table></div>
    </section>}
    {t.node}
  </>);
}

function PartyCell({ p }: { p: Party }) {
  return <div><b>{p.name}</b> <span className="muted small">#{p.id}</span>
    <span className="sub">{[p.document || "sem documento", p.email, p.phone].filter(Boolean).join(" · ")}</span>
    <span className="sub">{ORIGIN[p.origin] ?? p.origin}{p.status === "provisorio" ? " · provisório" : ""}{p.hasLogin ? " · tem acesso" : ""}</span></div>;
}

/** Fila da Base CRM em Manutenção: o que falhou, quantas tentativas e o botão de reprocessar. */
export function FilaBaseCrm() {
  const q = trpc.crm.syncQueue.useQuery(undefined, { refetchInterval: 30_000 });
  const retry = trpc.crm.retrySync.useMutation({ onSuccess: () => q.refetch() });
  const all = trpc.crm.runSync.useMutation({ onSuccess: () => q.refetch() });
  const t = useToast();
  const TASK: Record<string, string> = { demand: "Demanda", closing: "Fechamento", inquiry: "Consulta de câmbio" };
  const rows = q.data?.pending ?? [];
  return (<section className="card" aria-labelledby="fila-h" style={{ marginTop: 16 }}>
    <div className="row between"><div><h2 id="fila-h">Atualização da Base CRM</h2><p className="muted small" style={{ margin: 0 }}>O que falha ao atualizar a Base é tentado de novo sozinho (1 min, 5 min, 15 min, 1 h, 3 h, 6 h, 12 h). A conferência completa roda a cada 6 horas.</p></div>
      <Button type="button" loading={all.isPending} onClick={async () => { try { const r = await all.mutateAsync(); t.show(`Conferência feita: ${r.demands} demandas, ${r.closings} fechamentos, ${r.inquiries} consultas. Pendências: ${r.pending}.`); } catch (e) { t.show(errMsg(e)); } }}>Conferir agora</Button></div>
    {rows.length === 0 ? <p className="okmsg">Sem pendências. {q.data?.resolved ?? 0} falha(s) já resolvida(s) pela fila.</p> : <div className="tablewrap"><table><thead><tr><th>Item</th><th>Situação</th><th className="n">Tentativas</th><th>Último erro</th><th>Próxima tentativa</th><th /></tr></thead><tbody>
      {rows.map((r) => <tr key={r.id}><td>{TASK[r.task] ?? r.task} #{r.entityId}</td><td><span className={`pill ${r.status === "falhou" ? "bad" : "warn"}`}>{r.status === "falhou" ? "esgotou as tentativas" : "aguardando nova tentativa"}</span></td><td className="n">{r.attempts}</td><td className="small">{r.lastError}</td><td className="small">{r.status === "falhou" ? "—" : new Date(r.nextAt as any).toLocaleString("pt-BR")}</td>
        <td className="n"><Button className="sm" type="button" loading={retry.isPending} onClick={async () => { try { const x = await retry.mutateAsync({ id: r.id }); t.show(x?.status === "feito" ? "Atualizado." : `Ainda com erro: ${x?.lastError ?? ""}`); } catch (e) { t.show(errMsg(e)); } }}>Tentar agora</Button></td></tr>)}
    </tbody></table></div>}
    {t.node}
  </section>);
}
