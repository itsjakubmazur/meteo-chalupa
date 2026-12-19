// Screenshoty všech záložek: mobil 390×844 a desktop 1280×800, světlý i tmavý režim.
//   npm run dev  (v jiném terminálu)   →   node scripts/screenshots.ts [url] [--real]
// Bez --real se používá režim ?demo se syntetickými daty.
import { chromium } from "playwright";
import { mkdirSync } from "node:fs";

const base = process.argv.find((a) => a.startsWith("http")) ?? "http://localhost:5173/meteo-chalupa/";
const demo = process.argv.includes("--real") ? "" : "?demo";
const out = "docs/screenshots";
mkdirSync(out, { recursive: true });

const screens = [
  ["ted", "#/"],
  ["historie-mesic", "#/historie?v=mesic"],
  ["historie-den", "#/historie?v=den&c=1"],
  ["historie-rok", "#/historie?v=rok"],
  ["rekordy", "#/rekordy"],
];
const viewports = [
  ["mobil", { width: 390, height: 844 }],
  ["desktop", { width: 1280, height: 800 }],
] as const;

const browser = await chromium.launch();
for (const scheme of ["light", "dark"] as const) {
  for (const [vname, vp] of viewports) {
    if (scheme === "dark" && vname === "desktop") continue;
    const ctx = await browser.newContext({ viewport: vp, deviceScaleFactor: 2, colorScheme: scheme, locale: "cs-CZ", timezoneId: "Europe/Prague" });
    const page = await ctx.newPage();
    for (const [name, hash] of screens) {
      await page.goto(`${base}${demo}${hash}`);
      await page.waitForTimeout(1200);
      // fixní lišta by se ve fullPage snímku vykreslila doprostřed
      await page.addStyleTag({ content: ".tabbar{position:static!important;transform:none!important;width:auto!important}" });
      const file = `${out}/${name}-${vname}${scheme === "dark" ? "-tmavy" : ""}.png`;
      await page.screenshot({ path: file, fullPage: true });
      console.log(file);
    }
    await ctx.close();
  }
}
await browser.close();
