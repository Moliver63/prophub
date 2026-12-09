import dns from "node:dns/promises";

/** Confere se o domínio do e-mail existe e recebe e-mail (MX, com A como alternativa). Erros de rede não bloqueiam. */
export async function emailDomainExists(email: string): Promise<boolean> {
  const ok = await domainResolves(email);
  if (ok) return true;
  // Se nem um domínio conhecido resolve, o problema é o DNS do servidor, não o e-mail: não barra o cliente.
  return !(await domainResolves("x@gmail.com"));
}

async function domainResolves(email: string): Promise<boolean> {
  if (process.env.EMAIL_MX_CHECK === "off" && process.env.NODE_ENV !== "production") return true; // só para testes locais sem DNS
  const domain = email.split("@")[1]?.toLowerCase();
  if (!domain) return false;
  const withTimeout = <T,>(p: Promise<T>) => Promise.race([p, new Promise<never>((_, rej) => setTimeout(() => rej(Object.assign(new Error("timeout"), { code: "ETIMEOUT" })), 3000))]);
  try {
    const mx = await withTimeout(dns.resolveMx(domain));
    if (mx.length) return true;
  } catch (e: any) {
    if (e?.code !== "ENODATA" && e?.code !== "ENOTFOUND") return true; // falha de rede ou DNS: não barra o cliente
  }
  try { const a = await withTimeout(dns.resolve4(domain)); return a.length > 0; }
  catch (e: any) { return e?.code !== "ENODATA" && e?.code !== "ENOTFOUND"; }
}
