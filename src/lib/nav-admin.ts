/**
 * NAV Administration — structure and period status for the Overview prototype.
 *
 * DEMO REGISTRY. The entity registry, ownership, submissions, exceptions and valuations below are illustrative,
 * kept here until the database holds them (architecture Phase 0). What is real: the vehicle, its currency, and
 * the cost of each investment, which is summed from the fund's own capital calls. The page labels the rest as demo.
 */
import { fundById } from "@/lib/data";
import { schedules } from "@/lib/accounting/schedules";
import { buildBooks, netAlloc, trialBalance, TODAY } from "@/lib/accounting/engine";

export type Role = "Accountant" | "SPE representative" | "Investment manager" | "Independent valuer" | "Fund administrator";
export type ItemStatus = "Approved" | "Received" | "Missing" | "Late" | "Not due";
export type Item = { id: string; label: string; from: Role; who: string; status: ItemStatus; due: string };
export type Exception = { id: string; text: string; severity: "Material" | "Minor"; owner: string; opened: string; status: "Open" | "Resolved" };
export type ValuationStatus = "Not started" | "Waiting for accounts" | "Submitted" | "In review" | "Approved";
export type Valuation = { status: ValuationStatus; method?: string; by?: string; prior?: number; proposed?: number; note?: string };

export type Node = {
  id: string;
  name: string;
  kind: "fund" | "company";
  parent?: string;
  /** legal ownership held by the parent */
  pct?: number;
  instrument?: string;
  taxId?: string;
  /** cost from the fund's capital calls (real); undefined for the fund itself */
  cost?: number;
  /** a shareholder loan from the fund, held as its own asset */
  loan?: number;
  metric?: string;
  /** false: known only as an investment on the fund's capital calls; ownership, people and reporting not set up */
  registered?: boolean;
  people: { role: Role; who: string }[];
  items: Item[];
  exceptions: Exception[];
  valuation?: Valuation;
};

export type Period = {
  fundId: string;
  label: string;
  valuationDate: string;
  submissionsOpen: string;
  submissionDeadline: string;
  valuationDeadline: string;
  reviewDeadline: string;
  approvalDeadline: string;
  publication: string;
  frequency: "Quarterly" | "Monthly" | "Semiannual" | "Annual";
};

/** Cost per investment, summed from the vehicle's capital calls (the "— reforço" follow-ons belong to their asset). */
function costOf(fundId: string, name: string) {
  return (schedules[fundId] ?? [])
    .flatMap((e) => (e.t === "call" ? e.investments : []))
    .filter((i) => i.name === name || i.name.startsWith(`${name} —`))
    .reduce((s, i) => s + i.amount, 0);
}

const FUND = "fip-horizonte";

export const PERIOD: Period = {
  fundId: FUND,
  label: "Q3 2026",
  valuationDate: "2026-09-30",
  submissionsOpen: "2026-10-01",
  submissionDeadline: "2026-10-20",
  valuationDeadline: "2026-11-10",
  reviewDeadline: "2026-11-20",
  approvalDeadline: "2026-12-04",
  publication: "2026-12-10",
  frequency: "Quarterly",
};

const acc = (id: string, label: string, who: string, status: ItemStatus, due = PERIOD.submissionDeadline): Item => ({ id, label, from: "Accountant", who, status, due });
const ops = (id: string, label: string, who: string, status: ItemStatus, due = PERIOD.submissionDeadline): Item => ({ id, label, from: "SPE representative", who, status, due });

export const STRUCTURE: Node[] = [
  {
    id: FUND,
    name: fundById(FUND)!.name,
    kind: "fund",
    people: [
      { role: "Fund administrator", who: "Luiza Andrade" },
      { role: "Investment manager", who: fundById(FUND)!.manager },
    ],
    items: [
      { id: "f-bank", label: "Fund bank statements (September)", from: "Fund administrator", who: "Rafael Mendes", status: "Received", due: "2026-10-10" },
      { id: "f-fees", label: "Fee and expense accruals", from: "Fund administrator", who: "Rafael Mendes", status: "Not due", due: "2026-12-01" },
      { id: "f-fx", label: "FX reference rates at valuation date", from: "Fund administrator", who: "Rafael Mendes", status: "Received", due: "2026-10-05" },
    ],
    exceptions: [],
  },
  {
    id: "lt-sul",
    name: "Linha de Transmissão Sul SPE S.A.",
    kind: "company",
    parent: FUND,
    pct: 100,
    instrument: "Ordinary shares",
    cost: costOf(FUND, "Linha de Transmissão Sul"),
    metric: "Operating · RAP indexed to IPCA",
    people: [
      { role: "Accountant", who: "Contábil Ribeiro & Associados" },
      { role: "SPE representative", who: "Eng. Marina Duarte" },
      { role: "Independent valuer", who: "Apsis Consultoria" },
    ],
    items: [
      acc("s-bal", "Balancete (September)", "Contábil Ribeiro & Associados", "Approved"),
      acc("s-bp", "Balanço Patrimonial and DRE", "Contábil Ribeiro & Associados", "Approved"),
      acc("s-fc", "Fluxo de Caixa", "Contábil Ribeiro & Associados", "Approved"),
      acc("s-debt", "Debt schedule (debêntures)", "Contábil Ribeiro & Associados", "Approved"),
      ops("s-op", "Operating report (availability, RAP)", "Eng. Marina Duarte", "Approved"),
    ],
    exceptions: [
      {
        id: "x1",
        text: "Intercompany payable to the fund not matched to the fund's receivable",
        severity: "Minor",
        owner: "Rafael Mendes",
        opened: "2026-10-23",
        status: "Resolved",
      },
    ],
    valuation: { status: "Approved", method: "Discounted cash flow", by: "Apsis Consultoria" },
  },
  {
    id: "lt-norte",
    name: "Linha de Transmissão Norte SPE S.A.",
    kind: "company",
    parent: FUND,
    pct: 100,
    instrument: "Ordinary shares",
    cost: costOf(FUND, "Linha de Transmissão Norte"),
    metric: "Construction · reforço in progress",
    people: [
      { role: "Accountant", who: "Contábil Ribeiro & Associados" },
      { role: "SPE representative", who: "Eng. Paulo Teles" },
    ],
    items: [
      acc("n-bal", "Balancete (September)", "Contábil Ribeiro & Associados", "Received"),
      acc("n-bp", "Balanço Patrimonial and DRE", "Contábil Ribeiro & Associados", "Received"),
      acc("n-bank", "Bank statements", "Contábil Ribeiro & Associados", "Missing"),
      ops("n-poc", "Construction progress and cost to complete", "Eng. Paulo Teles", "Received"),
    ],
    exceptions: [
      {
        id: "x2",
        text: "Assets do not equal liabilities plus equity (difference R$ 38,412.10)",
        severity: "Material",
        owner: "Contábil Ribeiro & Associados",
        opened: "2026-10-22",
        status: "Open",
      },
      { id: "x3", text: "Cash balance not supported by a bank statement", severity: "Material", owner: "Contábil Ribeiro & Associados", opened: "2026-10-22", status: "Open" },
    ],
    valuation: { status: "Waiting for accounts", method: "Adjusted net asset value" },
  },
  {
    id: "serra-azul",
    name: "Usina Eólica Serra Azul S.A.",
    kind: "company",
    parent: FUND,
    pct: 80,
    instrument: "Ordinary shares",
    cost: costOf(FUND, "Usina Eólica Serra Azul"),
    metric: "Operating · PPA to 2041",
    people: [
      { role: "Accountant", who: "Moura Contabilidade" },
      { role: "SPE representative", who: "Eng. Clara Bastos" },
      { role: "Independent valuer", who: "Apsis Consultoria" },
    ],
    items: [
      acc("w-bal", "Balancete (September)", "Moura Contabilidade", "Approved"),
      acc("w-bp", "Balanço Patrimonial and DRE", "Moura Contabilidade", "Approved"),
      ops("w-gen", "Generation and availability report", "Eng. Clara Bastos", "Approved"),
      { id: "w-laudo", label: "Laudo de avaliação", from: "Independent valuer", who: "Apsis Consultoria", status: "Received", due: PERIOD.valuationDeadline },
    ],
    exceptions: [],
    valuation: { status: "In review", method: "Discounted cash flow", by: "Apsis Consultoria", note: "Discount rate 1.1 pp below last year: explanation requested" },
  },
  {
    id: "solar-vale",
    name: "Solar Vale do Jequitinhonha S.A.",
    kind: "company",
    parent: FUND,
    pct: 100,
    instrument: "Ordinary shares + shareholder loan",
    cost: costOf(FUND, "Solar Vale do Jequitinhonha"),
    loan: 12_000_000,
    metric: "Commissioning · 62% complete",
    people: [
      { role: "Accountant", who: "Ferraz Contadores" },
      { role: "SPE representative", who: "Eng. Tomás Vieira" },
    ],
    items: [
      acc("v-bal", "Balancete (September)", "Ferraz Contadores", "Late", "2026-10-20"),
      acc("v-bp", "Balanço Patrimonial and DRE", "Ferraz Contadores", "Late", "2026-10-20"),
      ops("v-poc", "Construction progress and budget", "Eng. Tomás Vieira", "Received"),
      { id: "v-loan", label: "Shareholder loan statement (interest accrued)", from: "Fund administrator", who: "Rafael Mendes", status: "Received", due: "2026-10-15" },
    ],
    exceptions: [],
    valuation: { status: "Waiting for accounts", method: "Cost, reviewed for impairment" },
  },
];

export const companies = STRUCTURE.filter((n) => n.kind === "company");
export const nodeById = (id: string) => STRUCTURE.find((n) => n.id === id);

/** A company blocks the official NAV when it has an open material exception, late or missing items, or no approved valuation. */
export function blockers(n: Node) {
  const out: string[] = [];
  if (n.registered === false) return ["Not registered"];
  const material = n.exceptions.filter((e) => e.status === "Open" && e.severity === "Material").length;
  if (material) out.push(`${material} material ${material === 1 ? "exception" : "exceptions"} open`);
  const late = n.items.filter((i) => i.status === "Late" || i.status === "Missing").length;
  if (late) out.push(`${late} ${late === 1 ? "item" : "items"} late or missing`);
  if (n.kind === "company" && n.valuation?.status !== "Approved") out.push(`Valuation ${n.valuation?.status.toLowerCase() ?? "not started"}`);
  return out;
}

export const accountsState = (n: Node) => {
  if (n.registered === false) return "Not set up";
  const acct = n.items.filter((i) => i.from === "Accountant");
  if (!acct.length) return "—";
  if (acct.every((i) => i.status === "Approved")) return "Approved";
  if (acct.some((i) => i.status === "Late" || i.status === "Missing")) return "Late or missing";
  return "Received, in review";
};

/** Progress for the strip: what is done out of what the period needs. */
export function progress() {
  const accountsApproved = companies.filter((c) => accountsState(c) === "Approved").length;
  const items = STRUCTURE.flatMap((n) => n.items);
  const received = items.filter((i) => i.status === "Approved" || i.status === "Received").length;
  const open = STRUCTURE.flatMap((n) => n.exceptions).filter((e) => e.status === "Open").length;
  const valued = companies.filter((c) => c.valuation?.status === "Approved").length;
  return { accountsApproved, companies: companies.length, received, items: items.length, open, valued };
}

/** The ledger's NAV for the vehicle at a date — read from the existing engine, not recomputed here. */
export function ledgerNav(fundId: string, asOf: string) {
  const books = buildBooks(fundId, asOf);
  return books.partners.reduce((s, p) => s + p.called - p.distributed + netAlloc(p.alloc), 0);
}

/** Cash on the fund's own books (account 1000) at a date — from the existing ledger. */
export function ledgerCash(fundId: string, asOf: string = TODAY) {
  const books = buildBooks(fundId, asOf);
  return trialBalance(books.journal, undefined, asOf).find((r) => r.account === "1000")?.balance ?? 0;
}

/** Investment names on a fund's capital calls, follow-ons ("X — reforço") folded into their asset. */
function investmentNames(fundId: string) {
  const names = (schedules[fundId] ?? []).flatMap((e) => (e.t === "call" ? e.investments.map((i) => i.name.split(" — ")[0]) : []));
  return [...new Set(names)];
}

export type FundStructure = { fundId: string; nodes: Node[]; period?: Period; demo: boolean };

/**
 * A vehicle's structure for NAV administration. FIP Horizonte carries the demo registry; every other vehicle shows
 * only what the platform knows for certain — the investments on its capital calls and their cost — as companies
 * that still have to be registered.
 */
export function structureFor(fundId: string): FundStructure {
  if (fundId === FUND) return { fundId, nodes: STRUCTURE, period: PERIOD, demo: true };
  const f = fundById(fundId)!;
  const nodes: Node[] = [
    { id: fundId, name: f.name, kind: "fund", people: [{ role: "Investment manager", who: f.manager }], items: [], exceptions: [] },
    ...investmentNames(fundId).map((name): Node => ({
      id: `${fundId}:${name}`,
      name,
      kind: "company",
      parent: fundId,
      cost: costOf(fundId, name),
      registered: false,
      people: [],
      items: [],
      exceptions: [],
    })),
  ];
  return { fundId, nodes, demo: false };
}

export function progressOf(nodes: Node[]) {
  const cos = nodes.filter((n) => n.kind === "company");
  const items = nodes.flatMap((n) => n.items);
  return {
    accountsApproved: cos.filter((c) => accountsState(c) === "Approved").length,
    companies: cos.length,
    received: items.filter((i) => i.status === "Approved" || i.status === "Received").length,
    items: items.length,
    open: nodes.flatMap((n) => n.exceptions).filter((e) => e.status === "Open").length,
    valued: cos.filter((c) => c.valuation?.status === "Approved").length,
  };
}
