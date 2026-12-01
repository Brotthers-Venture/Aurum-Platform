import type { CSSProperties, ReactNode } from "react";

/**
 * Sign-in entrance shared by the firm, its tenants and every GP portal: the door's backdrop fills the screen, the
 * logo and one statement sit on the left on a single edge with the footer, and the sign-in card, in frosted white,
 * floats on the right over the light.
 */
export function LoginStage({
  background,
  logo,
  statement,
  footer,
  children,
  style,
  sharp = true,
}: {
  /** fills the screen: the lit honeycomb, a photograph or a colour */
  background: ReactNode;
  logo: ReactNode;
  statement?: ReactNode;
  footer?: ReactNode;
  children: ReactNode;
  style?: CSSProperties;
  /** a photograph is softened slightly so the card and type read over it */
  sharp?: boolean;
  /** kept for callers: the stage always carries white type */
  tone?: "dark" | "light";
  /** kept for callers; no longer drawn */
  emblem?: unknown;
}) {
  return (
    <div className="relative isolate flex min-h-screen flex-col overflow-hidden bg-[#0b0f13] text-white" style={style}>
      <div className={sharp ? "absolute inset-0 -z-10" : "absolute inset-0 -z-10 scale-[1.06] blur-[6px]"} aria-hidden>
        {background}
      </div>
      {!sharp && <div className="absolute inset-0 -z-10 bg-[linear-gradient(90deg,rgba(0,0,0,0.55),rgba(0,0,0,0.15)_60%,rgba(0,0,0,0.05))]" aria-hidden />}

      <div className="mx-auto flex w-full max-w-[1240px] flex-1 flex-col px-6 sm:px-12">
        <header className="pt-9">{logo}</header>

        <main className="grid flex-1 grid-cols-1 items-center gap-12 py-10 lg:grid-cols-[minmax(0,1fr)_440px] lg:gap-20">
          <div className="hidden max-w-[540px] lg:block">{statement}</div>
          <div className="min-w-0 rounded-[18px] bg-white/[0.95] p-9 text-ink-900 shadow-[0_40px_100px_-30px_rgba(0,0,0,0.55)] ring-1 ring-white/50 backdrop-blur-2xl backdrop-saturate-150 max-sm:p-7">
            {children}
          </div>
        </main>

        {footer && <footer className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2 border-t border-white/12 pb-7 pt-5 text-[12px] text-white/60">{footer}</footer>}
      </div>
    </div>
  );
}
