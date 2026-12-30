import { BRAND_ENTITIES, BRAND_ADDRESS } from "./contract";
import { SERVICES } from "./catalog";
import { brand } from "./brand";

/**
 * Documentos legais do Propósito Hub Financeiro.
 * Redação preparada com base na legislação brasileira (LGPD, Marco Civil da Internet, CDC e normas correlatas)
 * e nos fluxos reais do sistema. Antes de produção, revisar com o jurídico: veja docs/PENDENCIAS_JURIDICAS.md.
 */
export const LEGAL_VERSION = "1.0";
export const LEGAL_UPDATED = "9 de dezembro de 2026";
export const LEGAL_UPDATED_ISO = "2026-12-09";
export const COPYRIGHT_YEAR = 2026;
export const CREATOR = "Lab Quântico de Software";

export interface LegalCtx { privacyEmail?: string | null; officer?: string | null }
export interface LegalSection { id: string; title: string; paras?: string[]; items?: string[]; after?: string[] }
export interface LegalDoc { slug: string; path: string; title: string; short: string; summary: string; sections: LegalSection[] }

const entities = BRAND_ENTITIES.map((e) => `${e.name}, CNPJ ${e.cnpj}`);
const services = () => SERVICES.map((s) => s.label.toLowerCase()).join(", ");

/** Canal para titulares e dúvidas. Usa o e-mail configurado e, sempre, o formulário do próprio Hub. */
export function contactLine(c: LegalCtx) {
  return c.privacyEmail
    ? `Fale com a gente pelo e-mail ${c.privacyEmail} ou abra uma demanda no Hub (menu Abrir demanda), indicando que o assunto é de privacidade ou dados pessoais.`
    : "Fale com a gente abrindo uma demanda no Hub (menu Abrir demanda), indicando que o assunto é de privacidade ou dados pessoais. Quem já tem conta também pode usar o acompanhamento da própria demanda.";
}

export const LEGAL_PATHS = { termos: "/termos-de-uso", privacidade: "/politica-de-privacidade", uso: "/politica-de-uso" } as const;

export function legalDocs(c: LegalCtx = {}): LegalDoc[] {
  const contact = contactLine(c);
  const officer = c.officer ? `Encarregado pelo tratamento de dados pessoais: ${c.officer}.` : "O canal de atendimento ao titular de dados está indicado nesta política.";

  const termos: LegalDoc = {
    slug: "termos", path: LEGAL_PATHS.termos, title: "Termos de Uso", short: "Termos de Uso",
    summary: `As regras para usar o ${brand.site}: o que a plataforma faz, o que ela não faz, e os direitos e deveres de cada lado.`,
    sections: [
      { id: "quem-somos", title: "1. Quem somos e o que é o Hub", paras: [
        `O ${brand.site} (o Hub) é a plataforma de atendimento do grupo ${brand.company}, formado por:`,
      ], items: entities, after: [
        `Neste documento, esse grupo é chamado de ${brand.short}. A sede fica em ${BRAND_ADDRESS}.`,
        `O Hub reúne, em um só lugar, a abertura e o acompanhamento de demandas de ${services()}, além do hub de câmbio, do programa de indicadores e da área de parceiros e assessores.`,
      ] },
      { id: "aceite", title: "2. Aceite e quem pode usar", paras: [
        "Ao criar uma conta, abrir uma demanda ou usar o Hub, você declara que leu e concorda com estes Termos, com a Política de Privacidade e com a Política de Uso. Se não concordar, não use o Hub.",
        "O Hub é destinado a pessoas maiores de 18 anos e plenamente capazes, e a empresas por meio de quem tenha poderes para representá-las. Quem age em nome de uma empresa declara ter essa autorização.",
      ] },
      { id: "natureza", title: "3. O que fazemos e o que não fazemos", paras: [
        `${brand.A} ${brand.short} conecta clientes a instituições financeiras e outros parceiros, organiza a documentação, acompanha as etapas e mantém você informado. A atuação é de intermediação e de apoio ao atendimento.`,
        `As operações são analisadas, aprovadas e contratadas pelas instituições financeiras e parceiros autorizados, que definem taxas, prazos, garantias e condições. ${brand.A} ${brand.short} não garante aprovação, taxa, prazo, limite ou resultado de nenhuma operação.`,
        `Informações de simulação, cotação e prontidão são indicativas e podem mudar até a contratação. A análise de crédito, de cadastro e de prevenção à lavagem de dinheiro cabe a cada instituição e à própri${brand.a} ${brand.short}, conforme a legislação aplicável.`,
      ] },
      { id: "cadastro", title: "4. Cadastro, conta e acesso", paras: [
        `Para acompanhar suas demandas em área restrita, você cria uma conta com e-mail e senha ou entra com sua conta Google. O Google apenas identifica você. Os perfis e permissões no Hub (cliente, indicador, correspondente, assessor, parceiro, assistente, sócio e administrador) são definidos ${brand.pela} ${brand.short}.`,
        "Cadastros feitos por conta própria ficam aguardando a aprovação da equipe antes de liberar o acesso completo. Perfis de equipe, assessor e parceiro entram por convite pessoal e intransferível.",
        "Você é responsável por informar dados verdadeiros e atualizados, por manter sua senha em segredo e por tudo o que for feito na sua conta. Se perceber uso indevido, avise a equipe imediatamente.",
        "Podemos recusar, suspender ou encerrar contas que descumpram estes Termos, a Política de Uso ou a lei, ou quando houver risco de fraude ou de segurança.",
      ] },
      { id: "demandas", title: "5. Demandas, documentos e acompanhamento", paras: [
        "Ao abrir uma demanda, você informa os dados e envia os documentos pedidos para o tipo de operação. Você responde pela veracidade, pela integridade e pela autoria desses documentos e declara ter autorização para enviar dados de terceiros, como sócios e avalistas.",
        "Prazos e etapas mostrados no Hub dependem da análise das instituições e da entrega de documentos. Quando faltar algo, a equipe avisa pelos canais cadastrados.",
        "O acompanhamento também pode ser feito, sem login, com o número de protocolo e o e-mail usado na demanda. Guarde o protocolo com cuidado: quem tiver o protocolo e o e-mail consegue consultar o andamento.",
      ] },
      { id: "cotacoes", title: "6. Cotações e informações financeiras", paras: [
        "A PTAX exibida no Hub é a taxa de referência divulgada pelo Banco Central do Brasil. Ela é informativa. Não é cotação comercial, não é oferta e não pode ser executada como preço de compra ou venda. O valor efetivo de uma operação de câmbio depende da instituição autorizada que a realizar.",
        "As informações do Hub têm caráter informativo. Elas não são recomendação de investimento, oferta pública de valores mobiliários, nem aconselhamento jurídico, fiscal ou contábil. Decisões financeiras devem considerar o seu caso e, quando necessário, orientação profissional independente.",
      ] },
      { id: "custos", title: "7. Custos", paras: [
        `Abrir uma demanda no Hub não tem custo. Qualquer remuneração ${brand.da} ${brand.short}, das instituições ou de parceiros ligada a uma operação específica é informada antes da contratação, na forma da legislação e do contrato de cada operação.`,
      ] },
      { id: "indicadores", title: "8. Indicadores, assessores e parceiros", paras: [
        "O programa de indicadores é regido por contrato próprio, aceito digitalmente no cadastro, que prevalece sobre estes Termos no que tratar das condições do programa. Assessores e parceiros usam o Hub conforme o convite recebido e devem respeitar a Política de Uso e o sigilo dos dados a que tiverem acesso.",
      ] },
      { id: "propriedade", title: "9. Direitos autorais e propriedade intelectual", paras: [
        `© ${COPYRIGHT_YEAR} ${brand.company}. Todos os direitos reservados. Criação e desenvolvimento: ${CREATOR}.`,
        "O Hub, o código, o design, os textos, as marcas, os logotipos e demais conteúdos são protegidos pela Lei de Direitos Autorais (Lei 9.610/1998), pela Lei do Software (Lei 9.609/1998) e pela Lei da Propriedade Industrial (Lei 9.279/1996). Nada neste documento transfere a você qualquer direito sobre eles.",
        "Você recebe uma licença limitada, pessoal, revogável e não exclusiva para usar o Hub conforme estes Termos. É proibido copiar, modificar, distribuir, fazer engenharia reversa (exceto nos limites permitidos em lei) ou usar nossas marcas sem autorização por escrito.",
        `O conteúdo e os documentos que você envia continuam sendo seus. Você autoriza ${brand.a} ${brand.short} a tratá-los e a compartilhá-los com as instituições que você pediu, apenas para a finalidade da sua demanda.`,
      ] },
      { id: "uso", title: "10. Uso adequado", paras: [
        "O uso do Hub deve seguir a Política de Uso, que faz parte destes Termos. Fraude, documentos falsos, uso de contas de terceiros, tentativas de burlar a segurança e lavagem de dinheiro são proibidos.",
      ] },
      { id: "privacidade", title: "11. Privacidade", paras: [
        "O tratamento de dados pessoais segue a Política de Privacidade, de acordo com a Lei Geral de Proteção de Dados (Lei 13.709/2018). Operações financeiras também estão sujeitas ao sigilo previsto na Lei Complementar 105/2001, quando aplicável.",
      ] },
      { id: "disponibilidade", title: "12. Disponibilidade e responsabilidade", paras: [
        "Trabalhamos para manter o Hub disponível e seguro, mas não prometemos funcionamento ininterrupto. Pode haver manutenções, falhas de terceiros (hospedagem, e-mail, Banco Central, internet) e eventos fora do nosso controle.",
        `${brand.A} ${brand.short} responde pelos danos que causar nos termos da lei. Não respondemos por decisões das instituições financeiras, por dados incorretos informados por você, por uso indevido de credenciais causado por descuido do usuário, nem por prejuízos que decorram de eventos de força maior. Nada aqui limita direitos do consumidor garantidos pelo Código de Defesa do Consumidor (Lei 8.078/1990).`,
      ] },
      { id: "terceiros", title: "13. Links e serviços de terceiros", paras: [
        `O Hub pode apontar para sites e serviços de terceiros, como o Google para o login. Eles têm regras próprias, e ${brand.a} ${brand.short} não controla seu conteúdo nem suas práticas.`,
      ] },
      { id: "comunicacoes", title: "14. Comunicações", paras: [
        "Enviamos avisos sobre sua conta e suas demandas por e-mail e, quando você informar e permitir, por WhatsApp. Mensagens de serviço, como andamento de demanda e segurança da conta, fazem parte do atendimento.",
      ] },
      { id: "alteracoes", title: "15. Mudanças nestes Termos", paras: [
        `Podemos atualizar estes Termos. A versão atual é a ${LEGAL_VERSION}, de ${LEGAL_UPDATED}. Quando a mudança for relevante, avisaremos no Hub ou por e-mail. Continuar usando o Hub depois do aviso significa concordar com a nova versão. Demandas já em andamento seguem as condições informadas na contratação.`,
      ] },
      { id: "foro", title: "16. Lei aplicável e foro", paras: [
        `Estes Termos seguem as leis do Brasil. Fica eleito o foro da comarca de ${brand.cityUf}, ressalvado o direito do consumidor de propor ação no foro do seu domicílio.`,
      ] },
      { id: "contato", title: "17. Contato", paras: [contact] },
    ],
  };

  const privacidade: LegalDoc = {
    slug: "privacidade", path: LEGAL_PATHS.privacidade, title: "Política de Privacidade", short: "Privacidade",
    summary: "Quais dados pessoais tratamos, para quê, com quem compartilhamos, por quanto tempo guardamos e como você exerce seus direitos, conforme a LGPD.",
    sections: [
      { id: "controlador", title: "1. Quem é responsável pelos seus dados", paras: [
        `O controlador dos dados pessoais tratados no Hub é o grupo ${brand.company} (${brand.a} ${brand.short}), com sede em ${BRAND_ADDRESS}, formado por:`,
      ], items: entities, after: [officer, contact] },
      { id: "dados", title: "2. Quais dados coletamos", paras: ["Coletamos só o que é necessário para atender você. Os dados variam conforme o que você usa."], items: [
        "Cadastro e conta: nome, e-mail, telefone, CPF ou CNPJ, tipo de perfil e senha. A senha é guardada apenas na forma de hash, nunca em texto.",
        "Demanda: serviço pedido, valor, finalidade, dados da operação e os documentos que as instituições exigem, como documentos de identificação, comprovantes de endereço, declarações de imposto de renda, balanços e dados de sócios. Se você informar dados de terceiros, declara ter autorização para isso.",
        "Câmbio: dados da operação, moeda, valor, finalidade e destino.",
        "Programa de indicadores: dados cadastrais, chave PIX e o contrato aceito, com data e hora, IP, navegador e impressão digital (hash) do texto aceito.",
        "Login com Google: identificador da conta Google, nome e e-mail verificado. Não acessamos seus contatos, e-mails, arquivos ou agenda.",
        "Dados técnicos: endereço IP, tipo de navegador, datas e horários de acesso e registros de auditoria das ações na conta e no painel.",
        "Comunicações: mensagens que você nos envia e avisos que enviamos.",
      ], after: [
        "Não pedimos dados pessoais sensíveis (como saúde, religião ou origem racial). Se algum documento enviado contiver esse tipo de dado, ele será tratado com o mesmo cuidado e só para a finalidade da demanda.",
      ] },
      { id: "bases", title: "3. Para que usamos e em qual base legal", items: [
        "Atender seu pedido, abrir e acompanhar demandas, encaminhar às instituições e manter sua conta: execução de contrato e procedimentos preliminares a pedido do titular (LGPD, art. 7º, V).",
        "Cumprir obrigações legais e regulatórias, como identificação de clientes, prevenção à lavagem de dinheiro e ao financiamento do terrorismo e guarda de registros: obrigação legal ou regulatória (art. 7º, II).",
        "Segurança do Hub, prevenção a fraudes, auditoria, suporte e melhoria do serviço: legítimo interesse (art. 7º, IX), sempre respeitando seus direitos e expectativas.",
        "Defender direitos em processos judiciais, administrativos ou arbitrais: exercício regular de direitos (art. 7º, VI).",
        "Cookies de medição de audiência e comunicações que dependem de escolha sua: consentimento (art. 7º, I), que você pode retirar a qualquer momento.",
      ] },
      { id: "compartilhamento", title: "4. Com quem compartilhamos", paras: ["Não vendemos dados pessoais. Compartilhamos apenas o necessário, nestes casos:"], items: [
        "Instituições financeiras e parceiros para os quais você pediu a análise ou a contratação de uma operação.",
        "Assessores e indicadores vinculados à sua carteira, com acesso limitado ao que o seu atendimento exige.",
        "Prestadores de serviço que operam sob nossas instruções: hospedagem e banco de dados (Render), envio de e-mails (Resend), mensagens por WhatsApp (Meta, WhatsApp Cloud API) quando habilitado, proteção contra robôs (Cloudflare Turnstile) quando habilitado e login com Google.",
        "Triagem assistida por inteligência artificial (Groq ou Google Gemini), quando habilitada: enviamos apenas um resumo da demanda (protocolo, perfil, serviços, nome, valor, nível de prontidão e a lista do que falta). Os arquivos dos seus documentos não são enviados. O resultado é apoio para a equipe e é revisado por pessoas.",
        "Autoridades públicas e órgãos reguladores, quando a lei exigir ou para cumprir ordem legal.",
      ] },
      { id: "internacional", title: "5. Transferência para fora do Brasil", paras: [
        "Alguns prestadores mantêm servidores ou operação fora do Brasil. Nesses casos, a transferência acontece nas hipóteses do art. 33 da LGPD, com contratos e garantias adequados e apenas com os dados necessários ao serviço.",
      ] },
      { id: "cookies", title: "6. Cookies e tecnologias parecidas", paras: [
        "Usamos primeiro o que é indispensável para o Hub funcionar. Isso não depende de consentimento:",
      ], items: [
        "ph_session: mantém você conectado após o login.",
        "ph_goauth e ph_gpend: protegem o login com Google e duram poucos minutos.",
        "Preferências guardadas no seu navegador (ph_side, ph_ptax_pos, ph_cookies): lembram o menu recolhido, a posição do painel de cotações e a sua escolha sobre cookies.",
        "Cloudflare Turnstile: verificação contra robôs nos formulários, quando habilitada.",
      ], after: [
        "Cookies de medição de audiência (Google Analytics 4) só são ativados se você aceitar. Você pode mudar de ideia a qualquer momento em Preferências de cookies, no rodapé do site.",
      ] },
      { id: "retencao", title: "7. Por quanto tempo guardamos", paras: [
        "Guardamos os dados enquanto a conta estiver ativa e enquanto houver demanda ou operação em andamento. Depois, mantemos o necessário pelos prazos exigidos em lei e por normas regulatórias, inclusive de prevenção à lavagem de dinheiro, e pelo tempo que for preciso para defender direitos em processos.",
        "Os registros de acesso ao Hub são guardados por, no mínimo, seis meses, como determina o Marco Civil da Internet (Lei 12.965/2014, art. 15). Terminados os prazos, eliminamos ou anonimizamos os dados.",
      ] },
      { id: "direitos", title: "8. Seus direitos", paras: ["Pelo art. 18 da LGPD, você pode pedir, a qualquer momento e sem custo:"], items: [
        "confirmação de que tratamos seus dados e acesso a eles;",
        "correção de dados incompletos, inexatos ou desatualizados;",
        "anonimização, bloqueio ou eliminação de dados desnecessários, excessivos ou tratados em desacordo com a lei;",
        "portabilidade dos dados, nos termos da regulamentação;",
        "eliminação dos dados tratados com base no seu consentimento;",
        "informação sobre com quem compartilhamos seus dados;",
        "informação sobre a possibilidade de não consentir e suas consequências, e a revogação do consentimento;",
        "revisão de decisões tomadas apenas com tratamento automatizado que afetem seus interesses.",
      ], after: [
        "Para exercer qualquer direito, use o canal da seção 12. Podemos pedir uma confirmação de identidade para proteger você. Respondemos de forma simplificada de imediato ou, se for preciso um relatório completo, em até 15 dias, como prevê o art. 19 da LGPD. Alguns dados não podem ser apagados enquanto uma lei exigir sua guarda, e nesse caso explicamos o motivo.",
        "Se achar que algo não foi resolvido, você pode reclamar à Autoridade Nacional de Proteção de Dados (ANPD), em gov.br/anpd.",
      ] },
      { id: "automatizadas", title: "9. Decisões automatizadas", paras: [
        "Não tomamos decisões automatizadas de crédito, aprovação ou recusa. A pontuação de prontidão e o resumo por inteligência artificial servem para organizar o trabalho da equipe, que decide caso a caso. A decisão de crédito é da instituição financeira.",
      ] },
      { id: "seguranca", title: "10. Como protegemos seus dados", paras: [
        "Adotamos medidas técnicas e administrativas compatíveis com o risco, entre elas: conexão criptografada (HTTPS), senhas guardadas com hash, controle de acesso por perfil, aprovação de cadastros, limite de tentativas de login, validação do login com Google no servidor, registro de auditoria e acesso da equipe restrito ao necessário.",
        "Nenhum sistema é totalmente imune a incidentes. Se houver um incidente de segurança que possa causar risco ou dano relevante, comunicaremos a ANPD e as pessoas afetadas, como determina o art. 48 da LGPD.",
      ] },
      { id: "menores", title: "11. Crianças e adolescentes", paras: [
        "O Hub não é destinado a menores de 18 anos. Se identificarmos dados de menor coletados sem a participação de responsável legal, vamos eliminá-los (LGPD, art. 14).",
      ] },
      { id: "contato", title: "12. Fale conosco e atualizações", paras: [
        contact,
        `Podemos atualizar esta política. A versão atual é a ${LEGAL_VERSION}, de ${LEGAL_UPDATED}. Mudanças relevantes serão avisadas no Hub ou por e-mail.`,
      ] },
    ],
  };

  const uso: LegalDoc = {
    slug: "uso", path: LEGAL_PATHS.uso, title: "Política de Uso", short: "Política de Uso",
    summary: "O que pode e o que não pode ser feito no Hub, para proteger você, as instituições parceiras e a plataforma.",
    sections: [
      { id: "objetivo", title: "1. Para que serve esta política", paras: [
        "Esta Política de Uso complementa os Termos de Uso e vale para todas as pessoas que usam o Hub: clientes, indicadores, assessores, parceiros e equipe. Ela existe para manter o ambiente seguro, confiável e dentro da lei.",
      ] },
      { id: "permitido", title: "2. Uso esperado", items: [
        "Abrir e acompanhar demandas com informações verdadeiras e documentos autênticos.",
        "Usar a conta apenas para os seus próprios fins ou, no caso de empresas, para quem tenha poderes de representação.",
        "Consultar cotações e informações do Hub de forma informativa.",
        "Indicar pessoas e empresas ao programa de indicadores com a ciência delas e dentro das regras do contrato.",
      ] },
      { id: "proibido", title: "3. O que não é permitido", paras: ["É proibido, mesmo que apenas como tentativa:"], items: [
        "informar dados falsos, usar identidade de outra pessoa ou enviar documentos falsificados, adulterados ou de terceiros sem autorização;",
        "usar o Hub para lavagem de dinheiro, financiamento do terrorismo, evasão de divisas, fraude ou qualquer atividade ilegal (Lei 9.613/1998 e normas correlatas);",
        "compartilhar, vender ou emprestar login, senha ou convite;",
        "acessar contas, dados ou áreas de outras pessoas, burlar a autenticação, a aprovação de cadastro ou as permissões de perfil;",
        "testar vulnerabilidades, fazer varredura, ataque de força bruta, negação de serviço ou engenharia reversa sem autorização por escrito;",
        "usar robôs, scripts ou coleta automatizada de dados em volume que prejudique o serviço ou que copie conteúdo do Hub;",
        "enviar vírus, arquivos maliciosos, spam, ameaças, conteúdo ofensivo ou que viole direitos de terceiros;",
        "apresentar a PTAX ou qualquer informação do Hub a terceiros como cotação comercial executável, promessa de aprovação ou recomendação de investimento;",
        `usar as marcas e o nome ${brand.da} ${brand.short} sem autorização, ou se passar por integrante da equipe.`,
      ] },
      { id: "conteudo", title: "4. Documentos e informações que você envia", paras: [
        `Envie apenas o que for pedido para a sua demanda, em formatos e tamanhos aceitos pelo formulário. Documentos de terceiros, como sócios e avalistas, só podem ser enviados com a autorização deles. Você autoriza ${brand.a} ${brand.short} a tratar esse conteúdo para analisar a demanda e a compartilhá-lo com as instituições que você escolheu.`,
      ] },
      { id: "contas", title: "5. Contas, senhas e convites", paras: [
        "Use uma senha única e longa (recomendamos 10 caracteres ou mais) e não a reutilize em outros serviços. O login com Google deve usar uma conta Google que seja sua. Convites de equipe, assessoria e parceria são pessoais e valem para o e-mail para o qual foram enviados. Se perder o controle de uma conta ou de um dispositivo, troque a senha e avise a equipe.",
      ] },
      { id: "equipe", title: "6. Equipe, assessores e parceiros", paras: [
        "Quem acessa dados de clientes pelo painel ou pela carteira do hub deve usá-los somente para o atendimento da pessoa ou da empresa a quem se referem, manter sigilo, não copiar nem repassar dados fora das ferramentas autorizadas e seguir a Política de Privacidade. As ações no painel são registradas em auditoria.",
        "Indicadores e parceiros não podem prometer aprovação, taxa ou prazo, nem captar clientes de forma abusiva ou enganosa, e devem respeitar o contrato do programa.",
      ] },
      { id: "medidas", title: "7. Monitoramento e consequências", paras: [
        "Registramos acessos e ações importantes para proteger o Hub e cumprir a lei. Se houver descumprimento ou suspeita razoável, podemos pedir esclarecimentos, remover conteúdo, limitar funções, suspender ou encerrar a conta, cancelar convites e comunicar instituições parceiras e autoridades competentes, inclusive quando a lei obrigar. Sempre que possível e seguro, avisamos antes e ouvimos você.",
      ] },
      { id: "reportar", title: "8. Como reportar problemas", paras: [
        "Encontrou uma falha de segurança, um uso indevido ou conteúdo que viole esta política? Avise para que possamos corrigir. Descreva o que viu sem acessar nem copiar dados de outras pessoas. Agradecemos a boa-fé e não tomaremos medidas contra quem agir de forma responsável.",
        contact,
      ] },
      { id: "vigencia", title: "9. Atualizações", paras: [
        `Esta política pode ser atualizada. A versão atual é a ${LEGAL_VERSION}, de ${LEGAL_UPDATED}. O uso do Hub depois da divulgação da nova versão indica concordância.`,
      ] },
    ],
  };

  return [termos, privacidade, uso];
}
