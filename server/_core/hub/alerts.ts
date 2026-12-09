import { and, eq } from "drizzle-orm";
import { db } from "../../db";
import { alertRules, hubClients, inquiries, offers } from "../../schema";
import { createFxInquiry, notifyCase } from "./service";
import { brl } from "../../../shared/format";

/**
 * Avalia regras ativas. Regra "fx_target_cost": quando uma cotação VÁLIDA e calculável
 * atinge o custo-alvo do cliente, abre uma simulação com o melhor parceiro e avisa cliente e assessor.
 * Respeita o intervalo mínimo entre disparos. O texto sempre diz que é simulação.
 */
export async function evaluateAlerts(): Promise<{ checked: number; fired: number }> {
  const rules = await db.select().from(alertRules).where(and(eq(alertRules.active, true), eq(alertRules.kind, "fx_target_cost")));
  let fired = 0;
  for (const r of rules) {
    if (r.lastTriggeredAt && Date.now() - new Date(r.lastTriggeredAt).getTime() < r.cooldownMinutes * 60000) continue;
    const p = r.params as { currency: string; direction: "saida" | "entrada"; amountForeign: number; targetEffectiveRate: number };
    try {
      const [client] = await db.select().from(hubClients).where(eq(hubClients.id, r.clientId)).limit(1); if (!client) continue;
      const inq = await createFxInquiry({ clientId: r.clientId, createdBy: r.createdBy, params: { direction: p.direction, currency: p.currency, amountForeign: p.amountForeign, targetEffectiveRate: p.targetEffectiveRate }, actor: "alerta", sharedWithClient: true, consentBy: "regra de alerta autorizada pelo cliente", onlyParametrized: true, autoReason: "Simulação aberta por alerta de custo-alvo" });
      const os = await db.select().from(offers).where(eq(offers.inquiryId, inq.id));
      const qs = os.filter((o) => o.metrics?.quote).map((o) => o.metrics!.quote.effectiveRate as number);
      if (!qs.length) continue;
      const best = p.direction === "saida" ? Math.min(...qs) : Math.max(...qs);
      const hit = p.direction === "saida" ? best <= p.targetEffectiveRate : best >= p.targetEffectiveRate;
      if (!hit) { await db.delete(inquiries).where(eq(inquiries.id, inq.id)); continue; } // não polui o histórico com consulta sem gatilho
      await db.update(alertRules).set({ lastTriggeredAt: new Date() }).where(eq(alertRules.id, r.id));
      await notifyCase(r.clientId, `Seu custo-alvo de ${p.currency} foi atingido`, `Uma simulação com custo efetivo de ${brl(best)} por ${p.currency} atende ao seu alvo de ${brl(p.targetEffectiveRate)}. É uma simulação com as condições cadastradas dos parceiros. Peça a proposta formal para travar uma oferta com validade.`, `/hub/consulta/${inq.id}`, { client: r.notifyClient, advisor: r.notifyAdvisor, channels: r.channels });
      fired++;
    } catch { /* uma regra com erro não bloqueia as demais */ }
  }
  return { checked: rules.length, fired };
}
