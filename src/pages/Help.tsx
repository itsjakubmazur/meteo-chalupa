import { Link } from "react-router-dom";

export default function Help() {
  return (
    <main className="screen help">
      <header className="screen-head">
        <h1>Jak si dát ikonu na plochu</h1>
      </header>
      <section className="block prose">
        <h2 className="section-title">iPhone</h2>
        <ol>
          <li>Otevři tuhle stránku v Safari.</li>
          <li>Dole ťukni na tlačítko Sdílet (čtvereček se šipkou nahoru).</li>
          <li>Sjeď níž a vyber Přidat na plochu.</li>
          <li>Vpravo nahoře ťukni na Přidat.</li>
        </ol>
        <h2 className="section-title">Android</h2>
        <ol>
          <li>Otevři tuhle stránku v Chromu.</li>
          <li>Vpravo nahoře ťukni na tři tečky.</li>
          <li>Vyber Přidat na plochu nebo Nainstalovat aplikaci.</li>
          <li>Potvrď Přidat.</li>
        </ol>
        <p>Ikona Naše počasí se pak otevírá jako samostatná appka. Bez internetu ukáže poslední stažená data.</p>
        <p><Link to="/">Zpět na Teď</Link></p>
      </section>
    </main>
  );
}
