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
import { recordAudit } from "@/lib/audit-local";
import { supabaseBrowser } from "@/lib/supabase/client";
import { liveSession, type LiveProfile } from "@/lib/live";

export type DeskKind = "onboarding" | "formation" | "call" | "nav" | "distribution" | "report";
export type DeskFlow = "decide" | "release";
export type StepState = "done" | "current" | "todo";
export type Step = { id: string; label: string; owner: string; org: string; state: StepState; at?: string; note?: string };
export type DeskStatus = "open" | "approved" | "denied" | "released" | "returned";

export type DeskItem = {
  id: string;
  kind: DeskKind;
  mode: DeskFlow;
  title: string;
  /** the fund, company or family it concerns */
  subject: string;
  /** the sponsor or client organisation */
  client: string;
  /** the sponsor whose signatory gives GP approval */
  clientOrg?: string;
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
      clientOrg: fundById(o.fundId)?.gpId,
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
      clientOrg: fundById(c.fundId)?.gpId,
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
    clientOrg: fundById(PERIOD.fundId)?.gpId,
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
      clientOrg: fundById(d.fundId)?.gpId,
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
    clientOrg: fundById("stx-anchor")?.gpId,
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

/* ───────────────────────── store ─────────────────────────
   One store, two places it can live: the shared database when this visit is live (see lib/live.ts), otherwise
   this browser. The screens read the same state either way. */

export type DeskMode = "browser" | "live" | "connecting";
export type DeskState = { v: 1; items: DeskItem[]; records: RecordEntry[]; holds: string[]; mode?: DeskMode; reason?: string; me?: LiveProfile };
type State = DeskState;
const KEY = "aurum-desk-v1";
const SEED: State = { v: 1, items: seedItems(), records: seedRecords(), holds: [] };

let cache: State | null = null;
let live: LiveProfile | null = null;
let started = false;

function loadLocal(): State {
  if (typeof window === "undefined") return SEED;
  try {
    const raw = window.localStorage.getItem(KEY);
    const s = raw ? (JSON.parse(raw) as State) : null;
    return s && s.v === 1 && Array.isArray(s.items) ? s : SEED;
  } catch {
    return SEED;
  }
}
function load(): State {
  if (cache) return cache;
  if (typeof window === "undefined") return SEED;
  cache = { ...loadLocal(), mode: "connecting" };
  return cache;
}
const listeners = new Set<() => void>();
function emit(s: State) {
  cache = s;
  listeners.forEach((l) => l());
}
function save(s: State) {
  if (live) return emit(s);
  try {
    window.localStorage.setItem(KEY, JSON.stringify({ v: 1, items: s.items, records: s.records, holds: s.holds }));
  } catch {}
  emit({ ...s, mode: "browser" });
}
function subscribe(l: () => void) {
  listeners.add(l);
  if (!started) {
    started = true;
    void connect();
  }
  const onStorage = (e: StorageEvent) => {
    if (e.key === KEY && !live) {
      cache = { ...loadLocal(), mode: "browser" };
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

async function connect() {
  const s = await liveSession();
  if (s.mode !== "live") return emit({ ...loadLocal(), mode: "browser", reason: s.reason });
  live = s.profile;
  await refresh();
}

type StepRow = { item_id: string; position: number; step: Step["id"]; label: string; owner: string; org: string; state: StepState; at: string | null; note: string | null };
async function refresh() {
  const sb = supabaseBrowser();
  if (!sb || !live) return;
  const [items, steps, records, holds] = await Promise.all([
    sb.from("desk_items").select("*").order("due"),
    sb.from("desk_steps").select("*").order("position"),
    sb.from("compliance_records").select("*").order("at", { ascending: false }),
    sb.from("comm_holds").select("group_id"),
  ]);
  const byItem = new Map<string, Step[]>();
  for (const r of (steps.data ?? []) as StepRow[])
    byItem.set(r.item_id, [
      ...(byItem.get(r.item_id) ?? []),
      { id: r.step, label: r.label, owner: r.owner, org: r.org, state: r.state, at: r.at ?? undefined, note: r.note ?? undefined },
    ]);
  emit({
    v: 1,
    mode: "live",
    me: live,
    items: (items.data ?? []).map((r): DeskItem => ({
      id: r.id,
      kind: r.kind,
      mode: r.mode,
      title: r.title,
      subject: r.subject,
      client: r.client,
      clientOrg: r.client_org ?? undefined,
      href: r.href,
      submitted: r.submitted ?? "",
      due: r.due,
      status: r.status,
      documents: r.documents ?? [],
      recipients: r.recipients ?? undefined,
      steps: byItem.get(r.id) ?? [],
      decision: r.decision_by ? { by: r.decision_by, at: r.decision_at, note: r.decision_note ?? undefined } : undefined,
    })),
    records: (records.data ?? []).map((r): RecordEntry => ({
      id: r.id,
      kind: r.kind,
      title: r.title,
      subject: r.subject,
      client: r.client,
      outcome: r.outcome,
      at: r.at,
      steps: r.steps ?? [],
      documents: r.documents ?? [],
      recipients: r.recipients ?? undefined,
      href: r.href,
      note: r.note ?? undefined,
      sample: r.sample,
    })),
    holds: (holds.data ?? []).map((h) => h.group_id as string),
  });
}

/** Runs a database function and reloads; returns the database's reason when it refuses. */
async function call(fn: string, args: Record<string, unknown>): Promise<string | null> {
  const sb = supabaseBrowser()!;
  const { error } = await sb.rpc(fn, args);
  await refresh();
  return error ? error.message : null;
}

const now = () => new Date().toISOString();
export const currentStep = (i: DeskItem) => i.steps.find((s) => s.state === "current");
/** Release is only possible once every step before it is done. */
export const releasable = (i: DeskItem) => i.status === "open" && currentStep(i)?.id === "release";
export const decidable = (i: DeskItem) => i.status === "open" && currentStep(i)?.id === "decision";
/** With Compliance now: a release or a decision is the current step. */
export const withCompliance = (i: DeskItem) => i.status === "open" && (currentStep(i)?.id === "release" || currentStep(i)?.id === "decision");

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
const audit = (by: string, action: string, i: DeskItem) => recordAudit({ user: by, action, object: `${KIND_LABEL[i.kind]} · ${i.title} · ${i.subject}` });

/** Each action returns null when done, or the reason it was refused. */
export const desk = {
  /** Completes the current step (prepared, reviewed, GP approved). Release and decisions have their own actions. */
  async complete(id: string, by: string, note?: string): Promise<string | null> {
    if (live) return call("desk_complete", { p_item: id, p_note: note ?? null });
    const s = load();
    const i = s.items.find((x) => x.id === id);
    if (!i) return "Not found";
    audit(by, `Completed ${currentStep(i)?.label ?? "step"}`, i);
    save({ ...s, items: s.items.map((x) => (x.id === id ? advance(x, by, note) : x)) });
    return null;
  },
  async release(id: string, by: string): Promise<string | null> {
    if (live) return call("desk_release", { p_item: id });
    const s = load();
    const i = s.items.find((x) => x.id === id);
    if (!i || !releasable(i)) return "Every earlier step must be done first";
    const done = { ...advance(i, by), status: "released" as const, decision: { by, at: now() } };
    audit(by, "Released", i);
    save({ ...s, items: s.items.map((x) => (x.id === id ? done : x)), records: [toRecord(done, "Issued"), ...s.records] });
    return null;
  },
  /** Back to the preparer with a reason; the chain starts again from preparation. */
  async returnItem(id: string, by: string, reason: string): Promise<string | null> {
    if (live) return call("desk_return", { p_item: id, p_reason: reason });
    const s = load();
    const i = s.items.find((x) => x.id === id);
    if (!i) return "Not found";
    audit(by, `Returned: ${reason}`, i);
    save({
      ...s,
      items: s.items.map((x) =>
        x.id === id
          ? {
              ...x,
              status: "open" as const,
              decision: { by, at: now(), note: `Returned: ${reason}` },
              steps: x.steps.map((st, j): Step => ({ ...st, state: j === 0 ? "current" : "todo", at: undefined })),
            }
          : x,
      ),
    });
    return null;
  },
  async decide(id: string, by: string, approve: boolean, reason?: string): Promise<string | null> {
    if (live) return call("desk_decide", { p_item: id, p_approve: approve, p_reason: reason ?? null });
    const s = load();
    const i = s.items.find((x) => x.id === id);
    if (!i || !decidable(i)) return "The file is not ready for a decision";
    const done = { ...advance(i, by, reason), status: approve ? ("approved" as const) : ("denied" as const), decision: { by, at: now(), note: reason } };
    audit(by, approve ? "Approved" : `Denied: ${reason}`, i);
    save({ ...s, items: s.items.map((x) => (x.id === id ? done : x)), records: [toRecord(done, approve ? "Approved" : "Denied", reason), ...s.records] });
    return null;
  },
  async toggleHold(groupId: string): Promise<string | null> {
    const s = load();
    const on = s.holds.includes(groupId);
    if (live) {
      const sb = supabaseBrowser()!;
      const { error } = on ? await sb.from("comm_holds").delete().eq("group_id", groupId) : await sb.from("comm_holds").insert({ group_id: groupId });
      await refresh();
      return error ? error.message : null;
    }
    save({ ...s, holds: on ? s.holds.filter((h) => h !== groupId) : [...s.holds, groupId] });
    return null;
  },
  /** Puts the sample queue back. In the database, an administrator loads it once; existing items are kept. */
  async reset(): Promise<string | null> {
    if (!live) {
      save(SEED);
      return null;
    }
    const sb = supabaseBrowser()!;
    const { error: e1 } = await sb.from("desk_items").upsert(
      SEED.items.map((i) => ({
        id: i.id,
        kind: i.kind,
        mode: i.mode,
        title: i.title,
        subject: i.subject,
        client: i.client,
        client_org: i.clientOrg ?? null,
        href: i.href,
        submitted: i.submitted || null,
        due: i.due,
        documents: i.documents,
        recipients: i.recipients ?? null,
      })),
      { onConflict: "id", ignoreDuplicates: true },
    );
    if (e1) return e1.message;
    const { error: e2 } = await sb.from("desk_steps").upsert(
      SEED.items.flatMap((i) =>
        i.steps.map((st, position) => ({
          item_id: i.id,
          position,
          step: st.id,
          label: st.label,
          owner: st.owner,
          org: st.org,
          state: st.state,
          at: st.at ?? null,
          note: st.note ?? null,
        })),
      ),
      { onConflict: "item_id,position", ignoreDuplicates: true },
    );
    if (e2) return e2.message;
    const { count } = await sb.from("compliance_records").select("id", { count: "exact", head: true }).eq("sample", true);
    if (!count) {
      const { error: e3 } = await sb.from("compliance_records").insert(
        SEED.records.map((r) => ({
          kind: r.kind,
          title: r.title,
          subject: r.subject,
          client: r.client,
          outcome: r.outcome,
          at: r.at,
          steps: r.steps,
          documents: r.documents,
          recipients: r.recipients ?? null,
          href: r.href,
          note: r.note ?? null,
          sample: true,
        })),
      );
      if (e3) return e3.message;
    }
    await refresh();
    return null;
  },
};

export const daysTo = (iso: string) => Math.round((Date.parse(`${iso.slice(0, 10)}T12:00:00Z`) - Date.parse(`${DESK_TODAY}T12:00:00Z`)) / 86_400_000);
export const openCount = (s: State) => s.items.filter(withCompliance).length;
/** Items with Compliance now, from the sample queue (the hub and sidebar badges). */
export const seedComplianceCount = () => openCount(SEED);
