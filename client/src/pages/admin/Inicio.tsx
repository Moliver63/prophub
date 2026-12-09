import { Logo } from "../../components/ui";

/** Tela de início, no mesmo formato da aba Início do CRM de origem. */
export default function Inicio() {
  return (
    <section className="home-brand" aria-labelledby="home-slogan">
      <Logo className="home-logo" dark />
      <h2 id="home-slogan">Cuidamos do que é seu e do ainda será</h2>
      <a className="home-site" href="https://www.proposito.partners" target="_blank" rel="noopener noreferrer">Visitar o site da Propósito Partners</a>
    </section>
  );
}
