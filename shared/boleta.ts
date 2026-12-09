/**
 * Boletador de câmbio: porte fiel da lógica do CRM de câmbio (cenário BRL FIXED).
 * Função pura. Lança Error com mensagem em português para a tela exibir.
 */
export interface BoletaInput {
  type: "Entrada" | "Saída";
  currency: string;
  amount: number; // valor fixo em BRL
  priceMode: "spread" | "client";
  rate?: number; // taxa de cobertura / banco
  spread?: number; // % (0..99.99)
  clientRate?: number;
  bank: string;
  fixedIof: number; // %
  quoteIof: number; // %
  ir: "0" | "15" | "25";
  tariffMode?: "Isenta" | "Manual em BRL" | "Regra da planilha";
  tariff?: number;
  ptax?: number;
}

export interface BoletaResult {
  entry: number | null;
  exit: number | null;
  conversion: number;
  foreign: number;
  gross: number;
  iof: number;
  ir: number;
  fee: number;
  total: number;
  difference: number;
  incoming: boolean;
}

const FOREIGN_FEE: Record<string, number> = { TRAVELEX: 30, BS2: 20 };
const IR_RULE: Record<string, [number, number]> = { "0": [0, 1], "15": [0.15, 1.17647], "25": [0.25, 1.33333] };

export function calcBoleta(b: BoletaInput): BoletaResult {
  const incoming = b.type === "Entrada";
  if (!b.amount || b.amount <= 0) throw new Error("Informe o valor fixo em reais.");

  let entry: number | null = null, exit: number | null = null, conversion: number;
  if (b.priceMode === "client") {
    if (!b.clientRate || b.clientRate <= 0) throw new Error("Informe uma taxa do cliente positiva.");
    conversion = b.clientRate;
  } else {
    if (!b.rate || b.rate <= 0) throw new Error("Informe a taxa do banco.");
    const sp = (b.spread ?? 0) / 100;
    if (sp < 0 || sp > 0.9999) throw new Error("Confira o spread de 0% a 99,99%.");
    entry = b.rate - b.rate * sp;
    exit = b.rate + b.rate * sp;
    conversion = incoming ? entry : exit;
  }
  if (!(conversion > 0)) throw new Error("Confira a taxa de conversão calculada.");

  let fee = 0;
  if (b.tariffMode === "Manual em BRL") fee = b.tariff ?? 0;
  else if (b.tariffMode === "Regra da planilha") {
    if (b.bank === "OUROMINAS") fee = 120;
    else if (FOREIGN_FEE[b.bank]) {
      const feeRate = b.currency === "USD" ? conversion : b.ptax ?? 0;
      if (!feeRate) throw new Error("Informe a PTAX USD D-1 para converter a tarifa.");
      fee = FOREIGN_FEE[b.bank] * feeRate;
    } else throw new Error("A regra da planilha não define tarifa para esse banco. Escolha Isenta ou informe a tarifa em reais.");
  }
  if (fee >= b.amount) throw new Error("A tarifa deve ser menor que o valor fixo em reais.");

  const fixedIof = b.fixedIof / 100;
  const foreign = (b.amount - fee) / (1 + fixedIof) / conversion;
  const gross = foreign * conversion;
  const iof = gross * (b.quoteIof / 100);
  const rule = IR_RULE[b.ir];
  if (!rule) throw new Error("Selecione o IR da cotação.");
  const ir = gross * rule[1] * rule[0];
  const total = incoming ? gross - iof - ir - fee : gross + iof + ir + fee;
  if (![conversion, foreign, gross, iof, ir, fee, total].every(Number.isFinite)) throw new Error("Confira os valores digitados.");
  return { entry, exit, conversion, foreign, gross, iof, ir, fee, total, difference: total - b.amount, incoming };
}
