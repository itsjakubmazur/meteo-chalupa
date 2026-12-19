// Vyrenderuje PNG ikony z public/icons/favicon.svg (lamely meteorologické budky).
//   node scripts/icons.ts
import { chromium } from "playwright";
import { readFileSync } from "node:fs";

const svg = readFileSync("public/icons/favicon.svg", "utf8");
const browser = await chromium.launch();
const page = await browser.newPage();
async function render(size: number, file: string, maskable = false) {
  await page.setViewportSize({ width: size, height: size });
  const inner = maskable
    ? svg.replace('rx="14"', 'rx="0"').replace("<g ", '<g transform="translate(6.4 6.4) scale(0.8)" ')
    : svg;
  await page.setContent(`<html><body style="margin:0;background:transparent">${inner.replace("<svg ", `<svg width="${size}" height="${size}" `)}</body></html>`);
  await page.screenshot({ path: `public/icons/${file}`, omitBackground: true });
}
await render(192, "icon-192.png");
await render(512, "icon-512.png");
await render(512, "icon-maskable-512.png", true);
// iOS ikonu zakulacuje sám, proto bez průhledných rohů
await page.setViewportSize({ width: 180, height: 180 });
await page.setContent(`<html><body style="margin:0">${svg.replace('rx="14"', 'rx="0"').replace("<svg ", '<svg width="180" height="180" ')}</body></html>`);
await page.screenshot({ path: "public/icons/apple-touch-icon.png" });
await browser.close();
console.log("ikony hotové");
