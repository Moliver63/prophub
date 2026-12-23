import { useEffect, useMemo, useState } from "react";
import { trpc, errMsg } from "../../lib/trpc";
import { Button } from "../../components/ui";
import { ROLE_SHORT } from "@shared/staff";
import { validateOrder, type HierarchyRole } from "@shared/hierarchy";

const dateBR = (iso: string) => new Date(iso).toLocaleDateString("pt-BR");
const sameOrder = (a: string[], b: string[]) => a.length === b.length && a.every((x, i) => x === b[i]);

/** Hierarquia dos perfis (do Master para baixo) e vínculo de cada cliente a um assessor. Só o Master. */
export default function Hierarquia() {
  const q = trpc.hierarchy.map.useQuery();
  const utils = trpc.useUtils();
  const done = () => { utils.hierarchy.map.invalidate(); utils.hierarchy.advisors.invalidate(); utils.admin.auditTrail.invalidate(); };
  const saveOrder = trpc.hierarchy.setOrder.useMutation({ onSuccess: done });
  const link = trpc.hierarchy.link.useMutation({ onSuccess: done });
  const [order, setOrder] = useState<HierarchyRole[]>([]);
  const [only, setOnly] = useState(true);
  const [find, setFind] = useState("");
  const [err, setErr] = useState(""); const [msg, setMsg] = useState("");
  useEffect(() => { if (q.data) setOrder(q.data.order); }, [q.data?.order.join(",")]);

  const clients = useMemo(() => {
    const t = find.trim().toLowerCase();
    return (q.data?.clients ?? []).filter((c) => (!only || !c.advisorId) && (!t || c.name.toLowerCase().includes(t) || c.email.toLowerCase().includes(t)));
  }, [q.data, only, find]);

  if (q.isLoading) return <p className="muted">Carregando…</p>;
  if (!q.data) return <p className="err" role="alert">{errMsg(q.error)}</p>;
  const d = q.data;
  const dirty = !sameOrder(order, d.order);
  const move = (i: number, dir: -1 | 1) => { const j = i + dir; if (i < 1 || j < 1 || j >= order.length) return; const o = [...order]; [o[i], o[j]] = [o[j], o[i]]; setOrder(o); };
  const run = (fn: () => Promise<unknown>, ok: string) => async () => { setErr(""); setMsg(""); try { await fn(); setMsg(ok); } catch (x) { setErr(errMsg(x)); } };
  const presetOn = d.presets.find((p) => sameOrder(p.order, order))?.key;

  return (<>
    <h1>Hierarquia e vínculos</h1>
    <p className="sub">Do Master para baixo: quem está em cada nível e a qual assessor cada cliente está vinculado. Só você vê e muda esta tela.</p>
    {err && <p className="err" role="alert">{err}</p>}{msg && <p className="okmsg" role="status">{msg}</p>}

    <div className="grid2" style={{ alignItems: "start" }}>
      <section className="card" aria-label="Mapa da hierarquia">
        <h3>Mapa da hierarquia</h3>
        <ol style={{ listStyle: "none", margin: 0, padding: 0 }}>
          {d.levels.map((lv, i) => <li key={lv.role} style={{ display: "grid", gridTemplateColumns: "36px 1fr", gap: 12, paddingBottom: i < d.levels.length - 1 ? 14 : 0, position: "relative" }}>
            {i < d.levels.length - 1 && <span aria-hidden="true" style={{ position: "absolute", left: 17, top: 34, bottom: 0, width: 2, background: "var(--line, #dfe5ee)" }} />}
            <span aria-hidden="true" style={{ width: 34, height: 34, borderRadius: 999, display: "grid", placeItems: "center", fontWeight: 700, fontSize: 14, background: i === 0 ? "var(--brass-50, #f5eedf)" : "var(--blue-50, #eaf0fb)", color: i === 0 ? "#7a5c24" : "#1d4aa5" }}>{lv.level}</span>
            <div>
              <div style={{ display: "flex", gap: 8, alignItems: "baseline", flexWrap: "wrap" }}>
                <b style={{ fontSize: 15 }}>{lv.label}</b>
                <span className="small muted">{lv.total === 0 ? "ninguém ainda" : `${lv.total} ${lv.total === 1 ? "pessoa" : "pessoas"}`}{lv.role === "cliente" && d.withoutAdvisor > 0 ? ` · ${d.withoutAdvisor} sem assessor` : ""}</span>
              </div>
              {lv.people.length > 0 && <div style={{ display: "flex", flexWrap: "wrap", gap: 6, marginTop: 6 }}>
                {lv.people.map((p) => <span key={p.id} className={`pill ${p.active ? "" : "bad"}`} title={p.email} style={{ fontWeight: 500 }}>{p.name}{(lv.role === "assessor" || lv.role === "correspondente") && <span className="muted"> · {p.carteira} {p.carteira === 1 ? "cliente" : "clientes"}</span>}</span>)}
              </div>}
            </div>
          </li>)}
        </ol>
      </section>

      <section className="card" aria-label="Ordem dos níveis">
        <h3>Ordem abaixo do Master</h3>
        <p className="muted small">O Master fica sempre no topo. Escolha uma das ordens prontas ou ajuste com as setas, depois salve.</p>
        <div className="seg" role="radiogroup" aria-label="Ordens prontas" style={{ marginBottom: 12, flexWrap: "wrap" }}>
          {d.presets.map((p) => <button key={p.key} type="button" role="radio" aria-checked={presetOn === p.key} className={presetOn === p.key ? "on" : ""} onClick={() => setOrder([...p.order])}>{p.label}</button>)}
        </div>
        <ol style={{ margin: 0, paddingLeft: 22 }}>
          {order.map((r, i) => <li key={r} style={{ padding: "4px 0" }}>
            <span style={{ display: "inline-flex", gap: 8, alignItems: "center" }}>
              <span style={{ minWidth: 130 }}>{ROLE_SHORT[r] ?? r}</span>
              {i > 0 && <>
                <button type="button" className="btn sm" disabled={i === 1} onClick={() => move(i, -1)} aria-label={`Subir ${ROLE_SHORT[r]}`}>↑</button>
                <button type="button" className="btn sm" disabled={i === order.length - 1} onClick={() => move(i, 1)} aria-label={`Descer ${ROLE_SHORT[r]}`}>↓</button>
              </>}
              {i === 0 && <span className="small muted">fixo</span>}
            </span>
          </li>)}
        </ol>
        <div className="row" style={{ marginTop: 12 }}>
          <Button className="primary sm" loading={saveOrder.isPending} disabled={!dirty || !!validateOrder(order)} onClick={run(() => saveOrder.mutateAsync({ order }), "Ordem da hierarquia salva.")}>Salvar ordem</Button>
          {dirty && <button type="button" className="btn sm" onClick={() => setOrder(d.order)}>Desfazer</button>}
        </div>
        <p className="small muted" style={{ marginTop: 12 }}>A ordem organiza o mapa. Ela não muda o que cada perfil acessa: isso continua definido pelo perfil de cada pessoa em Usuários.</p>
      </section>
    </div>

    <section className="card" style={{ marginTop: 16 }} aria-label="Vínculo de clientes a assessores">
      <h3>Clientes e assessores {d.withoutAdvisor > 0 && <span className="pill warn">{d.withoutAdvisor} sem assessor</span>}</h3>
      <p className="muted small">Cada cliente fica vinculado a um assessor, que passa a atendê-lo na área do assessor e recebe um e-mail. Hoje o vínculo é manual, feito por você. O rodízio automático entre assessores já está pronto no sistema e fica desligado até você pedir.</p>
      {d.advisors.length === 0 && <p className="banner warn" role="status">Nenhum assessor ativo ainda. Convide ou promova alguém a Assessor em Usuários para começar a vincular.</p>}
      <div className="row" style={{ margin: "8px 0 12px", alignItems: "center" }}>
        <input type="search" placeholder="Buscar por nome ou e-mail" value={find} onChange={(e) => setFind(e.target.value)} aria-label="Buscar cliente" style={{ maxWidth: 320 }} />
        <label className="inline"><input type="checkbox" checked={only} onChange={(e) => setOnly(e.target.checked)} /><span className="small">Mostrar só quem está sem assessor</span></label>
      </div>
      <div className="tablewrap"><table><thead><tr><th>Cliente</th><th>E-mail</th><th>Origem</th><th>Desde</th><th>Assessor</th></tr></thead><tbody>
        {clients.length === 0 && <tr><td colSpan={5} className="empty">{only ? "Todos os clientes já têm assessor." : "Nenhum cliente encontrado."}</td></tr>}
        {clients.map((c) => <tr key={`${c.kind}-${c.userId ?? c.hubClientId}`}>
          <td>{c.name}{!c.approved && <> <span className="pill warn">aguardando aprovação</span></>}</td>
          <td>{c.email}</td>
          <td className="small muted">{c.kind === "conta" ? "Conta própria" : "Cadastrado pela equipe"}</td>
          <td className="small">{dateBR(c.createdAt)}</td>
          <td>
            <select className="sel" aria-label={`Assessor de ${c.name}`} value={c.mixed ? "misto" : c.advisorId ?? ""} disabled={link.isPending || (d.advisors.length === 0 && !c.advisorId)}
              onChange={(e) => { const v = e.target.value; if (v === "misto") return; const advisorId = v ? Number(v) : null; const who = d.advisors.find((a) => a.id === advisorId)?.name; void run(() => link.mutateAsync({ ...(c.userId ? { userId: c.userId } : { hubClientId: c.hubClientId! }), advisorId }), advisorId ? `${c.name} vinculado a ${who}.` : `${c.name} ficou sem assessor.`)(); }}>
              <option value="">Sem assessor</option>
              {c.mixed && <option value="misto" disabled>Mais de um assessor</option>}
              {c.advisorId && !d.advisors.some((a) => a.id === c.advisorId) && <option value={c.advisorId} disabled>{c.advisorName ?? "Assessor inativo"}</option>}
              {d.advisors.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
            </select>
          </td>
        </tr>)}
      </tbody></table></div>
    </section>
  </>);
}
