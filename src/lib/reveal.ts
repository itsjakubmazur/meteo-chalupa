// Postupné objevování karet při scrollu. Co je vidět hned po otevření, se neanimuje,
// každá karta se objeví jen jednou a grafy uvnitř se začnou kreslit až ve chvíli, kdy jsou vidět.
import { useEffect } from "react";

const SEL = ".screen > *:not(.sky):not(.swap):not(header), .swap > *";

export function useReveal(key: string) {
  useEffect(() => {
    if (typeof IntersectionObserver === "undefined") return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const io = new IntersectionObserver((entries) => {
      let k = 0;
      for (const e of entries) {
        if (!e.isIntersecting) continue;
        const el = e.target as HTMLElement;
        // víc karet najednou (rychlý scroll): krátký odstup, ať nevyskočí všechny naráz
        el.style.transitionDelay = `${Math.min(k++, 3) * 70}ms`;
        el.classList.add("in");
        setTimeout(() => { el.style.transitionDelay = ""; }, 1000);
        io.unobserve(el);
      }
    }, { rootMargin: "0px 0px -8% 0px", threshold: 0.08 });

    const seen = new WeakSet<Element>();
    const scan = () => {
      document.querySelectorAll<HTMLElement>(SEL).forEach((el) => {
        if (seen.has(el) || el.classList.contains("in")) return;
        seen.add(el);
        const top = el.getBoundingClientRect().top;
        if (top < window.innerHeight * 0.92) { el.classList.remove("reveal"); return; } // vidět hned: bez efektu
        el.classList.add("reveal");
        io.observe(el);
      });
    };
    scan();
    const root = document.querySelector(".app");
    const mo = new MutationObserver(() => scan());
    if (root) mo.observe(root, { childList: true, subtree: true });
    return () => {
      io.disconnect(); mo.disconnect();
      // nedokončené karty vrátit do původního stavu (jinak by zůstaly neviditelné)
      document.querySelectorAll(".reveal:not(.in)").forEach((el) => el.classList.remove("reveal"));
    };
  }, [key]);
}
