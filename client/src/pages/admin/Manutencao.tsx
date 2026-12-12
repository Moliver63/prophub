import { FilaBaseCrm } from "./CadastroUnico";
import { useEffect, useState } from "react";
import { Link } from "wouter";
import { trpc, errMsg } from "../../lib/trpc";
import { Button, Field } from "../../components/ui";
import { MODULES, MODULE_STATES, STATE_LABEL, AREA_LABEL, MAINTENANCE_DEFAULT_MESSAGE, MAINTENANCE_MESSAGE_MAX, moduleByKey, stateOf, suggestion, type ModuleArea, type ModuleDef, type ModuleState } from "@shared/modules";

const dateBR = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString("pt-BR") : "");
const STATE_HELP: Record<ModuleState, string> = {
  ligado: "Aparece no menu e funciona.",
  oculto: "Some do menu e dos links. Quem tem o endereço ainda abre. Nada é apagado.",
  desligado: "Some do menu e o endereço mostra \"em manutenção\". Nada é apagado.",
};
const PILL: Record<ModuleState, string> = { ligado: "ok", oculto: "warn", desligado: "bad" };

/** Pares de abas parecidas, cada par uma vez só. */
const PAIRS: [ModuleDef, ModuleDef][] = (() => {
  const seen = new Set<string>(); const out: [ModuleDef, ModuleDef][] = [];
  for (const m of MODULES) for (const o of m.overlaps ?? []) {
    const id = [m.key, o].sort().join("|"); if (seen.has(id)) continue; seen.add(id);
    const other = moduleByKey(o); if (other) out.push([m, other]);
  }
  return out;
})();

export default function Manutencao() {
  const q = trpc.admin.modules.useQuery();
  const utils = trpc.useUtils();
  const done = () => { utils.admin.modules.invalidate(); utils.public.modules.invalidate(); utils.admin.auditTrail.invalidate(); };
  const set = trpc.admin.setModule.useMutation({ onSuccess: done });
  const maint = trpc.admin.setMaintenance.useMutation({ onSuccess: done });
  const [err, setErr] = useState(""); const [msg, setMsg] = useState("");
  const [text, setText] = useState("");
  useEffect(() => { if (q.data) setText(q.data.settings.maintenance.message); }, [q.data?.settings.maintenance.message]);
  if (q.isLoading) return <p className="muted">Carregando…</p>;
  if (!q.data) return <p className="err" role="alert">{errMsg(q.error)}</p>;
  const { settings, usage } = q.data;

  const change = async (m: ModuleDef, state: ModuleState) => {
    setErr(""); setMsg("");
    try { await set.mutateAsync({ key: m.key, state }); setMsg(`${m.label}: ${STATE_LABEL[state].toLowerCase()}.`); } catch (x) { setErr(errMsg(x)); }
  };
  const toggleSite = async (on: boolean) => {
    setErr(""); setMsg("");
    try { await maint.mutateAsync({ on, message: text.trim() }); setMsg(on ? "Site em manutenção. A equipe continua entrando normalmente." : "Site de volta ao ar."); } catch (x) { setErr(errMsg(x)); }
  };
  const use = (m: ModuleDef) => {
    const u = usage[m.key];
    if (!m.usage) return <span className="small muted">não guarda dados</span>;
    if (!u || u.count === 0) return <span className="small muted">sem registros</span>;
    return <span className="small"><b>{u.count.toLocaleString("pt-BR")}</b> {u.count === 1 ? "registro" : "registros"}{u.last && <span className="muted"> · último em {dateBR(u.last)}</span>}</span>;
  };
  const control = (m: ModuleDef) => {
    const st = stateOf(settings, m.key);
    if (m.locked) return <span className="small muted">sempre ligada</span>;
    return <div className="seg" role="radiogroup" aria-label={`Estado de ${m.label}`} style={{ minWidth: 270 }}>
      {MODULE_STATES.map((s) => <button key={s} type="button" role="radio" aria-checked={st === s} className={st === s ? "on" : ""} title={STATE_HELP[s]} disabled={set.isPending} onClick={() => st !== s && change(m, s)}>{STATE_LABEL[s]}</button>)}
    </div>;
  };
  const changed = MODULES.filter((m) => stateOf(settings, m.key) !== "ligado").length;
  const tips = MODULES.map((m) => ({ m, tip: suggestion(m.key, usage, settings) })).filter((x) => x.tip);

  return (<>
    <FilaBaseCrm />
    <h1>Manutenção</h1>
    <p className="sub">Liga, oculta ou desliga cada aba do site e do painel. Só o Master vê esta tela. Nenhuma opção apaga dados, e tudo se desfaz num clique. Cada mudança fica no Registro de acessos.</p>
    {err && <p className="err" role="alert">{err}</p>}{msg && <p className="okmsg" role="status">{msg}</p>}

    <div className={`card ${settings.maintenance.on ? "banner bad" : ""}`} role="region" aria-label="Modo manutenção do site">
      <div className="row between" style={{ alignItems: "start", gap: 16 }}>
        <div><h3 style={{ marginTop: 0 }}>Site inteiro em manutenção {settings.maintenance.on ? <span className="pill bad">ligado</span> : <span className="pill ok">desligado</span>}</h3>
          <p className="muted small" style={{ margin: 0 }}>O público vê só o aviso abaixo e não consegue abrir demanda, acompanhar, se cadastrar nem usar o hub. Login, páginas legais e o painel continuam para a equipe.</p></div>
        <Button className={settings.maintenance.on ? "primary" : "danger"} loading={maint.isPending} onClick={() => toggleSite(!settings.maintenance.on)}>{settings.maintenance.on ? "Tirar da manutenção" : "Colocar em manutenção"}</Button>
      </div>
      <div className="row" style={{ alignItems: "end", marginTop: 12 }}>
        <Field label="Aviso para o público" hint={`Vazio usa: "${MAINTENANCE_DEFAULT_MESSAGE}"`} style={{ flex: 1 }}><input value={text} maxLength={MAINTENANCE_MESSAGE_MAX} onChange={(e) => setText(e.target.value)} placeholder="Ex.: Voltamos às 10h." /></Field>
        {settings.maintenance.on && text.trim() !== settings.maintenance.message && <Button loading={maint.isPending} onClick={() => toggleSite(true)}>Salvar aviso</Button>}
      </div>
    </div>

    <div className="card" style={{ marginTop: 16 }} role="region" aria-label="Compatibilização das abas">
      <h3 style={{ marginTop: 0 }}>Compatibilização</h3>
      <p className="muted small">O painel tem duas origens de dados: a <b>Base CRM</b>, importada da planilha da Propósito, e o <b>hub financeiro</b>, alimentado pelo site. A Base CRM é o padrão: o que entra pelo site (demandas, consultas de câmbio, fechamentos) também aparece nas abas dela, marcado como Site. Por isso as telas do hub destes pares vêm ocultas. Elas continuam abrindo pelo botão Abrir no hub de cada card, para documentos, etapas e propostas.</p>
      {tips.length > 0 && <div className="banner warn">{tips.map(({ m, tip }) => <div key={m.key} className="row between" style={{ gap: 8 }}><span><b>{m.label}</b>: {tip}</span><button type="button" className="btn sm" onClick={() => change(m, "oculto")}>Ocultar {m.label}</button></div>)}</div>}
      <div className="tablewrap"><table><thead><tr><th>Base CRM (planilha)</th><th>Uso</th><th>Hub financeiro (site)</th><th>Uso</th></tr></thead><tbody>
        {PAIRS.map(([a, b]) => { const [crm, hub] = a.area === "hub" ? [b, a] : [a, b]; return <tr key={crm.key + hub.key}>
          <td>{crm.label} <span className={`pill ${PILL[stateOf(settings, crm.key)]}`}>{STATE_LABEL[stateOf(settings, crm.key)]}</span><div className="small muted">{crm.help}</div></td><td>{use(crm)}</td>
          <td>{hub.label} <span className={`pill ${PILL[stateOf(settings, hub.key)]}`}>{STATE_LABEL[stateOf(settings, hub.key)]}</span><div className="small muted">{hub.help}</div></td><td>{use(hub)}</td></tr>; })}
      </tbody></table></div>
    </div>

    <p className="small muted" style={{ margin: "20px 0 4px" }}>{changed === 0 ? "Todas as abas estão ligadas." : `${changed} ${changed === 1 ? "aba oculta ou desligada" : "abas ocultas ou desligadas"}.`} <b>Ligada</b>: {STATE_HELP.ligado} <b>Oculta</b>: {STATE_HELP.oculto} <b>Desligada</b>: {STATE_HELP.desligado}</p>

    {(Object.keys(AREA_LABEL) as ModuleArea[]).map((area) => <section key={area} aria-label={AREA_LABEL[area]}>
      <h3 style={{ margin: "20px 0 8px" }}>{AREA_LABEL[area]}</h3>
      {area !== "site" && <p className="small muted" style={{ margin: "0 0 8px" }}>Desligada aqui some para os analistas. Você, como Master, ainda abre pelo endereço para conferir.</p>}
      {area === "site" && <p className="small muted" style={{ margin: "0 0 8px" }}>Desligada aqui o servidor também recusa a ação, não é só esconder o botão. A equipe logada continua vendo, para testar.</p>}
      <div className="tablewrap"><table><thead><tr><th>Aba</th><th>Uso</th><th>Estado</th></tr></thead><tbody>
        {MODULES.filter((m) => m.area === area).map((m) => <tr key={m.key}>
          <td><b>{m.label}</b>{m.path && <> · <Link href={m.path} className="small">abrir</Link></>}<div className="small muted">{m.help}{m.overlaps?.length ? ` Parecida com: ${m.overlaps.map((o) => moduleByKey(o)?.label).join(", ")}.` : ""}</div></td>
          <td>{use(m)}</td><td>{control(m)}</td></tr>)}
      </tbody></table></div>
    </section>)}
  </>);
}
