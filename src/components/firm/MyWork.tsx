"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { Bell } from "lucide-react";
import { cx } from "@/components/ui";
import { openTasks, isWaiting, type Plan } from "@/lib/plans";
import { postToChat } from "@/lib/chat-store";
import { KIND_LABEL, currentStep, daysTo, desk, useDesk, type DeskItem } from "@/lib/desk";
import { StepChain } from "./ComplianceDesk";
import { deadlines as sampleDates, type Deadline } from "@/lib/compliance";
import { loadDates } from "@/lib/dates-store";
import { fmtShort } from "./kit";

/**
 * My work: everything that is someone's to do now, from every plan and from the approval chain, in one list ordered by
 * consequence. Each line says what it is, which deal or fund, when it is due, who is waiting, and offers one action.
 */

type Work = {
  key: string;
  what: string;
  kind: string;
  where: string;
  due?: string;
  days: number | null;
  owner: string;
  /** people who cannot move until this is done */
  waiting: string[];
  /** for items waiting on others: who holds them */
  holder?: string;
  steps?: DeskItem["steps"];
  act: { label: string; run?: () => void; href?: string };
};

const norm = (name?: string) => (name ?? "").replace(/\s*\(.*\)\s*$/, "").trim();
const STEP_ACTION: Record<string, string> = { prepared: "Mark prepared", review: "Mark reviewed", gp: "Approve", release: "Review and release", decision: "Review and decide" };

export function MyWork({
  plans,
  onOpen,
  me,
  external,
  flash,
}: {
  plans: Plan[];
  onOpen: (plan: string, row?: string) => void;
  me: string;
  external: boolean;
  flash: (t: string) => void;
}) {
  const d = useDesk();
  // Signed in to the shared database: you are who your profile says; your role decides which steps are yours.
  const self = d.me?.name ?? me;
  const roleOwns = (i: DeskItem, step: string) =>
    !!d.me &&
    ((step === "gp" && d.me.role === "gp_signatory" && d.me.org === i.clientOrg) ||
      ((step === "release" || step === "decision") && ["staff_admin", "staff_compliance"].includes(d.me.role)));
  const [dates, setDates] = useState<Deadline[]>(sampleDates);
  useEffect(() => {
    if (d.mode === "connecting") return;
    let on = true;
    void loadDates(d.mode === "live", d.me?.userId).then((x) => on && setDates(x));
    return () => {
      on = false;
    };
  }, [d.mode, d.me?.userId]);
  const all: Work[] = [];

  // Compliance calendar dates with an owner: filings, regulatory deadlines, and dates the team added.
  for (const c of dates.filter((x) => x.status !== "Filed" && x.owner)) {
    all.push({
      key: `c-${c.id}`,
      what: c.title,
      kind: "Compliance date",
      where: [c.entity, c.authority].filter(Boolean).join(" · "),
      due: c.due,
      days: daysTo(c.due),
      owner: norm(c.owner),
      waiting: [],
      act: { label: "Open calendar", href: "/admin/compliance?tab=calendar" },
    });
  }
  const waitingOnOthers: Work[] = [];

  for (const t of openTasks(plans)) {
    const owner = norm(t.row.owner);
    if (!owner) continue;
    const downstream = t.plan.rows.filter((r) => r.dependsOn.includes(t.row.id) && r.status !== "Completed");
    const w: Work = {
      key: `p-${t.plan.id}-${t.row.id}`,
      what: t.row.title,
      kind: "Plan task",
      where: t.plan.name,
      due: t.row.deadline,
      days: t.days,
      owner,
      waiting: [...new Set(downstream.map((r) => norm(r.owner) || r.party).filter((x) => x && x !== owner))],
      act: { label: "Open", run: () => onOpen(t.plan.id, t.row.id) },
    };
    if (isWaiting(t)) {
      const blockers = t.row.dependsOn.map((id) => t.plan.rows.find((r) => r.id === id)).filter((r) => r && r.status !== "Completed");
      waitingOnOthers.push({ ...w, holder: [...new Set(blockers.map((r) => norm(r!.owner) || r!.party))].join(", ") || "another party" });
    } else all.push(w);
  }

  for (const i of d.items.filter((x) => x.status === "open")) {
    const cur = currentStep(i)!;
    const k = i.steps.indexOf(cur);
    const work: Work = {
      key: `d-${i.id}`,
      what: `${cur.label}: ${i.title}`,
      kind: KIND_LABEL[i.kind],
      where: i.client && i.client !== i.subject ? `${i.subject} · ${i.client}` : i.subject,
      due: i.due,
      days: daysTo(i.due),
      owner: roleOwns(i, cur.id) ? self : cur.owner,
      waiting: [...new Set(i.steps.slice(k + 1).map((s) => s.owner))],
      steps: i.steps,
      act:
        cur.id === "release" || cur.id === "decision"
          ? { label: STEP_ACTION[cur.id], href: "/admin/compliance?tab=approvals" }
          : {
              label: STEP_ACTION[cur.id] ?? "Done",
              run: async () => {
                const err = await desk.complete(i.id, d.me?.name ?? cur.owner);
                flash(err ?? `${i.title}: ${cur.label.toLowerCase()} done — now with ${i.steps[k + 1]?.owner ?? "Compliance"}`);
              },
            },
    };
    all.push(work);
    // Everyone who already did their part sees it under "Waiting on others" until it is released.
    for (const s of i.steps.slice(0, k).filter((x) => x.state === "done")) {
      waitingOnOthers.push({ ...work, key: `${work.key}-${s.owner}`, owner: s.owner, holder: cur.owner, waiting: [] });
    }
  }

  const people = [...new Set([...all, ...waitingOnOthers].map((w) => w.owner))].sort();
  const [picked, setWho] = useState<string | null>(null);
  const who = picked ?? (people.includes(self) || external || d.me ? self : "all");
  const mine = (w: Work) => who === "all" || w.owner === who;
  const list = all.filter(mine).sort((a, b) => (a.due ?? "9999").localeCompare(b.due ?? "9999"));
  const urgent = list.filter((w) => (w.days !== null && w.days < 0) || (w.waiting.length > 0 && w.days !== null && w.days <= 3));
  const week = list.filter((w) => !urgent.includes(w) && w.days !== null && w.days <= 7);
  const later = list.filter((w) => !urgent.includes(w) && !week.includes(w));
  const chasing = waitingOnOthers.filter(mine).sort((a, b) => (a.due ?? "9999").localeCompare(b.due ?? "9999"));

  const remind = (w: Work) => {
    postToChat(
      "ch-pmo",
      `Reminder for ${w.holder}: “${w.what}” (${w.where}) is ${w.days !== null && w.days < 0 ? `${-w.days} days late` : `due ${w.due ? fmtShort(w.due) : "soon"}`}.`,
    );
    flash(`Reminder sent to ${w.holder} in Concourse`);
  };

  return (
    <div>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-[20px] font-semibold text-ink-900">My work</h1>
          <p className="mt-1 max-w-[640px] text-[12.5px] leading-relaxed text-stone-500">
            What is yours to do now, across every plan and approval, most consequential first. Approvals and releases open in Compliance.
          </p>
        </div>
        {!external && (
          <label className="flex items-center gap-2 text-[12px] text-stone-500">
            Showing work for
            <select value={who} onChange={(e) => setWho(e.target.value)} className="h-9 rounded-[8px] border border-stone-200 bg-white px-2 text-[12.5px] text-ink-900">
              <option value="all">Everyone</option>
              {people.map((p) => (
                <option key={p}>{p}</option>
              ))}
            </select>
          </label>
        )}
      </div>

      <div className="mt-5 grid grid-cols-4 gap-3">
        {(
          [
            ["Overdue or holding others up", urgent.length, urgent.length > 0],
            ["Due this week", week.length, false],
            ["Later", later.length, false],
            ["Waiting on others", chasing.length, false],
          ] as [string, number, boolean][]
        ).map(([label, n, warn]) => (
          <div key={label} className="rounded-[10px] border border-stone-200 bg-white px-4 py-3">
            <div className="text-[11.5px] text-stone-500">{label}</div>
            <div className={cx("num mt-0.5 text-[22px] font-semibold", warn ? "text-[#9A4422]" : "text-ink-900")}>{n}</div>
          </div>
        ))}
      </div>

      <Section title="Overdue or holding others up" tone="bad" items={urgent} showOwner={who === "all"} />
      <Section title="Due this week" items={week} showOwner={who === "all"} />
      <Section title="Later" items={later} showOwner={who === "all"} />
      <Section title="Waiting on others" items={chasing} showOwner={who === "all"} chase={remind} />
      {!list.length && !chasing.length && <p className="mt-10 text-center text-[13px] text-stone-500">Nothing is waiting on {who === "all" ? "anyone" : who}.</p>}
    </div>
  );
}

function Section({ title, items, tone, showOwner, chase }: { title: string; items: Work[]; tone?: "bad"; showOwner: boolean; chase?: (w: Work) => void }) {
  if (!items.length) return null;
  return (
    <section className="mt-6">
      <h2 className={cx("mb-2 text-[12.5px] font-semibold", tone === "bad" ? "text-[#9A4422]" : "text-ink-900")}>
        {title} <span className="font-normal text-stone-500">· {items.length}</span>
      </h2>
      <ul className="divide-y divide-stone-100 rounded-[12px] border border-stone-200 bg-white">
        {items.map((w) => (
          <li key={w.key} className="flex items-center gap-4 px-4 py-3">
            <div className="w-[86px] shrink-0">
              {w.due ? (
                <>
                  <div className="num text-[12.5px] text-ink-900">{fmtShort(w.due)}</div>
                  {w.days !== null && (
                    <div className={cx("text-[11px]", w.days < 0 ? "font-semibold text-[#9A4422]" : "text-stone-500")}>
                      {w.days < 0 ? `${-w.days}d late` : w.days === 0 ? "today" : `in ${w.days}d`}
                    </div>
                  )}
                </>
              ) : (
                <div className="text-[12px] text-stone-400">No deadline</div>
              )}
            </div>
            <div className="min-w-0 flex-1">
              <div className="truncate text-[13px] font-semibold text-ink-900">{w.what}</div>
              <div className="truncate text-[11.5px] text-stone-500">
                {w.kind} · {w.where}
                {showOwner && <span className="text-stone-400"> · {w.owner}</span>}
              </div>
            </div>
            {w.steps && (
              <div className="hidden shrink-0 lg:block">
                <StepChain steps={w.steps} compact />
              </div>
            )}
            <div className="w-[190px] shrink-0 text-[11.5px] text-stone-500">
              {chase ? (
                <>
                  With <span className="font-semibold text-ink-900">{w.holder}</span>
                </>
              ) : w.waiting.length ? (
                <>
                  Waiting: <span className="text-ink-900">{w.waiting.slice(0, 2).join(", ")}</span>
                  {w.waiting.length > 2 && ` +${w.waiting.length - 2}`}
                </>
              ) : (
                "No one waiting"
              )}
            </div>
            <div className="w-[150px] shrink-0 text-right">
              {chase ? (
                <button
                  onClick={() => chase(w)}
                  className="inline-flex h-8 items-center gap-1.5 rounded-[8px] border border-stone-200 px-3 text-[12px] font-semibold text-ink-900 hover:bg-stone-50"
                >
                  <Bell size={12} /> Remind
                </button>
              ) : w.act.href ? (
                <Link href={w.act.href} className="inline-flex h-8 items-center rounded-[8px] bg-ink-900 px-3 text-[12px] font-semibold text-white hover:opacity-90">
                  {w.act.label}
                </Link>
              ) : (
                <button onClick={w.act.run} className="inline-flex h-8 items-center rounded-[8px] bg-ink-900 px-3 text-[12px] font-semibold text-white hover:opacity-90">
                  {w.act.label}
                </button>
              )}
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}
