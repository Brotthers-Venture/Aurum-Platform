"use client";

import { Fragment, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { Check, ChevronRight, Download, Lock, Search } from "lucide-react";
import { cx } from "@/components/ui";
import { usePreviewRole } from "@/components/admin/PreviewRole";
import { loadChat, type ChatState } from "@/lib/chat-store";
import { personName, type ChatMessage } from "@/lib/chat";
import {
  KIND_LABEL,
  currentStep,
  daysTo,
  decidable,
  desk,
  releasable,
  useDesk,
  withCompliance,
  type DeskItem,
  type DeskKind,
  type DeskState,
  type RecordEntry,
  type Step,
} from "@/lib/desk";
import { auditLog, type AuditEvent } from "@/lib/access";
import { localAudit } from "@/lib/audit-local";
import { supabaseBrowser } from "@/lib/supabase/client";
import { ActionButton, Card, GhostButton, Kpi, Pill, fmtDate, fmtShort, th, td } from "./kit";
import { ScreeningCases, useCases } from "./ScreeningCases";

/* The Compliance desk: Approvals (one queue), Records (what was issued and decided) and Communications (every message kept). */

const late = (iso: string) => daysTo(iso) < 0;

function download(name: string, rows: (string | number)[][]) {
  const csv = rows.map((r) => r.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(",")).join("\n");
  const url = URL.createObjectURL(new Blob([csv], { type: "text/csv" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  URL.revokeObjectURL(url);
}

/** The chain of steps, one mark per step: done, current or still to come. */
export function StepChain({ steps, compact }: { steps: Step[]; compact?: boolean }) {
  return (
    <ol className="flex items-center gap-1" aria-label="Steps">
      {steps.map((s, i) => (
        <li key={s.id} className="flex items-center gap-1" title={`${s.label} — ${s.owner}${s.at ? `, ${fmtShort(s.at)}` : ""}`}>
          {i > 0 && <span className={cx("h-px w-3", s.state === "todo" ? "bg-stone-200" : "bg-stone-400")} />}
          <span
            className={cx(
              "flex h-[18px] items-center justify-center rounded-full text-[10px] font-semibold",
              compact ? "w-[18px]" : "px-2",
              s.state === "done" ? "bg-stone-200 text-stone-600" : s.state === "current" ? "bg-ink-900 text-white" : "border border-stone-200 text-stone-400",
            )}
          >
            {s.state === "done" ? <Check size={11} /> : compact ? i + 1 : s.label}
          </span>
        </li>
      ))}
    </ol>
  );
}

function Due({ iso }: { iso: string }) {
  const d = daysTo(iso);
  return (
    <span className="num whitespace-nowrap">
      <span className="text-ink-900">{fmtShort(iso)}</span>
      <span className={cx("ml-1.5 text-[11px]", d < 0 ? "font-semibold text-[#9A4422]" : "text-stone-500")}>{d < 0 ? `${-d}d late` : d === 0 ? "today" : `${d}d`}</span>
    </span>
  );
}

function Segments<T extends string>({ value, set, items }: { value: T; set: (v: T) => void; items: [T, string, number?][] }) {
  return (
    <div role="group" className="flex rounded-[8px] border border-stone-200 bg-white p-0.5">
      {items.map(([v, label, n]) => (
        <button
          key={v}
          aria-pressed={value === v}
          onClick={() => set(v)}
          className={cx("h-8 rounded-[6px] px-3 text-[12.5px]", value === v ? "bg-stone-100 font-semibold text-ink-900" : "text-stone-500 hover:text-ink-900")}
        >
          {label}
          {n !== undefined && <span className="num ml-1.5 text-stone-500">{n}</span>}
        </button>
      ))}
    </div>
  );
}

/* ───────────────────────── approvals ───────────────────────── */

type Show = "compliance" | "elsewhere" | "decided";

export function Approvals({ color, flash, initialId }: { color: string; flash: (t: string) => void; initialId?: string }) {
  const s = useDesk();
  const preview = usePreviewRole().user.name;
  const me = s.me?.name ?? preview;
  const [show, setShow] = useState<Show>("compliance");
  const [openId, setOpenId] = useState<string | null>(initialId ?? null);
  const lists: Record<Show, DeskItem[]> = {
    compliance: s.items.filter(withCompliance),
    elsewhere: s.items.filter((i) => i.status === "open" && !withCompliance(i)),
    decided: s.items.filter((i) => i.status !== "open"),
  };
  const list = [...lists[show]].sort((a, b) => a.due.localeCompare(b.due));
  const decideN = lists.compliance.filter((i) => i.mode === "decide").length;
  // A name match from investor screening locks that investor's approval until it is cleared here.
  const screeningOpen = useCases().filter((c) => c.status === "Needs review" || c.status === "Awaiting second approver").length;
  return (
    <div className="space-y-5">
      <div className="grid grid-cols-4 gap-4">
        <Kpi label="Waiting for Compliance" value={lists.compliance.length} />
        <Kpi label="Late" value={lists.compliance.filter((i) => late(i.due)).length} tone={lists.compliance.some((i) => late(i.due)) ? "warn" : undefined} />
        <Kpi label="To approve or deny" value={decideN} note="Onboarding and new companies" />
        <Kpi label="To release" value={lists.compliance.length - decideN} note="Calls, NAV, distributions, reports" />
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <Segments
          value={show}
          set={setShow}
          items={[
            ["compliance", "Waiting for Compliance", lists.compliance.length],
            ["elsewhere", "Earlier steps", lists.elsewhere.length],
            ["decided", "Decided", lists.decided.length],
          ]}
        />
        <p className="text-[12px] text-stone-500">Nothing reaches an investor or a registry until it is released or approved here.</p>
        <ModeNote s={s} />
      </div>
      <Card>
        <table className="w-full text-[12.5px]">
          <thead>
            <tr className="border-b border-stone-200">
              <th className={th}>Due</th>
              <th className={th}>Item</th>
              <th className={th}>Fund or client</th>
              <th className={th}>Steps</th>
              <th className={th}>With</th>
              <th className={th} />
            </tr>
          </thead>
          <tbody>
            {list.map((i) => {
              const cur = currentStep(i);
              const on = openId === i.id;
              return (
                <Fragment key={i.id}>
                  <tr onClick={() => setOpenId(on ? null : i.id)} className={cx("cursor-pointer border-b border-stone-100", on ? "bg-stone-50" : "hover:bg-stone-50")}>
                    <td className={td}>
                      <Due iso={i.due} />
                    </td>
                    <td className={td}>
                      <div className="text-[11px] text-stone-500">{KIND_LABEL[i.kind]}</div>
                      <div className="font-semibold text-ink-900">{i.title}</div>
                    </td>
                    <td className={cx(td, "text-stone-600")}>
                      {i.subject}
                      {i.client && i.client !== i.subject && <span className="text-stone-400"> · {i.client}</span>}
                    </td>
                    <td className={td}>
                      <StepChain steps={i.steps} compact />
                    </td>
                    <td className={cx(td, "text-stone-600")}>
                      {i.status === "open" ? (
                        <>
                          {cur?.owner}
                          <div className="text-[11px] text-stone-400">{cur?.label}</div>
                        </>
                      ) : (
                        <Pill tone={i.status === "denied" ? "bad" : i.status === "returned" ? "warn" : "good"}>
                          {i.status === "released" ? "Released" : i.status === "approved" ? "Approved" : i.status === "denied" ? "Denied" : "Returned"}
                        </Pill>
                      )}
                    </td>
                    <td className={cx(td, "text-right")}>
                      <ChevronRight size={14} className={cx("inline text-stone-400 transition-transform", on && "rotate-90")} />
                    </td>
                  </tr>
                  {on && (
                    <tr className="border-b border-stone-200 bg-stone-50">
                      <td colSpan={6} className="px-5 pb-5 pt-1">
                        <Detail item={i} me={me} color={color} flash={flash} />
                      </td>
                    </tr>
                  )}
                </Fragment>
              );
            })}
            {!list.length && (
              <tr>
                <td colSpan={6} className="px-5 py-10 text-center text-stone-500">
                  {show === "compliance" ? "Nothing is waiting for Compliance." : "Nothing here."}
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </Card>
      {show === "compliance" && screeningOpen > 0 && (
        <div id="screening" className="pt-2">
          <ScreeningCases flash={flash} />
        </div>
      )}
      {(s.mode !== "live" || s.me?.role === "staff_admin") && (
        <div className="flex justify-end">
          <button
            onClick={async () => {
              const err = await desk.reset();
              flash(err ?? (s.mode === "live" ? "Sample queue loaded into the database" : "Sample queue restored"));
            }}
            className="text-[11.5px] text-stone-400 hover:text-ink-900"
          >
            {s.mode === "live" ? "Load the sample queue into the database" : "Restore the sample queue"}
          </button>
        </div>
      )}
    </div>
  );
}

function StepList({ steps }: { steps: Step[] }) {
  return (
    <ol className="space-y-2">
      {steps.map((s, n) => (
        <li key={s.id} className="flex gap-3">
          <span
            className={cx(
              "mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-[10.5px] font-semibold",
              s.state === "done" ? "bg-stone-200 text-stone-600" : s.state === "current" ? "bg-ink-900 text-white" : "border border-stone-300 text-stone-400",
            )}
          >
            {s.state === "done" ? <Check size={11} /> : n + 1}
          </span>
          <div className="min-w-0">
            <div className={cx("text-[12.5px]", s.state === "todo" ? "text-stone-500" : "font-semibold text-ink-900")}>{s.label}</div>
            <div className="text-[11.5px] text-stone-500">
              {s.owner}
              {s.org && <span className="text-stone-400"> · {s.org}</span>}
              {s.at && <span> · {fmtDate(s.at)}</span>}
              {s.state === "current" && <span className="font-semibold text-ink-900"> · now</span>}
            </div>
            {s.note && <div className="mt-0.5 text-[11.5px] text-stone-600">“{s.note}”</div>}
          </div>
        </li>
      ))}
    </ol>
  );
}

function Detail({ item: i, me, color, flash }: { item: DeskItem; me: string; color: string; flash: (t: string) => void }) {
  const [reason, setReason] = useState("");
  const [asking, setAsking] = useState<null | "deny" | "return">(null);
  const cur = currentStep(i);
  return (
    <div className="grid grid-cols-[1fr_1fr_1.2fr] gap-6 pt-3">
      <div>
        <div className="mb-2 text-[11px] font-semibold text-stone-500">Steps</div>
        <StepList steps={i.steps} />
      </div>
      <div className="space-y-3 text-[12.5px]">
        <div>
          <div className="mb-1 text-[11px] font-semibold text-stone-500">{i.mode === "release" ? "Goes out on release" : "The decision covers"}</div>
          <ul className="space-y-0.5 text-ink-900">
            {i.documents.map((d) => (
              <li key={d}>{d}</li>
            ))}
          </ul>
        </div>
        {i.recipients && (
          <div>
            <div className="mb-1 text-[11px] font-semibold text-stone-500">Recipients</div>
            <div className="text-ink-900">{i.recipients}</div>
          </div>
        )}
        <Link href={i.href} className="inline-block text-[12.5px] font-semibold text-ink-900 underline decoration-stone-300 underline-offset-2 hover:decoration-ink-900">
          Open the {KIND_LABEL[i.kind].toLowerCase()}
        </Link>
        {i.decision?.note && (
          <div className="text-[12px] text-stone-600">
            Last note: “{i.decision.note}” — {i.decision.by}
          </div>
        )}
      </div>
      <div className="rounded-[10px] border border-stone-200 bg-white p-4">
        {i.status !== "open" ? (
          <p className="text-[12.5px] text-stone-600">
            {i.status === "released" ? "Released" : i.status === "approved" ? "Approved" : "Denied"} by {i.decision?.by} on {fmtDate(i.decision?.at ?? "")}. It is filed in Records.
          </p>
        ) : !(releasable(i) || decidable(i)) ? (
          <p className="text-[12.5px] leading-relaxed text-stone-600">
            With <span className="font-semibold text-ink-900">{cur?.owner}</span> for {cur?.label.toLowerCase()}. It comes to Compliance once the steps before it are done;{" "}
            {cur?.owner} sees it in Workflow.
          </p>
        ) : asking ? (
          <div className="space-y-2">
            <label className="block text-[12px] font-semibold text-ink-900" htmlFor={`why-${i.id}`}>
              {asking === "deny" ? "Reason, shown to the applicant" : "What needs to change, shown to the preparer"}
            </label>
            <textarea
              id={`why-${i.id}`}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              rows={3}
              className="w-full rounded-[8px] border border-stone-300 p-2 text-[12.5px] focus:border-ink-900 focus:outline-none"
            />
            <div className="flex gap-2">
              <ActionButton
                color="#9A4422"
                disabled={!reason.trim()}
                onClick={async () => {
                  const err = asking === "deny" ? await desk.decide(i.id, me, false, reason.trim()) : await desk.returnItem(i.id, me, reason.trim());
                  flash(err ?? (asking === "deny" ? `${i.title} denied` : `${i.title} returned to ${i.steps[0].owner}`));
                }}
              >
                {asking === "deny" ? "Deny" : "Return"}
              </ActionButton>
              <GhostButton onClick={() => setAsking(null)}>Cancel</GhostButton>
            </div>
          </div>
        ) : (
          <div className="space-y-3">
            <p className="text-[12.5px] leading-relaxed text-stone-600">
              {i.mode === "release"
                ? "Every earlier step is done. Releasing sends it to the recipients and files it in Records with its approvals."
                : "The file is complete. Approving files the decision in Records; denying sends your reason to the applicant."}
            </p>
            <div className="flex gap-2">
              {i.mode === "release" ? (
                <>
                  <ActionButton
                    color={color}
                    onClick={async () => {
                      const err = await desk.release(i.id, me);
                      flash(err ?? `${i.title} released and filed in Records`);
                    }}
                  >
                    Release
                  </ActionButton>
                  <GhostButton onClick={() => setAsking("return")}>Return</GhostButton>
                </>
              ) : (
                <>
                  <ActionButton
                    color={color}
                    onClick={async () => {
                      const err = await desk.decide(i.id, me, true);
                      flash(err ?? `${i.title} approved and filed in Records`);
                    }}
                  >
                    Approve
                  </ActionButton>
                  <GhostButton onClick={() => setAsking("deny")}>Deny</GhostButton>
                </>
              )}
            </div>
            <p className="text-[11px] text-stone-400">Recorded as {me}.</p>
          </div>
        )}
      </div>
    </div>
  );
}

/* ───────────────────────── records ───────────────────────── */

export function Records() {
  const s = useDesk();
  const [q, setQ] = useState("");
  const [kind, setKind] = useState<DeskKind | "all">("all");
  const [openId, setOpenId] = useState<string | null>(null);
  const list = s.records.filter((r) => (kind === "all" || r.kind === kind) && (!q || `${r.title} ${r.subject} ${r.client}`.toLowerCase().includes(q.toLowerCase())));
  const trail = (r: RecordEntry) => r.steps.filter((x) => x.state === "done");
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative">
          <Search size={13} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-stone-400" />
          <input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Search records"
            className="h-9 w-[240px] rounded-[8px] border border-stone-200 bg-white pl-8 pr-2 text-[12.5px] focus:border-ink-900 focus:outline-none"
          />
        </div>
        <select
          value={kind}
          onChange={(e) => setKind(e.target.value as DeskKind | "all")}
          className="h-9 rounded-[8px] border border-stone-200 bg-white px-2 text-[12.5px] text-ink-900"
        >
          <option value="all">All records</option>
          {(Object.keys(KIND_LABEL) as DeskKind[]).map((k) => (
            <option key={k} value={k}>
              {KIND_LABEL[k]}
            </option>
          ))}
        </select>
        <span className="text-[12px] text-stone-500">{list.length} records · kept unchanged</span>
        <span className="ml-auto" />
        <GhostButton
          onClick={() =>
            download("compliance-records.csv", [
              ["Date", "Outcome", "Type", "Item", "Fund or client", "Sponsor or client", "Approvals", "Documents", "Note"],
              ...list.map((r) => [
                r.at.slice(0, 10),
                r.outcome,
                KIND_LABEL[r.kind],
                r.title,
                r.subject,
                r.client,
                trail(r)
                  .map((x) => `${x.label}: ${x.owner} ${x.at?.slice(0, 10) ?? ""}`)
                  .join("; "),
                r.documents.join("; "),
                r.note ?? "",
              ]),
            ])
          }
        >
          <Download size={13} /> Export
        </GhostButton>
      </div>
      <Card>
        <table className="w-full text-[12.5px]">
          <thead>
            <tr className="border-b border-stone-200">
              <th className={th}>Date</th>
              <th className={th}>Outcome</th>
              <th className={th}>Item</th>
              <th className={th}>Fund or client</th>
              <th className={th}>Approved by</th>
            </tr>
          </thead>
          <tbody>
            {list.map((r) => {
              const on = openId === r.id;
              return (
                <Fragment key={r.id}>
                  <tr onClick={() => setOpenId(on ? null : r.id)} className={cx("cursor-pointer border-b border-stone-100", on ? "bg-stone-50" : "hover:bg-stone-50")}>
                    <td className={cx(td, "num whitespace-nowrap")}>{fmtDate(r.at)}</td>
                    <td className={td}>
                      <Pill tone={r.outcome === "Denied" ? "bad" : r.outcome === "Approved" ? "good" : "info"}>{r.outcome}</Pill>
                    </td>
                    <td className={td}>
                      <div className="text-[11px] text-stone-500">{KIND_LABEL[r.kind]}</div>
                      <div className="font-semibold text-ink-900">{r.title}</div>
                    </td>
                    <td className={cx(td, "text-stone-600")}>
                      {r.subject}
                      {r.client && r.client !== r.subject && <span className="text-stone-400"> · {r.client}</span>}
                    </td>
                    <td className={cx(td, "text-stone-600")}>
                      {[...new Set(trail(r).map((x) => x.owner))].join(", ")}
                      {r.sample && <span className="ml-1.5 text-[10.5px] text-stone-400">sample history</span>}
                    </td>
                  </tr>
                  {on && (
                    <tr className="border-b border-stone-200 bg-stone-50">
                      <td colSpan={5} className="px-5 pb-5 pt-3">
                        <div className="grid grid-cols-[1fr_1fr] gap-6">
                          <StepList steps={r.steps} />
                          <div className="space-y-3 text-[12.5px]">
                            <div>
                              <div className="mb-1 text-[11px] font-semibold text-stone-500">Documents</div>
                              <ul className="text-ink-900">
                                {r.documents.map((d) => (
                                  <li key={d}>{d}</li>
                                ))}
                              </ul>
                            </div>
                            {r.recipients && <div className="text-stone-600">Sent to: {r.recipients}</div>}
                            {r.note && <div className="text-stone-600">Reason: “{r.note}”</div>}
                            <p className="text-[11.5px] text-stone-400">Who opened each document is tracked once delivery runs through the database.</p>
                            <Link href={r.href} className="inline-block font-semibold text-ink-900 underline decoration-stone-300 underline-offset-2">
                              Open the source record
                            </Link>
                          </div>
                        </div>
                      </td>
                    </tr>
                  )}
                </Fragment>
              );
            })}
            {!list.length && (
              <tr>
                <td colSpan={5} className="px-5 py-10 text-center text-stone-500">
                  No records match.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </Card>
    </div>
  );
}

/* ───────────────────────── communications ───────────────────────── */

type Group = { id: string; name: string; kind: "Channel" | "Matter" | "Direct"; archived?: boolean; external?: boolean; messages: ChatMessage[] };

export function Communications({ flash }: { flash: (t: string) => void }) {
  const desk_ = useDesk();
  const [chat, setChat] = useState<ChatState | null>(null);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- the conversations live in this browser until the database is connected
    setChat(loadChat());
  }, []);
  const [q, setQ] = useState("");
  const [openId, setOpenId] = useState<string | null>(null);
  const groups = useMemo<Group[]>(() => {
    if (!chat) return [];
    const by = (id: string) => chat.messages.filter((m) => m.where === id && m.kind === "message").sort((a, b) => a.at.localeCompare(b.at));
    return [
      ...chat.channels.map((c) => ({ id: c.id, name: `#${c.name}`, kind: "Channel" as const, archived: c.archived, external: c.external, messages: by(c.id) })),
      ...chat.matters.map((m) => ({ id: m.id, name: `${m.ref} ${m.title}`, kind: "Matter" as const, messages: by(m.id) })),
      ...chat.directs.map((d) => ({ id: d.id, name: d.name ?? d.members.map(personName).join(", "), kind: "Direct" as const, messages: by(d.id) })),
    ].filter((g) => g.messages.length);
  }, [chat]);
  const list = groups.filter((g) => !q || g.name.toLowerCase().includes(q.toLowerCase()) || g.messages.some((m) => m.body.toLowerCase().includes(q.toLowerCase())));
  const open = groups.find((g) => g.id === openId);
  const edits = (g: Group) => g.messages.filter((m) => m.edits?.length).length;
  return (
    <div className="space-y-4">
      <p className="max-w-[760px] text-[12.5px] leading-relaxed text-stone-600">
        Every message sent in Concourse, filed by conversation. Nothing is deleted; an edited message keeps its earlier versions. A legal hold keeps a conversation exactly as it is
        until the hold is lifted.
      </p>
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative">
          <Search size={13} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-stone-400" />
          <input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Search conversations and messages"
            className="h-9 w-[300px] rounded-[8px] border border-stone-200 bg-white pl-8 pr-2 text-[12.5px] focus:border-ink-900 focus:outline-none"
          />
        </div>
        <span className="text-[12px] text-stone-500">
          {list.length} conversations · {list.reduce((a, g) => a + g.messages.length, 0)} messages
        </span>
      </div>
      <div className="grid grid-cols-[minmax(0,1fr)_minmax(0,1.25fr)] gap-4">
        <Card className="max-h-[640px] overflow-y-auto">
          <ul className="divide-y divide-stone-100">
            {list.map((g) => (
              <li key={g.id}>
                <button
                  onClick={() => setOpenId(g.id)}
                  className={cx("flex w-full items-center gap-3 px-4 py-2.5 text-left", openId === g.id ? "bg-stone-50" : "hover:bg-stone-50")}
                >
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-[12.5px] font-semibold text-ink-900">{g.name}</div>
                    <div className="text-[11px] text-stone-500">
                      {g.kind}
                      {g.external && " · with clients"}
                      {g.archived && " · archived"} · {g.messages.length} {g.messages.length === 1 ? "message" : "messages"}
                      {edits(g) > 0 && ` · ${edits(g)} edited`}
                    </div>
                  </div>
                  {desk_.holds.includes(g.id) && (
                    <span className="flex items-center gap-1 text-[11px] font-semibold text-[#9A4422]">
                      <Lock size={11} /> Hold
                    </span>
                  )}
                  <span className="num text-[11px] text-stone-400">{fmtShort(g.messages[g.messages.length - 1].at)}</span>
                </button>
              </li>
            ))}
          </ul>
        </Card>
        <Card className="min-h-[300px]">
          {open ? (
            <div>
              <div className="flex items-center gap-2 border-b border-stone-200 px-4 py-3">
                <div className="min-w-0 flex-1">
                  <div className="truncate text-[13px] font-semibold text-ink-900">{open.name}</div>
                  <div className="text-[11px] text-stone-500">
                    {fmtDate(open.messages[0].at)} to {fmtDate(open.messages[open.messages.length - 1].at)}
                  </div>
                </div>
                <GhostButton
                  onClick={async () => {
                    const was = desk_.holds.includes(open.id);
                    const err = await desk.toggleHold(open.id);
                    flash(err ?? (was ? "Legal hold lifted" : "Legal hold placed"));
                  }}
                >
                  <Lock size={13} /> {desk_.holds.includes(open.id) ? "Lift hold" : "Legal hold"}
                </GhostButton>
                <GhostButton
                  onClick={() =>
                    download(`${open.name.replace(/[^\w-]+/g, "-")}.csv`, [
                      ["Sent", "From", "Message", "Edited", "Earlier versions"],
                      ...open.messages.map((m) => [m.at, personName(m.author), m.body, m.editedAt ?? "", (m.edits ?? []).map((e) => `${e.at}: ${e.body}`).join(" | ")]),
                    ])
                  }
                >
                  <Download size={13} /> Export
                </GhostButton>
              </div>
              <ol className="max-h-[560px] divide-y divide-stone-100 overflow-y-auto">
                {open.messages.map((m) => (
                  <li key={m.id} className="px-4 py-2.5">
                    <div className="flex items-baseline gap-2 text-[11.5px]">
                      <span className="font-semibold text-ink-900">{personName(m.author)}</span>
                      <span className="num text-stone-400">
                        {fmtDate(m.at)} {m.at.slice(11, 16)}
                      </span>
                      {m.internal && <span className="text-stone-400">internal note</span>}
                    </div>
                    <p className="mt-0.5 whitespace-pre-wrap text-[12.5px] leading-relaxed text-stone-700">{m.body}</p>
                    {m.edits?.map((e) => (
                      <p key={e.at} className="mt-1 border-l-2 border-stone-200 pl-2 text-[11.5px] text-stone-500">
                        Earlier version, {fmtDate(e.at)}: {e.body}
                      </p>
                    ))}
                  </li>
                ))}
              </ol>
            </div>
          ) : (
            <div className="flex h-full min-h-[300px] items-center justify-center px-6 text-center text-[12.5px] text-stone-500">
              Choose a conversation to read its full record.
            </div>
          )}
        </Card>
      </div>
    </div>
  );
}

/** Where this queue lives: the shared database, or this browser (demo). */
export function ModeNote({ s }: { s: DeskState }) {
  if (s.mode === "connecting") return null;
  return s.mode === "live" ? (
    <span className="ml-auto text-[11.5px] text-stone-500">
      Shared database · signed in as <span className="font-semibold text-ink-900">{s.me?.name}</span>
    </span>
  ) : (
    <span className="ml-auto text-[11.5px] text-stone-400" title={s.reason}>
      Demo data in this browser{s.reason ? ` · ${s.reason}` : ""}
    </span>
  );
}

/* ───────────────────────── audit log ───────────────────────── */

type AuditRow = { id: number; at: string; action: string; object_type: string; object_id: string | null; detail: Record<string, unknown> | null; user_id: string | null };

/** Who did what. Append-only: nothing here can be edited or deleted. */
export function AuditLog() {
  const s = useDesk();
  const [rows, setRows] = useState<AuditEvent[] | null>(null);
  useEffect(() => {
    if (s.mode === "connecting") return;
    if (s.mode === "live") {
      const sb = supabaseBrowser()!;
      void sb
        .from("audit_log")
        .select("*")
        .order("id", { ascending: false })
        .limit(500)
        .then(async ({ data }) => {
          const list = (data ?? []) as AuditRow[];
          const ids = [...new Set(list.map((r) => r.user_id).filter(Boolean))] as string[];
          const { data: people } = ids.length ? await sb.from("profiles").select("user_id, full_name").in("user_id", ids) : { data: [] };
          const name = new Map((people ?? []).map((p) => [p.user_id as string, p.full_name as string]));
          const title = new Map(s.items.map((i) => [i.id, `${KIND_LABEL[i.kind]} · ${i.title} · ${i.subject}`]));
          setRows(
            list.map((r) => ({
              at: r.at.slice(0, 19),
              user: (r.user_id && name.get(r.user_id)) || "Someone without a profile",
              action: r.action,
              object: (r.object_id && title.get(r.object_id)) || [r.object_type, r.object_id].filter(Boolean).join(" "),
              ip: "",
            })),
          );
        });
    } else {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- this browser's entries join the sample log
      setRows([...localAudit()].reverse().concat(auditLog));
    }
  }, [s.mode, s.items]);
  const [q, setQ] = useState("");
  const list = (rows ?? []).filter((e) => !q || `${e.user} ${e.action} ${e.object}`.toLowerCase().includes(q.toLowerCase()));
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative">
          <Search size={13} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-stone-400" />
          <input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Search people, actions, records"
            className="h-9 w-[280px] rounded-[8px] border border-stone-200 bg-white pl-8 pr-2 text-[12.5px] focus:border-ink-900 focus:outline-none"
          />
        </div>
        <span className="text-[12px] text-stone-500">{list.length} entries · append-only</span>
        <ModeNote s={s} />
        <GhostButton onClick={() => download("audit-log.csv", [["When", "Who", "Action", "Record", "IP"], ...list.map((e) => [e.at, e.user, e.action, e.object, e.ip])])}>
          <Download size={13} /> Export
        </GhostButton>
      </div>
      <Card>
        <table className="w-full text-[12.5px]">
          <thead>
            <tr className="border-b border-stone-200">
              {["When", "Who", "Action", "Record", "IP"].map((h) => (
                <th key={h} className={th}>
                  {h}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {list.map((e, i) => (
              <tr key={i} className="border-b border-stone-100 last:border-0">
                <td className={cx(td, "num whitespace-nowrap text-stone-600")}>{e.at.replace("T", " ").slice(0, 16)}</td>
                <td className={cx(td, "font-medium text-ink-900")}>{e.user}</td>
                <td className={cx(td, "text-stone-600")}>{e.action}</td>
                <td className={cx(td, "text-stone-600")}>{e.object}</td>
                <td className={cx(td, "num text-[11.5px] text-stone-500")}>{e.ip}</td>
              </tr>
            ))}
            {rows && !list.length && (
              <tr>
                <td colSpan={5} className="px-5 py-10 text-center text-stone-500">
                  No entries.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </Card>
    </div>
  );
}
