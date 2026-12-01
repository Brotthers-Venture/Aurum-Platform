"use client";

/**
 * Workflow plans, wherever they live: the shared database when the visit is live, otherwise this browser.
 * The project manager saves whole plans; a task's owner saves only their own task's status, updates and files.
 */
import { supabaseBrowser } from "@/lib/supabase/client";
import { loadPlans, planFolders as seedFolders, plans as seedPlans, savePlans, type Plan, type PlanFolder, type PlanRow } from "@/lib/plans";

export type PlanData = { plans: Plan[]; folders: PlanFolder[] };
/** where the plans were loaded from: true for the shared database */
export type Loaded = PlanData & { shared: boolean };

export async function loadPlanData(live: boolean): Promise<Loaded> {
  const local = () => ({ ...(loadPlans() ?? { plans: seedPlans, folders: seedFolders }), shared: false });
  if (!live) return local();
  const sb = supabaseBrowser()!;
  const [f, p] = await Promise.all([sb.from("plan_folders").select("*"), sb.from("plans").select("*").order("name")]);
  // The plans update hasn't been run yet: keep working on this browser's copy.
  if (p.error || f.error) return local();
  return {
    shared: true,
    folders: (f.data ?? []).map((r) => ({ id: r.id, name: r.name, solution: r.solution, parent: r.parent })),
    plans: (p.data ?? []).map((r) => ({ id: r.id, solution: r.solution, folder: r.folder, name: r.name, vehicle: r.vehicle, owner: r.owner, parties: r.parties, rows: r.rows })),
  };
}

const planRow = (p: Plan) => ({
  id: p.id,
  solution: p.solution,
  folder: p.folder,
  name: p.name,
  vehicle: p.vehicle,
  owner: p.owner,
  parties: p.parties,
  rows: p.rows,
  updated_at: new Date().toISOString(),
});

/** The project manager's save: what changed between two versions of the board. */
export async function saveBoard(live: boolean, before: PlanData, after: PlanData): Promise<string | null> {
  if (!live) {
    savePlans(after);
    return null;
  }
  const sb = supabaseBrowser()!;
  const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
  const folders = after.folders.filter(
    (f) =>
      !same(
        f,
        before.folders.find((x) => x.id === f.id),
      ),
  );
  const plans = after.plans.filter(
    (p) =>
      !same(
        p,
        before.plans.find((x) => x.id === p.id),
      ),
  );
  const goneFolders = before.folders.filter((f) => !after.folders.some((x) => x.id === f.id)).map((f) => f.id);
  const gonePlans = before.plans.filter((p) => !after.plans.some((x) => x.id === p.id)).map((p) => p.id);
  // Parents before children, so a new subfolder finds its parent.
  const ordered = [...folders].sort((a, b) => (a.parent ? 1 : 0) - (b.parent ? 1 : 0));
  for (const f of ordered) {
    const { error } = await sb.from("plan_folders").upsert({ id: f.id, name: f.name, solution: f.solution, parent: f.parent });
    if (error) return error.message;
  }
  if (plans.length) {
    const { error } = await sb.from("plans").upsert(plans.map(planRow));
    if (error) return error.message;
  }
  if (gonePlans.length) {
    const { error } = await sb.from("plans").delete().in("id", gonePlans);
    if (error) return error.message;
  }
  if (goneFolders.length) {
    const { error } = await sb.from("plan_folders").delete().in("id", goneFolders);
    if (error) return error.message;
  }
  return null;
}

/** A task owner's save: status, a new update (comment) and new files on their own tasks. */
export async function saveOwnTasks(live: boolean, before: Plan, rows: PlanRow[], after: PlanData): Promise<string | null> {
  if (!live) {
    savePlans(after);
    return null;
  }
  const sb = supabaseBrowser()!;
  for (const r of rows) {
    const old = before.rows.find((x) => x.id === r.id);
    if (!old || JSON.stringify(old) === JSON.stringify(r)) continue;
    const comment = (r.comments?.length ?? 0) > (old.comments?.length ?? 0) ? r.comments![0].text : null;
    const files = (r.files ?? []).filter((f) => !(old.files ?? []).includes(f));
    const { error } = await sb.rpc("plan_update_task", {
      p_plan: before.id,
      p_row: r.id,
      p_status: r.status !== old.status ? r.status : null,
      p_comment: comment,
      p_files: files.length ? files : null,
    });
    if (error) return error.message;
  }
  return null;
}

/** Puts the sample plans and folders into an empty database (project manager). */
export async function loadSamplePlans(): Promise<string | null> {
  return saveBoard(true, { plans: [], folders: [] }, { plans: seedPlans, folders: seedFolders });
}
