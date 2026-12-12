import { useState } from "react";
import { trpc, errMsg } from "../lib/trpc";

/** Aviso para quem entrou e ainda não confirmou o e-mail, com reenvio do link. */
export function VerifyBanner() {
  const me = trpc.auth.me.useQuery();
  const resend = trpc.auth.resendVerification.useMutation();
  const [msg, setMsg] = useState("");
  if (!me.data || me.data.emailVerified) return null;
  const send = async () => {
    setMsg("");
    try { await resend.mutateAsync(); setMsg(`Link enviado para ${me.data!.email}.`); } catch (e) { setMsg(errMsg(e)); }
  };
  return (
    <div className="card verify-banner" role="status">
      <div><b>Confirme seu e-mail</b><br /><span className="muted small">Enviamos um link para {me.data.email}. A confirmação protege a sua conta e libera o acesso aos seus dados.</span>{msg && <><br /><span className="small">{msg}</span></>}</div>
      <button className="btn sm" type="button" onClick={send} disabled={resend.isPending}>{resend.isPending ? "Enviando…" : "Reenviar link"}</button>
    </div>
  );
}
