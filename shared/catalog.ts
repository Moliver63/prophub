/**
 * Catálogo dinâmico de demandas e documentos.
 * Tudo o que o Checklist Unificado define vive aqui como dado. Novas modalidades,
 * documentos ou campos entram por configuração, sem mexer em telas ou regras.
 */

export type Profile = "PF" | "PJ";

export type ServiceKey =
  | "credito" | "home_equity" | "cambio" | "consorcio"
  | "seguros" | "ma" | "derivativos" | "fidc"
  // produtos da navegação por camadas: só entram na abertura de pedidos com o interruptor ligado (Admin > Manutenção)
  | "auto_equity" | "credito_imobiliario" | "credito_pessoal"
  | "desconto_duplicatas" | "capital_giro" | "giro_estoque_imobiliario";

export interface Service {
  key: ServiceKey;
  label: string;
  short: string;
  profiles: Profile[];
  /** rótulo específico por perfil, como aparece no checklist */
  profileLabels?: Partial<Record<Profile, string>>;
  /** grupos documentais exigidos por perfil */
  docGroups: Partial<Record<Profile, string[]>>;
  /** campos extras exigidos além dos documentos */
  extraFields?: Partial<Record<Profile, FieldDef[]>>;
  /** quando verdadeiro, abre o questionário FIDC */
  opensFidc?: boolean;
  /** quando verdadeiro, exige KYC PJ preenchido */
  requiresKycPj?: boolean;
}

export interface FieldDef {
  key: string;
  label: string;
  type?: "text" | "money" | "select" | "textarea" | "yesno";
  options?: string[];
  hint?: string;
  required?: boolean;
}

export interface DocDef {
  key: string;
  label: string;
  hint?: string;
  required?: boolean;
  /** se verdadeiro, vale uma vez por sócio / cônjuge */
  perPerson?: boolean;
}

export interface DocGroup {
  key: string;
  label: string;
  docs: DocDef[];
}

export const DOC_GROUPS: Record<string, DocGroup> = {
  pj_base: {
    key: "pj_base",
    label: "Base de Crédito PJ",
    docs: [
      { key: "contrato_social", label: "Contrato social ou última alteração consolidada", required: true },
      { key: "end_empresa", label: "Comprovante de endereço da empresa", hint: "Conta de luz emitida nos últimos 60 dias.", required: true },
      { key: "rg_socios", label: "RG ou CNH atualizados dos sócios", required: true },
      { key: "res_socios", label: "Comprovante de residência dos sócios", hint: "Emissão nos últimos 60 dias.", required: true },
      { key: "ir_socios", label: "Imposto de renda atualizado dos sócios", hint: "Declaração e recibo de entrega.", required: true },
      { key: "faturamento", label: "Declaração de faturamento", hint: "Últimos três exercícios e ano atual. Assinada pelo contador e pelo representante legal.", required: true },
      { key: "curva_abc", label: "Curva ABC de clientes e fornecedores", hint: "Últimos 12 meses.", required: true },
      { key: "endividamento", label: "Endividamento atualizado com bancos e FIDCs", hint: "Instituição, valor, modalidade e garantias. Assinada pelo representante legal.", required: true },
      { key: "balanco_dre", label: "Balanço patrimonial e DRE", hint: "Últimos três exercícios encerrados. Assinados pelo contador e pelo representante legal.", required: true },
      { key: "balancete", label: "Último balancete e DRE do exercício atual", hint: "Assinados pelo contador e pelo representante legal.", required: true },
      { key: "apolices", label: "Apólices de seguro vigentes, se houver" },
    ],
  },
  pf_base: {
    key: "pf_base",
    label: "Base de Crédito PF",
    docs: [
      { key: "energia", label: "Conta de energia", hint: "Emissão em até 90 dias.", required: true },
      { key: "rg_cnh", label: "RG ou CNH vigente", required: true },
      { key: "estado_civil", label: "Certidão de estado civil atual", hint: "Dos participantes do contrato de empréstimo.", required: true },
      { key: "dirpf", label: "DIRPF completa do ano vigente", hint: "Declaração e recibo de entrega.", required: true },
      { key: "renda", label: "Comprovantes de renda", hint: "Extratos bancários e holerites dos últimos três meses.", required: true },
      { key: "conj_rg", label: "RG ou CNH do cônjuge, se houver" },
      { key: "conj_dirpf", label: "DIRPF do cônjuge, se houver", hint: "Declaração e recibo de entrega." },
      { key: "conj_extratos", label: "Extratos bancários do cônjuge, últimos três meses" },
    ],
  },
  imovel: {
    key: "imovel",
    label: "Documentação do imóvel",
    docs: [
      { key: "matricula", label: "Matrícula do imóvel", required: true },
      { key: "iptu", label: "IPTU do imóvel", hint: "Deve indicar metragem, inscrição e demais dados.", required: true },
      { key: "fotos_ext", label: "Fotos externas do imóvel", required: true },
      { key: "fotos_int", label: "Fotos internas do imóvel", required: true },
      { key: "avaliacao", label: "Avaliação por empresa especializada, se houver" },
    ],
  },
  imovel_pj: {
    key: "imovel_pj",
    label: "Complementos do imóvel (Home Equity PJ)",
    docs: [
      { key: "kmz", label: "Localização do imóvel em arquivo KMZ", required: true },
      { key: "projetos", label: "Projetos, se o imóvel for terreno destinado à incorporação" },
    ],
  },
  cambio_pf: {
    key: "cambio_pf",
    label: "Câmbio · Pessoa Física",
    docs: [
      { key: "energia60", label: "Conta de energia ou comprovante de residência", hint: "Emissão em até 60 dias, ou outro comprovante aceito pelo banco.", required: true },
      { key: "rg_cnh", label: "RG ou CNH vigente", required: true },
      { key: "procuracoes", label: "Cópia das procurações vigentes, se houver" },
      { key: "dirpf", label: "DIRPF completa do exercício pertinente", hint: "Declaração e recibo de entrega.", required: true },
      { key: "origem_recursos", label: "Documentos de origem patrimonial ou financeira, conforme o risco", hint: "Pedidos pelo banco conforme a finalidade e o valor da operação." },
      { key: "cbe", label: "Declaração de Capitais Brasileiros no Exterior (CBE), se aplicável", hint: "Exigida do residente com ativos no exterior (todos os países) somando US$ 1 milhão ou mais em 31 de dezembro de cada ano-base. A declaração trimestral segue regra própria (US$ 100 milhões nas datas-base). Confirme os critérios no Banco Central." },
      { key: "kyc_cambio", label: "Formulário KYC de câmbio", required: true },
      { key: "complementos", label: "Complementos conforme a finalidade, se houver", hint: "Ex.: extrato de mesma titularidade, fatura ou contrato, comprovante de investimento ou resgate, escritura ou contrato de imóvel, comprovante de doação, matrícula escolar, contrato de mútuo." },
    ],
  },
  cambio_pj: {
    key: "cambio_pj",
    label: "Câmbio · Pessoa Jurídica",
    docs: [
      { key: "contrato_social", label: "Contrato ou estatuto social, alterações e atas pertinentes", hint: "Havendo sócio PJ, envie contratos, estatutos e atas até identificar as pessoas físicas e os beneficiários finais, conforme o banco.", required: true },
      { key: "organograma", label: "Organograma societário, quando o banco pedir" },
      { key: "energia_empresa", label: "Comprovante de endereço da empresa (conta de energia)", hint: "Emissão em até 60 dias.", required: true },
      { key: "energia_socios", label: "Comprovante de endereço dos sócios (conta de energia)", hint: "Emissão em até 60 dias.", required: true },
      { key: "rg_socios", label: "RG ou CNH dos sócios e representantes legais", required: true },
      { key: "procuracoes", label: "Procurações atualizadas e poderes de assinatura, se houver" },
      { key: "faturamento12", label: "Declaração de faturamento dos últimos 12 meses", hint: "Assinada pelo contador e pelo representante legal.", required: true },
      { key: "balanco_dre1", label: "Balanço patrimonial e DRE do último exercício", hint: "Assinados pelo contador e pelo representante legal.", required: true },
      { key: "kyc_cambio", label: "Formulário KYC de câmbio", required: true },
      { key: "complementos", label: "Complementos conforme a natureza da operação, se houver", hint: "Ex.: pro forma ou invoice, contratos, BL/AWB, DI/DUIMP, DU-E, comprovação de entrega de serviço, NBS, mútuo, atos de capital, atas de dividendos, SCE e comprovantes fiscais." },
    ],
  },
  ma: {
    key: "ma",
    label: "Complemento para M&A",
    docs: [{ key: "valuation", label: "Valuation da empresa ou do grupo, se já disponível" }],
  },
  // Grupos dos produtos em camadas. Tudo opcional até o parecer do Eduardo.
  veiculo: {
    key: "veiculo",
    label: "Documentação do veículo",
    docs: [
      { key: "crlv", label: "CRLV-e do veículo" },
      { key: "fotos", label: "Fotos do veículo" },
    ],
  },
  imovel_compra: {
    key: "imovel_compra",
    label: "Imóvel a comprar e vendedor",
    docs: [
      { key: "matricula", label: "Matrícula do imóvel" },
      { key: "iptu", label: "IPTU do imóvel" },
      { key: "vendedor", label: "Documentos do vendedor" },
      { key: "fgts", label: "Extrato do FGTS, se for usar" },
    ],
  },
  duplicatas: {
    key: "duplicatas",
    label: "Títulos a descontar",
    docs: [
      { key: "bordero", label: "Borderô ou relação das duplicatas" },
      { key: "notas", label: "Notas fiscais e comprovantes de entrega" },
    ],
  },
  estoque_imobiliario: {
    key: "estoque_imobiliario",
    label: "Estoque imobiliário",
    docs: [
      { key: "tabela", label: "Tabela de unidades, com área e preço" },
      { key: "matriculas", label: "Matrículas das unidades e Habite-se" },
    ],
  },
};

/**
 * Demanda econômica de câmbio (manual operacional v001, item 3.2). A finalidade real, e não a menor
 * alíquota, define o enquadramento; por isso ela é obrigatória. O resto ajuda a mesa e o banco.
 */
const FX_DEMAND_FIELDS: FieldDef[] = [
  { key: "sentido", label: "Ingresso ou remessa", type: "select", options: ["Remessa ao exterior (compra de moeda)", "Ingresso no Brasil (venda de moeda)", "Ainda não sei"] },
  { key: "finalidade_real", label: "Finalidade real da operação", type: "textarea", hint: "Ex.: pagar importação, receber exportação, investimento, manutenção de residente. A finalidade define o enquadramento no Banco Central.", required: true },
  { key: "moeda_volume", label: "Moeda e volume estimado", type: "text" },
  { key: "pais_contraparte", label: "País de origem ou destino e contraparte no exterior", type: "text", hint: "Informe também se há vínculo (mesmo grupo, familiar etc.)." },
  { key: "data_prevista", label: "Data prevista de pagamento ou recebimento", type: "text" },
];

const creditFields: FieldDef[] = [
  { key: "tipo_operacao", label: "Tipo de operação", type: "text" },
  { key: "valor", label: "Valor solicitado (R$)", type: "money" },
  { key: "taxa_max", label: "Taxa máxima (% a.m. ou % a.a.)", type: "text" },
  { key: "prazo", label: "Prazo total (meses)", type: "text" },
  { key: "carencia", label: "Carência (meses)", type: "text" },
  { key: "finalidade", label: "Finalidade dos recursos", type: "textarea" },
  { key: "garantias", label: "Garantias oferecidas", type: "textarea" },
];

export const SERVICES: Service[] = [
  {
    key: "credito", label: "Crédito", short: "Capital de giro, estruturado, consignado e microcrédito.",
    profiles: ["PF", "PJ"],
    profileLabels: { PF: "Microcrédito, consignado, CLT e Auto Equity", PJ: "Crédito PJ completo" },
    docGroups: { PF: ["pf_base"], PJ: ["pj_base"] },
    extraFields: { PF: creditFields, PJ: creditFields },
    requiresKycPj: true,
  },
  {
    key: "home_equity", label: "Home Equity", short: "Crédito com imóvel em garantia.",
    profiles: ["PF", "PJ"],
    docGroups: { PF: ["pf_base", "imovel"], PJ: ["pj_base", "imovel", "imovel_pj"] },
    extraFields: { PF: creditFields, PJ: creditFields },
    requiresKycPj: true,
  },
  {
    key: "cambio", label: "Câmbio", short: "Compra e venda de moeda, importação e exportação.",
    profiles: ["PF", "PJ"],
    docGroups: { PF: ["cambio_pf"], PJ: ["cambio_pj"] },
    extraFields: {
      PF: [
        ...FX_DEMAND_FIELDS,
        { key: "residencia_fiscal", label: "Residência fiscal, se não for o Brasil", type: "text" },
        { key: "banco", label: "Banco, agência e conta corrente", type: "text", required: true },
        { key: "conjuge", label: "Nome e CPF do cônjuge, se houver", type: "text" },
        { key: "proc_sfn", label: "Responde a processo ligado ao Sistema Financeiro Nacional?", type: "yesno", required: true },
        { key: "pep", label: "É Pessoa Exposta Politicamente (PEP)?", type: "yesno", required: true },
        { key: "ilicito", label: "Há envolvimento, investigação ou condenação por crime ou ato ilícito?", type: "yesno", required: true },
      ],
      PJ: [
        ...FX_DEMAND_FIELDS,
        { key: "banco", label: "Banco, agência e conta corrente", type: "text", required: true },
        { key: "volume_mensal", label: "Volume médio mensal em moeda estrangeira", type: "text", required: true },
        { key: "administrador", label: "Telefone e e-mail do administrador ou procurador que assina", type: "text", required: true },
        { key: "proc_sfn", label: "A empresa ou seus sócios respondem a processo ligado ao SFN?", type: "yesno", required: true },
        { key: "pep", label: "Algum sócio é Pessoa Exposta Politicamente (PEP)?", type: "yesno", required: true },
        { key: "ilicito", label: "Há ocorrência de crime ou ato ilícito no corpo diretivo?", type: "yesno", required: true },
      ],
    },
  },
  {
    key: "consorcio", label: "Consórcio", short: "Cartas de crédito para imóvel, veículo, máquinas e serviços.",
    profiles: ["PF", "PJ"],
    docGroups: { PF: ["pf_base"], PJ: ["pj_base"] },
    extraFields: {
      PF: [
        { key: "categoria", label: "Categoria do bem ou serviço", type: "select", options: ["Imóvel", "Veículo", "Máquinas e equipamentos", "Serviço"], required: true },
        { key: "descricao", label: "Descrição do bem ou serviço desejado", type: "textarea" },
        { key: "valor", label: "Valor estimado da carta de crédito (R$)", type: "money", required: true },
      ],
      PJ: [
        { key: "categoria", label: "Categoria do bem ou serviço", type: "select", options: ["Imóvel", "Veículo", "Máquinas e equipamentos", "Serviço"], required: true },
        { key: "descricao", label: "Descrição do bem ou serviço desejado", type: "textarea" },
        { key: "valor", label: "Valor estimado da carta de crédito (R$)", type: "money", required: true },
      ],
    },
    requiresKycPj: true,
  },
  {
    key: "seguros", label: "Seguros", short: "Análise de coberturas e cotação de renovação.",
    profiles: ["PF", "PJ"],
    docGroups: { PF: ["pf_base"], PJ: ["pj_base"] },
    extraFields: {
      PF: [
        { key: "ramo", label: "Modalidade de seguro e objeto a segurar", type: "textarea", required: true },
        { key: "limite", label: "Valor do bem ou limite de cobertura pretendido (R$)", type: "money" },
      ],
      PJ: [
        { key: "ramo", label: "Modalidade de seguro e objeto a segurar", type: "textarea", required: true },
        { key: "limite", label: "Valor do bem ou limite de cobertura pretendido (R$)", type: "money" },
      ],
    },
    requiresKycPj: true,
  },
  {
    key: "ma", label: "M&A", short: "Fusões e aquisições, avaliação e estruturação.",
    profiles: ["PJ"],
    docGroups: { PJ: ["pj_base", "ma"] },
    requiresKycPj: true,
  },
  {
    key: "derivativos", label: "Derivativos", short: "Proteção cambial e de taxas.",
    profiles: ["PF", "PJ"],
    docGroups: { PF: [], PJ: [] },
    extraFields: {
      PF: [{ key: "demanda", label: "Detalhe a demanda", type: "textarea", required: true }],
      PJ: [{ key: "demanda", label: "Detalhe a demanda", type: "textarea", required: true }],
    },
  },
  {
    key: "fidc", label: "FIDC", short: "Estruturas com recebíveis. Complementa o Crédito PJ.",
    profiles: ["PJ"],
    docGroups: { PJ: ["pj_base"] },
    opensFidc: true,
    requiresKycPj: true,
  },
];

/**
 * Produtos da navegação por camadas (pedido do Rodrigo, 30/12/2026). Ficam FORA de SERVICES de propósito:
 * a página inicial, o rodapé, os Termos e o formulário de hoje leem SERVICES e não podem mudar com a chave desligada.
 * Nenhum campo é obrigatório: a exigência sai do parecer do Eduardo. Quem abre cada um está em shared/layers.ts.
 */
const pick = (...keys: string[]) => creditFields.filter((f) => keys.includes(f.key));
const purposeOf = (options: string[]): FieldDef => ({ key: "finalidade", label: "Finalidade dos recursos", type: "select", options });
export const LAYERED_SERVICES: Service[] = [
  {
    key: "auto_equity", label: "Auto Equity", short: "Já tenho o veículo e quero crédito com ele em garantia.",
    profiles: ["PF"],
    docGroups: { PF: ["pf_base", "veiculo"] },
    extraFields: { PF: [
      ...pick("valor"),
      { key: "tipo_veiculo", label: "Tipo de veículo", type: "select", options: ["Carro", "Moto", "Caminhão", "Ônibus", "Máquina"] },
      { key: "modelo_ano", label: "Marca, modelo e ano", type: "text" },
      { key: "valor_veiculo", label: "Valor estimado do veículo (R$)", type: "money" },
      { key: "situacao_veiculo", label: "Situação do veículo", type: "select", options: ["Quitado", "Financiado", "Com restrição"] },
      ...pick("prazo"),
      purposeOf(["Quitar dívidas", "Capital de giro", "Reforma", "Investimento", "Outra"]),
    ] },
  },
  {
    key: "credito_imobiliario", label: "Crédito Imobiliário", short: "Quero comprar ou construir um imóvel.",
    profiles: ["PF"],
    docGroups: { PF: ["pf_base", "imovel_compra"] },
    extraFields: { PF: [
      { key: "objetivo", label: "Objetivo", type: "select", options: ["Comprar imóvel pronto", "Comprar na planta", "Construir", "Trazer de outro banco"] },
      { key: "valor_imovel", label: "Valor do imóvel (R$)", type: "money" },
      { key: "entrada", label: "Entrada (R$)", type: "money" },
      { key: "valor", label: "Valor a financiar (R$)", type: "money" },
      { key: "usa_fgts", label: "Vai usar FGTS?", type: "yesno" },
      ...pick("prazo"),
    ] },
  },
  {
    key: "credito_pessoal", label: "Crédito Pessoal", short: "Consignado, CLT, microcrédito ou sem garantia.",
    profiles: ["PF"],
    docGroups: { PF: ["pf_base"] },
    extraFields: { PF: [
      { key: "modalidade", label: "Modalidade", type: "select", options: ["Consignado INSS", "Consignado servidor público", "Consignado CLT", "Pessoal sem garantia", "Microcrédito", "Ainda não sei"] },
      ...pick("valor", "prazo"),
      { key: "vinculo", label: "Empregador ou órgão, se for consignado", type: "text" },
      purposeOf(["Quitar dívidas", "Saúde", "Estudo", "Negócio próprio", "Outra"]),
    ] },
  },
  {
    key: "desconto_duplicatas", label: "Desconto de duplicatas", short: "Antecipar vendas a prazo da empresa.",
    profiles: ["PJ"],
    docGroups: { PJ: ["pj_base", "duplicatas"] },
    extraFields: { PJ: [
      { key: "valor", label: "Valor total dos títulos (R$)", type: "money" },
      { key: "prazo_medio", label: "Prazo médio dos títulos (dias)", type: "text" },
      { key: "frequencia", label: "Frequência", type: "select", options: ["Uma vez", "Todo mês", "Limite contínuo"] },
      { key: "sacados", label: "Principais devedores dos títulos e participação", type: "textarea" },
      { key: "coobrigacao", label: "Se o devedor não pagar", type: "select", options: ["A empresa cobre", "O financiador assume", "A definir"] },
    ] },
    requiresKycPj: true,
  },
  {
    key: "capital_giro", label: "Capital de giro", short: "Dinheiro para o caixa e a operação da empresa.",
    profiles: ["PJ"],
    docGroups: { PJ: ["pj_base"] },
    extraFields: { PJ: [
      ...pick("valor", "prazo", "carencia", "taxa_max"),
      purposeOf(["Estoque", "Fornecedores", "Folha", "Trocar dívida", "Outro"]),
      ...pick("garantias"),
    ] },
    requiresKycPj: true,
  },
  {
    key: "giro_estoque_imobiliario", label: "Giro de estoque imobiliário", short: "Crédito com unidades em estoque como garantia.",
    profiles: ["PJ"],
    docGroups: { PJ: ["pj_base", "estoque_imobiliario"] },
    extraFields: { PJ: [
      ...pick("valor"),
      { key: "empreendimento", label: "Empreendimento e endereço", type: "text" },
      { key: "fase", label: "Fase", type: "select", options: ["Pronto com Habite-se", "Pronto sem Habite-se", "Em obra"] },
      { key: "unidades", label: "Quantidade de unidades em estoque", type: "text" },
      { key: "valor_estoque", label: "Valor de mercado do estoque (R$)", type: "money" },
      ...pick("prazo"),
      { key: "onus", label: "Dívida ou garantia sobre as unidades", type: "textarea" },
    ] },
    requiresKycPj: true,
  },
];

/** Todos os produtos conhecidos, ligados ou não: pedido aberto com a chave ligada continua legível se ela for desligada. */
export const ALL_SERVICES: Service[] = [...SERVICES, ...LAYERED_SERVICES];
export const SERVICE_BY_KEY = Object.fromEntries(ALL_SERVICES.map((s) => [s.key, s])) as Record<ServiceKey, Service>;

/** Formulários estruturados do PDF (KYC PJ de 4 blocos e questionário FIDC). */
export const KYC_PJ_SECTIONS: { key: string; title: string; fields: FieldDef[] }[] = [
  {
    key: "identificacao", title: "Identificação e grupo econômico",
    fields: [
      { key: "razao_social", label: "Razão social", required: true },
      { key: "cnpj", label: "CNPJ", required: true },
      { key: "fundacao", label: "Fundação (DD/MM/AAAA)" },
      { key: "tipo_adm", label: "Tipo de administração" },
      { key: "grupo", label: "Há outras empresas no grupo econômico?", type: "yesno" },
      { key: "grupo_lista", label: "Empresas do grupo, inclusive a holding (razão social e CNPJ)", type: "textarea" },
      { key: "historico", label: "Histórico, grupo econômico, mercado e principais atividades", type: "textarea" },
      { key: "experiencia", label: "Experiência dos administradores", type: "textarea" },
      { key: "regime", label: "Regime tributário" },
      { key: "parcelamento", label: "Possui parcelamento tributário?", type: "yesno" },
      { key: "parc_federal", label: "Total federal (R$)", type: "money" },
      { key: "parc_estadual", label: "Total estadual (R$)", type: "money" },
      { key: "parc_outros", label: "Outros parcelamentos (tipo e R$)" },
    ],
  },
  {
    key: "mercado", title: "Mercado e contas a receber",
    fields: [
      { key: "produtos", label: "Principais produtos e % do faturamento", type: "textarea" },
      { key: "concorrentes", label: "Principais concorrentes", type: "textarea" },
      { key: "fornecedores", label: "Principais fornecedores (prazo médio, participação, origem)", type: "textarea" },
      { key: "clientes", label: "Principais clientes (prazo médio, participação, mercado)", type: "textarea" },
      { key: "data_base", label: "Data-base dos recebíveis (DD/MM/AAAA)" },
      { key: "receber", label: "Contas a receber (R$)", type: "money" },
      { key: "atraso_total", label: "Total em atraso (R$)", type: "money" },
      { key: "a30", label: "Até 30 dias (R$)", type: "money" },
      { key: "a60", label: "31 a 60 dias (R$)", type: "money" },
      { key: "a90", label: "61 a 90 dias (R$)", type: "money" },
      { key: "a91", label: "91 dias ou mais (R$)", type: "money" },
    ],
  },
  {
    key: "estrutura", title: "Estrutura e seguros",
    fields: [
      { key: "funcionarios", label: "Número de funcionários" },
      { key: "folha", label: "Folha de pagamento (R$)", type: "money" },
      { key: "competencia", label: "Competência da folha (MM/AAAA)" },
      { key: "instalacao", label: "Instalação", type: "select", options: ["Própria", "Alugada", "Cedida"] },
      { key: "aluguel", label: "Aluguel mensal (R$)", type: "money" },
      { key: "area_total", label: "Área total (m²)" },
      { key: "area_construida", label: "Área construída (m²)" },
      { key: "tem_seguros", label: "A empresa possui seguros?", type: "yesno" },
      { key: "seguros", label: "Seguros vigentes (pessoas, patrimonial, mobilidade, riscos financeiros, demais ramos)", type: "textarea" },
    ],
  },
];

export const FIDC_RECEIVABLE_TYPES = ["Duplicata", "Cheque", "Comissária", "Contrato", "Cartão", "Outro"] as const;

export const FIDC_FIELDS: FieldDef[] = [
  { key: "ciclo_dias", label: "Duração do ciclo produtivo (dias)" },
  { key: "terceirizada", label: "Produção terceirizada (%)" },
  { key: "pre_valor", label: "Pré-embarque: valor (%)" },
  { key: "pre_prazo", label: "Pré-embarque: prazo (dias)" },
  { key: "emb_valor", label: "Mercadoria embarcada: valor (%)" },
  { key: "emb_prazo", label: "Mercadoria embarcada: prazo de entrega (dias)" },
  { key: "ent_valor", label: "Mercadoria entregue: valor (%)" },
  { key: "fat_medio", label: "Faturamento médio (R$)", type: "money" },
  { key: "recebiveis", label: "Recebíveis por tipo (valor, prazo médio e ticket médio)", type: "textarea" },
  { key: "obs", label: "Observações adicionais", type: "textarea" },
];

export const STAGES = [
  { key: "novo", label: "Novo" },
  { key: "documentos", label: "Documentos" },
  { key: "analise", label: "Em análise" },
  { key: "encaminhado", label: "Encaminhado" },
  { key: "negociacao", label: "Negociação" },
  { key: "fechado", label: "Fechado" },
  { key: "perdido", label: "Perdido" },
] as const;
export type StageKey = (typeof STAGES)[number]["key"];

/**
 * Ordem importa: o maior índice prevalece quando há mais de um registro do mesmo item.
 * "dispensado" é a dispensa expressa do banco, sempre com motivo e evidência na nota.
 */
export const DOC_STATUS = ["pendente", "recebido", "em_analise", "conferido", "dispensado", "recusado"] as const;
/** Status que contam como item atendido no gate de prontidão. */
export const DOC_DONE: readonly DocStatus[] = ["recebido", "em_analise", "conferido", "dispensado"];
export const DOC_STATUS_LABEL: Record<DocStatus, string> = { pendente: "Pendente", recebido: "Recebido", em_analise: "Em análise", conferido: "Conferido", dispensado: "Dispensado pelo banco", recusado: "Recusado" };
export type DocStatus = (typeof DOC_STATUS)[number];

export interface ChecklistItem {
  id: string; // groupKey:docKey
  group: string;
  groupLabel: string;
  key: string;
  label: string;
  hint?: string;
  required: boolean;
}

/** Monta o checklist de uma demanda a partir do catálogo, sem duplicar documentos repetidos entre serviços. */
export function buildChecklist(profile: Profile, services: ServiceKey[]): ChecklistItem[] {
  const seen = new Set<string>();
  const out: ChecklistItem[] = [];
  for (const sk of services) {
    const svc = SERVICE_BY_KEY[sk];
    if (!svc) continue;
    for (const gk of svc.docGroups[profile] ?? []) {
      const g = DOC_GROUPS[gk];
      if (!g) continue;
      for (const d of g.docs) {
        const id = `${g.key}:${d.key}`;
        if (seen.has(id)) continue;
        seen.add(id);
        out.push({ id, group: g.key, groupLabel: g.label, key: d.key, label: d.label, hint: d.hint, required: !!d.required });
      }
    }
  }
  return out;
}

export function needsKycPj(profile: Profile, services: ServiceKey[]) {
  return profile === "PJ" && services.some((s) => SERVICE_BY_KEY[s]?.requiresKycPj);
}
export function needsFidc(profile: Profile, services: ServiceKey[]) {
  return profile === "PJ" && services.some((s) => SERVICE_BY_KEY[s]?.opensFidc);
}
export function extraFieldsFor(profile: Profile, services: ServiceKey[]): { service: ServiceKey; fields: FieldDef[] }[] {
  return services
    .map((s) => ({ service: s, fields: SERVICE_BY_KEY[s]?.extraFields?.[profile] ?? [] }))
    .filter((x) => x.fields.length > 0);
}
