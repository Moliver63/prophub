import { useEffect, useState } from "react";
import { OFFER_KIND_HELP, OFFER_KIND_LABEL, type OfferKind } from "@shared/products";

export const KindBadge = ({ kind }: { kind: OfferKind }) => (
  <span className={`pill ${kind === "contratada" ? "ok" : kind === "proposta" ? "brass" : ""}`} title={OFFER_KIND_HELP[kind]}>{OFFER_KIND_LABEL[kind]}</span>
);

export function useNow(ms = 1000) { const [n, setN] = useState(Date.now()); useEffect(() => { const t = setInterval(() => setN(Date.now()), ms); return () => clearInterval(t); }, [ms]); return n; }

export function Countdown({ to }: { to: string | null }) {
  const now = useNow();
  if (!to) return <span className="muted">sem validade informada</span>;
  const s = Math.floor((new Date(to).getTime() - now) / 1000);
  if (s <= 0) return <span className="expired">expirada</span>;
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), ss = s % 60;
  return <span className={s < 300 ? "urgent" : ""}>{h > 0 ? `${h}h ` : ""}{String(m).padStart(2, "0")}:{String(ss).padStart(2, "0")}</span>;
}

export const ago = (d: string | Date) => {
  const s = Math.max(0, Math.floor((Date.now() - new Date(d).getTime()) / 1000));
  if (s < 60) return "agora há pouco"; if (s < 3600) return `há ${Math.floor(s / 60)} min`; if (s < 86400) return `há ${Math.floor(s / 3600)} h`; return `há ${Math.floor(s / 86400)} d`;
};
export const dt = (d: string | Date) => new Date(d).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });

export const STATUS_PILL: Record<string, [string, string]> = {
  consulta: ["Simulação", ""], proposta_solicitada: ["Proposta solicitada", "warn"], aguardando_confirmacao: ["Aguardando confirmação", "brass"],
  confirmada_cliente: ["Confirmada, aguardando parceiro", "brass"], nao_executada: ["Não executada, nova proposta", "warn"], contratada: ["Fechada com a instituição", "ok"], liquidada: ["Liquidada", "ok"], cancelada: ["Cancelada", "bad"], proposta_formal: ["Proposta formal", "brass"],
  aguardando_cotacao: ["Aguardando cotação", "warn"], proposta_enviada: ["Proposta enviada", "brass"], proposta_expirada: ["Proposta expirada", "bad"],
};
export const StatusPill = ({ s }: { s: string }) => { const [t, c] = STATUS_PILL[s] ?? [s, ""]; return <span className={`pill ${c}`}>{t}</span>; };

export const CHANNEL_LABEL: Record<string, string> = { email: "E-mail", whatsapp_direto: "WhatsApp direto", manual_grupo: "Grupo (manual)" };
export const MODE_LABEL: Record<string, string> = { api: "API", manual: "Manual", webhook: "Webhook", calculo: "Cálculo interno" };
