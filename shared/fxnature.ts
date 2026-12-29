/**
 * Enquadramento cambial: catálogo parametrizável de naturezas (códigos de finalidade do Banco Central)
 * e a regra de anexo por valor. Regra pura, sem I/O.
 *
 * Fonte: manual operacional de câmbio da Propósito Partners, versão 001 (22/12/2026, em validação),
 * transcrição resumida da Resolução BCB 277/2022 consolidada (atualizada em 09/10/2026) e da Lei 14.286/2021.
 * Os códigos são de finalidade cambial, não fiscais. A lista oficial do Banco Central prevalece: conferir
 * na homologação e a cada atualização, trocando NATURE_CATALOG_VERSION junto com a lista.
 */

export const NATURE_CATALOG_VERSION = "manual-v001-2026-12-22 (Res. BCB 277/2022 consolidada em 09/10/2026)";

/** Origem gravada no enquadramento inserido à mão. Não há fonte para puxar automático: quem fornece é o banco. */
export const MANUAL_NATURE_SOURCE = "informado pelo banco (inserção manual)";

/** Até e inclusive este valor em USD vale o Anexo III; acima, o Anexo IV. */
export const ANNEX_III_LIMIT_USD = 50_000;

export type Annex = "III" | "IV";
export interface NatureCode {
  code: string;
  label: string;
  group: string;
  /** caso especial: só com validação do banco ou da Compliance, registrada no sistema */
  review?: string;
  /** orientação para a equipe, sem bloquear */
  hint?: string;
}

const REVIEW_SPECIAL = "Caso especial: encaminhar ao banco ou à Compliance e registrar a validação.";

export const ANNEX_III: NatureCode[] = [
  { code: "32999", label: "Viagem internacional", group: "Até US$ 50 mil" },
  { code: "37994", label: "Doação ou outra transferência sem contraprestação", group: "Até US$ 50 mil" },
  { code: "67995", label: "Transferência entre contas do mesmo titular (PF ou PJ)", group: "Até US$ 50 mil" },
  { code: "12995", label: "Negociação de mercadoria", group: "Até US$ 50 mil", hint: "Ativos virtuais seguem orientação própria do Banco Central. Guarde a subnatureza (ex.: importação antecipada até 180 dias)." },
  { code: "46002", label: "Computação e informação", group: "Até US$ 50 mil" },
  { code: "46978", label: "Serviços de negócios", group: "Até US$ 50 mil" },
  { code: "46992", label: "Outros serviços", group: "Até US$ 50 mil" },
  { code: "72980", label: "Crédito externo: principal", group: "Até US$ 50 mil" },
  { code: "72997", label: "Crédito externo: juros", group: "Até US$ 50 mil" },
  { code: "91992", label: "Demais finalidades", group: "Até US$ 50 mil", review: "Validar com o banco antes de utilizar." },
];

const iv = (group: string, rows: [string, string, string?][]): NatureCode[] => rows.map(([code, label, review]) => ({ code, label, group, ...(review ? { review } : {}) }));

export const ANNEX_IV: NatureCode[] = [
  ...iv("Comércio exterior: bens", [
    ["12108", "Exportação: recebimento antecipado, até 360 dias"],
    ["12115", "Exportação: recebimento antecipado, acima de 360 dias"],
    ["12122", "Exportação: recebimento posterior, até 360 dias"],
    ["12139", "Exportação: recebimento posterior, acima de 360 dias"],
    ["12407", "Importação: pagamento antecipado, até 180 dias"],
    ["12414", "Importação: pagamento antecipado, de 181 a 360 dias"],
    ["12421", "Importação: pagamento antecipado, acima de 360 dias"],
    ["12438", "Importação: pagamento posterior, até 180 dias"],
    ["12445", "Importação: pagamento posterior, de 181 a 360 dias"],
    ["12452", "Importação: pagamento posterior, acima de 360 dias"],
    ["12029", "Operação triangular (back-to-back)"],
    ["12186", "Negociação de ativos virtuais", REVIEW_SPECIAL],
    ["12823", "Mercadoria sem trânsito aduaneiro no Brasil (exceto back-to-back)"],
  ]),
  ...iv("Transportes", [
    ["22301", "Frete de exportação"], ["22318", "Frete de importação"], ["22325", "Fretamento com tripulação"],
    ["22332", "Passagens"], ["22349", "Outras receitas e despesas de transporte"],
  ]),
  ...iv("Seguros", [
    ["27100", "Seguro de frete ou transporte de importação ou exportação"], ["27117", "Prêmios de outros seguros ou resseguros"],
    ["27124", "Indenizações de outros seguros ou resseguros"],
  ]),
  ...iv("Viagens", [["32999", "Viagem internacional"]]),
  ...iv("Transferências unilaterais", [
    ["37303", "Manutenção de residentes"], ["37028", "Tributos"], ["37310", "Previdência social: contribuições e benefícios"],
    ["37327", "Fundos de pensão: contribuições e benefícios"], ["37334", "Doações e cooperação internacional"], ["37217", "Patrimônio"],
    ["37358", "Outras transferências sem contraprestação"],
  ]),
  ...iv("Serviços, intangíveis e outros", [
    ["47001", "Correios e courier"], ["47018", "Telecomunicações"], ["46002", "Computação e informação"], ["46019", "Serviços financeiros"],
    ["47063", "Pesquisa e desenvolvimento"], ["46026", "Reparos, manutenção e assistência técnica"],
    ["46033", "Agricultura, mineração e tratamento de resíduos ou despoluição"], ["47111", "Manufatura"], ["46040", "Gestão e serviços jurídicos"],
    ["47173", "Audiovisual e correlatos"], ["46057", "Engenharia, arquitetura e demais serviços técnicos, profissionais ou administrativos"],
    ["46105", "Construção"], ["46112", "Cessão de marcas ou franquias"], ["46129", "Cessão de patentes ou tecnologia"],
    ["46136", "Direito de uso de marcas, franquias, patentes ou tecnologia"], ["47551", "Royalties: licença de cópia ou distribuição de software"],
    ["47568", "Royalties: outras licenças de cópia ou distribuição"], ["47575", "Royalties: cessão ou uso de software"], ["47582", "Royalties: outras cessões ou usos"],
    ["47609", "Comissões e outras despesas comerciais"], ["46150", "Jogos e apostas", "Somente com validação de licitude e da contraparte."],
    ["46167", "Outros serviços pessoais, culturais, de saúde, educação e entretenimento"], ["46198", "Receitas e despesas governamentais"],
    ["47908", "Salários e outras remunerações"], ["46208", "Locação de imóveis e equipamentos"], ["47922", "Direitos econômicos ou federativos de atletas"],
    ["47939", "Créditos de carbono e direitos de emissão"], ["46215", "Compra e venda de imóveis"], ["46222", "Reembolso de serviços entre empresas do grupo econômico"],
    ["46239", "Cessão de créditos"], ["46246", "Indenização sem relação com seguro"],
  ]),
  ...iv("Rendas de capitais", [
    ["52027", "Dividendos, lucros e JCP de ações ou fundos (portfólio)"], ["52106", "Juros de títulos no Brasil"], ["52113", "Juros de títulos no exterior"],
    ["52144", "Prêmios ou descontos na emissão ou recompra de títulos brasileiros"], ["52429", "Juros de crédito relacionado ao comércio exterior"],
    ["52436", "Juros de outras operações de crédito"], ["52443", "Dividendos, lucros e JCP de investimento direto"], ["52508", "Juros de depósitos"],
  ]),
  ...iv("Capitais brasileiros: ativos de residentes", [
    ["67005", "Ações"], ["67043", "Fundos de investimento"], ["67050", "BDR"], ["67108", "Títulos de dívida, até 360 dias"], ["67115", "Títulos de dívida, acima de 360 dias"],
    ["67201", "Derivativos: prêmio de opções e ajustes periódicos"], ["67218", "Derivativos: depósito ou resgate de margens, garantias e colaterais"],
    ["67438", "Crédito, financiamento ou arrendamento de gastos locais ou não relacionado ao comércio exterior, até 360 dias"],
    ["67445", "Crédito, financiamento ou arrendamento de gastos locais ou não relacionado ao comércio exterior, acima de 360 dias"],
    ["67476", "Investimento direto relacionado a fusão ou aquisição"], ["67483", "Outros investimentos diretos"], ["67531", "Depósitos"],
    ["67919", "Participação brasileira no capital de organismos internacionais"],
  ]),
  ...iv("Capitais estrangeiros: ativos de não residentes", [
    ["72007", "Ações"], ["72045", "Fundos de investimento"], ["72090", "Depositary Receipts"], ["72117", "Títulos no Brasil"],
    ["72124", "Títulos no exterior, até 360 dias"], ["72131", "Títulos no exterior, acima de 360 dias"], ["72241", "Derivativos: prêmio e ajustes periódicos"],
    ["72210", "Derivativos: margens, garantias e colaterais"], ["72296", "Outros do mercado financeiro e de capitais"],
    ["72423", "Crédito, financiamento ou arrendamento de gastos locais ou não relacionado ao comércio exterior, até 360 dias"],
    ["72430", "Crédito, financiamento ou arrendamento de gastos locais ou não relacionado ao comércio exterior, acima de 360 dias"],
    ["72447", "Investimento direto relacionado a fusão ou aquisição"], ["72454", "Outros investimentos diretos"], ["72533", "Depósitos"],
  ]),
];

/** Anexo VI: contraparte no exterior e vínculo. Confirmar no banco os campos exigidos. */
export const ANNEX_VI_COUNTERPARTY: { code: string; label: string }[] = [
  { code: "90", label: "Sem contraparte" }, { code: "01", label: "Residente no Brasil" }, { code: "03", label: "Pessoa física não residente" },
  { code: "05", label: "Empresa não financeira" }, { code: "53", label: "Banco ou intermediário financeiro" }, { code: "56", label: "Fundo" },
  { code: "58", label: "Seguradora ou resseguradora" }, { code: "59", label: "Fundo de pensão" }, { code: "60", label: "Outras financeiras" },
  { code: "71", label: "Instituição sem fins lucrativos" }, { code: "78", label: "Governo estrangeiro" }, { code: "79", label: "Organismo multilateral" },
];
export const ANNEX_VI_LINK: { code: string; label: string }[] = [{ code: "40", label: "Empresas do mesmo grupo" }, { code: "50", label: "Demais" }];
/** Anexo VII: forma de entrega. Preenchida pela instituição. */
export const ANNEX_VII_DELIVERY: { code: string; label: string }[] = [
  { code: "21", label: "Conta em moeda estrangeira no Brasil" }, { code: "23", label: "Conta de depósito ou pagamento do exportador no exterior" },
  { code: "50", label: "Espécie ou cheques de viagem" }, { code: "55", label: "Pré-pago" }, { code: "65", label: "Teletransmissão" },
  { code: "91", label: "Sem movimento financeiro" }, { code: "99", label: "Demais" },
];

export const codesOf = (annex: Annex): NatureCode[] => (annex === "III" ? ANNEX_III : ANNEX_IV);
export const findNature = (annex: Annex, code: string): NatureCode | undefined => codesOf(annex).find((c) => c.code === String(code).trim());

/**
 * Anexo pelo valor equivalente em USD: até e inclusive US$ 50 mil, Anexo III; acima, Anexo IV.
 * Abaixo do limite o Anexo IV só vale a pedido do cliente e com a concordância do banco.
 */
export function annexFor(usdEquivalent: number, opts: { preferIV?: boolean; bankAgreed?: boolean } = {}): Annex {
  if (!(usdEquivalent > ANNEX_III_LIMIT_USD)) return opts.preferIV && opts.bankAgreed ? "IV" : "III";
  return "IV";
}

/** O enquadramento que a equipe registra numa proposta firme. */
export interface NatureInput {
  code: string;
  /** enquadramento fora do catálogo, fornecido pelo banco e digitado pela equipe: código e descrição como o banco informou */
  manual?: boolean;
  label?: string | null;
  usdEquivalent: number;
  /** como a equivalência em USD foi obtida (ex.: "PTAX D-1 do banco", "moeda já em USD") */
  usdSource?: string | null;
  preferIV?: boolean;
  bankAgreed?: boolean;
  /** detalhe interno, mantido mesmo quando o código for genérico (ex.: importação antecipada até 180 dias sob 12995) */
  subnature?: string | null;
  /** validação do banco ou da Compliance, exigida nos casos especiais */
  reviewNote?: string | null;
}
export interface NatureRecord extends NatureInput { annex: Annex; label: string; manual?: boolean; catalogVersion: string }

/** Erro em português ou null. Sem enquadramento válido não há cotação firme (manual, item 5.1). */
export function natureError(n: Partial<NatureInput> | null | undefined): string | null {
  if (!n || !String(n.code ?? "").trim()) return "Informe a natureza da operação (código do Banco Central). Sem enquadramento não há proposta firme.";
  if (!(Number(n.usdEquivalent) > 0)) return "Informe o valor equivalente em dólares, para definir o anexo.";
  if (n.preferIV && !n.bankAgreed && Number(n.usdEquivalent) <= ANNEX_III_LIMIT_USD) return "O Anexo IV abaixo de US$ 50 mil só vale com a concordância do banco. Marque a concordância ou use o Anexo III.";
  if (n.manual) {
    if (!/^[A-Za-z0-9./-]{2,20}$/.test(String(n.code).trim())) return "Código do enquadramento: use de 2 a 20 letras ou números, como o banco informou.";
    return (n.label ?? "").trim().length < 3 ? "Descreva o enquadramento como o banco informou." : null;
  }
  const annex = annexFor(Number(n.usdEquivalent), n);
  const found = findNature(annex, String(n.code));
  if (!found) return `O código ${String(n.code).trim()} não está no Anexo ${annex} ${annex === "III" ? "(até US$ 50 mil)" : "(acima de US$ 50 mil)"} do catálogo vigente. Confira o valor equivalente e o código, ou insira o enquadramento informado pelo banco.`;
  if (found.review && !(n.reviewNote ?? "").trim()) return `Natureza ${found.code} (${found.label}): ${found.review}`;
  return null;
}

/** Registro completo para gravar na proposta: anexo, descrição e versão do catálogo usados naquele momento. */
export function natureRecord(n: NatureInput): NatureRecord {
  const annex = annexFor(Number(n.usdEquivalent), n);
  const found = n.manual ? { code: n.code.trim(), label: n.label!.trim() } : findNature(annex, n.code)!;
  return {
    code: found.code, label: found.label, annex, ...(n.manual ? { manual: true } : {}), catalogVersion: n.manual ? MANUAL_NATURE_SOURCE : NATURE_CATALOG_VERSION, usdEquivalent: Math.round(Number(n.usdEquivalent) * 100) / 100,
    usdSource: n.usdSource?.trim() || null, preferIV: !!n.preferIV, bankAgreed: !!n.bankAgreed, subnature: n.subnature?.trim() || null, reviewNote: n.reviewNote?.trim() || null,
  };
}
