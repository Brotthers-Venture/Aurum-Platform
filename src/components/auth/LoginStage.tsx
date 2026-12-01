import type { CSSProperties, ReactNode } from "react";

/**
 * Sign-in entrance shared by the firm, its tenants and every GP portal, in an institutional register: a solid
 * panel in the brand's colour carries the logo and one statement; a plain white side carries the form. No glow,
 * no pattern, no motion. The panel shows a photograph instead when the door has one.
 */
export function LoginStage({
  background,
  logo,
  statement,
  footer,
  children,
  style,
}: {
  /** fills the brand panel: a solid colour, or a photograph */
  background: ReactNode;
  logo: ReactNode;
  statement?: ReactNode;
  footer?: ReactNode;
  children: ReactNode;
  style?: CSSProperties;
  /** kept for callers; the panel is never blurred */
  sharp?: boolean;
  /** kept for callers; the page is always light, the panel always carries white type */
  tone?: "dark" | "light";
  /** kept for callers; no longer drawn */
  emblem?: unknown;
}) {
  return (
    <div className="grid min-h-screen bg-white text-[#14181c] lg:grid-cols-[minmax(0,5fr)_minmax(0,6fr)]" style={style}>
      <aside className="relative isolate flex flex-col overflow-hidden px-6 py-6 text-white sm:px-12 sm:py-8 lg:px-16 lg:py-14">
        <div className="absolute inset-0 -z-10" aria-hidden>
          {background}
        </div>
        <div>{logo}</div>
        <div className="mt-auto hidden max-w-[520px] pt-16 lg:block">{statement}</div>
      </aside>

      <main className="flex flex-col px-6 py-10 sm:px-12 lg:px-16 lg:py-14">
        <div className="my-auto w-full max-w-[380px] py-10 lg:ml-[8%]">{children}</div>
        {footer && <footer className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2 border-t border-[#e4e2dd] pt-5 text-[12px] text-[#6b6f75]">{footer}</footer>}
      </main>
    </div>
  );
}
