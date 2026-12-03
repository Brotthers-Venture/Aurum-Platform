"use client";

import { useCallback, useEffect, useState, type ReactNode } from "react";
import Link from "next/link";
import { Copy, Plus } from "lucide-react";
import { supabaseBrowser } from "@/lib/supabase/client";
import { usePreviewRole } from "@/components/admin/PreviewRole";
import { useOrgs } from "@/lib/orgs-store";
import { Card, GhostButton, ModuleHeader, Pill, Toast, field, fieldLabel, th, td, useToast } from "@/components/firm/kit";
import { cx } from "@/components/ui";
import { TREASURY_PAGES, type TreasuryTab } from "@/lib/treasury-pages";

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
  solution: string;
  service_id: string | null;
  stripe_session: string | null;
  email: string | null;
  created_at: string;
  paid_at: string | null;
  reference: { formation?: string; method?: string; renewal_of?: string };
  subscription_status: string | null;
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

async function checkoutFull(serviceId: string, org?: string, emailTo?: string) {
  const res = await fetch("/api/billing/checkout", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ serviceId, org, emailTo }) });
  const j = (await res.json().catch(() => ({}))) as { url?: string; error?: string; emailed?: { ok: boolean; error?: string } };
  if (!res.ok || !j.url) throw new Error(j.error ?? "Couldn't open the payment page");
  return j as { url: string; emailed?: { ok: boolean; error?: string } };
}
const checkout = async (serviceId: string, org?: string) => (await checkoutFull(serviceId, org)).url;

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

const statusTone = (s: string) => (s === "paid" ? "good" : s === "pending" ? "gold" : s === "failed" ? "bad" : "neutral");
/** A subscription that is still running at Stripe (paid for and not ended). */
const running = (p: Payment) => p.status === "paid" && p.mode === "subscription" && !["canceled", "incomplete_expired", "unpaid"].includes(p.subscription_status ?? "");
const SUB_STATUS: Record<string, [string, "good" | "warn" | "bad" | "neutral"]> = {
  active: ["Active", "good"],
  trialing: ["Active", "good"],
  past_due: ["Payment overdue", "warn"],
  unpaid: ["Unpaid", "bad"],
  canceled: ["Ended", "neutral"],
  incomplete_expired: ["Ended", "neutral"],
  paused: ["Paused", "neutral"],
};

/* ───────────────────────── Treasury ───────────────────────── */

const STATUS_LABEL: Record<string, string> = { paid: "Paid", pending: "Awaiting payment", canceled: "Not completed", failed: "Failed", refunded: "Refunded" };

/** The brand's primary button: its fill and its own ink, readable in both themes, also when disabled. */
function Primary({ children, onClick, disabled, type = "button" }: { children: ReactNode; onClick?: () => void; disabled?: boolean; type?: "button" | "submit" }) {
  return (
    <button
      type={type}
      onClick={onClick}
      disabled={disabled}
      className="flex h-9 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-[10px] px-4 text-[13px] font-semibold hover:opacity-95 disabled:cursor-not-allowed disabled:opacity-50"
      style={{ background: "var(--d-accent-fill, var(--tenant-ink))", color: "var(--d-on-accent, #fff)" }}
    >
      {children}
    </button>
  );
}

function Section({ title, action, children }: { title: string; action?: ReactNode; children: ReactNode }) {
  return (
    <section>
      <div className="mb-2 flex min-h-9 items-center justify-between gap-4">
        <h2 className="text-[14px] font-semibold text-ink-900">{title}</h2>
        {action}
      </div>
      {children}
    </section>
  );
}

function Empty({ cols, children }: { cols: number; children: ReactNode }) {
  return (
    <tr>
      <td colSpan={cols} className="px-5 py-8 text-center text-[12.5px] text-stone-500">
        {children}
      </td>
    </tr>
  );
}

const isTransfer = (p: Payment) => p.reference?.method === "transfer";
const thisMonth = (iso: string | null) => !!iso && iso.slice(0, 7) === new Date().toISOString().slice(0, 7);

export function BillingDesk({ tab = "overview" }: { tab?: string }) {
  const view: TreasuryTab = TREASURY_PAGES.some((p) => p.id === tab) ? (tab as TreasuryTab) : "overview";
  const role = usePreviewRole().signedIn?.role;
  const admin = role === "platform_admin";
  // Recording a bank transfer is for the administrator and accounting (the database enforces the same rule).
  const books = admin || role === "fund_accountant";
  const [version, setVersion] = useState(0);
  const services = useServices(version);
  const clients = useOrgs(true, "client");
  const [payments, setPayments] = useState<Payment[] | null>(null);
  const [formations, setFormations] = useState<Formation[]>([]);
  const [toast, flash] = useToast();
  const load = useCallback(async () => {
    const sb = supabaseBrowser()!;
    const [p, f] = await Promise.all([
      sb.from("payments").select("*").order("created_at", { ascending: false }).limit(500),
      sb.from("formation_requests").select("*").order("created_at", { ascending: false }),
    ]);
    setPayments((p.data ?? []) as Payment[]);
    setFormations((f.data ?? []) as Formation[]);
    return (p.data ?? []) as Payment[];
  }, []);
  useEffect(() => {
    let on = true;
    void (async () => {
      const list = await load();
      // Until Stripe notifies the platform directly, opening Treasury asks Stripe about payments still awaited.
      const waiting = list.filter((p) => p.status === "pending" && p.stripe_session).slice(0, 20);
      if (!waiting.length || !on) return;
      await Promise.all(waiting.map((p) => fetch(`/api/billing/confirm?session_id=${encodeURIComponent(p.stripe_session!)}`).catch(() => null)));
      if (on) await load();
    })();
    return () => {
      on = false;
    };
  }, [load, version]);

  const all = payments ?? [];
  const name = (p: Payment) => (p.org ? (clients?.find((c) => c.id === p.org)?.name ?? p.org) : (p.email ?? "Public request"));
  const paid = all.filter((p) => p.status === "paid");
  const subs = all.filter(running);
  const started = paid.filter((p) => p.mode === "subscription");
  const awaiting = all.filter((p) => p.status === "pending");
  const failed = all.filter((p) => p.status === "failed");
  const transfers = formations.filter((f) => f.pay_method === "wire" && !f.payment_id);
  const refresh = () => setVersion((v) => v + 1);

  return (
    <div className="space-y-6">
      <Toast text={toast} />
      <ModuleHeader title={view === "overview" ? "Treasury" : TREASURY_PAGES.find((p) => p.id === view)!.label} />

      {view === "overview" && (
        <>
          <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
            {(
              [
                [
                  "Received this month",
                  money(paid.filter((p) => thisMonth(p.paid_at)).reduce((a, p) => a + Number(p.amount), 0)),
                  `${money(paid.reduce((a, p) => a + Number(p.amount), 0))} in all`,
                ],
                ["Active subscriptions", String(subs.length), subs.length ? `${money(subs.reduce((a, p) => a + Number(p.amount), 0))} per period` : "None yet"],
                ["Awaiting payment", String(awaiting.length), awaiting.length ? money(awaiting.reduce((a, p) => a + Number(p.amount), 0)) : "Nothing open"],
                ["Transfers to confirm", String(transfers.length), transfers.length ? money(transfers.reduce((a, f) => a + Number(f.total), 0)) : "Nothing open"],
              ] as [string, string, string][]
            ).map(([k, v, sub]) => (
              <Card key={k} className="px-5 py-4">
                <div className="text-[11.5px] text-stone-500">{k}</div>
                <div className="num mt-1 text-[22px] font-semibold text-ink-900">{payments ? v : "—"}</div>
                <div className="num mt-0.5 text-[11.5px] text-stone-500">{payments ? sub : ""}</div>
              </Card>
            ))}
          </div>

          <Section title="Needs attention">
            <Card>
              <table className="w-full text-[12.5px]">
                <tbody>
                  {transfers.map((f) => (
                    <tr key={f.ref} className="border-b border-stone-100 last:border-0">
                      <td className={cx(td, "w-[160px] whitespace-nowrap text-stone-500")}>Bank transfer</td>
                      <td className={cx(td, "text-ink-900")}>
                        {f.company} <span className="text-stone-500">· {f.ref}</span>
                      </td>
                      <td className={cx(td, "num text-right text-ink-900")}>{money(f.total)}</td>
                      <td className={cx(td, "w-[180px] text-right")}>
                        <Link href="/admin/treasury?tab=formations" className="text-[12px] font-semibold text-ink-900 hover:underline">
                          Confirm when received
                        </Link>
                      </td>
                    </tr>
                  ))}
                  {failed.map((p) => (
                    <tr key={p.id} className="border-b border-stone-100 last:border-0">
                      <td className={cx(td, "w-[160px] whitespace-nowrap text-[var(--d-neg,#9A4422)]")}>Payment failed</td>
                      <td className={cx(td, "text-ink-900")}>
                        {name(p)} <span className="text-stone-500">· {p.description}</span>
                      </td>
                      <td className={cx(td, "num text-right text-ink-900")}>{money(p.amount, p.currency)}</td>
                      <td className={cx(td, "w-[180px] text-right text-[12px] text-stone-500")}>Stripe retries the card automatically</td>
                    </tr>
                  ))}
                  {awaiting.map((p) => (
                    <tr key={p.id} className="border-b border-stone-100 last:border-0">
                      <td className={cx(td, "w-[160px] whitespace-nowrap text-stone-500")}>Awaiting payment</td>
                      <td className={cx(td, "text-ink-900")}>
                        {name(p)} <span className="text-stone-500">· {p.description}</span>
                      </td>
                      <td className={cx(td, "num text-right text-ink-900")}>{money(p.amount, p.currency)}</td>
                      <td className={cx(td, "w-[180px] text-right text-[12px] text-stone-500")}>Started {day(p.created_at)}</td>
                    </tr>
                  ))}
                  {payments && !transfers.length && !awaiting.length && !failed.length && (
                    <Empty cols={4}>Nothing is waiting. Payments and transfers to confirm appear here.</Empty>
                  )}
                </tbody>
              </table>
            </Card>
          </Section>

          <Section
            title="Latest payments"
            action={
              all.length > 0 && (
                <Link href="/admin/treasury?tab=payments" className="text-[12.5px] font-semibold text-ink-900 hover:underline">
                  All payments
                </Link>
              )
            }
          >
            <PaymentTable rows={paid.slice(0, 5)} name={name} empty="No payments received yet." />
          </Section>
        </>
      )}

      {view === "payments" && <PaymentsView all={all} name={name} loaded={!!payments} />}

      {view === "subscriptions" && (
        <Card>
          <table className="w-full text-[12.5px]">
            <thead>
              <tr className="border-b border-stone-200">
                {["Client", "Plan", "Price", "Since", "Status"].map((h) => (
                  <th key={h} className={th}>
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {started.map((p) => {
                const s = services?.find((x) => x.id === p.service_id);
                const [label, tone] = SUB_STATUS[p.subscription_status ?? "active"] ?? [p.subscription_status ?? "Active", "neutral"];
                return (
                  <tr key={p.id} className="border-b border-stone-100 last:border-0">
                    <td className={cx(td, "text-ink-900")}>
                      {p.org ? (
                        <Link href={`/admin/organization/${p.org}`} className="font-semibold hover:underline">
                          {name(p)}
                        </Link>
                      ) : (
                        name(p)
                      )}
                    </td>
                    <td className={cx(td, "text-stone-600")}>{p.description}</td>
                    <td className={cx(td, "num text-ink-900")}>
                      {money(p.amount, p.currency)}
                      <span className="text-stone-500">{s ? per(s.interval) : ""}</span>
                    </td>
                    <td className={cx(td, "num text-stone-600")}>{day(p.paid_at)}</td>
                    <td className={td}>
                      <Pill tone={tone}>{label}</Pill>
                    </td>
                  </tr>
                );
              })}
              {payments && !started.length && <Empty cols={5}>No active subscriptions. A family subscribes from Membership in its portal, or from a payment page you send.</Empty>}
            </tbody>
          </table>
        </Card>
      )}

      {view === "prices" && <PriceList services={services} admin={admin} clients={clients ?? []} onChange={refresh} flash={flash} />}

      {view === "formations" && <Formations formations={formations} payments={all} books={books} onChange={refresh} flash={flash} />}
    </div>
  );
}

function PaymentTable({ rows, name, empty }: { rows: Payment[]; name: (p: Payment) => string; empty: string }) {
  return (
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
          {rows.map((p) => (
            <tr key={p.id} className="border-b border-stone-100 last:border-0">
              <td className={cx(td, "num text-stone-600")}>{day(p.created_at)}</td>
              <td className={cx(td, "text-ink-900")}>{name(p)}</td>
              <td className={cx(td, "text-stone-600")}>
                {p.description}
                {p.mode === "subscription" && <span className="text-stone-400"> · subscription</span>}
                {p.mode === "renewal" && <span className="text-stone-400"> · renewal</span>}
                {isTransfer(p) && <span className="text-stone-400"> · bank transfer</span>}
              </td>
              <td className={cx(td, "num text-ink-900")}>{money(p.amount, p.currency)}</td>
              <td className={td}>
                <Pill tone={statusTone(p.status)}>{STATUS_LABEL[p.status] ?? p.status}</Pill>
              </td>
              <td className={cx(td, "num text-stone-600")}>{day(p.paid_at)}</td>
            </tr>
          ))}
          {!rows.length && <Empty cols={6}>{empty}</Empty>}
        </tbody>
      </table>
    </Card>
  );
}

function PaymentsView({ all, name, loaded }: { all: Payment[]; name: (p: Payment) => string; loaded: boolean }) {
  const [filter, setFilter] = useState<"all" | "paid" | "pending" | "failed" | "canceled">("all");
  const [solution, setSolution] = useState<"all" | Service["solution"]>("all");
  const rows = all.filter((p) => (filter === "all" || p.status === filter) && (solution === "all" || p.solution === solution));
  const chip = (on: boolean) =>
    cx("h-8 rounded-full border px-3 text-[12px] font-semibold", on ? "border-ink-900 text-ink-900" : "border-stone-200 text-stone-500 hover:text-ink-900");
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        {(
          [
            ["all", "All"],
            ["paid", "Paid"],
            ["pending", "Awaiting payment"],
            ["failed", "Failed"],
            ["canceled", "Not completed"],
          ] as const
        ).map(([id, label]) => (
          <button key={id} onClick={() => setFilter(id)} className={chip(filter === id)}>
            {label}
            <span className="num ml-1.5 text-stone-400">{id === "all" ? all.length : all.filter((p) => p.status === id).length}</span>
          </button>
        ))}
        <select
          aria-label="Solution"
          className="ml-auto h-8 rounded-[8px] border border-stone-200 bg-transparent px-2 text-[12px] text-ink-900"
          value={solution}
          onChange={(e) => setSolution(e.target.value as typeof solution)}
        >
          <option value="all">All solutions</option>
          <option value="multi-family">Multi-Family Office</option>
          <option value="corporate">Corporate Solution</option>
        </select>
      </div>
      <PaymentTable rows={rows} name={name} empty={loaded ? "No payments match." : "Loading…"} />
      <p className="text-[11.5px] text-stone-500">
        Stripe notifies the platform of every payment, renewal, failed charge, cancellation and refund. A payment page not used within 24 hours shows as not completed.
      </p>
    </div>
  );
}

function PriceList({
  services,
  admin,
  clients,
  onChange,
  flash,
}: {
  services: Service[] | null;
  admin: boolean;
  clients: ClientOrg[];
  onChange: () => void;
  flash: (t: string) => void;
}) {
  const [editing, setEditing] = useState<string | "new" | null>(null);
  return (
    <div className="space-y-6">
      <Section
        title="Services"
        action={
          admin &&
          editing !== "new" && (
            <GhostButton onClick={() => setEditing("new")}>
              <Plus size={13} /> Add a service
            </GhostButton>
          )
        }
      >
        {editing === "new" && (
          <ServiceForm
            onCancel={() => setEditing(null)}
            onSaved={(n) => {
              setEditing(null);
              onChange();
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
              {(services ?? []).map((s) =>
                editing === s.id ? (
                  <tr key={s.id}>
                    <td colSpan={5} className="p-3">
                      <ServiceForm
                        initial={s}
                        onCancel={() => setEditing(null)}
                        onSaved={(n) => {
                          setEditing(null);
                          onChange();
                          flash(`${n} updated`);
                        }}
                      />
                    </td>
                  </tr>
                ) : (
                  <tr key={s.id} className={cx("border-b border-stone-100 last:border-0", !s.active && "opacity-60")}>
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
                    <td className={cx(td, "whitespace-nowrap text-right")}>
                      {admin && (
                        <span className="flex justify-end gap-4 text-[12px]">
                          <button onClick={() => setEditing(s.id)} className="text-stone-500 hover:text-ink-900">
                            Edit
                          </button>
                          <button
                            onClick={async () => {
                              const { error } = await supabaseBrowser()!.from("billing_services").update({ active: !s.active }).eq("id", s.id);
                              flash(error?.message ?? (s.active ? `${s.name} taken off the list` : `${s.name} back on the list`));
                              onChange();
                            }}
                            className="text-stone-500 hover:text-ink-900"
                          >
                            {s.active ? "Take off the list" : "Put back"}
                          </button>
                        </span>
                      )}
                    </td>
                  </tr>
                ),
              )}
              {services && !services.length && <Empty cols={5}>No services yet. Add your Multi-Family Office plans and Corporate Solution fees.</Empty>}
            </tbody>
          </table>
        </Card>
        <p className="mt-2 text-[11.5px] text-stone-500">
          A new price applies to payment pages created from now on; subscriptions already running keep the price they started with. Company formations are priced by the quote in
          the formation form.
        </p>
      </Section>
      <PaymentLink services={(services ?? []).filter((s) => s.active)} clients={clients} onCreated={onChange} />
    </div>
  );
}

function Formations({
  formations,
  payments,
  books,
  onChange,
  flash,
}: {
  formations: Formation[];
  payments: Payment[];
  books: boolean;
  onChange: () => void;
  flash: (t: string) => void;
}) {
  const [busy, setBusy] = useState<string | null>(null);
  return (
    <div className="space-y-2">
      <Card>
        <table className="w-full text-[12.5px]">
          <thead>
            <tr className="border-b border-stone-200">
              {["Received", "Reference", "Company", "Where", "Contact", "Quote", "Payment", ""].map((h, i) => (
                <th key={i} className={th}>
                  {h}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {formations.map((f) => {
              const p = payments.find((x) => x.id === f.payment_id);
              const wire = f.pay_method === "wire";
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
                    <Pill tone={statusTone(p?.status ?? "pending")}>
                      {p?.status === "paid"
                        ? wire
                          ? "Transfer received"
                          : "Paid by card"
                        : wire
                          ? "Transfer expected"
                          : (STATUS_LABEL[p?.status ?? "pending"] ?? "Awaiting payment")}
                    </Pill>
                  </td>
                  <td className={cx(td, "whitespace-nowrap text-right")}>
                    {wire && !p && books && (
                      <button
                        disabled={busy === f.ref}
                        onClick={async () => {
                          setBusy(f.ref);
                          const { error } = await supabaseBrowser()!.rpc("formation_transfer_received", { p_ref: f.ref });
                          setBusy(null);
                          flash(error?.message ?? `Transfer recorded for ${f.company}`);
                          onChange();
                        }}
                        className="text-[12px] font-semibold text-ink-900 hover:underline disabled:opacity-50"
                      >
                        {busy === f.ref ? "Recording…" : "Record transfer received"}
                      </button>
                    )}
                  </td>
                </tr>
              );
            })}
            {!formations.length && <Empty cols={8}>No formation requests yet. They arrive here from the Form a new company page.</Empty>}
          </tbody>
        </table>
      </Card>
      <p className="text-[11.5px] text-stone-500">
        Card payments are confirmed by Stripe. For a bank transfer, record it once the money is in the account; it then counts in Treasury&apos;s totals and the audit log.
      </p>
    </div>
  );
}

function ServiceForm({ initial, onCancel, onSaved }: { initial?: Service; onCancel: () => void; onSaved: (name: string) => void }) {
  const [solution, setSolution] = useState<Service["solution"]>(initial?.solution ?? "multi-family");
  const [name, setName] = useState(initial?.name ?? "");
  const [description, setDescription] = useState(initial?.description ?? "");
  const [amount, setAmount] = useState(initial ? String(initial.amount) : "");
  const [interval, setInterval] = useState<"" | "month" | "quarter" | "year">(initial ? (initial.interval ?? "") : "month");
  const [error, setError] = useState<string | null>(null);
  return (
    <Card className={initial ? "p-5" : "mb-3 p-5"}>
      <form
        className="space-y-4"
        onSubmit={async (e) => {
          e.preventDefault();
          const n = Number(amount.replace(/[^0-9.]/g, ""));
          if (!name.trim() || !(n > 0)) return setError("Enter a name and a price.");
          const row = { solution, name: name.trim(), description: description.trim(), amount: n, interval: interval || null };
          const t = supabaseBrowser()!.from("billing_services");
          const { error: err } = initial ? await t.update(row).eq("id", initial.id) : await t.insert(row);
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
          <Primary type="submit">{initial ? "Save changes" : "Add to the price list"}</Primary>
          <GhostButton onClick={onCancel}>Cancel</GhostButton>
          {error && <span className="text-[12.5px] text-[#9A4422]">{error}</span>}
        </div>
      </form>
    </Card>
  );
}

/** A payment page for one client and one service, to send them (by email or message) until emails go out from the platform. */
type ClientOrg = { id: string; name: string; tenant_id: string | null; details?: Record<string, unknown> };
const contactOf = (c?: ClientOrg) => ((c?.details ?? {}) as { contactEmail?: string }).contactEmail ?? "";

function PaymentLink({ services, clients, onCreated }: { services: Service[]; clients: ClientOrg[]; onCreated: () => void }) {
  const [org, setOrg] = useState("");
  const [emailTo, setEmailTo] = useState("");
  const [sent, setSent] = useState<string | null>(null);
  const [service, setService] = useState("");
  const [url, setUrl] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);
  const mine = clients.filter((c) => !c.tenant_id);
  return (
    <section>
      <h2 className="mb-2 text-[14px] font-semibold text-ink-900">Send a payment page</h2>
      <Card className="p-5">
        <div className="flex flex-wrap items-end gap-3">
          <label className="w-[240px]">
            <span className={fieldLabel}>Client</span>
            <select
              className={field}
              value={org}
              onChange={(e) => (setOrg(e.target.value), setEmailTo(contactOf(mine.find((c) => c.id === e.target.value))), setUrl(null), setSent(null), setCopied(false))}
            >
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
            <select className={field} value={service} onChange={(e) => (setService(e.target.value), setUrl(null), setCopied(false))}>
              <option value="">{services.length ? "Choose…" : "Add a service first"}</option>
              {services.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name} · {money(s.amount, s.currency)}
                  {per(s.interval)}
                </option>
              ))}
            </select>
          </label>
          <label className="w-[260px]">
            <span className={fieldLabel}>Email it to (optional)</span>
            <input className={field} type="email" value={emailTo} onChange={(e) => setEmailTo(e.target.value)} placeholder="client@example.com" />
          </label>
          <Primary
            disabled={!org || !service || busy}
            onClick={async () => {
              setBusy(true);
              setError(null);
              setSent(null);
              try {
                const r = await checkoutFull(service, org, emailTo.trim() || undefined);
                setUrl(r.url);
                if (r.emailed?.ok) setSent(`Emailed to ${emailTo.trim()}.`);
                else if (r.emailed) setError(`The page was created but the email didn't go: ${r.emailed.error ?? "unknown error"}. Copy the link instead.`);
                onCreated();
              } catch (e) {
                setError((e as Error).message);
              } finally {
                setBusy(false);
              }
            }}
          >
            {busy ? "Creating…" : emailTo.trim() ? "Create and email" : "Create payment page"}
          </Primary>
        </div>
        {url && (
          <div className="mt-4 flex items-center gap-2 rounded-[8px] border border-stone-200 bg-stone-50 px-3 py-2">
            <span className="min-w-0 flex-1 truncate text-[12px] text-ink-900">{url}</span>
            <button
              onClick={() => void navigator.clipboard.writeText(url).then(() => setCopied(true))}
              className="flex h-8 items-center gap-1 rounded-[8px] border border-stone-200 bg-white px-2.5 text-[12px] font-semibold text-ink-900"
            >
              <Copy size={12} /> {copied ? "Copied" : "Copy"}
            </button>
          </div>
        )}
        {sent && <p className="mt-2 text-[12.5px] text-[var(--d-pos,#2F6B4F)]">{sent}</p>}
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
  const active = (payments ?? []).filter(running);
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
                    <Pill tone={statusTone(p.status)}>{STATUS_LABEL[p.status] ?? p.status}</Pill>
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
