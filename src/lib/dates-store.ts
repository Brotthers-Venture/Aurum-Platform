"use client";

/**
 * The Compliance calendar, wherever it lives: the shared database when the visit is live, otherwise this browser
 * (sample dates plus what was added here).
 */
import { supabaseBrowser } from "@/lib/supabase/client";
import { calendarDates, deadlines as samples, readSavedDates, writeSavedDates, type Deadline } from "@/lib/compliance";

type Row = {
  id: string;
  title: string;
  due: string;
  entity: string;
  authority: string;
  owner: string;
  recurrence: string;
  status: Deadline["status"];
  created_by: string | null;
  sample: boolean;
};
export type CalendarDate = Deadline & { mine?: boolean };

export async function loadDates(live: boolean, userId?: string): Promise<CalendarDate[]> {
  if (!live) {
    const saved = readSavedDates();
    return calendarDates(samples, saved).map((d) => ({ ...d, mine: saved.added.some((x) => x.id === d.id) }));
  }
  const { data } = await supabaseBrowser()!.from("compliance_dates").select("*").eq("removed", false).order("due");
  return ((data ?? []) as Row[]).map((r) => ({
    id: r.id,
    title: r.title,
    due: r.due,
    entity: r.entity,
    authority: r.authority,
    owner: r.owner,
    recurrence: r.recurrence,
    status: r.status,
    mine: !r.sample && r.created_by === userId,
  }));
}

export async function addDate(live: boolean, d: Deadline): Promise<string | null> {
  if (!live) {
    const s = readSavedDates();
    writeSavedDates({ ...s, added: [...s.added, d] });
    return null;
  }
  const { error } = await supabaseBrowser()!
    .from("compliance_dates")
    .insert({ title: d.title, due: d.due, entity: d.entity, authority: d.authority, owner: d.owner, recurrence: d.recurrence, status: d.status });
  return error?.message ?? null;
}

export async function fileDate(live: boolean, id: string, userId?: string): Promise<string | null> {
  if (!live) {
    const s = readSavedDates();
    writeSavedDates({ ...s, filed: [...s.filed, id] });
    return null;
  }
  const { error } = await supabaseBrowser()!.from("compliance_dates").update({ status: "Filed", filed_by: userId, filed_at: new Date().toISOString() }).eq("id", id);
  return error?.message ?? null;
}

/** Dates are never deleted: in the database they are taken off the calendar and kept. */
export async function removeDate(live: boolean, id: string): Promise<string | null> {
  if (!live) {
    const s = readSavedDates();
    writeSavedDates({ ...s, added: s.added.filter((x) => x.id !== id) });
    return null;
  }
  const { error } = await supabaseBrowser()!.from("compliance_dates").update({ removed: true }).eq("id", id);
  return error?.message ?? null;
}

/** Puts the sample deadlines into the database once (administrator). */
export async function loadSampleDates(): Promise<string | null> {
  const sb = supabaseBrowser()!;
  const { count } = await sb.from("compliance_dates").select("id", { count: "exact", head: true }).eq("sample", true);
  if (count) return null;
  const { error } = await sb
    .from("compliance_dates")
    .insert(
      samples.map((d) => ({ title: d.title, due: d.due, entity: d.entity, authority: d.authority, owner: d.owner, recurrence: d.recurrence, status: d.status, sample: true })),
    );
  return error?.message ?? null;
}
