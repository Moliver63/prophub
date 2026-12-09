import { Link } from "wouter";
import { SERVICES } from "@shared/catalog";
import { trpc } from "../lib/trpc";
import { num } from "@shared/format";

export default function Home() {
  const q = trpc.public.quotes.useQuery();
  const live = (q.data ?? []).filter((x) => x.sell != null).slice(0, 4);
  return (
    <>
      <section className="hero">
        <div className="wrap grid">
          <div>
            <span className="eyebrow">Hub financeiro</span>
            <h1 className="display" style={{ marginTop: 16 }}>Cada operação começa com a <em>documentação certa</em>.</h1>
            <p className="lead">Abra sua demanda de crédito, câmbio, consórcio, seguros, M&A ou FIDC. O checklist aparece sob medida, você envia os documentos e acompanha cada etapa até o fechamento.</p>
            <div className="ctas">
              <Link href="/demanda" className="btn primary lg">Abrir minha demanda</Link>
              <Link href="/acompanhar" className="btn ghost-light lg">Acompanhar protocolo</Link>
            </div>
          </div>
          <aside className="hero-card" aria-label="Cotações do dia">
            <h3>PTAX do dia</h3>
            {live.length ? <ul>{live.map((x) => <li key={x.symbol}><span>{x.symbol}/BRL</span><b className="num">{num(x.sell!, 4)}</b></li>)}</ul> : <p className="small" style={{ color: "#b8c4da", margin: 0 }}>Cotação indisponível agora. Tente de novo em alguns minutos.</p>}
            <p className="small" style={{ color: "#8fa1c2", margin: "14px 0 0" }}>Fonte: Banco Central do Brasil.</p>
          </aside>
        </div>
      </section>

      <section id="servicos" className="section wrap">
        <div className="section-head">
          <span className="eyebrow">O que fazemos</span>
          <h2>Oito frentes, um único cadastro.</h2>
          <p className="muted">Escolha uma ou várias. Documentos que se repetem entre serviços são pedidos uma vez só.</p>
        </div>
        <div className="svc-grid">
          {SERVICES.map((s, i) => (
            <Link key={s.key} href={`/demanda?servico=${s.key}`} className={`svc ${i === 0 ? "feature" : ""}`}>
              <span className="idx">{String(i + 1).padStart(2, "0")}</span>
              <h3>{s.label}</h3>
              <p>{s.short}</p>
              <div className="tags">{s.profiles.map((p) => <span key={p} className={`pill ${i === 0 ? "dark" : ""}`}>{p}</span>)}</div>
            </Link>
          ))}
        </div>
      </section>

      <section className="section wrap">
        <div className="section-head">
          <span className="eyebrow">Como funciona</span>
          <h2>Do primeiro contato ao fechamento, sem perder documento no caminho.</h2>
        </div>
        <div className="steps">
          <div className="step"><h3>Você conta o que precisa</h3><p className="muted">Escolhe o perfil, PF ou PJ, e as demandas. Em poucos minutos o checklist exato para o seu caso está pronto.</p></div>
          <div className="step"><h3>Envia o que já tem</h3><p className="muted">Anexa os documentos pelo celular ou computador. Um painel mostra o que falta e o que já foi conferido pela nossa equipe.</p></div>
          <div className="step"><h3>Acompanha até o fim</h3><p className="muted">Pesquisamos as instituições, encaminhamos a operação e avisamos cada mudança de etapa por e-mail.</p></div>
        </div>
      </section>

      <section className="section wrap">
        <div className="band">
          <div>
            <span className="eyebrow">Programa de indicadores</span>
            <h2 style={{ margin: "10px 0 14px" }}>Tem clientes que precisam de crédito, câmbio ou seguro?</h2>
            <p>Cadastre-se, aceite o contrato digital e receba um link próprio. Cada demanda aberta por ele fica vinculada a você, com extrato de comissão sobre o resultado líquido.</p>
          </div>
          <div className="row" style={{ justifyContent: "flex-end" }}>
            <Link href="/indicador" className="btn primary lg">Conhecer o programa</Link>
          </div>
        </div>
      </section>
    </>
  );
}
