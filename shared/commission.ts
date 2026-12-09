/** Comissão do Indicador: percentual sobre o resultado líquido (bruto, menos impostos, menos despesas). */
export interface Net { gross: number; taxes: number; expenses: number }
export const netResult = (n: Net) => Math.round((n.gross - n.taxes - n.expenses) * 100) / 100;
export function commissionFor(n: Net, pct: number) {
  if (pct < 0 || pct > 100) throw new Error("Percentual inválido.");
  const net = netResult(n);
  return { net, amount: net > 0 ? Math.round(net * (pct / 100) * 100) / 100 : 0 };
}
