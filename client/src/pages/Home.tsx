import { Link } from "wouter";
import { SERVICES } from "@shared/catalog";
import { OFFER_KIND_LABEL, OFFER_KIND_HELP } from "@shared/products";
import { Icon } from "../components/icons";
import { useModules } from "../lib/modules";
import { brand } from "@shared/brand";

const KINDS = ["simulacao", "proposta", "contratada"] as const;

export default function Home() {
  const m = useModules();
  const dem = m.show("site_demanda"), acp = m.show("site_acompanhar");
  const ctas = (lg: string) => (dem || acp) && <div className="ctas">{dem && <Link href="/demanda" className={`btn primary ${lg}`}>Abrir minha demanda</Link>}{acp && <Link href="/acompanhar" className={`btn ghost-light ${lg}`}>Acompanhar demanda</Link>}</div>;
  return (
    <>
      <section className="hero">
        <div className="wrap grid">
          <div>
            <span className="eyebrow on-dark">{brand.site}</span>
            <h1 className="display">Conectamos você às soluções financeiras <em>certas</em>.</h1>
            <p className="lead">Crédito, câmbio, consórcios, seguros e operações estruturadas em uma única plataforma. Solicite sua operação, envie os documentos e acompanhe cada etapa.</p>
            {ctas("lg")}
          </div>
          <aside className="hero-card" aria-label="Como tratamos cada valor">
            <h2>Cada número com seu rótulo</h2>
            <ul>{KINDS.map((k) => <li key={k}><span className={`pill ${k === "contratada" ? "ok" : k === "proposta" ? "brass" : "dark"}`}>{OFFER_KIND_LABEL[k]}</span><p>{OFFER_KIND_HELP[k]}</p></li>)}</ul>
          </aside>
        </div>
      </section>

      {m.show("site_solucoes") && <section id="solucoes" className="section wrap">
        <div className="section-head">
          <span className="eyebrow">Soluções financeiras</span>
          <h2>Oito frentes, um único cadastro.</h2>
          <p className="muted">Escolha uma ou várias. Documentos que se repetem entre serviços são pedidos uma vez só.</p>
        </div>
        <ul className="svc-grid">
          {SERVICES.map((s) => (
            <li key={s.key}>
              <Link href={`/demanda?servico=${s.key}`} className="svc">
                <span className="svc-icon"><Icon name={s.key} /></span>
                <h3>{s.label}</h3>
                <p>{s.short}</p>
                <span className="svc-foot"><span className="tags">{s.profiles.map((p) => <span key={p} className="pill">{p}</span>)}</span><Icon name="arrow" size={18} className="go" /></span>
              </Link>
            </li>
          ))}
        </ul>
      </section>}

      {m.show("site_parceiros") && <section id="parceiros" className="section wrap">
        <div className="section-head">
          <span className="eyebrow">Quem usa a plataforma</span>
          <h2>Cada perfil entra pelo seu caminho.</h2>
          <p className="muted">Cliente, parceiro profissional e indicador têm acessos e regras diferentes.</p>
        </div>
        <div className="aud-grid">
          <article className="aud">
            <span className="aud-icon"><Icon name="user" /></span>
            <h3>Cliente</h3>
            <p>Pessoa física ou empresa que quer contratar uma operação. Abre a demanda, envia documentos e acompanha tudo em um só lugar.</p>
            <div className="aud-actions">{dem && <Link href="/demanda" className="btn primary">Abrir demanda</Link>}<Link href="/entrar" className="btn">Entrar</Link></div>
          </article>
          <article className="aud">
            <span className="aud-icon"><Icon name="briefcase" /></span>
            <h3>Parceiro profissional</h3>
            <p>Assessores e escritórios que encaminham clientes e acompanham as operações deles pela plataforma. O acesso é liberado pela equipe {brand.short}.</p>
            <p className="aud-note small">Personalização com a marca do parceiro (white label) ainda está em avaliação e não faz parte do site hoje.</p>
            <div className="aud-actions"><Link href="/entrar" className="btn">Entrar na área do parceiro</Link></div>
          </article>
          <article className="aud">
            <span className="aud-icon"><Icon name="link" /></span>
            <h3>Indicador</h3>
            <p>Indica potenciais clientes por um link próprio, acompanha as indicações e consulta o extrato de comissão. Não opera a demanda do cliente.</p>
            {m.show("site_indicador") && <div className="aud-actions"><Link href="/indicador" className="btn">Conhecer o programa</Link></div>}
          </article>
        </div>
      </section>}

      <section className="section wrap">
        <div className="section-head">
          <span className="eyebrow">Como funciona</span>
          <h2>Do primeiro contato ao fechamento, sem perder documento no caminho.</h2>
        </div>
        <ol className="steps">
          <li className="step"><h3>Você conta o que precisa</h3><p className="muted">Escolhe o perfil, PF ou PJ, e as demandas. Em poucos minutos o checklist exato para o seu caso está pronto.</p></li>
          <li className="step"><h3>Envia o que já tem</h3><p className="muted">Anexa os documentos pelo celular ou computador. Um painel mostra o que falta e o que já foi conferido pela nossa equipe.</p></li>
          <li className="step"><h3>Acompanha até o fim</h3><p className="muted">Pesquisamos as instituições, encaminhamos a operação e avisamos cada mudança de etapa por e-mail.</p></li>
        </ol>
      </section>

      <section className="section wrap">
        <div className="cta-band">
          <div><h2>Pronto para começar?</h2><p>A abertura leva poucos minutos. Você só envia o que já tem em mãos e completa o resto depois.</p></div>
          {ctas("lg")}
        </div>
      </section>
    </>
  );
}
