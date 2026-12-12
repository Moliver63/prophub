import { brl } from "./format";

/**
 * Distância entre a melhor cotação simulada e a meta do cliente.
 * Envio (saída): quanto menor o custo por unidade, melhor; atinge quando custo <= meta.
 * Recebimento (entrada): quanto maior o valor por unidade, melhor; atinge quando valor >= meta.
 */
export function alertDistance(direction: "saida" | "entrada", best: number, target: number) {
  const hit = direction === "saida" ? best <= target : best >= target;
  const gap = Math.abs(best - target);
  const pct = target > 0 ? (gap / target) * 100 : 0;
  const pctTxt = pct.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const text = hit
    ? `Meta atingida: melhor simulação ${brl(best)} por unidade.`
    : direction === "saida"
      ? `Faltam ${brl(gap)} por unidade (${pctTxt}%): melhor simulação ${brl(best)}, meta ${brl(target)}.`
      : `Faltam ${brl(gap)} por unidade (${pctTxt}%): melhor simulação ${brl(best)}, meta ${brl(target)}.`;
  return { hit, gap, pct, text };
}
