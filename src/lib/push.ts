// Přihlášení k push upozorněním. Odběr se ukládá přes RPC meteo_push_subscribe
// (anon smí jen ten), zprávy posílá Edge Function meteo-alerts.
import { createClient } from "@supabase/supabase-js";

const URL_ = import.meta.env.VITE_SUPABASE_URL as string | undefined;
const KEY = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined;
const sb = URL_ && KEY ? createClient(URL_, KEY, { auth: { persistSession: false } }) : null;

export type PushState = "unsupported" | "needs-install" | "denied" | "off" | "on";

export const isIos = () => /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
export const isStandalone = () =>
  window.matchMedia?.("(display-mode: standalone)").matches || (navigator as { standalone?: boolean }).standalone === true;

export async function pushState(): Promise<PushState> {
  const supported = "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;
  if (!supported) return isIos() && !isStandalone() ? "needs-install" : "unsupported";
  if (Notification.permission === "denied") return "denied";
  const reg = await navigator.serviceWorker.getRegistration();
  const sub = await reg?.pushManager.getSubscription();
  return sub ? "on" : "off";
}

function b64ToBytes(b64: string) {
  const pad = "=".repeat((4 - (b64.length % 4)) % 4);
  const raw = atob((b64 + pad).replace(/-/g, "+").replace(/_/g, "/"));
  return Uint8Array.from(raw, (c) => c.charCodeAt(0));
}

export async function subscribe(): Promise<PushState> {
  if (!sb) throw new Error("Appka nemá nastavené připojení k datům");
  const perm = await Notification.requestPermission();
  if (perm !== "granted") return perm === "denied" ? "denied" : "off";
  const { data: key, error } = await sb.rpc("meteo_push_public_key");
  if (error || !key) throw new Error("Server teď upozornění nenabízí");
  const reg = await navigator.serviceWorker.ready;
  const sub = await Promise.race([
    reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64ToBytes(key as string) }),
    new Promise<never>((_, rej) => setTimeout(() => rej(new Error("Telefon se k upozorněním nepřihlásil, zkus to znovu")), 20000)),
  ]);
  const j = sub.toJSON();
  const r = await sb.rpc("meteo_push_subscribe", { p_endpoint: j.endpoint, p_p256dh: j.keys!.p256dh, p_auth: j.keys!.auth });
  if (r.error) throw new Error(r.error.message);
  return "on";
}

export async function unsubscribe(): Promise<PushState> {
  const reg = await navigator.serviceWorker.getRegistration();
  const sub = await reg?.pushManager.getSubscription();
  if (sub) {
    await sb?.rpc("meteo_push_unsubscribe", { p_endpoint: sub.endpoint });
    await sub.unsubscribe();
  }
  return "off";
}

export async function sendTest(): Promise<void> {
  const reg = await navigator.serviceWorker.getRegistration();
  const sub = await reg?.pushManager.getSubscription();
  if (!sub || !URL_) return;
  await fetch(`${URL_}/functions/v1/meteo-alerts`, {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ task: "test", endpoint: sub.endpoint }),
  });
}

export const KINDS = [
  { id: "morning", label: "Ranní přehled", hint: "každý den v 7 h" },
  { id: "frost", label: "Noční mráz", hint: "první mráz po teplejších dnech" },
  { id: "rain", label: "Silný déšť", hint: "od 5 mm za hodinu" },
  { id: "snow", label: "Sníh a náledí", hint: "od 5 cm sněhu, ledovka" },
  { id: "wind", label: "Silný vítr", hint: "nárazy od 60 km/h" },
  { id: "garden", label: "Tip na zahradu", hint: "večer v 19 h, jen když je co dělat" },
  { id: "record", label: "Nový rekord stanice", hint: "ráno po rekordním dni" },
  { id: "weekly", label: "Shrnutí týdne", hint: "v neděli v 18 h" },
  { id: "monthly", label: "Shrnutí měsíce", hint: "1. den v měsíci v 9 h" },
  { id: "sensor", label: "Čidlo neposílá", hint: "nejspíš baterie" },
] as const;

async function endpoint(): Promise<string | null> {
  const reg = await navigator.serviceWorker.getRegistration();
  const sub = await reg?.pushManager.getSubscription();
  return sub?.endpoint ?? null;
}

export async function getKinds(): Promise<string[] | null> {
  const ep = await endpoint();
  if (!ep || !sb) return null;
  const { data, error } = await sb.rpc("meteo_push_kinds", { p_endpoint: ep });
  return error ? null : ((data as string[] | null) ?? null);
}

export async function setKinds(kinds: string[]): Promise<void> {
  const ep = await endpoint();
  if (!ep || !sb) return;
  const { error } = await sb.rpc("meteo_push_set_kinds", { p_endpoint: ep, p_kinds: kinds });
  if (error) throw new Error("Nastavení se nepodařilo uložit");
}

/** Stanice, ze kterých chodí upozornění (dosavadní odběry mají jen chalupu). */
export async function getStations(): Promise<string[] | null> {
  const ep = await endpoint();
  if (!ep || !sb) return null;
  const { data, error } = await sb.rpc("meteo_push_stations", { p_endpoint: ep });
  return error ? null : ((data as string[] | null) ?? null);
}

export async function setStations(ids: string[]): Promise<void> {
  const ep = await endpoint();
  if (!ep || !sb) return;
  const { error } = await sb.rpc("meteo_push_set_stations", { p_endpoint: ep, p_stations: ids });
  if (error) throw new Error("Nastavení se nepodařilo uložit");
}
