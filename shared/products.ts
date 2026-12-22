/**
 * Registro de produtos do hub. Cada produto declara como suas ofertas são comparadas,
 * ordenadas e contratadas. Câmbio está ativo. Os demais já têm o contrato de comparação
 * definido, para entrarem na mesma base (clientes, parceiros, ofertas, notificações) sem refazer cadastro.
 */
export type ProductKey = "cambio" | "home_equity" | "financiamento" | "seguros" | "planejamento";
export type OfferKind = "simulacao" | "proposta" | "contratada";

export interface Metric { key: string; label: string; unit: "brl" | "pct" | "rate" | "days" | "text"; better?: "lower" | "higher" }
export interface Product {
  key: ProductKey;
  label: string;
  active: boolean;
  /** critérios de ordenação disponíveis na comparação */
  sortKeys: { key: string; label: string; better: "lower" | "higher" }[];
  /** colunas da comparação */
  metrics: Metric[];
  /** etapas de contratação */
  steps: StepTemplate[];
  next?: string;
}
export interface StepTemplate { key: string; label: string; owner: "cliente" | "assessor" | "parceiro" | "hub"; mode: "auto" | "manual" }

export const OFFER_KIND_LABEL: Record<OfferKind, string> = { simulacao: "Simulação", proposta: "Proposta formal", contratada: "Contratada" };
export const OFFER_KIND_HELP: Record<OfferKind, string> = {
  simulacao: "Cálculo indicativo com as condições cadastradas do parceiro. Não é oferta firme.",
  proposta: "Proposta enviada pelo parceiro, com validade. Ainda depende da sua confirmação.",
  contratada: "Operação confirmada por você e pelo parceiro.",
};

/**
 * Estados da operação de câmbio (manual operacional v001, itens 7 a 9):
 * contratada = fechamento confirmado pela instituição (taxa firme e referência); é o evento CAMBIO_FECHADO.
 * nao_executada = a instituição não executou ou a cotação expirou: sem fechamento nem receita, exige nova confirmação.
 * liquidada = liquidação conciliada; não encerra pendências documentais.
 */
export const OPERATION_STATUS = ["proposta_solicitada", "proposta_formal", "aguardando_confirmacao", "confirmada_cliente", "nao_executada", "contratada", "liquidada", "cancelada"] as const;
export type OperationStatus = (typeof OPERATION_STATUS)[number];
export const OPERATION_STATUS_LABEL: Record<OperationStatus, string> = {
  proposta_solicitada: "Proposta solicitada", proposta_formal: "Proposta formal recebida", aguardando_confirmacao: "Aguardando sua confirmação", confirmada_cliente: "Confirmada por você, aguardando o parceiro",
  nao_executada: "Não executada pela instituição: nova confirmação necessária",
  contratada: "Fechada com a instituição, aguardando liquidação", liquidada: "Liquidada", cancelada: "Cancelada",
};
/** Rótulo de natureza do valor exibido, derivado do status. */
export const kindOfStatus = (s: OperationStatus): OfferKind => (s === "contratada" || s === "liquidada" ? "contratada" : s === "proposta_formal" || s === "aguardando_confirmacao" || s === "confirmada_cliente" ? "proposta" : "simulacao");

export const PRODUCTS: Product[] = [
  {
    key: "cambio", label: "Câmbio", active: true,
    sortKeys: [{ key: "custo", label: "Custo final", better: "lower" }, { key: "prazo", label: "Prazo de liquidação", better: "lower" }, { key: "validade", label: "Validade da oferta", better: "higher" }],
    metrics: [
      { key: "rate", label: "Taxa aplicada", unit: "rate" }, { key: "finalCost", label: "Custo final", unit: "brl", better: "lower" },
      { key: "recipientReceives", label: "Destinatário recebe", unit: "text" }, { key: "settlementDays", label: "Prazo", unit: "days", better: "lower" },
    ],
    steps: [
      { key: "consulta", label: "Consulta enviada aos parceiros", owner: "hub", mode: "auto" },
      { key: "proposta", label: "Proposta formal do parceiro", owner: "parceiro", mode: "manual" },
      { key: "confirmacao", label: "Confirmação explícita do cliente", owner: "cliente", mode: "manual" },
      { key: "contratacao", label: "Contratação pelo parceiro", owner: "parceiro", mode: "manual" },
      { key: "liquidacao", label: "Liquidação e comprovante", owner: "parceiro", mode: "manual" },
    ],
  },
  {
    key: "home_equity", label: "Home equity", active: false, next: "Segunda etapa",
    sortKeys: [{ key: "cet", label: "CET", better: "lower" }, { key: "parcela", label: "Parcela", better: "lower" }, { key: "prazo", label: "Prazo", better: "higher" }, { key: "liquido", label: "Valor líquido liberado", better: "higher" }],
    metrics: [{ key: "cet", label: "CET", unit: "pct", better: "lower" }, { key: "installment", label: "Parcela", unit: "brl", better: "lower" }, { key: "term", label: "Prazo", unit: "days" }, { key: "netAmount", label: "Líquido liberado", unit: "brl", better: "higher" }, { key: "index", label: "Indexador", unit: "text" }],
    steps: [], 
  },
  {
    key: "financiamento", label: "Financiamento", active: false, next: "Segunda etapa",
    sortKeys: [{ key: "total", label: "Custo total", better: "lower" }, { key: "parcela", label: "Parcela", better: "lower" }],
    metrics: [{ key: "total", label: "Custo total", unit: "brl", better: "lower" }, { key: "installment", label: "Parcela", unit: "brl", better: "lower" }, { key: "charges", label: "Encargos", unit: "brl" }],
    steps: [],
  },
  {
    key: "seguros", label: "Seguros", active: false, next: "Terceira etapa",
    sortKeys: [{ key: "preco", label: "Preço", better: "lower" }, { key: "cobertura", label: "Cobertura", better: "higher" }, { key: "franquia", label: "Franquia", better: "lower" }],
    metrics: [{ key: "price", label: "Preço", unit: "brl", better: "lower" }, { key: "deductible", label: "Franquia", unit: "brl", better: "lower" }, { key: "limits", label: "Limites", unit: "text" }, { key: "exclusions", label: "Exclusões", unit: "text" }],
    steps: [],
  },
  {
    key: "planejamento", label: "Planejamento financeiro", active: false, next: "Terceira etapa",
    sortKeys: [], metrics: [], steps: [],
  },
];
export const PRODUCT_BY_KEY = Object.fromEntries(PRODUCTS.map((p) => [p.key, p])) as Record<ProductKey, Product>;

export const FX_PURPOSES = ["Pagamento de importação", "Recebimento de exportação", "Investimento no exterior", "Remessa para familiar", "Serviços e assinaturas", "Estudos e viagens", "Outra finalidade"] as const;
export const FX_CURRENCIES = ["USD", "EUR", "GBP", "CHF", "JPY", "CAD", "AUD"] as const;

/** Integrações do ecossistema e seu estado honesto. "ativo" só quando existe código funcional. */
export interface IntegrationInfo { key: string; label: string; group: string; state: "ativo" | "adaptador" | "planejado"; how: string }
export const INTEGRATION_REGISTRY: IntegrationInfo[] = [
  { key: "ptax", label: "Cotação PTAX (Banco Central)", group: "Fontes de dados", state: "ativo", how: "API pública Olinda, com cache e fallback." },
  { key: "partner_param", label: "Parceiro parametrizado", group: "Parceiros", state: "ativo", how: "Simulação com spreads e tarifas cadastrados pela equipe." },
  { key: "partner_manual", label: "Parceiro com etapa manual", group: "Parceiros", state: "ativo", how: "Tarefa registrada no fluxo; equipe lança a proposta recebida." },
  { key: "partner_http", label: "Parceiro por API (HTTP assinado)", group: "Parceiros", state: "adaptador", how: "Contrato pronto: POST assinado com HMAC, resposta validada. Falta o endpoint de cada parceiro." },
  { key: "webhooks", label: "Webhooks de saída com fila e retentativa", group: "Sistemas", state: "ativo", how: "Serve para CRM, ERP e automações (Make, Zapier, n8n)." },
  { key: "mcp", label: "Servidor MCP", group: "Agentes", state: "ativo", how: "Consulta e ações por Claude e outros agentes." },
  { key: "email", label: "E-mail (Resend)", group: "Canais", state: "ativo", how: "Ligado pela chave RESEND_API_KEY." },
  { key: "whatsapp_link", label: "WhatsApp direto (link com mensagem pronta)", group: "Canais", state: "ativo", how: "Abre a conversa com o texto preenchido. Para grupos, envio manual." },
  { key: "whatsapp_api", label: "WhatsApp Cloud API", group: "Canais", state: "adaptador", how: "Aviso interno ligado por variável. Mensagens a clientes exigem modelo aprovado pela Meta." },
  { key: "crm", label: "CRM", group: "Sistemas", state: "adaptador", how: "Via webhook para o CRM escolhido. Conector nativo depende da escolha do CRM." },
  { key: "erp", label: "ERP", group: "Sistemas", state: "planejado", how: "Entrada de fluxo de caixa para o planejamento empresarial." },
  { key: "open_finance", label: "Open Finance", group: "Fontes de dados", state: "planejado", how: "Exige participante regulado e consentimento do cliente. Entra com o planejamento financeiro." },
  { key: "esign", label: "Assinatura eletrônica", group: "Sistemas", state: "planejado", how: "Hoje: aceite com registro de data, IP e hash. Integração com plataforma de assinatura a decidir." },
];
