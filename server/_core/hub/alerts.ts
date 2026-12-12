import { and, eq } from "drizzle-orm";
import { db } from "../../db";
import { alertRules, hubClients } from "../../schema";
import { createFxInquiry, notifyCase, simulateFx } from "./service";
import { brl } from "../../../shared/format";
import { alertDistance } from "../../../shared/alerts";

/**
 * Avalia regras ativas de custo-alvo.
 * Cada verificação é uma simulação SEM gravar consulta: só a regra guarda a melhor taxa, a hora e a distância até a meta.
 * Quando a meta é atingida (e fora do intervalo mínimo entre avisos), abre UMA consulta real com o melhor parceiro e avisa.
 * Meta abaixo da PTAX é permitida: o cliente vê a distância, nada é bloqueado.
 */
export async function evaluateAlerts(): Promise<{ checked: number; fired: number; noQuote: number }> {
  const rules = await db.select().from(alertRules).where(and(eq(alertRules.active, true), eq(alertRules.kind, "fx_target_cost")));
  let fired = 0, noQuote = 0;
  for (const r of rules) {
    const out = await checkRule(r);
    if (out === "disparado") fired++; else if (out === "sem_cotacao") noQuote++;
  }
  return { checked: rules.length, fired, noQuote };
}

/** Verifica uma regra: simula, grava a situação na regra e, se a meta foi atingida, abre a consulta e avisa. */
export async function checkRule(r: typeof alertRules.$inferSelect): Promise<"disparado" | "sem_cotacao" | "atingido" | "distante" | "ignorado"> {
  {
    const p = r.params as { currency: string; direction: "saida" | "entrada"; amountForeign: number; targetEffectiveRate: number; purpose?: string | null };
    try {
      const [client] = await db.select().from(hubClients).where(eq(hubClients.id, r.clientId)).limit(1); if (!client) return "ignorado";
      const sim = p.purpose ? await simulateFx({ direction: p.direction, currency: p.currency, amountForeign: p.amountForeign, purpose: p.purpose })
        : { ok: false as const, reason: "Informe a finalidade do alerta para calcular IOF e IR." };
      if (!sim.ok) {
        await db.update(alertRules).set({ lastCheckedAt: new Date(), lastStatus: "sem_cotacao", lastNote: sim.reason, lastBestRate: null }).where(eq(alertRules.id, r.id));
        return "sem_cotacao";
      }
      const d = alertDistance(p.direction, sim.best.effectiveRate, p.targetEffectiveRate);
      await db.update(alertRules).set({ lastCheckedAt: new Date(), lastBestRate: String(sim.best.effectiveRate), lastStatus: d.hit ? "atingido" : "distante", lastNote: d.text }).where(eq(alertRules.id, r.id));
      if (!d.hit) return "distante";
      if (r.lastTriggeredAt && Date.now() - new Date(r.lastTriggeredAt).getTime() < r.cooldownMinutes * 60000) return "atingido";
      const inq = await createFxInquiry({ clientId: r.clientId, createdBy: r.createdBy, params: { direction: p.direction, currency: p.currency, amountForeign: p.amountForeign, purpose: p.purpose ?? undefined, targetEffectiveRate: p.targetEffectiveRate }, actor: "alerta", sharedWithClient: true, consentBy: "regra de alerta autorizada pelo cliente", onlyParametrized: true, autoReason: "Simulação aberta por alerta de custo-alvo" });
      await db.update(alertRules).set({ lastTriggeredAt: new Date() }).where(eq(alertRules.id, r.id));
      await notifyCase(r.clientId, `Seu custo-alvo de ${p.currency} foi atingido`, `Uma simulação com custo efetivo de ${brl(sim.best.effectiveRate)} por ${p.currency} atende ao seu alvo de ${brl(p.targetEffectiveRate)}. É uma simulação com as condições cadastradas dos parceiros. Peça a proposta formal para travar uma oferta com validade.`, `/hub/consulta/${inq.id}`, { client: r.notifyClient, advisor: r.notifyAdvisor, channels: r.channels });
      return "disparado";
    } catch (e: any) {
      console.error(`[alertas] regra ${r.id}:`, e?.message ?? e);
      await db.update(alertRules).set({ lastCheckedAt: new Date(), lastStatus: "sem_cotacao", lastNote: "Não foi possível verificar agora. Tentaremos de novo em alguns minutos." }).where(eq(alertRules.id, r.id)).catch(() => null);
      return "sem_cotacao";
    }
  }
}
