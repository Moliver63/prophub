/** Modelos de e-mail para parceiros e instituições, por finalidade. O texto é editável antes do envio. */
export type PartnerMailPurpose = "apresentacao" | "contrato_api" | "condicoes" | "documentos" | "comissao" | "acompanhamento" | "livre";

export type PartnerMailTemplate = { label: string; subject: string; body: string; attachContract?: boolean };

const end = "\n\nUm abraço,\n{remetente}\nPropósito Partners";

export const PARTNER_MAIL_TEMPLATES: Record<PartnerMailPurpose, PartnerMailTemplate> = {
  apresentacao: {
    label: "Apresentação de parceria",
    subject: "Parceria com a Propósito Partners",
    body: "Olá, {nome}.\n\nA Propósito Partners atua com câmbio, crédito, consórcio, seguros e operações estruturadas, e queremos conhecer como vocês trabalham.\n\nSe fizer sentido, podemos marcar uma conversa de 30 minutos nesta semana. Qual dia e horário funcionam melhor?" + end,
  },
  contrato_api: {
    label: "Contrato de cotação por API",
    subject: "Integração de cotação de câmbio com o Propósito Hub",
    body: "Olá, {nome}.\n\nQueremos consultar as cotações de câmbio de vocês direto pelo Propósito Hub. Segue em anexo o documento com o padrão da integração.\n\nPodem encaminhar para a área técnica? Se já tiverem uma API própria, ou se ainda não tiverem nenhuma, respondam por aqui que avaliamos o caminho juntos.\n\nO segredo de assinatura é enviado depois, em separado." + end,
    attachContract: true,
  },
  condicoes: {
    label: "Condições e tarifas de câmbio",
    subject: "Condições de câmbio para os nossos clientes",
    body: "Olá, {nome}.\n\nEstamos atualizando as condições de câmbio dos parceiros. Podem nos informar spread, tarifas, moedas atendidas, prazo de liquidação, horário limite e valores mínimo e máximo por operação?" + end,
  },
  documentos: {
    label: "Documentos e cadastro",
    subject: "Documentos para concluir o cadastro",
    body: "Olá, {nome}.\n\nPara concluir o cadastro, precisamos do contrato social atualizado, do cartão CNPJ e dos dados de quem assina e de quem vai acompanhar as operações.\n\nPodem responder este e-mail com os arquivos?" + end,
  },
  comissao: {
    label: "Comissão e repasse",
    subject: "Comissão e repasse da parceria",
    body: "Olá, {nome}.\n\nQueremos alinhar os dados para o repasse de comissão: forma de pagamento, nota fiscal e responsável pelo financeiro.\n\nPodem confirmar essas informações respondendo este e-mail?" + end,
  },
  acompanhamento: {
    label: "Retorno sobre contato anterior",
    subject: "Retomando a nossa conversa",
    body: "Olá, {nome}.\n\nPassando para saber se conseguiram ver a nossa última mensagem. Se ficou alguma dúvida, é só responder por aqui." + end,
  },
  livre: { label: "Mensagem livre", subject: "", body: "Olá, {nome}.\n\n" + end.trimStart() },
};

export const fillMail = (text: string, v: { nome: string; remetente: string }) =>
  text.replace(/\{nome\}/g, v.nome).replace(/\{remetente\}/g, v.remetente);

export const firstEmail = (raw: unknown): string | null => String(raw ?? "").match(/[^\s<>(),;:"/]+@[^\s<>(),;:"/]+\.[a-z]{2,}/i)?.[0]?.toLowerCase() ?? null;

export const MAX_COPIES = 5;
const ONE_EMAIL = /^[^\s<>(),;:"/]+@[^\s<>(),;:"/]+\.[a-z]{2,}$/i;
export const isEmail = (v: string) => ONE_EMAIL.test(v.trim());

/** Lista de Cc ou Cco separada por vírgula, ponto e vírgula ou espaço. Sem repetidos. */
export function parseCopies(raw: string): { list: string[]; invalid: string[] } {
  const parts = raw.split(/[,;\s]+/).map((x) => x.trim().toLowerCase()).filter(Boolean);
  return { list: [...new Set(parts.filter(isEmail))], invalid: parts.filter((x) => !isEmail(x)) };
}
