import { setStation } from "./lib/station";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "@fontsource-variable/geologica";
import "./styles.css";
import { registerSW } from "virtual:pwa-register";
import App from "./App";

// Nová verze webu: service worker ji stáhne na pozadí a stránka se sama obnoví.
// Kontrola při každém návratu do aplikace a jinak každou půlhodinu, ať nikdo nezůstane na staré verzi.
registerSW({
  immediate: true,
  onRegisteredSW(_url, reg) {
    if (!reg) return;
    const check = () => { if (navigator.onLine) reg.update().catch(() => {}); };
    setInterval(check, 30 * 60000);
    document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") check(); });
  },
});

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);

// klepnutí na upozornění jiné stanice, když je appka otevřená
navigator.serviceWorker?.addEventListener("message", (e) => {
  if (e.data?.type === "station" && typeof e.data.slug === "string") setStation(e.data.slug);
});
