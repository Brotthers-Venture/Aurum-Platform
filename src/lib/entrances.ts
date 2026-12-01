/**
 * Entrances: every door into the platform, each with its own look. A door that is not customised inherits from its
 * group's default, and every default inherits from the firm's console sign-in, so a firm only sets what it wants to
 * change.
 *
 *   Firm       console sign-in for the firm's own team (the base look)
 *   Investors  default for investors administered directly, and one per manager's investor portal
 *   Clients    default for client portals, and one per client company
 *   Solutions  one per solution, for people who enter a solution directly
 */
import { gps } from "@/lib/gps";
import { solutions } from "@/lib/solutions";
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

/** Client companies with their own portal (not the firm's own tenants or the managers). */
export const CLIENT_ORGS: { id: string; name: string }[] = [
  { id: "halvorsen", name: "Halvorsen Family Office" },
  { id: "valenca", name: "Valença Family Office" },
  { id: "portoreal", name: "Porto Real Holdings" },
  { id: "altamira", name: "Altamira Holdings LLC" },
  { id: "mazal", name: "Mazal Group" },
  { id: "cascade", name: "Cascade Ridge Partners" },
  { id: "ledgerline", name: "Ledgerline Digital Ltd." },
];

export function entrances(b: Pick<Brand, "legalName" | "name" | "login">): Entrance[] {
  return [
    {
      id: "firm",
      group: "Firm",
      name: "Console sign-in",
      who: `${b.name}’s own team`,
      path: "/login",
      to: "/admin",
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
    ...CLIENT_ORGS.map((c): Entrance => ({
      id: `client:${c.id}`,
      group: "Clients",
      name: c.name,
      who: `People at ${c.name}`,
      parent: "client",
      path: `/enter/client/${c.id}`,
      to: "/client",
      org: c.id,
      defaults: { eyebrow: "Client portal", headline: c.name, text: "Entities, accounts, documents and the people who look after them." },
    })),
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

/* ───────────── the doors a firm's sign-in page offers ───────────── */

/** The solutions a firm offers: its own list, or every live solution when it has none set. */
export const offeredSolutions = (b: Pick<Brand, "solutions">) => {
  const live = solutions.filter((s) => s.live);
  return b.solutions?.length ? live.filter((s) => b.solutions!.includes(s.id)) : live;
};
const offers = (b: Pick<Brand, "solutions">, id: string) => offeredSolutions(b).some((s) => s.id === id);

export type Door = { id: string; name: string; who: string; href?: string };

/**
 * One rule for every firm, the platform's own and every tenant: the sign-in page offers only the doors the firm's
 * solutions open.
 *   Investor portal      the firm offers Fund or Offering (its clients have investors)
 *   Client portal        the firm offers Multi-Family Office (families and their companies)
 *   Team console         always: the firm's own staff
 *   Straight to …        each live solution the firm offers, and company formation with Corporate
 * A manager's own portal (a GP's address) is not a firm: its doors are its investors and its own team.
 */
export function doorsFor(b: Pick<Brand, "name" | "solutions">): { main: Door[]; direct: Door[] } {
  const main: Door[] = [];
  if (offers(b, "fund") || offers(b, "offering"))
    main.push({ id: "investor", name: "Investor portal", who: "Statements, capital calls, distributions and tax documents", href: "/enter/investor" });
  if (offers(b, "multi-family")) main.push({ id: "client", name: "Client portal", who: "Entities, accounts and documents", href: "/enter/client" });
  main.push({ id: "firm", name: "Team console", who: `For the ${b.name} team` });
  const direct: Door[] = [
    ...offeredSolutions(b).map((s) => ({ id: `solution:${s.id}`, name: s.name, who: s.summary, href: `/enter/${s.id}` })),
    ...(offers(b, "corporate") ? [{ id: "incorporate", name: "Form a new company", who: "Start an application; about fifteen minutes", href: "/incorporate" }] : []),
  ];
  return { main, direct };
}

/** Whether a door's own sign-in page belongs on this firm's platform at all. */
export function doorOpen(b: Pick<Brand, "name" | "solutions">, id: string) {
  const top = id.split(":")[0];
  if (top === "investor") return offers(b, "fund") || offers(b, "offering");
  if (top === "client") return offers(b, "multi-family");
  if (top === "solution") return offers(b, id.split(":")[1]);
  return true;
}
