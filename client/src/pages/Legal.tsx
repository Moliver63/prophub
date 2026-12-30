import { useEffect } from "react";
import { Link } from "wouter";
import { trpc } from "../lib/trpc";
import { legalDocs, LEGAL_VERSION, LEGAL_UPDATED, LEGAL_UPDATED_ISO } from "@shared/legal";
import { brand } from "@shared/brand";

export default function Legal({ slug }: { slug: "termos" | "privacidade" | "uso" }) {
  const cfg = trpc.public.config.useQuery();
  const docs = legalDocs({ privacyEmail: cfg.data?.privacyEmail, officer: cfg.data?.privacyOfficer });
  const doc = docs.find((d) => d.slug === slug)!;
  useEffect(() => { const prev = document.title; document.title = `${doc.title} | ${brand.site}`; return () => { document.title = prev; }; }, [doc.title]);
  return (
    <div className="wrap legal-page">
      <header className="page-head">
        <span className="eyebrow">Documento legal · versão {LEGAL_VERSION} · atualizado em <time dateTime={LEGAL_UPDATED_ISO}>{LEGAL_UPDATED}</time></span>
        <h1 className="page-title" style={{ marginTop: 8 }}>{doc.title}</h1>
        <p className="muted legal-lead">{doc.summary}</p>
        <nav className="legal-tabs" aria-label="Documentos legais">
          {docs.map((d) => <Link key={d.slug} href={d.path} className={d.slug === slug ? "on" : ""} aria-current={d.slug === slug ? "page" : undefined}>{d.short}</Link>)}
          <button type="button" className="linkbtn small" onClick={() => window.print()}>Imprimir ou salvar em PDF</button>
        </nav>
      </header>
      <div className="legal-grid">
        <nav className="legal-toc" aria-label="Neste documento">
          <h2 className="fh2">Neste documento</h2>
          <ol>{doc.sections.map((s) => <li key={s.id}><a href={`#${s.id}`}>{s.title.replace(/^\d+\.\s*/, "")}</a></li>)}</ol>
        </nav>
        <article className="legal-body">
          {doc.sections.map((s) => (
            <section key={s.id} id={s.id} aria-labelledby={`${s.id}-h`}>
              <h2 id={`${s.id}-h`}>{s.title}</h2>
              {s.paras?.map((t, i) => <p key={i}>{t}</p>)}
              {s.items && <ul>{s.items.map((t, i) => <li key={i}>{t}</li>)}</ul>}
              {s.after?.map((t, i) => <p key={`a${i}`}>{t}</p>)}
            </section>
          ))}
          <p className="small muted legal-end">Leia também: {docs.filter((d) => d.slug !== slug).map((d, i) => <span key={d.slug}>{i ? " · " : ""}<Link href={d.path}>{d.title}</Link></span>)}</p>
        </article>
      </div>
    </div>
  );
}
