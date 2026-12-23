import type { ReactNode } from "react";
import { Link } from "wouter";
import { trpc } from "./trpc";
import { DEFAULT_SETTINGS, MAINTENANCE_DEFAULT_MESSAGE, isOpen, isShown, moduleByKey } from "@shared/modules";
import { isTeamRole } from "@shared/staff";

/** Estado das abas. Enquanto carrega, tudo conta como ligado, para o site nunca piscar vazio. */
export function useModules() {
  const q = trpc.public.modules.useQuery(undefined, { staleTime: 30_000, refetchOnWindowFocus: true });
  const me = trpc.auth.me.useQuery();
  const s = q.data ?? DEFAULT_SETTINGS;
  const role = me.data?.role;
  const staff = isTeamRole(role);
  return {
    settings: s,
    staff,
    master: role === "master",
    /** Aparece em menus e links. */
    show: (key: string) => isShown(s, key),
    /** Abre pelo endereço (a equipe sempre abre as do site, para testar). */
    open: (key: string) => isOpen(s, key) || staff,
    /** Site inteiro em manutenção para quem não é da equipe. */
    siteDown: s.maintenance.on && !staff,
    maintenanceMessage: s.maintenance.message || MAINTENANCE_DEFAULT_MESSAGE,
  };
}

export function MaintenanceNotice({ title = "Em manutenção", message, back = true }: { title?: string; message: string; back?: boolean }) {
  return (
    <div className="wrap narrow" style={{ padding: "64px 0" }} role="status">
      <div className="card" style={{ textAlign: "center" }}>
        <h1 style={{ fontSize: 24, marginBottom: 8 }}>{title}</h1>
        <p className="muted">{message}</p>
        {back && <Link href="/" className="btn" style={{ marginTop: 16 }}>Voltar ao início</Link>}
      </div>
    </div>
  );
}

/** Envolve uma página do site: desligada mostra o aviso; a equipe vê a página com uma faixa avisando. */
export function ModuleGate({ mod, children }: { mod: string; children: ReactNode }) {
  const m = useModules();
  const def = moduleByKey(mod);
  if (!isOpen(m.settings, mod) && !m.staff) return <MaintenanceNotice message={`${def?.label ?? "Esta página"} está temporariamente indisponível. Tente mais tarde.`} />;
  return <>{!isOpen(m.settings, mod) && <p className="banner warn" role="status" style={{ margin: 0, borderRadius: 0, textAlign: "center" }}>Esta página está desligada para o público. Você vê porque é da equipe.</p>}{children}</>;
}
