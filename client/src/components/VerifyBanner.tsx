import { useState } from "react";
import { trpc, errMsg } from "../lib/trpc";

/** Aviso para conta com e-mail ainda não confirmado. Sem confirmação, nada é vinculado pelo e-mail. */
export default function VerifyBanner() {
  const me = trpc.auth.me.useQuery();
  const resend = trpc.auth.resendVerification.useMutation();
  const [msg, setMsg] = useState("");
  if (!me.data || me.data.emailVerified) return null;
  const send = async () => {
    setMsg("");
    try {
      const r = await resend.mutateAsync();
      setMsg(r.status === "enviado" ? `Link enviado para ${me.data!.email}. Veja também o spam.`
        : r.status === "ja_confirmado" ? "Seu e-mail já está confirmado."
        : r.status === "nao_configurado" ? "O envio de e-mails ainda não está ativo. Fale com a equipe da Propósito."
        : "Não conseguimos enviar agora. Tente de novo em alguns minutos.");
    } catch (x) { setMsg(errMsg(x)); }
  };
  return (
    <div className="verify-banner" role="status">
      <p style={{ margin: 0 }}><b>Confirme seu e-mail.</b> Enviamos um link para <b>{me.data.email}</b>. Até confirmar, só aparecem aqui as demandas que você abriu logado nesta conta.</p>
      <p className="verify-actions small">
        <button type="button" className="btn" onClick={send} disabled={resend.isPending}>{resend.isPending ? "Enviando…" : "Reenviar e-mail de confirmação"}</button>
        {msg && <span className="muted" aria-live="polite">{msg}</span>}
      </p>
    </div>
  );
}
