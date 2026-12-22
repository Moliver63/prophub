/**
 * Contrato de Indicador, versão digital.
 * Base: modelo "Instrumento Particular de Contrato de Prestação de Serviços de Intermediação em Operações Financeiras",
 * versão recebida em 22/12/2026 (quatro empresas, PARTE1 pessoa jurídica, pagamento em conta PJ, signatários nomeados).
 * Aceites anteriores guardam a própria versão e o hash do texto aceito; mudar este arquivo não altera contrato já aceito.
 * Ajustes de forma (nomenclatura única "CONTRATO", numeração, campos preenchidos por dados do cadastro).
 * O conteúdo jurídico deve passar por revisão do jurídico antes de ligar o aceite digital em produção.
 */
export const CONTRACT_VERSION = "2026.12-digital";

export interface ContractParty {
  legalName: string;
  document: string;
  address: string;
  pixKey: string;
  commissionPct: number;
}

export interface Clause { id: string; title: string; items: string[] }

export const PROPOSITO_ENTITIES = [
  { name: "PROPÓSITO PARTNERS LTDA", cnpj: "37.943.332/0001-10" },
  { name: "PROPÓSITO PARTNERS CONSULTORIA E PARTICIPAÇÕES LTDA", cnpj: "41.363.040/0001-85" },
  { name: "PROPOSITO PARTNERS CONSULTORIA DE VALORES MOBILIÁRIOS LTDA", cnpj: "50.552.078/0001-97" },
  { name: "PROPÓSITO PARTNERS CORRETORA DE SEGUROS LTDA", cnpj: "67.087.994/0001-04" },
];

/** Quem assina pela PROPÓSITO PARTNERS no modelo do contrato. */
export const PROPOSITO_SIGNATORIES = [
  { name: "Rodrigo Ribeiro Madke", role: "CEO" },
  { name: "Luis Eduardo Pires Valente", role: null as string | null },
];

/** O modelo trata a PARTE1 como pessoa jurídica (CNPJ). Documento com 11 dígitos é lido como CPF e recebe a redação genérica. */
export const isCompanyDocument = (doc: string) => doc.replace(/\D/g, "").length === 14;
export const PROPOSITO_ADDRESS = "Rua Antonio Carlos Berta 475, salas 801/802/803, bairro Jardim Europa, Porto Alegre, RS, CEP 91.340-020";

export function contractTitle() {
  return "Instrumento particular de contrato de prestação de serviços de intermediação em operações financeiras";
}

export function contractPreamble(p: ContractParty) {
  return [
    isCompanyDocument(p.document)
      ? `Pelo presente instrumento particular, de um lado, ${p.legalName}, pessoa jurídica de direito privado, com sede em ${p.address || "endereço a informar"}, inscrita no CNPJ sob o nº ${p.document}, doravante denominada PARTE1;`
      : `Pelo presente instrumento particular, de um lado, ${p.legalName}, inscrito(a) no CNPJ/CPF sob o nº ${p.document}, com endereço em ${p.address || "endereço a informar"}, doravante denominado(a) PARTE1;`,
    `e, de outro lado, PROPÓSITO PARTNERS, composta por ${PROPOSITO_ENTITIES.map((e) => `${e.name} (CNPJ ${e.cnpj})`).join("; ")}, com sede em ${PROPOSITO_ADDRESS}, doravante denominada PROPÓSITO PARTNERS.`,
    "Em conjunto, PARTES e, individualmente, PARTE.",
    "CONSIDERANDO QUE: (a) a PARTE1 deseja atender suas demandas na recepção e no encaminhamento de propostas de operações financeiras, via intermediação bancária ou consultoria; (b) a PROPÓSITO PARTNERS atua como correspondente bancária credenciada no Banco Central do Brasil, na preparação de documentos e em serviços especializados de apoio administrativo, operadores e consultoria.",
    "As PARTES observam as Resoluções nº 2.202/1995 e nº 3.568/2008, a Circular nº 3.691/2013 e a Circular nº 3.461/2009 do BACEN.",
  ];
}

export function contractClauses(p: ContractParty): Clause[] {
  return [
    { id: "1", title: "Do objeto", items: ["1.1 Este contrato tem por objeto a prestação de serviços de intermediação em operações financeiras."] },
    { id: "2", title: "Da execução", items: [
      "2.1 A pesquisa de mercado será feita pela PROPÓSITO PARTNERS, a pedido da PARTE1, na praça por ela indicada, junto a bancos autorizados a operar em operações financeiras e relacionados pela PARTE1, para conhecimento de taxas, limite operacional e condições de fechamento.",
      "2.2 Será realizada a intermediação entre a PARTE1 e o banco escolhido por esta para o fechamento da operação.",
      "2.3 Digitação no Sisbacen dos contratos de câmbio resultantes de importação, exportação ou operação financeira, após autorização da PARTE1 à PROPÓSITO PARTNERS.",
      "2.4 Informações à PARTE1, no mínimo mensais, sobre o andamento da prestação de serviços.",
      "2.5 Todos os serviços serão prestados mediante solicitação expressa da PARTE1.",
      "2.6 A PARTE1 fornecerá, por escrito ou e-mail, todas as informações e autorizações necessárias, incluindo todos os dados para digitação, respondendo pela exatidão e pelas multas decorrentes de inexatidão, exceto digitação que dependa exclusivamente da PROPÓSITO PARTNERS, e todos os documentos de cada fechamento.",
      "2.7 Conforme o Capítulo VI da Circular 3.691 do BACEN, a PARTE1 declara ter pleno conhecimento de que os documentos vinculados às operações devem ser mantidos, em meio físico ou eletrônico, por 5 (cinco) anos contados do término do exercício da contratação, liquidação, cancelamento ou baixa, à disposição do BACEN.",
    ] },
    { id: "3", title: "Pagamento", items: [
      "3.1 Pela prestação dos serviços de intermediação, a PROPÓSITO PARTNERS informará o valor final de cada operação para aceite individual da PARTE1.",
      "3.2 O pagamento será feito mediante apresentação de Nota Fiscal.",
      `3.3 Remuneração: ${p.commissionPct.toLocaleString("pt-BR", { minimumFractionDigits: 2 })}% do resultado líquido nas demandas de Corban, Seguro e Family Office (Brasil e Exterior), e a definir nos casos de M&A, Project Finance ou Precatórios e Direitos Creditórios, conforme a demanda. Pagam Propósito Partners Consultoria e Participações Ltda e Propósito Partners Ltda (Corban).`,
      `3.4 O valor refere-se ao resultado líquido (valor bruto menos impostos menos despesas) dos respectivos fechamentos, pago na conta PJ da PARTE1, por PIX na chave informada: ${p.pixKey || "chave a informar"}.`,
    ] },
    { id: "4", title: "Obrigações e responsabilidades", items: [
      "4.1 Cabe à PROPÓSITO PARTNERS disponibilizar à PARTE1 e à sua equipe documentação técnica adequada, manter canal permanente de comunicação para esclarecimentos tempestivos sobre seus produtos e serviços e atender às demandas de clientes e usuários.",
      "4.2 Cabe à PARTE1 prestar à PROPÓSITO PARTNERS todas as informações exigidas pela legislação vigente.",
    ] },
    { id: "5", title: "Vedações impostas à PARTE1", items: [
      "5.1 É vedado à PARTE1 emitir, a seu favor, carnês ou títulos relativos às operações realizadas, ou cobrar por conta própria, a qualquer título, valor relacionado com os produtos e serviços da PROPÓSITO PARTNERS.",
      "5.2 É vedado à PARTE1 realizar, por conta própria, operações privativas das instituições financeiras ou outras operações vedadas pela legislação vigente.",
    ] },
    { id: "6", title: "Horário de funcionamento", items: [
      "6.1 As operações serão realizadas dentro do horário bancário ou, excepcionalmente, até horário que permita o nivelamento da posição financeira da PROPÓSITO PARTNERS.",
      "6.2 Atendimento além do limite, ou em dia sem expediente bancário, será acrescentado ao movimento do dia útil seguinte.",
    ] },
    { id: "7", title: "Penalidades", items: ["7.1 A PARTE1 ressarcirá a PROPÓSITO PARTNERS de todo prejuízo a que der causa, após apuração de responsabilidade com contraditório, em 5 (cinco) dias úteis contados da solicitação."] },
    { id: "8", title: "Sigilo das operações", items: ["8.1 A PARTE1 está ciente de que os serviços são extensão das operações diárias da PROPÓSITO PARTNERS e sujeitos às normas do Sistema Financeiro Nacional, em especial a Lei Complementar 105/2001, obrigando-se a manter absoluto sigilo sobre dados, documentos, materiais, informações e especificações técnicas e comerciais a que tenha acesso, salvo requisição legal de autoridade competente."] },
    { id: "9", title: "Vigência", items: ["9.1 Vigora a partir da assinatura, por prazo indeterminado, podendo ser suspenso ou rescindido por qualquer das PARTES com aviso escrito de no mínimo 15 (quinze) dias, entregue pessoalmente, por carta registrada com aviso de recebimento, courier ou e-mail."] },
    { id: "10", title: "Rescisão imediata", items: ["10.1 O contrato pode ser rescindido de imediato se a PARTE1 encaminhar, sem a devida diligência, propostas ou situações com indícios dos crimes da Lei 9.613/1998, em linha com a Carta Circular Bacen 3.542/2012, passíveis de comunicação ao COAF."] },
    { id: "11", title: "Disposições gerais", items: [
      "11.1 Este contrato cancela e se sobrepõe a qualquer entendimento prévio, oral ou escrito, sobre o objeto.",
      "11.2 Fica eleito o foro Central da Comarca de Porto Alegre, RS, com exclusão de qualquer outro.",
    ] },
  ];
}

/** Fecho e assinaturas. A data é a do aceite digital, registrada no servidor. */
export function contractClosing(p: ContractParty) {
  return [
    "E assim, por estarem justas e acordadas, as PARTES assinam o presente contrato.",
    "Porto Alegre, na data do aceite digital.",
    `Pela PROPÓSITO PARTNERS: ${PROPOSITO_SIGNATORIES.map((s) => (s.role ? `${s.name} (${s.role})` : s.name)).join(" e ")}.`,
    `Pela PARTE1: ${p.legalName}.`,
  ];
}

export function contractPlainText(p: ContractParty) {
  return [contractTitle(), ...contractPreamble(p), ...contractClauses(p).flatMap((c) => [`${c.id}. ${c.title}`, ...c.items]), ...contractClosing(p)].join("\n");
}
