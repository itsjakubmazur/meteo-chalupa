// Ikony z lucide (ISC licence), vložené přímo: balík lucide-react má přes 5 000
// souborů a build se na něm zasekával. Velikost 18 px, tah 1.5, barva textu.
import type { ReactNode } from "react";
import type { IconKind } from "../lib/forecast";

function Icon({ size = 18, strokeWidth = 1.5, children }: { size?: number; strokeWidth?: number; children: ReactNode }) {
  return (
    <svg xmlns="http://www.w3.org/2000/svg" width={size} height={size} viewBox="0 0 24 24" fill="none"
      stroke="currentColor" strokeWidth={strokeWidth} strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      {children}
    </svg>
  );
}
type P = { size?: number; strokeWidth?: number };

export const Gauge = (p: P) => (
  <Icon {...p}><path d="m12 14 4-4" /><path d="M3.34 19a10 10 0 1 1 17.32 0" /></Icon>
);
export const CalendarDays = (p: P) => (
  <Icon {...p}>
    <path d="M8 2v3" /><path d="M16 2v3" /><rect x="3" y="3" width="18" height="18" rx="2" /><path d="M3 9h18" />
    <path d="M8 13h.01" /><path d="M12 13h.01" /><path d="M16 13h.01" /><path d="M8 17h.01" /><path d="M12 17h.01" /><path d="M16 17h.01" />
  </Icon>
);
export const Trophy = (p: P) => (
  <Icon {...p}>
    <path d="M10 14.66V17a1 1 0 0 1-1 1 2 2 0 0 0-2 2v2" /><path d="M14 14.66V17a1 1 0 0 0 1 1 2 2 0 0 1 2 2v2" />
    <path d="M17.916 10H19.5A2.5 2.5 0 0 0 22 7.5V5a1 1 0 0 0-1-1h-3" /><path d="M4 22h16" />
    <path d="M6 9a6 6 0 0 0 12 0V3a1 1 0 0 0-1-1H7a1 1 0 0 0-1 1z" /><path d="M6.084 10H4.5A2.5 2.5 0 0 1 2 7.5V5a1 1 0 0 1 1-1h3" />
  </Icon>
);
export const ChevronLeft = (p: P) => <Icon {...p}><path d="m15 18-6-6 6-6" /></Icon>;
export const ChevronRight = (p: P) => <Icon {...p}><path d="m9 18 6-6-6-6" /></Icon>;

export const Bell = (p: P) => (
  <Icon {...p}><path d="M10.268 21a2 2 0 0 0 3.464 0" /><path d="M3.262 15.326A1 1 0 0 0 4 17h16a1 1 0 0 0 .74-1.673C19.41 13.956 18 12.499 18 8A6 6 0 0 0 6 8c0 4.499-1.411 5.956-2.738 7.326" /></Icon>
);

// ── Počasí ──────────────────────────────────────────────────────────────────

const CLOUD_TOP = "M4 14.899A7 7 0 1 1 15.71 8h1.79a4.5 4.5 0 0 1 2.5 8.242";

/** Ikona počasí. Slunce má barvu akcentu teploty, srážky barvu deště, zbytek barvu textu. */
export function WeatherIcon({ kind, size = 22 }: { kind: IconKind; size?: number }) {
  const sw = 1.6;
  switch (kind) {
    case "sun":
      return (
        <span className="wx sun"><Icon size={size} strokeWidth={sw}>
          <circle cx="12" cy="12" r="4" />
          <path d="M12 2v2" /><path d="M12 20v2" /><path d="m4.93 4.93 1.41 1.41" /><path d="m17.66 17.66 1.41 1.41" />
          <path d="M2 12h2" /><path d="M20 12h2" /><path d="m6.34 17.66-1.41 1.41" /><path d="m19.07 4.93-1.41 1.41" />
        </Icon></span>
      );
    case "moon":
      return <span className="wx"><Icon size={size} strokeWidth={sw}><path d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z" /></Icon></span>;
    case "cloud-sun":
      return (
        <span className="wx"><Icon size={size} strokeWidth={sw}>
          <g className="sun-part"><path d="M12 2v2" /><path d="m4.93 4.93 1.41 1.41" /><path d="M20 12h2" /><path d="m19.07 4.93-1.41 1.41" />
            <path d="M15.947 12.65a4 4 0 0 0-5.925-4.128" /></g>
          <path d="M13 22H7a5 5 0 1 1 4.9-6H13a3 3 0 0 1 0 6Z" />
        </Icon></span>
      );
    case "cloud-moon":
      return (
        <span className="wx"><Icon size={size} strokeWidth={sw}>
          <path d="M13 16a3 3 0 1 1 0 6H7a5 5 0 1 1 4.9-6Z" /><path d="M10.1 9A6 6 0 0 1 16 4a4 4 0 0 0 6 6 6 6 0 0 1-3 5.197" />
        </Icon></span>
      );
    case "cloud":
      return <span className="wx"><Icon size={size} strokeWidth={sw}><path d="M17.5 19H9a7 7 0 1 1 6.71-9h1.79a4.5 4.5 0 1 1 0 9Z" /></Icon></span>;
    case "fog":
      return <span className="wx"><Icon size={size} strokeWidth={sw}><path d={CLOUD_TOP} /><path d="M16 17H7" /><path d="M17 21H9" /></Icon></span>;
    case "drizzle":
      return (
        <span className="wx"><Icon size={size} strokeWidth={sw}><path d={CLOUD_TOP} />
          <g className="drops"><path d="M8 19v1" /><path d="M8 14v1" /><path d="M16 19v1" /><path d="M16 14v1" /><path d="M12 21v1" /><path d="M12 16v1" /></g>
        </Icon></span>
      );
    case "rain":
      return (
        <span className="wx"><Icon size={size} strokeWidth={sw}><path d={CLOUD_TOP} />
          <g className="drops"><path d="M16 14v6" /><path d="M8 14v6" /><path d="M12 16v6" /></g>
        </Icon></span>
      );
    case "snow":
      return (
        <span className="wx"><Icon size={size} strokeWidth={sw}><path d={CLOUD_TOP} />
          <g className="flakes"><path d="M8 15h.01" /><path d="M8 19h.01" /><path d="M12 17h.01" /><path d="M12 21h.01" /><path d="M16 15h.01" /><path d="M16 19h.01" /></g>
        </Icon></span>
      );
    case "storm":
      return (
        <span className="wx"><Icon size={size} strokeWidth={sw}>
          <path d="M6 16.326A7 7 0 1 1 15.71 8h1.79a4.5 4.5 0 0 1 .5 8.973" /><path className="bolt" d="m13 12-3 5h4l-3 5" />
        </Icon></span>
      );
  }
}
