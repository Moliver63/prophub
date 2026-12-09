import { useEffect, useRef } from "react";

const SITEKEY = (import.meta as any).env?.VITE_TURNSTILE_SITEKEY as string | undefined;
/** Cloudflare Turnstile (anti-bot sem CAPTCHA chato). Só aparece se VITE_TURNSTILE_SITEKEY estiver definido. */
export function Turnstile({ onToken }: { onToken: (t: string) => void }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!SITEKEY || !ref.current) return;
    const render = () => (window as any).turnstile?.render(ref.current, { sitekey: SITEKEY, callback: onToken });
    if ((window as any).turnstile) render();
    else { const s = document.createElement("script"); s.src = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit"; s.async = true; s.onload = render; document.head.appendChild(s); }
  }, []);
  return SITEKEY ? <div ref={ref} /> : null;
}
