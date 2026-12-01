import type { CSSProperties, ReactNode } from "react";

/**
 * Sign-in entrance shared by the firm, its tenants and every GP portal. One container sets one left edge for the
 * logo, the statement and the footer; the card sits on the right. Behind the card, when the door has one, a single
 * large outline of the brand mark: the card is the way in. Nothing moves.
 */
export function LoginStage({
  background,
  logo,
  statement,
  footer,
  children,
  style,
  sharp,
  tone = "dark",
  emblem,
}: {
  /** what fills the screen behind everything */
  background: ReactNode;
  logo: ReactNode;
  statement?: ReactNode;
  footer?: ReactNode;
  children: ReactNode;
  style?: CSSProperties;
  /** a background that should not be blurred (the brand field) */
  sharp?: boolean;
  tone?: "dark" | "light";
  /** the brand mark's outline, drawn large behind the card: an SVG path in a ~302 × 348 box, and its colour */
  emblem?: { path: string; color: string };
}) {
  const light = tone === "light";
  return (
    <div className={`relative isolate flex min-h-screen flex-col overflow-hidden ${light ? "login-light bg-[#eeebe5] text-[#14181c]" : "bg-[#0b0f13] text-white"}`} style={style}>
      <div className={sharp ? "absolute inset-0 -z-10" : "absolute inset-0 -z-10 scale-[1.08] blur-[10px]"} aria-hidden>
        {background}
      </div>
      {!sharp && !light && <div className="absolute inset-0 -z-10 bg-black/30" aria-hidden />}

      <div className="mx-auto flex w-full max-w-[1180px] flex-1 flex-col px-6 sm:px-12">
        <header className="pt-9">{logo}</header>

        <main className="grid flex-1 items-center gap-12 py-12 lg:grid-cols-[minmax(0,1fr)_400px] lg:gap-20">
          <div className="hidden max-w-[540px] lg:block">{statement}</div>
          <div className="relative">
            {emblem && (
              <svg
                aria-hidden
                viewBox="0 0 302 348"
                className="pointer-events-none absolute left-1/2 top-1/2 -z-10 h-[680px] w-auto -translate-x-1/2 -translate-y-1/2 max-lg:hidden"
                style={{ overflow: "visible" }}
              >
                <defs>
                  <radialGradient id="stage-glow" cx="0.5" cy="0.5" r="0.5">
                    <stop offset="0" stopColor={emblem.color} stopOpacity={light ? 0.12 : 0.16} />
                    <stop offset="1" stopColor={emblem.color} stopOpacity="0" />
                  </radialGradient>
                </defs>
                <circle cx="151" cy="174" r="190" fill="url(#stage-glow)" />
                <g transform="translate(151 174)">
                  <path d={emblem.path} fill="none" stroke={emblem.color} strokeOpacity={light ? 0.35 : 0.3} strokeWidth={1.2} vectorEffect="non-scaling-stroke" />
                </g>
              </svg>
            )}
            {/* the card takes the console's own panel look, in whichever theme the reader uses */}
            <div
              className={`ws ws-bridge relative rounded-[12px] border border-d-line bg-d-surface p-8 text-d-text ${light ? "shadow-[0_24px_60px_-36px_rgba(0,0,0,0.35)]" : "shadow-[0_40px_90px_-40px_rgba(0,0,0,0.7)]"}`}
            >
              {children}
            </div>
          </div>
        </main>

        {footer && (
          <footer
            className={`flex flex-wrap items-center justify-between gap-x-6 gap-y-2 border-t pb-7 pt-5 text-[12px] ${light ? "border-black/10 text-black/55" : "border-white/10 text-white/55"}`}
          >
            {footer}
          </footer>
        )}
      </div>
    </div>
  );
}
