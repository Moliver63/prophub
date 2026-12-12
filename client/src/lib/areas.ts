/** Atalhos da área logada por perfil. Usado no menu da conta, em Minha conta e nas telas do hub e do portal. */
export type AreaLink = { to: string; label: string };
type Who = { role: string; approved?: boolean | null };

export const isTeam = (role: string) => role === "master" || role === "analista";

/** Página inicial de cada perfil depois do login. */
export function homeOf(u: Who, _hubOn = true): string {
  // área única: clientes, assessores e indicadores entram em /hub (o antigo /portal redireciona para lá)
  return isTeam(u.role) ? "/admin" : "/hub";
}

export function areaLinks(u: Who, hubOn = true): AreaLink[] {
  if (isTeam(u.role)) return [{ to: "/admin", label: "Painel da equipe" }];
  if (u.role === "indicador") return [{ to: "/hub", label: "Painel do indicador" }];
  if (u.role === "cliente" && !u.approved) return [{ to: "/hub", label: "Situação do cadastro" }];
  void hubOn;
  return [{ to: "/hub", label: u.role === "assessor" ? "Área do assessor" : "Minha área" }];
}
