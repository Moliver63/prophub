import { useState } from "react";
import { trpc, errMsg } from "../../lib/trpc";
import { Field, Button, useToast } from "../../components/ui";
import { STAFF_ROLES, ROLE_LABEL, ROLE_HELP, type StaffRole } from "@shared/staff";
import { brl, dateBR, parseNum } from "@shared/format";
import { commissionFor } from "@shared/commission";

export function Clients() {
  const [q, setQ] = useState("");
  const r = trpc.admin.clients.useQuery({ q: q || undefined });
  const rows = (r.data ?? []) as any[];
  return (<><h1>Clientes do hub</h1><p className="sub">Base consolidada a partir das demandas.</p>
    <input style={{ maxWidth: 320, marginBottom: 12 }} placeholder="Buscar por nome ou e-mail" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Buscar" />
    <div className="tablewrap"><table><thead><tr><th>Cliente</th><th>Perfil</th><th>Contato</th><th className="n">Demandas</th><th className="n">Volume pedido</th><th>Última</th></tr></thead><tbody>
      {rows.length === 0 && <tr><td colSpan={6} className="empty">Nenhum cliente.</td></tr>}
      {rows.map((c, i) => <tr key={i}><td><b>{c.name}</b></td><td><span className="pill">{c.profile}</span></td><td>{c.email}<br /><span className="small muted">{c.phone}</span></td><td className="n">{c.demands}</td><td className="n">{brl(c.volume)}</td><td>{dateBR(c.last_at)}</td></tr>)}</tbody></table></div></>);
}

export function Closings() {
  const q = trpc.admin.closings.useQuery();
  const utils = trpc.useUtils();
  const add = trpc.admin.addClosing.useMutation({ onSuccess: () => { utils.admin.closings.invalidate(); utils.admin.commissions.invalidate(); } });
  const [f, setF] = useState({ product: "Câmbio", clientName: "", bank: "", currency: "", quantity: "", closingRate: "", gross: "", taxes: "0", expenses: "0", demandId: "" });
  const [err, setErr] = useState("");
  const t = useToast();
  const gross = parseNum(f.gross), taxes = parseNum(f.taxes), exp = parseNum(f.expenses);
  const net = [gross, taxes, exp].every(Number.isFinite) ? gross - taxes - exp : NaN;
  const submit = async (e: React.FormEvent) => {
    e.preventDefault(); setErr("");
    if (!Number.isFinite(gross)) return setErr("Informe o resultado bruto.");
    try {
      const n = (s: string) => (s.trim() ? parseNum(s) : undefined);
      const r = await add.mutateAsync({ product: f.product, clientName: f.clientName, bank: f.bank || undefined, currency: f.currency || undefined, quantity: n(f.quantity), closingRate: n(f.closingRate), gross, taxes: Number.isFinite(taxes) ? taxes : 0, expenses: Number.isFinite(exp) ? exp : 0, demandId: f.demandId ? Number(f.demandId) : undefined });
      t.show(r.commission ? `Fechamento salvo. Comissão de ${brl(Number(r.commission.amount))} gerada.` : "Fechamento salvo.");
      setF({ ...f, clientName: "", quantity: "", closingRate: "", gross: "", taxes: "0", expenses: "0", demandId: "" });
    } catch (e) { setErr(errMsg(e)); }
  };
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setF({ ...f, [k]: e.target.value });
  const rows = q.data ?? [];
  return (<><h1>Fechamentos</h1><p className="sub">Operações concluídas. Se houver indicador ativo vinculado, a comissão é calculada sobre o resultado líquido.</p>
    <form className="card" onSubmit={submit}><h3>Registrar fechamento</h3><div className="grid4">
      <Field label="Produto"><select value={f.product} onChange={set("product")}>{["Câmbio", "Corban", "Seguro", "Family Office", "M&A", "Outro"].map((p) => <option key={p}>{p}</option>)}</select></Field>
      <Field label="Cliente"><input value={f.clientName} onChange={set("clientName")} required /></Field>
      <Field label="Banco"><input value={f.bank} onChange={set("bank")} /></Field>
      <Field label="ID da demanda (opcional)"><input value={f.demandId} onChange={set("demandId")} inputMode="numeric" /></Field>
      <Field label="Moeda"><input value={f.currency} onChange={set("currency")} /></Field>
      <Field label="Quantidade"><input value={f.quantity} onChange={set("quantity")} inputMode="decimal" /></Field>
      <Field label="Taxa de fechamento"><input value={f.closingRate} onChange={set("closingRate")} inputMode="decimal" /></Field>
      <Field label="Resultado bruto (R$)"><input value={f.gross} onChange={set("gross")} inputMode="decimal" /></Field>
      <Field label="Impostos (R$)"><input value={f.taxes} onChange={set("taxes")} inputMode="decimal" /></Field>
      <Field label="Despesas (R$)"><input value={f.expenses} onChange={set("expenses")} inputMode="decimal" /></Field>
      <Field label="Resultado líquido"><input readOnly value={Number.isFinite(net) ? brl(net) : "—"} /></Field>
      <div className="field" style={{ justifyContent: "flex-end" }}><button className="btn primary" disabled={add.isPending}>Salvar fechamento</button></div></div>
      {err && <p className="err">{err}</p>}</form>
    <div className="tablewrap" style={{ marginTop: 16 }}><table><thead><tr><th>Data</th><th>Produto</th><th>Cliente</th><th>Banco</th><th className="n">Bruto</th><th className="n">Líquido</th></tr></thead><tbody>
      {rows.length === 0 && <tr><td colSpan={6} className="empty">Sem fechamentos.</td></tr>}
      {rows.map((c) => <tr key={c.id}><td>{dateBR(c.closedAt)}</td><td><span className="pill">{c.product}</span></td><td>{c.clientName}</td><td>{c.bank ?? "—"}</td><td className="n">{brl(Number(c.gross))}</td><td className="n">{brl(Number(c.gross) - Number(c.taxes) - Number(c.expenses))}</td></tr>)}</tbody></table></div>{t.node}</>);
}

export function Indicators({ master }: { master: boolean }) {
  const q = trpc.admin.indicators.useQuery();
  const cq = trpc.admin.commissions.useQuery();
  const utils = trpc.useUtils();
  const approve = trpc.admin.approveIndicator.useMutation({ onSuccess: () => utils.admin.indicators.invalidate() });
  const pay = trpc.admin.payCommission.useMutation({ onSuccess: () => { utils.admin.commissions.invalidate(); utils.admin.indicators.invalidate(); } });
  const [pct, setPct] = useState<Record<number, string>>({});
  const rows = (q.data ?? []) as any[]; const comms = (cq.data ?? []) as any[];
  return (<><h1>Indicadores</h1><p className="sub">Aprovação, percentual e comissões. A contraparte do contrato é registrada ao ativar.</p>
    <div className="tablewrap"><table><thead><tr><th>Indicador</th><th>Contrato</th><th>Link</th><th className="n">Indicações</th><th className="n">A pagar</th><th>Percentual e status</th></tr></thead><tbody>
      {rows.length === 0 && <tr><td colSpan={6} className="empty">Nenhum indicador cadastrado.</td></tr>}
      {rows.map((i) => <tr key={i.id}><td><b>{i.legal_name}</b><br /><span className="small muted">{i.document} · {i.email}<br />PIX: {i.pix_key}</span></td>
        <td className="small">Aceito {dateBR(i.accepted_at)}<br />{i.countersigned_at ? `Contraparte ${dateBR(i.countersigned_at)}` : <span className="pill warn">Sem contraparte</span>}</td>
        <td><span className="code">{i.code}</span></td><td className="n">{i.referrals}</td><td className="n">{brl(i.due)}</td>
        <td>{master ? <div className="row" style={{ flexWrap: "nowrap" }}><input style={{ width: 80 }} value={pct[i.id] ?? String(Number(i.commission_pct))} onChange={(e) => setPct({ ...pct, [i.id]: e.target.value })} aria-label="Percentual" inputMode="decimal" />
          <select style={{ width: 120 }} value={i.status} onChange={(e) => { const p = parseNum(pct[i.id] ?? String(Number(i.commission_pct))); if (!Number.isFinite(p) || p < 0 || p > 100) return alert("Percentual inválido."); approve.mutate({ id: i.id, pct: p, status: e.target.value as any }); }}>
            <option value="pendente">Pendente</option><option value="ativo">Ativo</option><option value="suspenso">Suspenso</option></select></div> : <span className="pill">{i.status}</span>}</td></tr>)}</tbody></table></div>
    <h2 style={{ fontSize: 20, margin: "28px 0 10px" }}>Comissões</h2>
    <div className="tablewrap"><table><thead><tr><th>Indicador</th><th>Fechamento</th><th className="n">Líquido</th><th className="n">%</th><th className="n">Comissão</th><th>Status</th></tr></thead><tbody>
      {comms.length === 0 && <tr><td colSpan={6} className="empty">Sem comissões.</td></tr>}
      {comms.map((c) => <tr key={c.id}><td>{c.legal_name}<br /><span className="small muted">PIX: {c.pix_key}</span></td><td>{c.product} · {c.client_name}</td><td className="n">{brl(Number(c.net_result))}</td><td className="n">{Number(c.pct)}</td><td className="n">{brl(Number(c.amount))}</td>
        <td>{master ? <select value={c.status} style={{ width: 120 }} onChange={(e) => pay.mutate({ id: c.id, status: e.target.value as any })}><option value="a_pagar">A pagar</option><option value="pago">Pago</option><option value="cancelado">Cancelado</option></select> : c.status}</td></tr>)}</tbody></table></div>
    <p className="small muted" style={{ marginTop: 10 }}>Exemplo do cálculo: bruto R$ 10.000, impostos R$ 1.000, despesas R$ 500 e 30% resultam em {brl(commissionFor({ gross: 10000, taxes: 1000, expenses: 500 }, 30).amount)}. O pagamento por PIX é manual: marque como pago depois de transferir.</p></>);
}

export function Users() {
  const q = trpc.admin.users.useQuery();
  const inv = trpc.admin.invites.useQuery();
  const trail = trpc.admin.auditTrail.useQuery();
  const utils = trpc.useUtils();
  const refresh = () => { utils.admin.users.invalidate(); utils.admin.invites.invalidate(); utils.admin.auditTrail.invalidate(); };
  const invite = trpc.admin.inviteStaff.useMutation({ onSuccess: refresh });
  const revoke = trpc.admin.revokeInvite.useMutation({ onSuccess: refresh });
  const role = trpc.admin.changeRole.useMutation({ onSuccess: refresh });
  const approve = trpc.admin.approveUser.useMutation({ onSuccess: refresh });
  const reject = trpc.admin.rejectUser.useMutation({ onSuccess: refresh });
  const create = trpc.admin.createStaff.useMutation({ onSuccess: refresh });
  const toggle = trpc.admin.setUserActive.useMutation({ onSuccess: refresh });
  const grant = trpc.admin.setCanImport.useMutation({ onSuccess: refresh });
  const me = trpc.auth.me.useQuery();
  const [f, setF] = useState({ email: "", role: "analista" as StaffRole });
  const [made, setMade] = useState<{ link: string; emailed: boolean; email: string } | null>(null);
  const [direct, setDirect] = useState({ name: "", email: "", password: "", role: "analista" as StaffRole });
  const [err, setErr] = useState("");
  const [msg, setMsg] = useState("");
  const copy = async (t: string) => { try { await navigator.clipboard.writeText(t); setMsg("Link copiado."); } catch { setMsg("Copie o link manualmente."); } };
  const act = (fn: () => Promise<unknown>) => async () => { setErr(""); setMsg(""); try { await fn(); } catch (x) { setErr(errMsg(x)); } };
  const STATE: Record<string, string> = { pendente: "warn", aceito: "ok", expirado: "", revogado: "bad" };
  const staff = (q.data ?? []).filter((u) => ["master", "analista", "assessor"].includes(u.role));
  const waiting = (q.data ?? []).filter((u) => u.role === "cliente" && !u.approved && u.active);
  const others = (q.data ?? []).filter((u) => !["master", "analista", "assessor"].includes(u.role) && !waiting.includes(u));
  return (<><h1>Equipe e acessos</h1><p className="sub">Quem entra no painel e no hub, com qual perfil. O perfil é definido aqui, nunca pelo login com Google.</p>
    {err && <p className="err" role="alert">{err}</p>}{msg && <p className="okmsg" role="status">{msg}</p>}

    {waiting.length > 0 && <div className="card" role="region" aria-label="Cadastros aguardando aprovação"><h3>Aguardando aprovação <span className="pill warn">{waiting.length}</span></h3>
      <p className="muted small">Essas pessoas já entraram, mas só veem a tela de espera até você liberar.</p>
      <div className="tablewrap"><table><thead><tr><th>Nome</th><th>E-mail</th><th>Cadastro</th><th /></tr></thead><tbody>
        {waiting.map((u) => <tr key={u.id}><td>{u.name}</td><td>{u.email}</td><td>{dateBR(u.createdAt)}</td><td className="n"><button className="btn sm primary" onClick={act(() => approve.mutateAsync({ id: u.id }))}>Aprovar</button> <button className="btn sm danger" onClick={act(() => reject.mutateAsync({ id: u.id }))}>Recusar</button></td></tr>)}</tbody></table></div></div>}

    <form className="card" style={{ marginTop: waiting.length ? 16 : 0 }} onSubmit={async (e) => { e.preventDefault(); setErr(""); setMsg(""); setMade(null); try { const r = await invite.mutateAsync(f); setMade({ link: r.link, emailed: r.emailed, email: f.email }); setF({ email: "", role: f.role }); } catch (x) { setErr(errMsg(x)); } }}>
      <h3>Convidar para a equipe</h3>
      <div className="grid3">
        <Field label="E-mail da pessoa"><input type="email" value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} required /></Field>
        <Field label="Perfil" hint={ROLE_HELP[f.role]}><select value={f.role} onChange={(e) => setF({ ...f, role: e.target.value as StaffRole })}>{STAFF_ROLES.map((r) => <option key={r} value={r}>{ROLE_LABEL[r]}</option>)}</select></Field>
        <div style={{ alignSelf: "end" }}><Button className="primary" loading={invite.isPending}>Gerar convite</Button></div>
      </div>
      {made && <div className="banner ok" role="status"><b>Convite criado para {made.email}.</b> {made.emailed ? "Enviamos por e-mail e o link também está abaixo." : "O envio por e-mail não está ativo, então envie o link você mesmo."} O link aparece só agora e vale por 7 dias, uso único.
        <div className="row" style={{ marginTop: 8 }}><span className="code">{made.link}</span><button type="button" className="btn sm" onClick={() => copy(made.link)}>Copiar link</button></div></div>}
    </form>

    <h3 style={{ margin: "24px 0 8px" }}>Convites</h3>
    <div className="tablewrap"><table><thead><tr><th>E-mail</th><th>Perfil</th><th>Situação</th><th>Vale até</th><th /></tr></thead><tbody>
      {(inv.data ?? []).length === 0 && <tr><td colSpan={5} className="empty">Nenhum convite ainda.</td></tr>}
      {(inv.data ?? []).map((i) => <tr key={i.id}><td>{i.email}</td><td>{ROLE_LABEL[i.role] ?? i.role}</td><td><span className={`pill ${STATE[i.state]}`}>{i.state}</span></td><td>{dateBR(i.expiresAt)}</td><td className="n">{i.state === "pendente" && <button className="btn sm danger" onClick={act(() => revoke.mutateAsync({ id: i.id }))}>Revogar</button>}</td></tr>)}</tbody></table></div>

    <h3 style={{ margin: "24px 0 8px" }}>Equipe</h3>
    <div className="tablewrap"><table><thead><tr><th>Nome</th><th>E-mail</th><th>Perfil</th><th>Importar base</th><th>Desde</th><th /></tr></thead><tbody>
      {staff.map((u) => { const self = u.id === me.data?.id; return <tr key={u.id}><td>{u.name}{self && <span className="tag">você</span>}</td><td>{u.email}</td>
        <td>{self ? <span className="pill">{ROLE_LABEL[u.role]}</span> : <select className="sel" aria-label={`Perfil de ${u.name}`} value={u.role} onChange={(e) => act(() => role.mutateAsync({ id: u.id, role: e.target.value as StaffRole }))()}>{STAFF_ROLES.map((r) => <option key={r} value={r}>{ROLE_LABEL[r]}</option>)}</select>}</td>
        <td>{u.role === "master" ? <span className="small muted">sempre</span> : u.role === "analista" ? <label className="inline"><input type="checkbox" checked={!!u.canImport} onChange={(e) => act(() => grant.mutateAsync({ id: u.id, allow: e.target.checked }))()} aria-label={`Liberar importação da Base CRM para ${u.name}`} /><span className="small">{u.canImport ? "liberado" : "bloqueado"}</span></label> : <span className="small muted">n/a</span>}</td>
        <td>{dateBR(u.createdAt)}</td><td className="n">{!self && <button className="btn sm" onClick={act(() => toggle.mutateAsync({ id: u.id, active: !u.active }))}>{u.active ? "Desativar" : "Reativar"}</button>}{!u.active && <span className="pill bad" style={{ marginLeft: 6 }}>desativado</span>}</td></tr>; })}</tbody></table></div>

    <details className="card" style={{ marginTop: 16 }}><summary style={{ cursor: "pointer", fontWeight: 600 }}>Criar conta com senha definida por você</summary>
      <p className="muted small">Use só quando a pessoa não puder aceitar o convite por link. Combine a senha por um canal seguro e peça para ela trocar.</p>
      <form onSubmit={async (e) => { e.preventDefault(); await act(async () => { await create.mutateAsync(direct); setDirect({ name: "", email: "", password: "", role: "analista" }); setMsg("Conta criada."); })(); }}><div className="grid4">
        <Field label="Nome"><input value={direct.name} onChange={(e) => setDirect({ ...direct, name: e.target.value })} required /></Field>
        <Field label="E-mail"><input type="email" value={direct.email} onChange={(e) => setDirect({ ...direct, email: e.target.value })} required /></Field>
        <Field label="Senha (10+ caracteres)"><input type="password" value={direct.password} onChange={(e) => setDirect({ ...direct, password: e.target.value })} required minLength={10} autoComplete="new-password" /></Field>
        <Field label="Perfil"><select value={direct.role} onChange={(e) => setDirect({ ...direct, role: e.target.value as StaffRole })}>{STAFF_ROLES.map((r) => <option key={r} value={r}>{ROLE_LABEL[r]}</option>)}</select></Field></div>
        <div style={{ marginTop: 14 }}><Button className="primary" loading={create.isPending}>Criar conta</Button></div></form></details>

    {others.length > 0 && <><h3 style={{ margin: "24px 0 8px" }}>Clientes e indicadores</h3><div className="tablewrap"><table><thead><tr><th>Nome</th><th>E-mail</th><th>Perfil</th><th /></tr></thead><tbody>
      {others.map((u) => <tr key={u.id}><td>{u.name}</td><td>{u.email}</td><td><span className="pill">{ROLE_LABEL[u.role] ?? u.role}</span></td><td className="n"><button className="btn sm" onClick={act(() => toggle.mutateAsync({ id: u.id, active: !u.active }))}>{u.active ? "Desativar" : "Reativar"}</button></td></tr>)}</tbody></table></div></>}

    <h3 style={{ margin: "24px 0 8px" }}>Registro de acessos</h3>
    <div className="tablewrap"><table><thead><tr><th>Quando</th><th>Quem</th><th>Ação</th><th>Detalhe</th></tr></thead><tbody>
      {(trail.data ?? []).length === 0 && <tr><td colSpan={4} className="empty">Sem registros.</td></tr>}
      {(trail.data ?? []).map((a) => <tr key={a.id}><td className="num">{new Date(a.createdAt).toLocaleString("pt-BR")}</td><td>{a.actor}</td><td><span className="code">{a.action}</span></td><td className="small muted">{a.meta ? Object.entries(a.meta).map(([k, v]) => `${k}: ${String(v)}`).join(" · ") : ""}</td></tr>)}</tbody></table></div>
  </>);
}
