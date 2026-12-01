"use client";

import { useMemo } from "react";

/**
 * The sign-in backdrop: a wall of hexagonal tiles in the brand's ink, lit from behind the sign-in card in the
 * brand's accent. Tiles near the light glow and catch a sheen; the far ones sink into the ink. A soft light drifts
 * across the wall and a few tiles brighten and fade, slowly. All colour comes from the brand, so every firm and
 * every manager gets its own wall. `still` stops the motion (reduced motion, or the person or brand turned it off).
 */
export function LitHoneycomb({ ink, accent, still }: { ink: string; accent: string; still?: boolean }) {
  const cells = useMemo(() => {
    const r = 46;
    const w = Math.sqrt(3) * r;
    const light = { x: 1150, y: 520 };
    const out: { d: string; glow: number; sheen: number; twinkle: number }[] = [];
    let n = 0;
    for (let row = -1; row < 17; row++)
      for (let col = -1; col < 22; col++) {
        const cx = col * w + (row % 2 ? w / 2 : 0);
        const cy = row * r * 1.5;
        const dist = Math.hypot(cx - light.x, (cy - light.y) * 1.15);
        const t = Math.max(0, 1 - dist / 980);
        // a stable scatter, so the same tiles twinkle on every visit
        const h = Math.sin(++n * 12.9898) * 43758.5453;
        const rnd = h - Math.floor(h);
        const ri = r - 2.6;
        const d =
          Array.from({ length: 6 }, (_, i) => {
            const a = (Math.PI / 3) * i - Math.PI / 2;
            return `${i ? "L" : "M"}${(cx + ri * Math.cos(a)).toFixed(1)},${(cy + ri * Math.sin(a)).toFixed(1)}`;
          }).join("") + "Z";
        // rounded, so the server and the browser print the same numbers
        const round = (v: number) => Math.round(v * 1000) / 1000;
        out.push({ d, glow: round(0.035 + 0.62 * Math.pow(t, 2.1) * (0.75 + 0.5 * rnd)), sheen: round(Math.pow(t, 1.4)), twinkle: t > 0.25 && rnd > 0.86 ? round(rnd) : 0 });
      }
    return out;
  }, []);

  return (
    <div className={`lit-honeycomb absolute inset-0 overflow-hidden ${still ? "is-still" : ""}`} style={{ background: ink }} aria-hidden>
      <svg className="absolute inset-0 h-full w-full" viewBox="0 0 1600 1000" preserveAspectRatio="xMidYMid slice">
        <defs>
          <linearGradient id="lh-sheen" x1="0" y1="0" x2="0.35" y2="1">
            <stop offset="0" stopColor="#fff" stopOpacity="0.22" />
            <stop offset="0.45" stopColor="#fff" stopOpacity="0.03" />
            <stop offset="1" stopColor="#000" stopOpacity="0.18" />
          </linearGradient>
          <radialGradient id="lh-core" cx="0.72" cy="0.52" r="0.42">
            <stop offset="0" stopColor={accent} stopOpacity="0.22" />
            <stop offset="1" stopColor={accent} stopOpacity="0" />
          </radialGradient>
        </defs>
        <rect width="1600" height="1000" fill="url(#lh-core)" />
        {cells.map((c, i) => (
          <g key={i}>
            <path
              d={c.d}
              fill="#fff"
              fillOpacity={Math.round(c.glow * 0.3 * 1000) / 1000}
              stroke={accent}
              strokeOpacity={Math.round(c.sheen * 0.75 * 1000) / 1000}
              strokeWidth={1.1}
            />
            {c.sheen > 0.05 && <path d={c.d} fill="url(#lh-sheen)" opacity={c.sheen} />}
            {c.twinkle > 0 && (
              <path d={c.d} fill="none" stroke={accent} strokeWidth={1.6} className="lh-twinkle" style={{ animationDelay: `${((c.twinkle * 137) % 14).toFixed(1)}s` }} />
            )}
          </g>
        ))}
      </svg>
      {/* a soft light that drifts across the wall */}
      <div className="lh-drift absolute inset-[-20%]" style={{ background: `radial-gradient(35% 30% at 50% 50%, color-mix(in srgb, #ffffff 9%, transparent), transparent 70%)` }} />
      {/* the left side settles into the ink, so the statement reads */}
      <div className="absolute inset-0" style={{ background: `linear-gradient(90deg, ${ink} 0%, color-mix(in srgb, ${ink} 78%, transparent) 32%, transparent 62%)` }} />
    </div>
  );
}
