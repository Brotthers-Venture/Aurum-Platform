"use client";

import { useCallback, useEffect, useState } from "react";
import { Copy, Plus } from "lucide-react";
import { supabaseBrowser } from "@/lib/supabase/client";
import { usePreviewRole } from "@/components/admin/PreviewRole";
import { useOrgs } from "@/lib/orgs-store";
import { ActionButton, Card, GhostButton, ModuleHeader, Pill, Toast, field, fieldLabel, th, td, useToast } from "@/components/firm/kit";
import { cx } from "@/components/ui";

/* Billing on the shared database, paid through Stripe Checkout (Stripe's own payment page).
   Treasury: the price list, payments, formation requests and payment links. Clients: their membership and payments. */

type Service = {
  id: string;
  solution: "multi-family" | "corporate";
  name: string;
  description: string;
  amount: number;
  currency: string;
  interval: "month" | "quarter" | "year" | null;
  active: boolean;
};
type Payment = {
  id: string;
  org: string | null;
  description: string;
  amount: number;
  currency: string;
  mode: string;
  status: string;
  email: string | null;
  created_at: string;
  paid_at: string | null;
  reference: { formation?: string };
};
type Formation = {
  ref: string;
  company: string;
  jurisdiction: string;
  entity_type: string;
  email: string;
  total: number;
  pay_method: string;
  status: string;
  created_at: string;
  payment_id: string | null;
};

const money = (n: number, c = "usd") => new Intl.NumberFormat("en-US", { style: "currency", currency: c.toUpperCase() }).format(Number(n));
const per = (i: Service["interval"]) => (i ? ` / ${i}` : " one-off");
const day = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" }) : "—");
const SOLUTION = { "multi-family": "Multi-Family Office", corporate: "Corporate Solution" } as const;

async function checkout(serviceId: string, org?: string): Promise<string> {
  const res = await fetch("/api/billing/checkout", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ serviceId, org }) });
  const j = (await res.json().catch(() => ({}))) as { url?: string; error?: string };
  if (!res.ok || !j.url) throw new Error(j.error ?? "Couldn't open the payment page");
  return j.url;
}

function useServices(version = 0) {
  const [services, setServices] = useState<Service[] | null>(null);
  useEffect(() => {
    let on = true;
    void supabaseBrowser()!
      .from("billing_services")
      .select("*")
      .order("solution")
      .order("amount")
      .then(({ data }) => on && setServices((data ?? []) as Service[]));
    return () => {
      on = false;
    };
  }, [version]);
  return services;
}

const statusTone = (s: string) => (s === "paid" ? "good" : s === "pending" ? "gold" : "neutral");

/* ───────────────────────── Treasury ───────────────────────── */

export function BillingDesk() {
  const admin = usePreviewRole().signedIn?.role === "platform_admin";
  const [version, setVersion] = useState(0);
  const services = useServices(version);
  const clients = useOrgs(true, "client");
  const [payments, setPayments] = useState<Payment[]>([]);
  const [formations, setFormations] = useState<Formation[]>([]);
  const [toast, flash] = useToast();
  const [adding, setAdding] = useState(false);
  const load = useCallback(async () => {
    const sb = supabaseBrowser()!;
    const [p, f] = await Promise.all([
      sb.from("payments").select("*").order("created_at", { ascending: false }).limit(200),
      sb.from("formation_requests").select("*").order("created_at", { ascending: false }),
    ]);
    setPayments((p.data ?? []) as Payment[]);
    setFormations((f.data ?? []) as Formation[]);
  }, []);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- loads from the database once on screen
    void load();
  }, [load, version]);
  const name = (org: string | null) => clients?.find((c) => c.id === org)?.name ?? org ?? "Public request";
  const paidIn = payments.filter((p) => p.status === "paid").reduce((a, p) => a + Number(p.amount), 0);
  const subs = payments.filter((p) => p.status === "paid" && p.mode === "subscription").length;

  return (
    <div className="space-y-6">
      <Toast text={toast} />
      <ModuleHeader title="Treasury" />
      <div className="grid grid-cols-4 gap-4">
        {(
          [
            ["Received", money(paidIn)],
            ["Active subscriptions", String(subs)],
            ["Awaiting payment", String(payments.filter((p) => p.status === "pending").length)],
            ["Formation requests", String(formations.length)],
          ] as [string, string][]
        ).map(([k, v]) => (
          <Card key={k} className="px-5 py-4">
            <div className="text-[11.5px] text-stone-500">{k}</div>
            <div className="num mt-1 text-[22px] font-semibold text-ink-900">{v}</div>
          </Card>
        ))}
      </div>

      <section>
        <div className="mb-2 flex items-center justify-between">
          <h2 className="text-[14px] font-semibold text-ink-900">Price list</h2>
          {admin && !adding && (
            <GhostButton onClick={() => setAdding(true)}>
              <Plus size={13} /> Add a service
            </GhostButton>
          )}
        </div>
        {adding && (
          <NewService
            onCancel={() => setAdding(false)}
            onSaved={(n) => {
              setAdding(false);
              setVersion((v) => v + 1);
              flash(`${n} added to the price list`);
            }}
          />
        )}
        <Card>
          <table className="w-full text-[12.5px]">
            <thead>
              <tr className="border-b border-stone-200">
                {["Service", "Solution", "Price", "", ""].map((h, i) => (
                  <th key={i} className={th}>
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {(services ?? []).map((s) => (
                <tr key={s.id} className="border-b border-stone-100 last:border-0">
                  <td className={td}>
                    <div className="font-semibold text-ink-900">{s.name}</div>
                    {s.description && <div className="text-[11.5px] text-stone-500">{s.description}</div>}
                  </td>
                  <td className={cx(td, "text-stone-600")}>{SOLUTION[s.solution]}</td>
                  <td className={cx(td, "num text-ink-900")}>
                    {money(s.amount, s.currency)}
                    <span className="text-stone-500">{per(s.interval)}</span>
                  </td>
                  <td className={td}>{!s.active && <Pill tone="neutral">Off the list</Pill>}</td>
                  <td className={cx(td, "text-right")}>
                    {admin && (
                      <button
                        onClick={async () => {
                          const { error } = await supabaseBrowser()!.from("billing_services").update({ active: !s.active }).eq("id", s.id);
                          flash(error?.message ?? (s.active ? `${s.name} taken off the list` : `${s.name} back on the list`));
                          setVersion((v) => v + 1);
                        }}
                        className="text-[12px] text-stone-500 hover:text-ink-900"
                      >
                        {s.active ? "Take off the list" : "Put back"}
                      </button>
                    )}
                  </td>
                </tr>
              ))}
              {services && !services.length && (
                <tr>
                  <td colSpan={5} className="px-5 py-8 text-center text-stone-500">
                    No services yet. Add your Multi-Family Office plans and Corporate Solution fees.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </Card>
        <p className="mt-2 text-[11.5px] text-stone-500">
          Company formation requests are priced by the quote in the formation form (jurisdiction, entity type and services); the price list here is for subscriptions and other
          fees.
        </p>
      </section>

      <PaymentLink services={(services ?? []).filter((s) => s.active)} clients={clients ?? []} onCreated={() => setVersion((v) => v + 1)} />

      <section>
        <h2 className="mb-2 text-[14px] font-semibold text-ink-900">Payments</h2>
        <Card>
          <table className="w-full text-[12.5px]">
            <thead>
              <tr className="border-b border-stone-200">
                {["Started", "Client", "For", "Amount", "Status", "Paid"].map((h) => (
                  <th key={h} className={th}>
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {payments.map((p) => (
                <tr key={p.id} className="border-b border-stone-100 last:border-0">
                  <td className={cx(td, "num text-stone-600")}>{day(p.created_at)}</td>
                  <td className={cx(td, "text-ink-900")}>{p.org ? name(p.org) : (p.email ?? "Public request")}</td>
                  <td className={cx(td, "text-stone-600")}>
                    {p.description}
                    {p.mode === "subscription" && <span className="text-stone-400"> · subscription</span>}
                  </td>
                  <td className={cx(td, "num text-ink-900")}>{money(p.amount, p.currency)}</td>
                  <td className={td}>
                    <Pill tone={statusTone(p.status)}>
                      {p.status === "paid" ? "Paid" : p.status === "pending" ? "Awaiting payment" : p.status === "canceled" ? "Not completed" : "Failed"}
                    </Pill>
                  </td>
                  <td className={cx(td, "num text-stone-600")}>{day(p.paid_at)}</td>
                </tr>
              ))}
              {!payments.length && (
                <tr>
                  <td colSpan={6} className="px-5 py-8 text-center text-stone-500">
                    No payments yet.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </Card>
      </section>

      <section>
        <h2 className="mb-2 text-[14px] font-semibold text-ink-900">Company formation requests</h2>
        <Card>
          <table className="w-full text-[12.5px]">
            <thead>
              <tr className="border-b border-stone-200">
                {["Received", "Reference", "Company", "Where", "Contact", "Quote", "Payment"].map((h) => (
                  <th key={h} className={th}>
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {formations.map((f) => {
                const p = payments.find((x) => x.id === f.payment_id);
                return (
                  <tr key={f.ref} className="border-b border-stone-100 last:border-0">
                    <td className={cx(td, "num text-stone-600")}>{day(f.created_at)}</td>
                    <td className={cx(td, "font-semibold text-ink-900")}>{f.ref}</td>
                    <td className={cx(td, "text-ink-900")}>{f.company}</td>
                    <td className={cx(td, "text-stone-600")}>
                      {f.entity_type}, {f.jurisdiction}
                    </td>
                    <td className={cx(td, "text-stone-600")}>{f.email}</td>
                    <td className={cx(td, "num text-ink-900")}>{money(f.total)}</td>
                    <td className={td}>
                      {f.pay_method === "wire" ? (
                        <Pill tone="neutral">Bank transfer</Pill>
                      ) : (
                        <Pill tone={statusTone(p?.status ?? "pending")}>{p?.status === "paid" ? "Paid" : p?.status === "canceled" ? "Not completed" : "Awaiting payment"}</Pill>
                      )}
                    </td>
                  </tr>
                );
              })}
              {!formations.length && (
                <tr>
                  <td colSpan={7} className="px-5 py-8 text-center text-stone-500">
                    No formation requests yet. They arrive here from the Form a new company page.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </Card>
      </section>
    </div>
  );
}

function NewService({ onCancel, onSaved }: { onCancel: () => void; onSaved: (name: string) => void }) {
  const [solution, setSolution] = useState<Service["solution"]>("multi-family");
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [amount, setAmount] = useState("");
  const [interval, setInterval] = useState<"" | "month" | "quarter" | "year">("month");
  const [error, setError] = useState<string | null>(null);
  return (
    <Card className="mb-3 p-5">
      <form
        className="space-y-4"
        onSubmit={async (e) => {
          e.preventDefault();
          const n = Number(amount.replace(/[^0-9.]/g, ""));
          if (!name.trim() || !(n > 0)) return setError("Enter a name and a price.");
          const { error: err } = await supabaseBrowser()!
            .from("billing_services")
            .insert({ solution, name: name.trim(), description: description.trim(), amount: n, interval: interval || null });
          if (err) return setError(err.message);
          onSaved(name.trim());
        }}
      >
        <div className="grid grid-cols-[1fr_1.4fr_1fr_1fr] gap-3">
          <label>
            <span className={fieldLabel}>Solution</span>
            <select className={field} value={solution} onChange={(e) => setSolution(e.target.value as Service["solution"])}>
              <option value="multi-family">Multi-Family Office</option>
              <option value="corporate">Corporate Solution</option>
            </select>
          </label>
          <label>
            <span className={fieldLabel}>Service</span>
            <input className={field} value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Family office retainer" autoFocus />
          </label>
          <label>
            <span className={fieldLabel}>Price (USD)</span>
            <input className={field} value={amount} onChange={(e) => setAmount(e.target.value)} inputMode="decimal" placeholder="0.00" />
          </label>
          <label>
            <span className={fieldLabel}>Billed</span>
            <select className={field} value={interval} onChange={(e) => setInterval(e.target.value as typeof interval)}>
              <option value="month">Every month</option>
              <option value="quarter">Every quarter</option>
              <option value="year">Every year</option>
              <option value="">Once</option>
            </select>
          </label>
        </div>
        <label className="block">
          <span className={fieldLabel}>What&apos;s included (optional)</span>
          <input className={field} value={description} onChange={(e) => setDescription(e.target.value)} />
        </label>
        <div className="flex items-center gap-2">
          <ActionButton color="var(--tenant-ink)" type="submit">
            Add to the price list
          </ActionButton>
          <GhostButton onClick={onCancel}>Cancel</GhostButton>
          {error && <span className="text-[12.5px] text-[#9A4422]">{error}</span>}
        </div>
      </form>
    </Card>
  );
}

/** A payment page for one client and one service, to send them (by email or message) until emails go out from the platform. */
function PaymentLink({ services, clients, onCreated }: { services: Service[]; clients: { id: string; name: string; tenant_id: string | null }[]; onCreated: () => void }) {
  const [org, setOrg] = useState("");
  const [service, setService] = useState("");
  const [url, setUrl] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const mine = clients.filter((c) => !c.tenant_id);
  return (
    <section>
      <h2 className="mb-2 text-[14px] font-semibold text-ink-900">Send a payment page</h2>
      <Card className="p-5">
        <div className="flex flex-wrap items-end gap-3">
          <label className="w-[240px]">
            <span className={fieldLabel}>Client</span>
            <select className={field} value={org} onChange={(e) => (setOrg(e.target.value), setUrl(null))}>
              <option value="">{mine.length ? "Choose…" : "No clients yet"}</option>
              {mine.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </label>
          <label className="w-[300px]">
            <span className={fieldLabel}>Service</span>
            <select className={field} value={service} onChange={(e) => (setService(e.target.value), setUrl(null))}>
              <option value="">{services.length ? "Choose…" : "Add a service first"}</option>
              {services.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name} · {money(s.amount, s.currency)}
                  {per(s.interval)}
                </option>
              ))}
            </select>
          </label>
          <ActionButton
            color="var(--tenant-ink)"
            disabled={!org || !service || busy}
            onClick={async () => {
              setBusy(true);
              setError(null);
              try {
                setUrl(await checkout(service, org));
                onCreated();
              } catch (e) {
                setError((e as Error).message);
              } finally {
                setBusy(false);
              }
            }}
          >
            {busy ? "Creating…" : "Create payment page"}
          </ActionButton>
        </div>
        {url && (
          <div className="mt-4 flex items-center gap-2 rounded-[8px] border border-stone-200 bg-stone-50 px-3 py-2">
            <span className="min-w-0 flex-1 truncate text-[12px] text-ink-900">{url}</span>
            <button
              onClick={() => void navigator.clipboard.writeText(url)}
              className="flex h-8 items-center gap-1 rounded-[8px] border border-stone-200 bg-white px-2.5 text-[12px] font-semibold text-ink-900"
            >
              <Copy size={12} /> Copy
            </button>
          </div>
        )}
        {error && <p className="mt-2 text-[12.5px] text-[#9A4422]">{error}</p>}
        <p className="mt-3 text-[11.5px] text-stone-500">Stripe&apos;s payment pages expire after 24 hours. The client can also subscribe from Membership in their portal.</p>
      </Card>
    </section>
  );
}

/* ───────────────────────── a client's membership ───────────────────────── */

/** A family's Multi-Family Office membership: its subscription and payments, and the plans it can subscribe to. */
export function Membership({ org, staffView }: { org: string; staffView?: boolean }) {
  const services = useServices();
  const [payments, setPayments] = useState<Payment[] | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let on = true;
    void supabaseBrowser()!
      .from("payments")
      .select("*")
      .eq("org", org)
      .order("created_at", { ascending: false })
      .then(({ data }) => on && setPayments((data ?? []) as Payment[]));
    return () => {
      on = false;
    };
  }, [org]);
  const plans = (services ?? []).filter((s) => s.active && s.solution === "multi-family");
  const active = (payments ?? []).filter((p) => p.status === "paid" && p.mode === "subscription");
  return (
    <div className="space-y-4">
      <div>
        <h2 className="text-[16px] font-semibold text-ink-900">Membership</h2>
        <p className="mt-1 text-[12.5px] text-stone-600">
          {active.length
            ? `Active: ${active.map((p) => p.description).join(", ")}. Billed automatically by Stripe each period.`
            : staffView
              ? "No active subscription yet. Create a payment page for them in Treasury, or they can subscribe from their portal."
              : "Choose a plan to start your membership. Payment is on Stripe's secure page, by card or from a US bank account."}
        </p>
      </div>
      {!staffView && !active.length && (
        <div className="grid gap-3 md:grid-cols-2">
          {plans.map((s) => (
            <div key={s.id} className="rounded-[12px] border border-stone-200 bg-white p-5">
              <div className="text-[14px] font-semibold text-ink-900">{s.name}</div>
              {s.description && <p className="mt-1 text-[12.5px] text-stone-600">{s.description}</p>}
              <div className="num mt-3 text-[20px] font-semibold text-ink-900">
                {money(s.amount, s.currency)}
                <span className="text-[12px] font-normal text-stone-500">{per(s.interval)}</span>
              </div>
              <button
                disabled={busy === s.id}
                onClick={async () => {
                  setBusy(s.id);
                  setError(null);
                  try {
                    window.location.href = await checkout(s.id);
                  } catch (e) {
                    setError((e as Error).message);
                    setBusy(null);
                  }
                }}
                className="mt-4 h-9 rounded-[10px] px-4 text-[13px] font-semibold disabled:opacity-60"
                style={{ background: "var(--d-accent-fill, var(--tenant-ink))", color: "var(--d-on-accent, #fff)" }}
              >
                {busy === s.id ? "Opening…" : s.interval ? "Subscribe" : "Pay"}
              </button>
            </div>
          ))}
          {services && !plans.length && <p className="text-[12.5px] text-stone-500">No plans are offered yet.</p>}
        </div>
      )}
      {error && <p className="text-[12.5px] text-[#9A4422]">{error}</p>}
      {payments && payments.length > 0 && (
        <div className="rounded-[12px] border border-stone-200 bg-white">
          <table className="w-full text-[12.5px]">
            <tbody>
              {payments.map((p) => (
                <tr key={p.id} className="border-b border-stone-100 last:border-0">
                  <td className="num px-4 py-2.5 text-stone-500">{day(p.created_at)}</td>
                  <td className="px-4 py-2.5 text-ink-900">{p.description}</td>
                  <td className="num px-4 py-2.5 text-right text-ink-900">{money(p.amount, p.currency)}</td>
                  <td className="px-4 py-2.5 text-right">
                    <Pill tone={statusTone(p.status)}>{p.status === "paid" ? "Paid" : p.status === "pending" ? "Awaiting payment" : "Not completed"}</Pill>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
