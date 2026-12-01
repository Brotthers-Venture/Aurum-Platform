/**
 * The Compliance desk: one queue for everything that needs the firm's Compliance before it takes effect, and the
 * records of what was decided and issued.
 *
 * Two kinds of item:
 *  - decide:  investor onboarding and new companies. Compliance approves or denies; a denial carries a reason the applicant sees.
 *  - release: capital calls, NAV, distributions and reports. Prepared → second review → GP approval → Compliance release.
 *             Nothing reaches an investor before it is released.
 *
 * Each step has an owner. The Workflow room lists, for each person, the steps that are theirs now.
 * Until the database is connected, decisions are kept in this browser; the history before that is sample data.
 */
import { useSyncExternalStore } from "react";
import { capitalCalls, distributions, fundById, onboarding } from "@/lib/data";
import { formations } from "@/lib/formation";
import { gps } from "@/lib/gps";
import { PERIOD } from "@/lib/nav-admin";

export type DeskKind = "onboarding" | "formation" | "call" | "nav" | "distribution" | "report";
export type DeskMode = "decide" | "release";
export type StepState = "done" | "current" | "todo";
export type Step = { id: string; label: string; owner: string; org: string; state: StepState; at?: string; note?: string };
export type DeskStatus = "open" | "approved" | "denied" | "released" | "returned";

export type DeskItem = {
  id: string;
  kind: DeskKind;
  mode: DeskMode;
  title: string;
  /** the fund, company or family it concerns */
  subject: string;
  /** the sponsor or client organisation */
  client: string;
  href: string;
  submitted: string;
  due: string;
  steps: Step[];
  status: DeskStatus;
  /** what goes out on release, or what the decision covers */
  documents: string[];
  recipients?: string;
  decision?: { by: string; at: string; note?: string };
};

export type RecordEntry = {
  id: string;
  kind: DeskKind;
  title: string;
  subject: string;
  client: string;
  /** "Issued" for released documents; "Approved" / "Denied" for decisions */
  outcome: "Issued" | "Approved" | "Denied";
  at: string;
  steps: Step[];
  documents: string[];
  recipients?: string;
  href: string;
  note?: string;
  sample?: boolean;
};

export const KIND_LABEL: Record<DeskKind, string> = {
  onboarding: "Investor onboarding",
  formation: "New company",
  call: "Capital call",
  nav: "NAV",
  distribution: "Distribution",
  report: "Investor report",
};

export const DESK_TODAY = "2026-11-24";
const FIRM = "Aurum";
const PREPARER = "Rafael Mendes";
const REVIEWER = "Luiza Andrade";
export const COMPLIANCE_OFFICER = "Carla Nogueira";

const gpName = (fundId: string) => {
  const f = fundById(fundId);
  return gps.find((g) => g.id === f?.gpId)?.shortName ?? f?.manager ?? "";
};
/** The person who signs for a sponsor; the manager's name where no person is on file. */
const gpSigner = (fundId: string) => {
  const f = fundById(fundId);
  if (f?.gpId === "strlex") return "Lucas Prado";
  if (f?.gpId === "atlantico") return "Ana Ribeiro";
  if (f?.gpId === "cordillera") return "Marcus Hale";
  if (f?.gpId === "arbor") return "James Okafor";
  return f?.manager ?? "Manager";
};
const longDate = (iso: string) => new Date(`${iso}T12:00:00Z`).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });
const short = (fundId: string) => fundById(fundId)?.shortName ?? fundById(fundId)?.name ?? fundId;

/** The four release steps, with `done` of them completed. */
function releaseSteps(fundId: string, done: number, dates: string[]): Step[] {
  const base: Omit<Step, "state">[] = [
    { id: "prepared", label: "Prepared", owner: PREPARER, org: FIRM },
    { id: "review", label: "Second review", owner: REVIEWER, org: FIRM },
    { id: "gp", label: "GP approval", owner: gpSigner(fundId), org: gpName(fundId) },
    { id: "release", label: "Compliance release", owner: COMPLIANCE_OFFICER, org: FIRM },
  ];
  return base.map((s, i) => ({ ...s, state: i < done ? "done" : i === done ? "current" : "todo", at: i < done ? dates[i] : undefined }));
}
function decideSteps(preparer: string, done: number, dates: string[]): Step[] {
  const base: Omit<Step, "state">[] = [
    { id: "prepared", label: "File prepared", owner: preparer, org: FIRM },
    { id: "decision", label: "Compliance decision", owner: COMPLIANCE_OFFICER, org: FIRM },
  ];
  return base.map((s, i) => ({ ...s, state: i < done ? "done" : i === done ? "current" : "todo", at: i < done ? dates[i] : undefined }));
}

function seedItems(): DeskItem[] {
  const items: DeskItem[] = [];
  const fullName = (rm: string) => (rm === "R. Mendes" ? "Rafael Mendes" : rm === "L. Andrade" ? "Luiza Andrade" : rm);

  // Onboarding files the investor has submitted.
  for (const o of onboarding.filter((x) => x.status === "Submitted")) {
    items.push({
      id: `d-${o.id}`,
      kind: "onboarding",
      mode: "decide",
      title: o.investorName,
      subject: short(o.fundId),
      client: gpName(o.fundId),
      href: `/admin/fund/onboarding/${o.id}`,
      submitted: o.lastActivity,
      due: o.id === "ob-1030" ? "2026-11-23" : "2026-11-28",
      steps: decideSteps(fullName(o.relationshipManager), 1, [o.lastActivity]),
      status: "open",
      documents: ["Subscription agreement", "KYC file", "Investor questionnaire"],
    });
  }

  // New companies: the file is with Corporate until identity review is done, then Compliance decides.
  for (const f of formations.filter((x) => x.stage === "Identity review" || x.stage === "Name reserved" || x.stage === "Received")) {
    const ready = f.stage === "Name reserved";
    items.push({
      id: `d-${f.ref}`,
      kind: "formation",
      mode: "decide",
      title: f.company,
      subject: f.company,
      client: f.client,
      href: "/admin/corporate",
      submitted: f.submitted,
      due: ready ? "2026-11-26" : f.stage === "Received" ? "2026-12-02" : "2026-11-22",
      steps: decideSteps(f.stage === "Received" ? "Bianca Freitas" : "Eduardo Sales", ready ? 1 : 0, [f.submitted]),
      status: "open",
      documents: ["Formation application", "Beneficial owners and KYC", "Name reservation"],
    });
  }

  // The draft capital call.
  for (const c of capitalCalls.filter((x) => x.status === "Draft")) {
    items.push({
      id: `d-${c.id}`,
      kind: "call",
      mode: "release",
      title: `Capital Call No. ${c.number}`,
      subject: short(c.fundId),
      client: gpName(c.fundId),
      href: `/admin/fund/capital-calls/${c.id}`,
      submitted: c.noticeDate,
      due: "2026-11-26",
      steps: releaseSteps(c.fundId, 1, [c.noticeDate]),
      status: "open",
      documents: ["Capital call notice, one per partner", "Allocation schedule"],
      recipients: "Every partner of the fund",
    });
  }

  // The NAV for the open period: reviewed by the firm, with the manager for approval.
  items.push({
    id: `d-nav-${PERIOD.fundId}`,
    kind: "nav",
    mode: "release",
    title: `NAV ${PERIOD.label}`,
    subject: short(PERIOD.fundId),
    client: gpName(PERIOD.fundId),
    href: "/admin/fund/nav",
    submitted: PERIOD.reviewDeadline,
    due: PERIOD.approvalDeadline,
    steps: releaseSteps(PERIOD.fundId, 2, ["2026-11-12", "2026-11-20"]),
    status: "open",
    documents: ["NAV statement", "Valuation summary"],
    recipients: "Every partner of the fund",
  });

  // A scheduled distribution, approved by the manager, waiting for release.
  for (const d of distributions.filter((x) => x.status === "Scheduled")) {
    items.push({
      id: `d-${d.id}`,
      kind: "distribution",
      mode: "release",
      title: `Distribution of ${longDate(d.date)}`,
      subject: short(d.fundId),
      client: gpName(d.fundId),
      href: "/admin/fund/distributions",
      submitted: "2026-11-18",
      due: "2026-12-10",
      steps: releaseSteps(d.fundId, 3, ["2026-11-18", "2026-11-19", "2026-11-21"]),
      status: "open",
      documents: ["Distribution notice, one per partner", "Waterfall calculation"],
      recipients: "Every partner of the fund",
    });
  }

  // The quarterly report approved by the manager in Report Studio.
  items.push({
    id: "d-r-stx-anchor-q3",
    kind: "report",
    mode: "release",
    title: "Quarterly report Q3 2026",
    subject: short("stx-anchor"),
    client: gpName("stx-anchor"),
    href: "/admin/report-studio/r-stx-anchor-q3",
    submitted: "2026-11-21",
    due: "2026-11-30",
    steps: releaseSteps("stx-anchor", 3, ["2026-11-18", "2026-11-21", "2026-11-23"]),
    status: "open",
    documents: ["Quarterly report (PDF)", "Capital account statements"],
    recipients: "Every partner of the fund",
  });

  return items;
}

/** Issued documents from the books, kept as records. Their approval history is sample data. */
function seedRecords(): RecordEntry[] {
  const out: RecordEntry[] = [];
  const done = (fundId: string, date: string, releasedBy = REVIEWER): Step[] =>
    releaseSteps(fundId, 4, [date, date, date, date]).map((s) => (s.id === "release" ? { ...s, owner: releasedBy } : s));
  for (const c of capitalCalls.filter((x) => x.status !== "Draft")) {
    out.push({
      id: `r-${c.id}`,
      kind: "call",
      title: `Capital Call No. ${c.number}`,
      subject: short(c.fundId),
      client: gpName(c.fundId),
      outcome: "Issued",
      at: c.noticeDate,
      steps: done(c.fundId, c.noticeDate),
      documents: ["Capital call notice, one per partner", "Allocation schedule"],
      recipients: "Every partner of the fund",
      href: `/admin/fund/capital-calls/${c.id}`,
      sample: true,
    });
  }
  for (const d of distributions.filter((x) => x.status === "Paid")) {
    out.push({
      id: `r-${d.id}`,
      kind: "distribution",
      title: `Distribution of ${longDate(d.date)}`,
      subject: short(d.fundId),
      client: gpName(d.fundId),
      outcome: "Issued",
      at: d.date,
      steps: done(d.fundId, d.date),
      documents: ["Distribution notice, one per partner"],
      recipients: "Every partner of the fund",
      href: "/admin/fund/distributions",
      sample: true,
    });
  }
  for (const o of onboarding.filter((x) => x.status === "Approved" || x.status === "Countersigned")) {
    out.push({
      id: `r-${o.id}`,
      kind: "onboarding",
      title: o.investorName,
      subject: short(o.fundId),
      client: gpName(o.fundId),
      outcome: "Approved",
      at: o.lastActivity,
      steps: decideSteps("Rafael Mendes", 2, [o.lastActivity, o.lastActivity]),
      documents: ["Subscription agreement", "KYC file"],
      href: `/admin/fund/onboarding/${o.id}`,
      sample: true,
    });
  }
  return out.sort((a, b) => b.at.localeCompare(a.at));
}

/* ───────────────────────── store ───────────────────────── */

type State = { v: 1; items: DeskItem[]; records: RecordEntry[]; holds: string[] };
const KEY = "aurum-desk-v1";
const SEED: State = { v: 1, items: seedItems(), records: seedRecords(), holds: [] };

let cache: State | null = null;
function load(): State {
  if (cache) return cache;
  if (typeof window === "undefined") return SEED;
  try {
    const raw = window.localStorage.getItem(KEY);
    const s = raw ? (JSON.parse(raw) as State) : null;
    cache = s && s.v === 1 && Array.isArray(s.items) ? s : SEED;
  } catch {
    cache = SEED;
  }
  return cache;
}
const listeners = new Set<() => void>();
function save(s: State) {
  cache = s;
  try {
    window.localStorage.setItem(KEY, JSON.stringify(s));
  } catch {}
  listeners.forEach((l) => l());
}
function subscribe(l: () => void) {
  listeners.add(l);
  const onStorage = (e: StorageEvent) => {
    if (e.key === KEY) {
      cache = null;
      l();
    }
  };
  window.addEventListener("storage", onStorage);
  return () => {
    listeners.delete(l);
    window.removeEventListener("storage", onStorage);
  };
}
export function useDesk(): State {
  return useSyncExternalStore(subscribe, load, () => SEED);
}

const now = () => new Date().toISOString();
export const currentStep = (i: DeskItem) => i.steps.find((s) => s.state === "current");
/** Release is only possible once every step before it is done. */
export const releasable = (i: DeskItem) => i.status === "open" && currentStep(i)?.id === "release";
export const decidable = (i: DeskItem) => i.status === "open" && currentStep(i)?.id === "decision";

function toRecord(i: DeskItem, outcome: RecordEntry["outcome"], note?: string): RecordEntry {
  return {
    id: `r-${i.id}-${Date.now()}`,
    kind: i.kind,
    title: i.title,
    subject: i.subject,
    client: i.client,
    outcome,
    at: now(),
    steps: i.steps,
    documents: i.documents,
    recipients: i.recipients,
    href: i.href,
    note,
  };
}
function advance(i: DeskItem, by: string, note?: string): DeskItem {
  const k = i.steps.findIndex((s) => s.state === "current");
  if (k < 0) return i;
  const steps = i.steps.map((s, j): Step => (j === k ? { ...s, state: "done", at: now(), owner: by || s.owner, note } : j === k + 1 ? { ...s, state: "current" } : s));
  return { ...i, steps };
}

export const desk = {
  /** Completes the current step (prepared, reviewed, GP approved). Release and decisions have their own actions. */
  complete(id: string, by: string, note?: string) {
    const s = load();
    save({ ...s, items: s.items.map((i) => (i.id === id ? advance(i, by, note) : i)) });
  },
  release(id: string, by: string) {
    const s = load();
    const i = s.items.find((x) => x.id === id);
    if (!i || !releasable(i)) return;
    const done = { ...advance(i, by), status: "released" as const, decision: { by, at: now() } };
    save({ ...s, items: s.items.map((x) => (x.id === id ? done : x)), records: [toRecord(done, "Issued"), ...s.records] });
  },
  /** Back to the preparer with a reason; the chain starts again from preparation. */
  returnItem(id: string, by: string, reason: string) {
    const s = load();
    save({
      ...s,
      items: s.items.map((i) =>
        i.id === id
          ? {
              ...i,
              status: "open" as const,
              decision: { by, at: now(), note: `Returned: ${reason}` },
              steps: i.steps.map((st, j): Step => ({ ...st, state: j === 0 ? "current" : "todo", at: undefined })),
            }
          : i,
      ),
    });
  },
  decide(id: string, by: string, approve: boolean, reason?: string) {
    const s = load();
    const i = s.items.find((x) => x.id === id);
    if (!i || !decidable(i)) return;
    const done = { ...advance(i, by, reason), status: approve ? ("approved" as const) : ("denied" as const), decision: { by, at: now(), note: reason } };
    save({ ...s, items: s.items.map((x) => (x.id === id ? done : x)), records: [toRecord(done, approve ? "Approved" : "Denied", reason), ...s.records] });
  },
  toggleHold(groupId: string) {
    const s = load();
    save({ ...s, holds: s.holds.includes(groupId) ? s.holds.filter((h) => h !== groupId) : [...s.holds, groupId] });
  },
  reset() {
    save(SEED);
  },
};

export const daysTo = (iso: string) => Math.round((Date.parse(`${iso.slice(0, 10)}T12:00:00Z`) - Date.parse(`${DESK_TODAY}T12:00:00Z`)) / 86_400_000);
export const openCount = (s: State) => s.items.filter((i) => i.status === "open" && currentStep(i)?.owner === COMPLIANCE_OFFICER).length;
/** Items with Compliance now, from the sample queue (the hub and sidebar badges). */
export const seedComplianceCount = () => openCount(SEED);
