/** Limitador de requisições em memória (janela deslizante simples). Sem dependências, testável. */
export type Rule = { name: string; match: (p: string) => boolean; max: number; windowMs: number };

export class RateLimiter {
  private hits = new Map<string, number[]>();
  constructor(private rules: Rule[], private now: () => number = Date.now) {}

  /** Retorna null se liberado, ou { retryAfter } em segundos se bloqueado. Só conta quando libera. */
  check(ip: string, path: string): { rule: string; retryAfter: number } | null {
    const t = this.now();
    const hit = this.rules.filter((r) => r.match(path));
    for (const r of hit) {
      const arr = (this.hits.get(`${r.name}|${ip}`) ?? []).filter((x) => t - x < r.windowMs);
      if (arr.length >= r.max) return { rule: r.name, retryAfter: Math.max(1, Math.ceil((r.windowMs - (t - arr[0])) / 1000)) };
    }
    for (const r of hit) {
      const k = `${r.name}|${ip}`;
      const arr = (this.hits.get(k) ?? []).filter((x) => t - x < r.windowMs);
      arr.push(t);
      this.hits.set(k, arr);
    }
    return null;
  }

  /** Remove chaves vencidas para não crescer sem limite. */
  sweep() {
    const t = this.now();
    const longest = Math.max(...this.rules.map((r) => r.windowMs));
    for (const [k, v] of this.hits) if (!v.length || t - v[v.length - 1] >= longest) this.hits.delete(k);
  }
  size() { return this.hits.size; }
}

const has = (p: string, ...names: string[]) => names.some((n) => p.split(",").some((s) => s.replace(/^\//, "") === n));
const MIN = 60_000, H = 60 * MIN;

/** Regras da aplicação. Procedimentos em lote (a,b) contam em cada regra que casar. */
export const APP_RULES: Rule[] = [
  { name: "login", match: (p) => has(p, "auth.login", "auth.register", "auth.acceptInvite", "auth.acceptInviteGoogle"), max: 10, windowMs: 15 * MIN },
  { name: "demanda", match: (p) => has(p, "public.createDemand", "indicator.submitApplication"), max: 10, windowMs: H },
  { name: "email", match: (p) => has(p, "auth.requestPasswordReset", "auth.resendVerification", "auth.resetPassword", "auth.verifyEmail"), max: 8, windowMs: 15 * MIN },
  { name: "acompanhar", match: (p) => has(p, "public.track"), max: 30, windowMs: 10 * MIN },
  { name: "upload", match: (p) => p === "/api/upload", max: 30, windowMs: 10 * MIN },
  { name: "google", match: (p) => p.startsWith("/api/auth/google"), max: 30, windowMs: 10 * MIN },
  { name: "geral", match: () => true, max: 900, windowMs: MIN },
];
