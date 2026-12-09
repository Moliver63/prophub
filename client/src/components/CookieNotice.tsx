import { useEffect, useRef, useState } from "react";
import { Link } from "wouter";
import { LEGAL_PATHS } from "@shared/legal";

export type CookieChoice = "all" | "essential" | null;
export const COOKIE_KEY = "ph_cookies";
export function readChoice(): CookieChoice { try { const v = localStorage.getItem(COOKIE_KEY); return v === "all" || v === "essential" ? v : null; } catch { return null; } }

/** Consentimento para cookies de medição. Só aparece sozinho se houver Analytics configurado; o rodapé reabre a qualquer momento. */
export default function CookieNotice({ analytics, onChange }: { analytics: boolean; onChange: (c: CookieChoice) => void }) {
  const [open, setOpen] = useState(false);
  const [forced, setForced] = useState(false);
  const first = useRef<HTMLButtonElement>(null);
  useEffect(() => { if (analytics && readChoice() === null) setOpen(true); }, [analytics]);
  useEffect(() => { const f = () => { setForced(true); setOpen(true); }; window.addEventListener("ph:cookies", f); return () => window.removeEventListener("ph:cookies", f); }, []);
  useEffect(() => { if (open && forced) first.current?.focus(); }, [open, forced]);
  if (!open) return null;
  const choose = (c: "all" | "essential") => { try { localStorage.setItem(COOKIE_KEY, c); } catch { /* sem storage */ } onChange(c); setOpen(false); setForced(false); };
  const cur = readChoice();
  return (
    <div className="cookie" role="dialog" aria-label="Preferências de cookies" aria-live="polite">
      {analytics ? (
        <>
          <p><b>Cookies.</b> Usamos cookies essenciais para o login e a segurança. Com a sua permissão, também usamos o Google Analytics para entender como o site é usado e melhorá-lo. Veja a <Link href={LEGAL_PATHS.privacidade}>Política de Privacidade</Link>.{cur ? ` Sua escolha atual: ${cur === "all" ? "aceitar medição" : "somente essenciais"}.` : ""}</p>
          <div className="cookie-actions">
            <button ref={first} type="button" className="btn" onClick={() => choose("essential")}>Só os essenciais</button>
            <button type="button" className="btn" onClick={() => choose("all")}>Aceitar medição</button>
          </div>
        </>
      ) : (
        <>
          <p><b>Cookies.</b> Este site usa apenas cookies essenciais, necessários para o login e a segurança, e não faz medição de audiência. Veja a <Link href={LEGAL_PATHS.privacidade}>Política de Privacidade</Link>.</p>
          <div className="cookie-actions"><button ref={first} type="button" className="btn" onClick={() => { setOpen(false); setForced(false); }}>Entendi</button></div>
        </>
      )}
    </div>
  );
}
