/** Atalhos da área logada por perfil. Usado no menu da conta, em Minha conta e nas telas do hub e do portal. */
export type AreaLink = { to: string; label: string };
type Who = { role: string; approved?: boolean | null };

import { isTeamRole } from "@shared/staff";
export const isTeam = (role: string) => isTeamRole(role);

/** Página inicial de cada perfil depois do login. */
export function homeOf(u: Who, hubOn = true): string {
  if (isTeam(u.role)) return "/admin";
  if (u.role === "indicador") return "/portal";
  if (u.role === "cliente" && !u.approved) return "/portal";
  return hubOn ? "/hub" : "/portal";
}

export function areaLinks(u: Who, hubOn = true): AreaLink[] {
  if (isTeam(u.role)) return [{ to: "/admin", label: "Painel da equipe" }];
  if (u.role === "indicador") return [{ to: "/portal", label: "Painel do indicador" }];
  if (u.role === "cliente" && !u.approved) return [{ to: "/portal", label: "Situação do cadastro" }];
  const out: AreaLink[] = [];
  if (hubOn) out.push({ to: "/hub", label: u.role === "assessor" ? "Área do assessor" : u.role === "correspondente" ? "Área do correspondente" : "Hub financeiro" });
  out.push({ to: "/portal", label: "Minhas demandas" });
  return out;
}
