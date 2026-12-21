import { HashRouter, Link, Route, Routes, useLocation } from "react-router-dom";
import { TabBar } from "./components/ui";
import { AppSky } from "./components/sky";
import { useLayoutEffect } from "react";
import { isDemo } from "./lib/data";
import { useAutoRefresh } from "./lib/hooks";
import { useReveal } from "./lib/reveal";
import { useStation } from "./lib/station";

// z ikony na ploše už návod k přidání ikony nedává smysl
const standalone = typeof window !== "undefined" &&
  (window.matchMedia("(display-mode: standalone)").matches || (navigator as Navigator & { standalone?: boolean }).standalone === true);
import Garden from "./pages/Garden";
import Help from "./pages/Help";
import History from "./pages/History";
import Now from "./pages/Now";
import Records from "./pages/Records";

function Shell() {
  useAutoRefresh();
  const loc = useLocation();
  const st = useStation();
  useReveal(`${st.id}${loc.pathname}`);
  // přepnutí záložky: nová stránka vždy od začátku
  useLayoutEffect(() => { window.scrollTo(0, 0); }, [loc.pathname]);
  return (
    <div className="app">
      <AppSky key={st.id} />
      {isDemo && <p className="demo-flag">Ukázková data</p>}
      <div key={`${st.id}${loc.pathname}`} className="fade">
        <Routes>
          <Route path="/" element={<Now />} />
          <Route path="/historie" element={<History />} />
          <Route path="/zahrada" element={<Garden />} />
          <Route path="/rekordy" element={<Records />} />
          <Route path="/napoveda" element={<Help />} />
          <Route path="*" element={<Now />} />
        </Routes>
        {loc.pathname !== "/napoveda" && !standalone && (
          <p className="help-link"><Link to="/napoveda">Jak si dát ikonu na plochu</Link></p>
        )}
      </div>
      <TabBar />
    </div>
  );
}

export default function App() {
  return (
    <HashRouter>
      <Shell />
    </HashRouter>
  );
}
