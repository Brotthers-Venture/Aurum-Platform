"use client";

import { useEffect, useState } from "react";
import { Plus, Trash2 } from "lucide-react";
import { cx } from "@/components/ui";
import { FIRM } from "@/lib/firm-colors";
import { deadlines as seedDeadlines, isOverdueDeadline, type Deadline } from "@/lib/compliance";
import { addDate, fileDate, loadDates, loadSampleDates, removeDate, type CalendarDate } from "@/lib/dates-store";
import { kycRefreshes, KYC_REFRESH_DAYS } from "@/lib/screening";
import { Approvals, AuditLog, Communications, Records } from "./ComplianceDesk";
import { openCount, useDesk } from "@/lib/desk";
import { MEMBERS } from "@/lib/parties";
import { ActionButton, Card, GhostButton, Kpi, ModuleHeader, ModuleTabs, Pill, Toast, daysUntil, field, fieldLabel, useTab, useToast } from "./kit";

const C = FIRM.compliance;
export type ComplianceTab = "approvals" | "records" | "communications" | "calendar" | "audit";

const RECURRENCE = ["One-off", "Monthly", "Quarterly", "Annual"];

export function ComplianceWorkspace({ tab: initial, startNew = false }: { tab: ComplianceTab; startNew?: boolean }) {
  const [tab, setTab] = useTab<ComplianceTab>(initial);
  const [toast, flash] = useToast();
  const deskState = useDesk();
  // KYC that lapses within 30 days goes on the calendar as a refresh, owned by the relationship manager.
  const kyc: Deadline[] = [
    ...kycRefreshes().map((k) => ({
      id: `kyc-${k.investorId}`,
      title: `KYC refresh — ${k.name}`,
      authority: `KYC expires ${new Date(`${k.expires}T12:00:00Z`).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" })}`,
      entity: "Investor record",
      due: k.expires,
      owner: k.owner,
      status: "In progress" as const,
      recurrence: `Starts ${KYC_REFRESH_DAYS} days before expiry`,
    })),
  ];
  // The calendar: the shared database when signed in to it, otherwise sample dates plus what was added in this browser.
  const live = deskState.mode === "live";
  const [dates, setDates] = useState<CalendarDate[]>(seedDeadlines);
  const [version, setVersion] = useState(0);
  useEffect(() => {
    if (deskState.mode === "connecting") return;
    let on = true;
    void loadDates(live, deskState.me?.userId).then((d) => on && setDates(d));
    return () => {
      on = false;
    };
  }, [live, deskState.mode, deskState.me?.userId, version]);
  const run = async (p: Promise<string | null>, ok: string) => {
    const err = await p;
    flash(err ?? ok);
    setVersion((v) => v + 1);
  };
  const deadlines: CalendarDate[] = [...dates, ...kyc];
  const [adding, setAdding] = useState(startNew);

  const open = deadlines.filter((d) => d.status !== "Filed");
  const months = [...new Set(deadlines.map((d) => d.due.slice(0, 7)))].sort();
  const monthLabel = (m: string) => new Date(`${m}-15T12:00:00Z`).toLocaleDateString("en-US", { month: "long", year: "numeric", timeZone: "UTC" });
  const shownStatus = (d: Deadline) => (isOverdueDeadline(d) ? "Overdue" : d.status);
  const isMine = (id: string) => dates.some((d) => d.id === id && d.mine);

  return (
    <>
      <ModuleHeader color={C} title="Compliance" />
      <ModuleTabs
        color={C}
        tab={tab}
        setTab={setTab}
        tabs={[
          { id: "approvals", label: "Approvals", count: openCount(deskState) },
          { id: "records", label: "Records" },
          { id: "communications", label: "Communications" },
          { id: "calendar", label: "Calendar", count: open.length },
          { id: "audit", label: "Audit log" },
        ]}
      />
      <Toast text={toast} />
      <div className="mt-6 space-y-5">
        {tab === "approvals" && <Approvals color={C} flash={flash} />}
        {tab === "records" && <Records />}
        {tab === "communications" && <Communications flash={flash} />}
        {tab === "audit" && <AuditLog />}
        {tab === "calendar" && (
          <>
            <div className="grid grid-cols-4 gap-4">
              <Kpi label="Overdue" value={open.filter(isOverdueDeadline).length} tone={open.some(isOverdueDeadline) ? "warn" : undefined} />
              <Kpi label="Due in 30 days" value={open.filter((d) => daysUntil(d.due) >= 0 && daysUntil(d.due) <= 30).length} />
              <Kpi label="Later" value={open.filter((d) => daysUntil(d.due) > 30).length} />
              <Kpi label="Filed" value={deadlines.filter((d) => d.status === "Filed").length} />
            </div>

            {adding ? (
              <NewDate
                onCancel={() => setAdding(false)}
                onAdd={(d) => {
                  setAdding(false);
                  void run(
                    addDate(live, d),
                    `${d.title} added for ${new Date(`${d.due}T12:00:00Z`).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" })}`,
                  );
                }}
              />
            ) : (
              <div className="flex items-center justify-between gap-3">
                <p className="text-[12.5px] text-stone-500">
                  Filing deadlines, regulatory dates and anything the team must not miss. A date you add with an owner also appears in that person&apos;s Workflow.
                </p>
                <ActionButton color={C} onClick={() => setAdding(true)}>
                  <Plus size={14} /> Add a date
                </ActionButton>
              </div>
            )}

            {months.map((m) => (
              <div key={m}>
                <div className="mb-2 text-[12px] font-semibold text-stone-500">{monthLabel(m)}</div>
                <Card>
                  <ul className="divide-y divide-stone-100">
                    {deadlines
                      .filter((d) => d.due.startsWith(m))
                      .sort((a, b) => a.due.localeCompare(b.due))
                      .map((d) => {
                        const s = shownStatus(d);
                        return (
                          <li key={d.id} className="flex items-center gap-4 px-5 py-3">
                            <div className="w-12 text-center">
                              <div className="text-[10.5px] text-stone-400">{new Date(`${d.due}T12:00:00Z`).toLocaleDateString("en-US", { month: "short", timeZone: "UTC" })}</div>
                              <div className="num text-[18px] font-semibold leading-none text-ink-900">{Number(d.due.slice(8))}</div>
                            </div>
                            <div className="min-w-0 flex-1">
                              <div className="text-[13.5px] font-semibold text-ink-900">{d.title}</div>
                              <div className="text-[11.5px] text-stone-500">{[d.entity, d.authority, d.recurrence, d.owner].filter(Boolean).join(" · ")}</div>
                            </div>
                            {s !== "Filed" && daysUntil(d.due) >= 0 && <span className="text-[12px] text-stone-500">in {daysUntil(d.due)} days</span>}
                            <Pill tone={s === "Overdue" ? "bad" : s === "Filed" ? "good" : s === "In progress" ? "gold" : "neutral"}>{s}</Pill>
                            {s !== "Filed" && (
                              <GhostButton onClick={() => void run(fileDate(live, d.id, deskState.me?.userId), `${d.title} marked as filed`)}>Mark filed</GhostButton>
                            )}
                            {isMine(d.id) && (
                              <button
                                onClick={() => void run(removeDate(live, d.id), `${d.title} removed`)}
                                aria-label={`Remove ${d.title}`}
                                className="flex h-8 w-8 items-center justify-center rounded-[8px] text-stone-400 hover:bg-stone-100 hover:text-ink-900"
                              >
                                <Trash2 size={14} />
                              </button>
                            )}
                          </li>
                        );
                      })}
                  </ul>
                </Card>
              </div>
            ))}
            <div className="flex items-center gap-3">
              <p className="text-[11.5px] text-stone-500">
                {live
                  ? "Shared with the team. Dates are never deleted: a removed date is kept in the database, off the calendar."
                  : "The dates that came with the platform are samples; confirm real ones with counsel. Dates you add are kept in this browser until you sign in to the database."}
              </p>
              {live && deskState.me?.role === "staff_admin" && (
                <button onClick={() => void run(loadSampleDates(), "Sample dates loaded")} className="ml-auto shrink-0 text-[11.5px] text-stone-400 hover:text-ink-900">
                  Load the sample dates
                </button>
              )}
            </div>
          </>
        )}
      </div>
    </>
  );
}

function NewDate({ onAdd, onCancel }: { onAdd: (d: Deadline) => void; onCancel: () => void }) {
  const [title, setTitle] = useState("");
  const [due, setDue] = useState("");
  const [entity, setEntity] = useState("");
  const [authority, setAuthority] = useState("");
  const [owner, setOwner] = useState("");
  const [recurrence, setRecurrence] = useState(RECURRENCE[0]);
  const ok = title.trim() && /^\d{4}-\d{2}-\d{2}$/.test(due);
  return (
    <Card className="p-5">
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (!ok) return;
          onAdd({
            id: `own-${Date.now().toString(36)}`,
            title: title.trim(),
            due,
            entity: entity.trim(),
            authority: authority.trim(),
            owner: owner.trim(),
            recurrence,
            status: daysUntil(due) < 0 ? "Overdue" : "Upcoming",
          });
        }}
      >
        <div className="mb-4 text-[14px] font-semibold text-ink-900">Add a date</div>
        <div className="grid grid-cols-[2fr_1fr_1fr] gap-3">
          <label>
            <span className={fieldLabel}>What</span>
            <input autoFocus value={title} onChange={(e) => setTitle(e.target.value)} placeholder="e.g. K-1s to investors" className={field} />
          </label>
          <label>
            <span className={fieldLabel}>Date</span>
            <input type="date" value={due} onChange={(e) => setDue(e.target.value)} className={field} />
          </label>
          <label>
            <span className={fieldLabel}>Repeats</span>
            <select value={recurrence} onChange={(e) => setRecurrence(e.target.value)} className={field}>
              {RECURRENCE.map((r) => (
                <option key={r}>{r}</option>
              ))}
            </select>
          </label>
          <label>
            <span className={fieldLabel}>Fund or entity</span>
            <input value={entity} onChange={(e) => setEntity(e.target.value)} placeholder="Optional" className={field} />
          </label>
          <label>
            <span className={fieldLabel}>Authority or source</span>
            <input value={authority} onChange={(e) => setAuthority(e.target.value)} placeholder="e.g. IRS, SEC, LPA" className={field} />
          </label>
          <label>
            <span className={fieldLabel}>Owner</span>
            <input list="cal-owners" value={owner} onChange={(e) => setOwner(e.target.value)} placeholder="Who makes sure it happens" className={field} />
            <datalist id="cal-owners">
              {MEMBERS.filter((m) => m.party === "employee").map((m) => (
                <option key={m.id} value={m.name} />
              ))}
            </datalist>
          </label>
        </div>
        <div className={cx("mt-4 flex gap-2")}>
          <ActionButton color={C} type="submit" disabled={!ok}>
            Add date
          </ActionButton>
          <GhostButton onClick={onCancel}>Cancel</GhostButton>
        </div>
      </form>
    </Card>
  );
}
