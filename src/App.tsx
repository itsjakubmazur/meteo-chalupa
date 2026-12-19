import { HashRouter, Link, Route, Routes, useLocation } from "react-router-dom";
import { TabBar } from "./components/ui";
import { isDemo } from "./lib/data";
import { useAutoRefresh } from "./lib/hooks";
import Garden from "./pages/Garden";
import Help from "./pages/Help";
import History from "./pages/History";
import Now from "./pages/Now";
import Records from "./pages/Records";

function Shell() {
  useAutoRefresh();
  const loc = useLocation();
  return (
    <div className="app">
      {isDemo && <p className="demo-flag">Ukázková data</p>}
      <div key={loc.pathname} className="fade">
        <Routes>
          <Route path="/" element={<Now />} />
          <Route path="/historie" element={<History />} />
          <Route path="/zahrada" element={<Garden />} />
          <Route path="/rekordy" element={<Records />} />
          <Route path="/napoveda" element={<Help />} />
          <Route path="*" element={<Now />} />
        </Routes>
        {loc.pathname !== "/napoveda" && (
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
