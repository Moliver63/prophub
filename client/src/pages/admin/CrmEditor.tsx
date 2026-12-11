import { useState } from "react";
import { Link } from "wouter";
import { trpc, errMsg } from "../../lib/trpc";
import { Button } from "../../components/ui";
import { specOf } from "@shared/crmsheet";
import { SOURCE_LABEL, lockedKeys, siteLink, type CrmSource, type EditableKind } from "@shared/crmsync";

export type EditRec = { id: number; ref: string; name: string | null; data: Record<string, any>; source?: string; manualKeys?: string[]; updatedBy?: string | null; updatedAt?: string | Date | null };

const SRC_PILL: Record<string, string> = { planilha: "", site: "brass", equipe: "ok" };
/** Selo de origem do registro. A planilha é o padrão, então só aparece selo para site e equipe. */
export function SourceTag({ r }: { r: { source?: string; manualKeys?: string[] } }) {
  const src = (r.source ?? "planilha") as CrmSource;
  if (src === "planilha" && !(r.manualKeys?.length)) return null;
  const label = src === "planilha" ? "Editado" : SOURCE_LABEL[src];
  return <span className={`pill ${SRC_PILL[src] || "warn"}`} style={{ marginLeft: 6, fontSize: 11 }} title={src === "planilha" ? "Veio da planilha e teve campo alterado no sistema" : `Criado pelo ${label.toLowerCase()}`}>{label}</span>;
}

const asText = (v: unknown) => (v == null ? "" : typeof v === "number" ? String(v).replace(".", ",") : String(v));

/** Formulário de criar ou editar, com os mesmos campos da planilha daquele tipo. */
export function CrmEditor({ kind, rec, onClose, master }: { kind: EditableKind; rec?: EditRec | null; onClose: () => void; master: boolean }) {
  const spec = specOf(kind)!;
  const utils = trpc.useUtils();
  const done = () => { utils.crm.list.invalidate(); utils.crm.overview.invalidate(); utils.crm.facets.invalidate(); };
  const save = trpc.crm.save.useMutation({ onSuccess: done });
  const remove = trpc.crm.remove.useMutation({ onSuccess: done });
  const locked = new Set(rec ? lockedKeys(kind, rec.ref) : []);
  const manual = new Set(rec?.manualKeys ?? []);
  const [f, setF] = useState<Record<string, string>>(() => Object.fromEntries(spec.fields.map((x) => [x.key, asText(rec?.data[x.key])])));
  const [err, setErr] = useState("");
  const link = rec ? siteLink(rec.ref) : null;
  const submit = async (e: React.FormEvent) => {
    e.preventDefault(); setErr("");
    const data: Record<string, string | null> = {};
    for (const x of spec.fields) if (!locked.has(x.key)) data[x.key] = f[x.key].trim() === "" ? null : f[x.key];
    try { await save.mutateAsync({ kind, id: rec?.id, data }); onClose(); } catch (x) { setErr(errMsg(x)); }
  };
  const title = rec ? `Editar ${rec.name ?? spec.label.toLowerCase()}` : `Novo em ${spec.label}`;
  return (
    <div className="crm-modal" role="dialog" aria-modal="true" aria-label={title} onClick={onClose}>
      <form className="card" onClick={(e) => e.stopPropagation()} onSubmit={submit}>
        <div className="row between"><h2 style={{ margin: 0 }}>{title}{rec && <SourceTag r={rec} />}</h2><button type="button" className="btn" onClick={onClose}>Fechar</button></div>
        <p className="muted small" style={{ margin: "6px 0 0" }}>
          {rec ? <>Os campos que você alterar ficam protegidos: a próxima importação da planilha só os preenche se estiverem vazios.</> : <>Mesmos campos da planilha. O registro fica marcado como criado pela equipe e a importação da planilha não o apaga.</>}
          {link && <> Este registro vem do site. <Link href={link}>Abrir no hub</Link> para documentos, etapa e propostas.</>}
        </p>
        <div className="grid3" style={{ marginTop: 14 }}>
          {spec.fields.map((x) => {
            const id = `crm-${kind}-${x.key}`;
            const isLocked = locked.has(x.key);
            const lab = `${x.label}${x.required ? " *" : ""}`;
            return <label key={x.key} className="field" htmlFor={id}>
              <span className="lab">{lab}{manual.has(x.key) && !isLocked && rec?.source === "planilha" && <span className="hint"> · alterado no sistema</span>}</span>
              <input id={id} type={x.type === "date" ? "date" : "text"} inputMode={x.type === "number" ? "decimal" : undefined} value={f[x.key]} disabled={isLocked}
                onChange={(e) => setF({ ...f, [x.key]: e.target.value })} required={x.required} />
              {isLocked && <span className="hint">Segue a demanda do site.</span>}
            </label>;
          })}
        </div>
        {rec?.updatedBy && rec.updatedAt && <p className="small muted" style={{ marginTop: 10 }}>Última alteração: {rec.updatedBy} em {new Date(rec.updatedAt).toLocaleString("pt-BR")}.</p>}
        {err && <p className="err" role="alert">{err}</p>}
        <div className="row between" style={{ marginTop: 16 }}>
          <span>{master && rec?.source === "equipe" && <button type="button" className="btn danger" disabled={remove.isPending} onClick={async () => { if (!confirm("Excluir este registro? Não dá para desfazer.")) return; setErr(""); try { await remove.mutateAsync({ id: rec.id }); onClose(); } catch (x) { setErr(errMsg(x)); } }}>Excluir</button>}</span>
          <Button className="primary" loading={save.isPending}>{rec ? "Salvar alterações" : "Criar registro"}</Button>
        </div>
      </form>
    </div>
  );
}
