/**
 * Domínio canônico do site. O endereço público é o de APP_URL (ex.: https://propositohub.com.br).
 * Qualquer outro host que chegue ao servidor (prophub-xxxx.onrender.com, www.) é redirecionado para ele,
 * preservando caminho e parâmetros. Regra pura, sem I/O; testes em shared/canonical.test.ts.
 */

/** Caminhos que nunca são redirecionados: verificação de saúde e chamadas de máquina já configuradas com o endereço antigo. */
const KEEP = [/^\/api\/health(\/|$)/, /^\/api\/webhook\//, /^\/mcp(\/|$|\?)/];

const LOCAL = /^(localhost|127\.0\.0\.1|0\.0\.0\.0|\[::1\])$/;

/** Host canônico a partir do APP_URL. Vazio quando APP_URL ainda é local ou do onrender.com (nada a forçar). */
export function canonicalOrigin(appUrl: string): string {
  let u: URL;
  try { u = new URL(appUrl); } catch { return ""; }
  const host = u.hostname.toLowerCase();
  if (LOCAL.test(host) || host.endsWith(".onrender.com")) return "";
  return `${u.protocol}//${u.host}`.toLowerCase();
}

/**
 * Para onde redirecionar a requisição, ou null se ela já está no domínio certo.
 * GET e HEAD recebem 301; os demais métodos 308, que mantém o método e o corpo.
 */
export function canonicalRedirect(appUrl: string, host: string | undefined, method: string, originalUrl: string): { status: 301 | 308; location: string } | null {
  const origin = canonicalOrigin(appUrl);
  if (!origin || !host) return null;
  const want = new URL(origin).host;
  const got = host.trim().toLowerCase().replace(/\.$/, "");
  if (got === want || LOCAL.test(got.replace(/:\d+$/, ""))) return null;
  const path = originalUrl.startsWith("/") ? originalUrl : `/${originalUrl}`;
  if (KEEP.some((r) => r.test(path))) return null;
  const m = method.toUpperCase();
  return { status: m === "GET" || m === "HEAD" ? 301 : 308, location: `${origin}${path}` };
}
