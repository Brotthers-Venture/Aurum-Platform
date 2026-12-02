"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { Plus } from "lucide-react";
import { useDesk } from "@/lib/desk";
import { usePreviewRole } from "@/components/admin/PreviewRole";
import { createOrg, listPeople, setPerson, useOrgs, type Person } from "@/lib/orgs-store";
import { ActionButton, Card, GhostButton, ModuleHeader, Pill, Toast, field, fieldLabel, th, td, useToast } from "@/components/firm/kit";
import { cx } from "@/components/ui";

/* People: everyone with an account, and who they are on the platform. Accounts are created in Supabase
   (Authentication → Users → Add user); here the platform administrator sets each person's role, organisation and access. */

const KINDS: { id: string; label: string; role: string; party: string; note: string }[] = [
  { id: "admin", label: "Platform administrator", role: "staff_admin", party: "employee", note: "Everything, including people and project management" },
  { id: "cco", label: "Compliance", role: "staff_compliance", party: "employee", note: "Releases and decisions" },
  { id: "accounting", label: "Accountant", role: "staff_accounting", party: "employee", note: "Prepares calls, NAV, distributions" },
  { id: "operations", label: "Operations / reviewer", role: "staff_operations", party: "employee", note: "Second review" },
  { id: "gp", label: "GP signatory", role: "gp_signatory", party: "gp", note: "Their GP's workspace and approvals" },
  { id: "lp", label: "Investor", role: "investor_signatory", party: "lp", note: "The investor portal" },
  { id: "tenant", label: "Tenant team", role: "tenant_member", party: "tenant", note: "The tenant's console, in its brand" },
  { id: "client", label: "Client (family)", role: "client_member", party: "client", note: "The client portal" },
];
const kindOf = (p: Person) => KINDS.find((k) => k.role === p.role)?.id ?? "";

const ROOMS: [string, string][] = [
  ["fund", "Fund"],
  ["corporate", "Corporate"],
  ["multi-family", "Multi-Family Office"],
  ["offering", "Offering"],
  ["communication", "Concourse"],
  ["compliance", "Compliance"],
  ["pmo", "Workflow"],
  ["sales", "Sales"],
  ["dataroom", "Data rooms"],
  ["billing", "Treasury"],
];

export function PeopleDesk() {
  const mode = useDesk().mode;
  const admin = usePreviewRole().signedIn?.role === "platform_admin";
  const [people, setPeople] = useState<Person[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [version, setVersion] = useState(0);
  const [editing, setEditing] = useState<string | null>(null);
  const [toast, flash] = useToast();
  const orgs = useOrgs(mode === "live");
  useEffect(() => {
    if (mode !== "live" || !admin) return;
    let on = true;
    void listPeople().then((r) => {
      if (!on) return;
      setPeople(r.people);
      setError(r.error ?? null);
    });
    return () => {
      on = false;
    };
  }, [mode, admin, version]);

  if (mode === "connecting") return <div className="min-h-[40vh]" />;
  if (mode !== "live" || !admin)
    return (
      <div className="space-y-4">
        <ModuleHeader title="People" />
        <Card className="px-6 py-10 text-center text-[13px] text-stone-600">Only the platform administrator, signed in to the database, manages people.</Card>
      </div>
    );
  const orgName = (id: string | null) => (id === "aurum" ? "Aurum" : (orgs?.find((o) => o.id === id)?.name ?? id ?? "—"));
  return (
    <div className="space-y-5">
      <Toast text={toast} />
      <ModuleHeader title="People" />
      <p className="max-w-[760px] text-[13px] leading-relaxed text-stone-600">
        Everyone with an account. To add someone, create their account in Supabase → Authentication → Users → Add user (email and a password, Auto Confirm ticked). They appear
        here; choose who they are and save.
      </p>
      {error && <Card className="px-5 py-4 text-[12.5px] text-[#9A4422]">{error}</Card>}
      <Card>
        <table className="w-full text-[12.5px]">
          <thead>
            <tr className="border-b border-stone-200">
              {["Person", "Role", "Organisation", "Access", ""].map((h) => (
                <th key={h} className={th}>
                  {h}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {(people ?? []).map((p) =>
              editing === p.user_id ? (
                <tr key={p.user_id} className="border-b border-stone-100 bg-stone-50">
                  <td colSpan={5} className="px-5 py-4">
                    <EditPerson
                      p={p}
                      orgs={orgs ?? []}
                      onCancel={() => setEditing(null)}
                      onSaved={(msg) => {
                        setEditing(null);
                        flash(msg);
                        setVersion((v) => v + 1);
                      }}
                    />
                  </td>
                </tr>
              ) : (
                <tr key={p.user_id} className="border-b border-stone-100 last:border-0">
                  <td className={td}>
                    <div className="font-semibold text-ink-900">{p.full_name ?? "Not set up yet"}</div>
                    <div className="text-[11.5px] text-stone-500">{p.email}</div>
                  </td>
                  <td className={td}>{p.role ? (KINDS.find((k) => k.role === p.role)?.label ?? p.role) : <Pill tone="warn">No access</Pill>}</td>
                  <td className={cx(td, "text-stone-600")}>
                    {orgName(p.org)}
                    {p.tenant_id && <span className="text-stone-400"> · client of {orgName(p.tenant_id)}</span>}
                  </td>
                  <td className={cx(td, "text-stone-600")}>
                    {p.hexas?.length ? p.hexas.map((h) => ROOMS.find((r) => r[0] === h)?.[1] ?? h).join(", ") : p.role ? "Defaults for their role" : "—"}
                  </td>
                  <td className={cx(td, "text-right")}>
                    <GhostButton onClick={() => setEditing(p.user_id)}>{p.role ? "Edit" : "Set up"}</GhostButton>
                  </td>
                </tr>
              ),
            )}
          </tbody>
        </table>
      </Card>
    </div>
  );
}

function EditPerson({ p, orgs, onCancel, onSaved }: { p: Person; orgs: { id: string; name: string; kind: string }[]; onCancel: () => void; onSaved: (msg: string) => void }) {
  const [name, setName] = useState(p.full_name ?? "");
  const [title, setTitle] = useState(p.title ?? "");
  const [kind, setKind] = useState(kindOf(p) || "accounting");
  const k = KINDS.find((x) => x.id === kind)!;
  const orgKind = k.party === "gp" ? "gp" : k.party === "tenant" ? "tenant" : k.party === "client" ? "client" : null;
  const choices = orgKind ? orgs.filter((o) => o.kind === orgKind) : [];
  const [org, setOrg] = useState(p.org ?? "");
  const [investor, setInvestor] = useState(p.investor_id ?? "");
  const [custom, setCustom] = useState(!!p.hexas?.length);
  const [rooms, setRooms] = useState<string[]>(p.hexas ?? []);
  const [error, setError] = useState<string | null>(null);
  const employee = k.party === "employee";
  const orgValue = employee ? "aurum" : k.party === "lp" ? org : org;
  const client = orgs.find((o) => o.id === orgValue && o.kind === "client") as { tenant_id?: string | null } | undefined;
  return (
    <form
      className="space-y-4"
      onSubmit={async (e) => {
        e.preventDefault();
        if (!name.trim()) return setError("Enter their name.");
        if (!employee && k.party !== "lp" && !orgValue) return setError("Choose their organisation.");
        const err = await setPerson({
          user_id: p.user_id,
          name: name.trim(),
          role: k.role,
          party: k.party,
          org: orgValue,
          tenant: client?.tenant_id ?? undefined,
          investor: k.party === "lp" ? investor.trim() || undefined : undefined,
          hexas: employee && custom && k.role !== "staff_admin" ? rooms : null,
          title: title.trim() || undefined,
        });
        if (err) return setError(err);
        onSaved(`${name.trim()} saved`);
      }}
    >
      <div className="text-[12px] text-stone-500">{p.email}</div>
      <div className="grid grid-cols-4 gap-3">
        <label>
          <span className={fieldLabel}>Name</span>
          <input className={field} value={name} onChange={(e) => setName(e.target.value)} autoFocus />
        </label>
        <label>
          <span className={fieldLabel}>Title</span>
          <input className={field} value={title} onChange={(e) => setTitle(e.target.value)} placeholder="e.g. Chief Compliance Officer" />
        </label>
        <label>
          <span className={fieldLabel}>Who they are</span>
          <select className={field} value={kind} onChange={(e) => (setKind(e.target.value), setOrg(""))}>
            {KINDS.map((x) => (
              <option key={x.id} value={x.id}>
                {x.label}
              </option>
            ))}
          </select>
          <span className="mt-1 block text-[11px] text-stone-500">{k.note}</span>
        </label>
        {employee ? (
          <div>
            <span className={fieldLabel}>Organisation</span>
            <div className="flex h-9 items-center text-[13px] text-ink-900">Aurum</div>
          </div>
        ) : k.party === "lp" ? (
          <label>
            <span className={fieldLabel}>Investor record</span>
            <input className={field} value={investor} onChange={(e) => setInvestor(e.target.value)} placeholder="Comes with the fund books" />
          </label>
        ) : (
          <label>
            <span className={fieldLabel}>Organisation</span>
            <select className={field} value={org} onChange={(e) => setOrg(e.target.value)}>
              <option value="">{choices.length ? "Choose…" : `No ${orgKind === "gp" ? "GPs" : orgKind === "tenant" ? "tenants" : "clients"} yet`}</option>
              {choices.map((o) => (
                <option key={o.id} value={o.id}>
                  {o.name}
                </option>
              ))}
            </select>
          </label>
        )}
      </div>
      {employee && k.role !== "staff_admin" && (
        <div>
          <label className="flex items-center gap-2 text-[12.5px] text-ink-900">
            <input type="checkbox" checked={custom} onChange={(e) => setCustom(e.target.checked)} /> Limit them to chosen rooms
          </label>
          {custom && (
            <div className="mt-2 flex flex-wrap gap-2">
              {ROOMS.map(([id, label]) => (
                <label
                  key={id}
                  className={cx(
                    "flex items-center gap-1.5 rounded-full border px-3 py-1 text-[12px]",
                    rooms.includes(id) ? "border-ink-900 text-ink-900" : "border-stone-200 text-stone-500",
                  )}
                >
                  <input
                    type="checkbox"
                    className="sr-only"
                    checked={rooms.includes(id)}
                    onChange={(e) => setRooms((r) => (e.target.checked ? [...r, id] : r.filter((x) => x !== id)))}
                  />
                  {label}
                </label>
              ))}
            </div>
          )}
        </div>
      )}
      <div className="flex items-center gap-2">
        <ActionButton color="var(--tenant-ink)" type="submit">
          Save
        </ActionButton>
        <GhostButton onClick={onCancel}>Cancel</GhostButton>
        {error && <span className="text-[12.5px] text-[#9A4422]">{error}</span>}
      </div>
    </form>
  );
}

/* ───────────────────────── families (Multi-Family Office) ───────────────────────── */

/** A multi-family office's families, from the database: a tenant's own, or Aurum's direct clients. */
export function FamiliesDesk() {
  const { signedIn } = usePreviewRole();
  const tenant = signedIn?.party === "tenant" ? signedIn.org : null;
  const [version, setVersion] = useState(0);
  const all = useOrgs(true, "client", version);
  const mine = (all ?? []).filter((o) => (tenant ? o.tenant_id === tenant : !o.tenant_id));
  const [adding, setAdding] = useState(false);
  const [name, setName] = useState("");
  const [legal, setLegal] = useState("");
  const [contact, setContact] = useState("");
  const [email, setEmail] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [toast, flash] = useToast();
  const slug =
    (tenant ? `${tenant}-` : "") +
    name
      .toLowerCase()
      .normalize("NFD")
      .replace(/[̀-ͯ]/g, "")
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "")
      .slice(0, 30);
  return (
    <div className="space-y-5">
      <Toast text={toast} />
      <ModuleHeader
        title="Families"
        action={
          !adding ? (
            <ActionButton color="var(--tenant-ink)" onClick={() => setAdding(true)}>
              <Plus size={14} /> Add a family
            </ActionButton>
          ) : undefined
        }
      />
      <p className="max-w-[720px] text-[13px] text-stone-600">
        The families {tenant ? `${signedIn?.orgName} serves` : "Aurum serves directly"}. Once a family is added, give its people access in People, with the family as their
        organisation; they see the client portal{tenant ? ` in ${signedIn?.orgName}'s brand` : ""}.
      </p>
      {adding && (
        <Card className="p-5">
          <form
            className="space-y-4"
            onSubmit={async (e) => {
              e.preventDefault();
              if (name.trim().length < 2) return setError("Enter the family's name.");
              const err = await createOrg({
                id: slug,
                kind: "client",
                name: name.trim(),
                legal_name: legal.trim(),
                entity_type: "",
                jurisdiction: "",
                tenant_id: tenant,
                brand: {},
                details: { contactName: contact.trim(), contactEmail: email.trim() },
              });
              if (err) return setError(err);
              setAdding(false);
              setName("");
              setLegal("");
              setContact("");
              setEmail("");
              setVersion((v) => v + 1);
              flash(`${name.trim()} added`);
            }}
          >
            <div className="grid grid-cols-4 gap-3">
              <label>
                <span className={fieldLabel}>Family name</span>
                <input className={field} value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Valença family" autoFocus />
              </label>
              <label>
                <span className={fieldLabel}>Holding or legal name</span>
                <input className={field} value={legal} onChange={(e) => setLegal(e.target.value)} placeholder="Optional" />
              </label>
              <label>
                <span className={fieldLabel}>Main contact</span>
                <input className={field} value={contact} onChange={(e) => setContact(e.target.value)} />
              </label>
              <label>
                <span className={fieldLabel}>Contact email</span>
                <input className={field} value={email} onChange={(e) => setEmail(e.target.value)} />
              </label>
            </div>
            <div className="flex items-center gap-2">
              <ActionButton color="var(--tenant-ink)" type="submit">
                Add family
              </ActionButton>
              <GhostButton onClick={() => setAdding(false)}>Cancel</GhostButton>
              {error && <span className="text-[12.5px] text-[#9A4422]">{error}</span>}
            </div>
          </form>
        </Card>
      )}
      {!all ? (
        <div className="min-h-[20vh]" />
      ) : !mine.length ? (
        <Card className="px-6 py-12 text-center text-[13px] text-stone-600">No families yet.</Card>
      ) : (
        <Card>
          <ul className="divide-y divide-stone-100">
            {mine.map((o) => (
              <li key={o.id}>
                <Link href={`/admin/organization/${o.id}`} className="flex items-center justify-between px-5 py-3 hover:bg-stone-50">
                  <div>
                    <div className="text-[13.5px] font-semibold text-ink-900">{o.name}</div>
                    <div className="text-[12px] text-stone-500">{[o.legal_name, (o.details as { contactName?: string }).contactName].filter(Boolean).join(" · ")}</div>
                  </div>
                  <Pill tone={o.status === "Live" ? "good" : "gold"}>{o.status}</Pill>
                </Link>
              </li>
            ))}
          </ul>
        </Card>
      )}
    </div>
  );
}
