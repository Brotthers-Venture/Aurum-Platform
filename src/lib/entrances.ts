/**
 * Entrances: every door into the platform, each with its own look. A door that is not customised inherits from its
 * group's default, and every default inherits from the firm's console sign-in, so a firm only sets what it wants to
 * change.
 *
 *   Firm       console sign-in for the firm's own team (the base look)
 *   Investors  default for investors administered directly, and one per manager's investor portal
 *   Clients    the client portal, for the families the firm serves (a family never has its own door or brand)
 *   Solutions  one per solution, for people who enter a solution directly
 */
import { gps } from "@/lib/gps";
import { openSolutions as solutions } from "@/lib/solutions";
import type { Brand, LoginBackdrop } from "@/lib/brand";

export type EntranceBackdrop = LoginBackdrop;
export type EntranceLook = { backdrop?: EntranceBackdrop; image?: string; eyebrow?: string; headline?: string; text?: string };

export type EntranceGroup = "Firm" | "Investors" | "Clients" | "Solutions";
export type Entrance = {
  id: string;
  group: EntranceGroup;
  name: string;
  /** who comes through this door */
  who: string;
  parent?: string;
  /** where the sign-in page lives */
  path: string;
  /** where it leads after sign-in */
  to: string;
  /** a manager's investor portal keeps the manager's own logo and colours */
  gpId?: string;
  org?: string;
  /** the texts a door shows before anyone writes its own */
  defaults: { eyebrow: string; headline: string; text: string };
};

export function entrances(b: Pick<Brand, "legalName" | "name" | "login">): Entrance[] {
  return [
    {
      id: "firm",
      group: "Firm",
      name: "Console sign-in",
      who: `${b.name}’s own team`,
      path: "/login",
      to: "/admin/pmo",
      defaults: { eyebrow: b.login.eyebrow, headline: b.login.headline, text: b.login.text },
    },
    {
      id: "investor",
      group: "Investors",
      name: "All investors",
      who: `Investors administered directly by ${b.name}`,
      parent: "firm",
      path: "/enter/investor",
      to: "/portal",
      defaults: { eyebrow: "Investor portal", headline: "Your investments, in one place.", text: "Statements, capital calls, distributions, reports and tax documents." },
    },
    ...gps.map((g): Entrance => ({
      id: `investor:${g.id}`,
      group: "Investors",
      name: g.shortName,
      who: `Investors in ${g.shortName}’s funds`,
      parent: "investor",
      path: `/investor/${g.id}/login`,
      to: `/investor/${g.id}`,
      gpId: g.id,
      // the manager's logo already names the page; the headline says what the page is for
      defaults: {
        eyebrow: "Investor portal",
        headline: "Your investments, in one place.",
        text: "Statements and reports for investors; funds, approvals and reporting for the team.",
      },
    })),
    {
      id: "client",
      group: "Clients",
      name: "All clients",
      who: "Families and companies the firm serves",
      parent: "firm",
      path: "/enter/client",
      to: "/client",
      defaults: { eyebrow: "Client portal", headline: "Everything you own, in order.", text: "Entities, accounts, documents and the people who look after them." },
    },
    ...solutions.map((s): Entrance => ({
      id: `solution:${s.id}`,
      group: "Solutions",
      name: s.name,
      who: `People who work in ${s.name}`,
      parent: "firm",
      path: `/enter/${s.id}`,
      to: s.href,
      defaults: { eyebrow: b.legalName, headline: s.name, text: s.summary },
    })),
  ];
}

export const entranceById = (b: Pick<Brand, "legalName" | "name" | "login">, id: string) => entrances(b).find((e) => e.id === id);

/** The firm entrance's own look is the brand's sign-in settings. */
const firmLook = (b: Brand): EntranceLook => ({ backdrop: b.login.backdrop, image: b.login.image, eyebrow: b.login.eyebrow, headline: b.login.headline, text: b.login.text });
export const ownLook = (b: Brand, id: string): EntranceLook => (id === "firm" ? firmLook(b) : (b.entrances?.[id] ?? {}));

export type ResolvedLook = { backdrop: EntranceBackdrop; image?: string; eyebrow: string; headline: string; text: string; from?: string; gpId?: string };

/**
 * The look a door shows: its own settings, then its group default, then the firm's console sign-in.
 * Texts fall back to the door's own defaults rather than the firm's, so Strlex's door keeps "Strlex Capital" as its
 * headline unless someone writes another. A manager's investor portal never takes the firm's picture: without its own
 * (or the investor default's) it shows the manager's colours.
 */
export function resolveLook(b: Brand, id: string): ResolvedLook {
  const list = entrances(b);
  const chain: Entrance[] = [];
  for (let e = list.find((x) => x.id === id); e; e = e.parent ? list.find((x) => x.id === e!.parent) : undefined) chain.push(e);
  const door = chain[0] ?? list[0];
  const scope = door.gpId ? chain.filter((e) => e.id !== "firm") : chain;
  const looks = scope.map((e) => ({ e, l: ownLook(b, e.id) }));
  const bg = looks.find(({ l }) => l.backdrop && (l.backdrop !== "image" || !!l.image));
  const textOf = (k: "eyebrow" | "headline" | "text") => looks.filter(({ e }) => e.id !== "firm").find(({ l }) => l[k]?.trim())?.l[k] ?? door.defaults[k];
  return {
    backdrop: bg?.l.backdrop ?? "field",
    image: bg?.l.backdrop === "image" ? bg.l.image : undefined,
    eyebrow: textOf("eyebrow"),
    headline: textOf("headline"),
    text: textOf("text"),
    from: bg && bg.e.id !== door.id ? bg.e.name : undefined,
    gpId: door.gpId,
  };
}

/* ───────────── the doors on a sign-in page ───────────── */

/**
 * Three umbrellas, each with fixed doors:
 *   Aurum (kind "firm")         investor portal (Fund) · client portal (Multi-Family Office) · team console ·
 *                               straight to a solution · form a new company (Corporate)
 *   Family-office tenant ("mfo") client portal for its families · team console. Nothing else.
 *   GP                          its own address and brand: investor portal · team workspace (see BrandedLogin)
 * A family is never an umbrella: it signs in through its serving firm's client portal, in that firm's brand.
 * Offering is always a GP's solution, so it never opens a door on a firm's page.
 */
export type Door = { id: string; name: string; who: string; href?: string };

export const isFamilyOffice = (b: Pick<Brand, "kind">) => b.kind === "mfo";

export function doorsFor(b: Pick<Brand, "name" | "kind">): { main: Door[]; direct: Door[] } {
  const client: Door = { id: "client", name: "Client portal", who: "Entities, accounts and documents", href: "/enter/client" };
  const team: Door = { id: "firm", name: "Team console", who: `For the ${b.name} team` };
  if (isFamilyOffice(b)) return { main: [client, team], direct: [] };
  return {
    main: [{ id: "investor", name: "Investor portal", who: "Statements, capital calls, distributions and tax documents", href: "/enter/investor" }, client, team],
    direct: [
      ...solutions.filter((s) => s.live).map((s) => ({ id: `solution:${s.id}`, name: s.name, who: s.summary, href: `/enter/${s.id}` })),
      { id: "incorporate", name: "Form a new company", who: "Start an application; about fifteen minutes", href: "/incorporate" },
    ],
  };
}

/** Whether a door's own sign-in page exists on this firm's platform. A family-office tenant has only its client portal. */
export function doorOpen(b: Pick<Brand, "kind">, id: string) {
  if (!isFamilyOffice(b)) return true;
  return id === "client" || id === "firm";
}
