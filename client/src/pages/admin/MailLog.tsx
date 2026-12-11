import { useState } from "react";
import { trpc } from "../../lib/trpc";

const LABEL: Record<string, string> = { enviado: "Enviado", falhou: "Falhou", simulado: "Simulado" };
const when = (d: string | Date) => new Date(d).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" });

/** Histórico de e-mails que o sistema enviou: destinatário, assunto e resultado. O corpo não é guardado. */
export default function MailLog({ embedded = false }: { embedded?: boolean }) {
  const [status, setStatus] = useState<"" | "enviado" | "falhou" | "simulado">("");
  const [q, setQ] = useState("");
  const r = trpc.admin.mailLog.useQuery({ status: status || undefined, q: q.trim() || undefined, limit: 100 }, { refetchInterval: 30_000 });
  const t = r.data?.last7 ?? {};
  return (
    <div>
      {!embedded && <h1 style={{ fontSize: 22, marginBottom: 4 }}>Caixa de e-mails</h1>}
      <p className="muted">Tudo que o sistema enviou por e-mail: cadastro, senha, demandas, convites e avisos. {r.data && (r.data.provider ? <>Envio pelo Resend, remetente <b>{r.data.from}</b>.</> : <b>Resend não configurado: os envios aparecem como simulados e nada sai de verdade.</b>)}</p>
      <div className="kpis" style={{ display: "flex", gap: 12, margin: "14px 0", flexWrap: "wrap" }}>
        {(["enviado", "falhou", "simulado"] as const).map((s) => (
          <button key={s} type="button" className={`card ${status === s ? "on" : ""}`} style={{ minWidth: 140, textAlign: "left", cursor: "pointer" }} onClick={() => setStatus(status === s ? "" : s)} aria-pressed={status === s}>
            <div className="muted small">{LABEL[s]} nos últimos 7 dias</div>
            <b style={{ fontSize: 22 }}>{t[s] ?? 0}</b>
          </button>
        ))}
      </div>
      <div className="tools" style={{ marginBottom: 10 }}>
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Buscar por destinatário ou assunto" aria-label="Buscar e-mails" style={{ maxWidth: 360 }} />
      </div>
      {r.isLoading ? <p className="muted">Carregando…</p> : r.error ? <p role="alert">{r.error.message}</p> : (
        <div className="tablewrap">
          <table>
            <thead><tr><th>Quando</th><th>Para</th><th>Assunto</th><th>Resultado</th></tr></thead>
            <tbody>
              {(r.data?.rows ?? []).map((m) => (
                <tr key={m.id}>
                  <td className="nowrap">{when(m.createdAt)}</td>
                  <td>{m.toEmail}</td>
                  <td>{m.subject}</td>
                  <td>{LABEL[m.status] ?? m.status}{m.error && <span className="muted small"><br />{m.error}</span>}</td>
                </tr>
              ))}
              {!r.data?.rows.length && <tr><td colSpan={4} className="muted">Nenhum e-mail registrado{status || q ? " com esse filtro" : " ainda"}. O histórico começa a partir desta versão.</td></tr>}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
