import { brand } from "@shared/brand";
/** Manual da conexão com a API oficial, escrito para quem não é técnico. Os nomes na Meta podem aparecer em inglês ou português. */
const Ext = ({ href, children }: { href: string; children: string }) => <a href={href} target="_blank" rel="noreferrer">{children}</a>;

export default function GroupsManual() {
  return (<div className="manual">
    <div className="banner warn"><b>Leia antes de começar.</b> Use um número de telefone novo, só para o sistema. Ao entrar na API oficial, o número deixa de servir para grupos no aplicativo do WhatsApp. Não use o seu número do dia a dia. Faça tudo com a conta da empresa {brand.company} na Meta.</div>
    <div className="banner"><b>Enquanto a conta não é aprovada, nada para.</b> Os grupos continuam na aba Grupos: você cria no celular e o sistema cuida do resto.</div>

    <div className="card"><h3>Criar o grupo no celular (funciona hoje, sem aprovação)</h3><ol>
      <li>Na aba <b>Grupos</b>, abra o fechamento. Se faltar WhatsApp de alguém, toque em <b>Editar</b>.</li>
      <li>Toque em <b>Salvar contatos</b> e abra o arquivo baixado para pôr cliente e assessor na agenda.</li>
      <li>Toque em <b>Copiar nome</b>.</li>
      <li>No WhatsApp: <b>Nova conversa</b> → <b>Novo grupo</b>, escolha o cliente e o assessor, cole o nome e confirme.</li>
      <li>Abra o grupo, toque no nome dele → <b>Convidar via link</b> → <b>Copiar link</b>.</li>
      <li>Volte ao painel e toque em <b>Colar link e enviar</b>. O convite sai por e-mail.</li>
      <li>Para mandar também pelo WhatsApp, toque em <b>Enviar no WhatsApp</b> ao lado de cada pessoa e confirme o envio.</li></ol>
      <p className="small muted">Deu erro? "Não achei um link de grupo copiado": cole no campo que aparece. O link começa com https://chat.whatsapp.com/. Se a pessoa não aparecer na lista, confira o número com DDD.</p></div>

    <div className="card"><h3>API oficial: critérios para a Meta aprovar</h3><ul>
      <li><b>Empresa verificada</b> na Meta (passo 1).</li>
      <li><b>30 dias</b> de número registrado na plataforma do WhatsApp Business.</li>
      <li><b>Verificação em duas etapas</b> ligada no número.</li>
      <li><b>Nome de exibição aprovado.</b></li>
      <li>Seguir a <b>política de mensagens</b> do WhatsApp Business.</li>
      <li><b>Número novo:</b> número que está no app WhatsApp Business não funciona na API de grupos.</li></ul>
      <p className="small muted">Cumprir os critérios permite pedir a Conta Comercial Oficial, mas não garante a aprovação.</p></div>

    <div className="card"><h3>Passo 1. Verificar a empresa na Meta</h3><ol>
      <li>Abra <Ext href="https://business.facebook.com/settings">business.facebook.com/settings</Ext> e escolha {brand.a} {brand.company} no canto superior.</li>
      <li>No menu, clique em <b>Central de Segurança</b> (Security Center).</li>
      <li>Clique em <b>Iniciar verificação</b> e envie CNPJ e comprovante. O nome precisa ser igual ao do documento.</li>
      <li>Aguarde o e-mail de aprovação.</li></ol>
      <p className="small muted">Deu erro? Se o botão está cinza, falta um app no passo 3 ou você não é administrador. Se recusaram, confira razão social, endereço e telefone e envie de novo.</p></div>

    <div className="card"><h3>Passo 2. Pedir a Conta Comercial Oficial</h3>
      <p>Faça depois do passo 3, porque o número precisa estar há pelo menos 30 dias na plataforma.</p><ol>
      <li>Abra o <Ext href="https://business.facebook.com/wa/manage/home/">Gerenciador do WhatsApp</Ext> e clique em <b>Visão geral</b> (Overview).</li>
      <li>Clique no número da empresa.</li>
      <li>Ligue a <b>Verificação em duas etapas</b> e anote o PIN num lugar seguro.</li>
      <li>Vá em <b>Números de telefone</b> → <b>Perfil</b> → <b>Conta comercial oficial</b> → <b>Enviar solicitação</b>.</li></ol>
      <p className="small muted">Deu erro? Sem o botão, confira: empresa verificada, nome de exibição aprovado, duas etapas ligada e 30 dias de uso. Recusado: só dá para pedir de novo depois de 30 dias. A aprovação é decisão da Meta.</p></div>

    <div className="card"><h3>Passo 3. Criar o app e pegar o ID do número</h3><ol>
      <li>Abra <Ext href="https://developers.facebook.com/apps">developers.facebook.com/apps</Ext> e clique em <b>Criar app</b>.</li>
      <li>Escolha o caso de uso do WhatsApp e ligue o app {brand.crase} {brand.company}.</li>
      <li>No menu do app, abra <b>WhatsApp</b> → <b>Configuração da API</b> (API Setup).</li>
      <li>Clique em <b>Adicionar número de telefone</b>, informe o número novo e digite o código recebido por SMS ou ligação.</li>
      <li>Escolha o número no campo "De" (From) e copie o <b>ID do número de telefone</b> (Phone number ID). São só dígitos.</li></ol>
      <p className="small muted">Deu erro? "Número já em uso" significa que ele está num WhatsApp comum: apague a conta no aplicativo e tente de novo, ou use outro número.</p></div>

    <div className="card"><h3>Passo 4. Gerar o token (a senha do sistema)</h3><ol>
      <li>Em <Ext href="https://business.facebook.com/settings">Configurações do negócio</Ext>, clique em <b>Usuários do sistema</b> (System Users).</li>
      <li>Clique em <b>Adicionar</b>, dê o nome "{brand.id}hub" e escolha <b>Administrador</b>.</li>
      <li>Clique no nome criado → <b>Atribuir ativos</b>. Marque o app com <b>Gerenciar app</b> e a conta do WhatsApp com controle total.</li>
      <li>Recarregue a página e espere alguns minutos.</li>
      <li>Clique em <b>Gerar token</b>, escolha o app e a validade mais longa (ou "nunca expira").</li>
      <li>Marque <b>business_management</b>, <b>whatsapp_business_management</b> e <b>whatsapp_business_messaging</b>.</li>
      <li>Clique em <b>Gerar token</b> e copie. Ele aparece uma vez só.</li></ol>
      <p className="small muted">Não mande o token por e-mail nem por mensagem. Se vazar, apague-o nessa mesma tela e gere outro.</p></div>

    <div className="card"><h3>Passo 5. Colar aqui e testar</h3><ol>
      <li>Abra a aba <b>Configuração</b>, aqui em cima (só o Master vê).</li>
      <li>Cole o <b>ID do número</b> e o <b>token</b> e clique em <b>Salvar</b>.</li>
      <li>Clique em <b>Testar conexão</b>. O teste só consulta a Meta: não cria grupo nem envia mensagem.</li>
      <li>Os três itens precisam ficar verdes. Item vermelho mostra o que corrigir.</li></ol></div>

    <div className="card"><h3>Passo 6. Ativar</h3><ol>
      <li>Na mesma aba, marque <b>Criar grupos pela API oficial</b> e clique em <b>Salvar ativação</b>.</li>
      <li>Assim, cada fechamento aparece na aba Grupos com o botão <b>Confirmar e criar grupo</b>: um clique.</li>
      <li>Quer sem clique nenhum? Marque também <b>Criar sozinho ao liquidar</b>.</li>
      <li>Depois de criado, o convite sai por e-mail para cliente e assessor. O botão <b>Enviar no WhatsApp</b> manda o mesmo link.</li></ol>
      <p className="small muted">A pessoa só entra no grupo se tocar no convite: a Meta não permite adicionar ninguém à força. Cada grupo aceita até 8 participantes.</p></div>

    <div className="card"><h3>Se der erro depois de ligado</h3>
      <ul><li>O grupo volta para <b>Criar no celular</b> com o motivo escrito. Nenhum fechamento se perde.</li>
      <li>Corrija, rode <b>Testar conexão</b>, ligue de novo e clique em <b>Confirmar e criar grupo</b>.</li>
      <li>"Token não vale mais": gere outro (passo 4) e salve.</li>
      <li>Ficou muito tempo em "Criando pela API": após 30 minutos ele volta sozinho para o modo manual.</li></ul>
      <p className="small">Documentação da Meta: <Ext href="https://developers.facebook.com/documentation/business-messaging/whatsapp/groups/">Groups API</Ext>, <Ext href="https://developers.facebook.com/documentation/business-messaging/whatsapp/official-business-accounts">Conta oficial</Ext>, <Ext href="https://developers.facebook.com/documentation/business-messaging/whatsapp/access-tokens">Tokens</Ext>.</p></div>
  </div>);
}
