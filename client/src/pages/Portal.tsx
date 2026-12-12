import { useEffect, useState } from "react";
import { VerifyBanner } from "../components/VerifyBanner";
import { Link, useLocation, useSearch } from "wouter";
import { trpc } from "../lib/trpc";
import { DemandView } from "./Track";
import { STAGES, SERVICE_BY_KEY } from "@shared/catalog";
import { brl, dateBR } from "@shared/format";

export function Indicator() {
  const q = trpc.indicator.mine.useQuery();
  const [copied, setCopied] = useState(false);
  if (!q.data) return null;
  const { indicator: i, referred, commissions, acceptance, link } = q.data;
  const due = commissions.filter((c) => c.status === "a_pagar").reduce((s, c) => s + Number(c.amount), 0);
  const paid = commissions.filter((c) => c.status === "pago").reduce((s, c) => s + Number(c.amount), 0);
  return (
    <section style={{ marginBottom: 48 }}>
      <h2 className="display" style={{ fontSize: 36, marginBottom: 16 }}>Painel do indicador</h2>
      {i.status !== "ativo" ? (
        <div className="card"><span className="pill warn">{i.status === "pendente" ? "Aguardando aprovação" : "Suspenso"}</span>
          <p style={{ margin: "12px 0 0" }}>{i.status === "pendente" ? "Você aceitou o contrato digital. Nossa equipe confere o cadastro, define o percentual e libera o seu link. Você recebe um e-mail quando isso acontecer." : "Seu cadastro está suspenso. Fale com a equipe."}</p></div>
      ) : (
        <>
          <div className="card"><p className="lab" style={{ margin: "0 0 6px" }}>Seu link de indicação</p>
            <div className="row"><span className="code grow">{link}</span><button className="btn sm" onClick={() => { navigator.clipboard?.writeText(link); setCopied(true); setTimeout(() => setCopied(false), 2000); }}>{copied ? "Copiado" : "Copiar"}</button></div></div>
          <div className="kpis" style={{ marginTop: 16 }}>
            <div className="kpi"><span className="v">{referred.length}</span><span className="l">Demandas indicadas</span></div>
            <div className="kpi"><span className="v">{Number(i.commissionPct).toLocaleString("pt-BR")}%</span><span className="l">Percentual sobre o líquido</span></div>
            <div className="kpi"><span className="v">{brl(due)}</span><span className="l">A receber</span></div>
            <div className="kpi"><span className="v">{brl(paid)}</span><span className="l">Já pago</span></div>
          </div>
        </>
      )}
      <div className="grid2" style={{ marginTop: 16, alignItems: "start" }}>
        <div className="tablewrap"><table><thead><tr><th>Cliente</th><th>Etapa</th><th>Data</th></tr></thead><tbody>
          {referred.length === 0 && <tr><td colSpan={3} className="empty">Nenhuma indicação ainda.</td></tr>}
          {referred.map((r) => <tr key={r.id}><td>{r.contactName}<br /><span className="small muted">{r.protocol}</span></td><td><span className="pill">{STAGES.find((s) => s.key === r.stage)?.label}</span></td><td>{dateBR(r.createdAt)}</td></tr>)}</tbody></table></div>
        <div className="tablewrap"><table><thead><tr><th>Líquido</th><th className="n">Comissão</th><th>Status</th></tr></thead><tbody>
          {commissions.length === 0 && <tr><td colSpan={3} className="empty">Sem comissões geradas.</td></tr>}
          {commissions.map((c) => <tr key={c.id}><td className="num">{brl(Number(c.netResult))}</td><td className="n">{brl(Number(c.amount))}</td><td><span className={`pill ${c.status === "pago" ? "ok" : "warn"}`}>{c.status === "pago" ? "Pago" : "A pagar"}</span></td></tr>)}</tbody></table></div>
      </div>
      {acceptance && <p className="small muted" style={{ marginTop: 16 }}>Contrato versão {acceptance.version} aceito em {dateBR(acceptance.acceptedAt)}{acceptance.countersignedAt ? `, com contraparte da Propósito em ${dateBR(acceptance.countersignedAt)}` : ", aguardando contraparte"}. Chave PIX cadastrada: {i.pixKey}.</p>}
    </section>
  );
}

/** Tela de espera de quem se cadastrou e aguarda o ok da equipe. */
export function WaitingScreen() {
  const me = trpc.auth.me.useQuery();
  const [, go] = useLocation();
  const utils = trpc.useUtils();
  const logout = trpc.auth.logout.useMutation({ onSuccess: async () => { await utils.auth.me.invalidate(); go("/"); } });
  if (!me.data) return null;
  return (
    <div className="narrow page-head">
      <span className="eyebrow">Cadastro recebido</span>
      <h1 className="page-title" style={{ marginTop: 8 }}>Aguardando aprovação</h1>
      <VerifyBanner />
      <p className="muted">Olá, {me.data.name.split(" ")[0]}. Seu login está confirmado, mas o acesso completo depende do ok da equipe da Propósito. Avisamos por e-mail em {me.data.email} assim que for liberado.</p>
      <p className="small muted">Enquanto isso, você pode <Link href="/acompanhar">acompanhar uma demanda</Link> com protocolo e e-mail.</p>
      <p className="row"><Link href="/conta" className="btn">Minha conta</Link><button className="btn" onClick={() => logout.mutate()}>Sair</button></p>
    </div>
  );
}

/** Solicitações (demandas) da pessoa, com o detalhe e o envio de documentos. Parte da área única do cliente. */
export function MyRequests({ initial = "" }: { initial?: string }) {
  const me = trpc.auth.me.useQuery();
  const list = trpc.portal.myDemands.useQuery(undefined, { enabled: !!me.data });
  const [sel, setSel] = useState(initial);
  const one = trpc.portal.demand.useQuery({ protocol: sel }, { enabled: !!sel });
  if (!me.data) return null;
  return (
    <section aria-labelledby="sol-h">
      <div className="row between"><h2 id="sol-h" className="h3">Solicitações</h2><Link href="/demanda" className="btn sm">Nova solicitação</Link></div>
      {!sel ? (
        <div className="tablewrap"><table><thead><tr><th>Protocolo</th><th>Serviços</th><th>Etapa</th><th>Aberta em</th><th /></tr></thead><tbody>
          {(list.data ?? []).length === 0 && <tr><td colSpan={5} className="empty">Você ainda não tem solicitações. <Link href="/demanda">Abrir a primeira</Link>.</td></tr>}
          {(list.data ?? []).map((d) => <tr key={d.id}><td><b>{d.protocol}</b></td><td>{(d.services as string[]).map((s) => SERVICE_BY_KEY[s as keyof typeof SERVICE_BY_KEY]?.label ?? s).join(", ")}</td><td><span className="pill">{STAGES.find((s) => s.key === d.stage)?.label}</span></td><td>{dateBR(d.createdAt)}</td><td className="n"><button className="btn sm" onClick={() => setSel(d.protocol)}>Abrir</button></td></tr>)}
        </tbody></table></div>
      ) : (
        <div style={{ maxWidth: 760 }}><button className="linkbtn" onClick={() => setSel("")} style={{ marginBottom: 12 }}>← Voltar à lista</button>
          {one.data && <DemandView protocol={sel} email={me.data.email} data={one.data} onChanged={() => one.refetch()} />}</div>
      )}
    </section>
  );
}

/** /portal agora é a área única em /hub. O endereço antigo continua valendo (links de e-mail e favoritos). */
export default function Portal() {
  const [, go] = useLocation();
  const search = useSearch();
  useEffect(() => { go(`/hub${search ? `?${search}` : ""}`, { replace: true }); }, [go, search]);
  return null;
}
