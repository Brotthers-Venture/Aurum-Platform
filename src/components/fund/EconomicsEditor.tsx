"use client";

import { useState } from "react";
import Link from "next/link";
import { ArrowLeft, Check, Pencil, Plus, Scale, Trash2, X } from "lucide-react";
import { Button, ButtonLink, Panel, cx } from "@/components/ui";
import { usePreviewRole } from "@/components/admin/PreviewRole";
import {
  approve,
  CHANGE_LABEL,
  classesOf,
  classFor,
  confirm,
  describeClasses,
  describeClassOf,
  feeSchedule,
  lastIssuedNotice,
  propose,
  reject,
  showTerm,
  TERM_FIELDS,
  useEconomics,
  type Change,
  type ShareClass,
  type TermKey,
  type Terms,
  type Version,
} from "@/lib/economics";
import { date, dateTime, money, pct } from "@/lib/format";
import { capitalAccounts, investorById, type Fund } from "@/lib/data";

const input = "h-9 w-full rounded-[8px] border border-stone-200 bg-white px-2.5 text-[13px] text-ink-900 focus:border-ink-900 focus:outline-none";
const today = () => new Date().toISOString().slice(0, 10);

/**
 * Edit a fund's economics: propose a change with a reason and a source for every term changed; an approver at the
 * firm who did not prepare it decides first, then the GP principal confirms, and only then does it apply.
 */
export function EconomicsEditor({ fund: f }: { fund: Fund }) {
  const { user, can, role } = usePreviewRole();
  const { versions, current, open } = useEconomics(f.id);
  const [editing, setEditing] = useState(false);

  const isGp = role === "gp_principal";
  const canPropose = can("economics.prepare") && !isGp;

  return (
    <div className="space-y-6">
      <Link href={`/admin/fund/funds/${f.id}`} className="inline-flex items-center gap-1.5 text-[12px] font-medium text-stone-500 hover:text-ink-900">
        <ArrowLeft size={14} strokeWidth={1.8} /> {f.name}
      </Link>
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-stone-200 pb-6">
        <div>
          <div className="text-[12px] text-stone-500">Fund economics · version {current.version} in force</div>
          <h1 className="mt-1 text-[26px] font-semibold tracking-[-0.015em] text-ink-900">Economics</h1>
          <p className="mt-2 max-w-[640px] text-[13px] leading-relaxed text-stone-600">
            A change needs a reason and the clause or amendment behind every term it changes. It applies once an approver at the firm and then the GP have both confirmed it.
          </p>
        </div>
        <ButtonLink href={`/admin/fund/funds/${f.id}/economics`} variant="secondary">
          <Scale size={14} strokeWidth={1.8} /> LPA review
        </ButtonLink>
      </div>

      <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_340px]">
        <div className="min-w-0 space-y-6">
          {open ? (
            <Decision fund={f} v={open} current={current.terms} />
          ) : editing ? (
            <ProposeForm fund={f} current={current.terms} by={user.name} onDone={() => setEditing(false)} />
          ) : (
            <Panel
              title={`In force · version ${current.version}`}
              actions={
                <Button size="sm" variant="secondary" disabled={!canPropose} onClick={() => setEditing(true)}>
                  <Pencil size={13} strokeWidth={1.8} /> Propose a change
                </Button>
              }
            >
              <dl className="grid gap-x-8 sm:grid-cols-2">
                {TERM_FIELDS.map((t) => (
                  <div key={t.key} className="border-b border-stone-100 py-2.5">
                    <dt className="text-[12px] text-stone-500">{t.label}</dt>
                    <dd className="mt-0.5 text-[13.5px] text-ink-900">{showTerm(t.key, current.terms[t.key])}</dd>
                  </div>
                ))}
              </dl>
              <p className="mt-3 text-[12px] text-stone-500">
                Effective {date(current.effective)}. {current.reason}.
                {!canPropose && (isGp ? " The firm prepares changes; you confirm them." : " Your role can view the economics but cannot prepare a change.")}
              </p>
            </Panel>
          )}
          {!open && !editing && <ClassesInForce fund={f} terms={current.terms} effectiveOf={classesSince(versions)} />}
        </div>

        <Panel title="History">
          <ol className="space-y-4">
            {[...versions].reverse().map((v) => (
              <li key={v.version} className="text-[12.5px]">
                <div className="flex items-baseline justify-between gap-2">
                  <span className="font-semibold text-ink-900">Version {v.version}</span>
                  <span className={cx("text-[11.5px]", v.status === "rejected" ? "text-[#b4232c]" : v.status === "applied" ? "text-stone-500" : "text-gold-700")}>
                    {v.version === current.version
                      ? "In force"
                      : { proposed: "Waiting for the firm", approved: "Waiting for the GP", applied: "Superseded", rejected: "Rejected" }[v.status]}
                  </span>
                </div>
                <div className="mt-0.5 text-stone-600">{v.reason}</div>
                {v.changes.length > 0 && <div className="mt-1 text-stone-500">{v.changes.map((c) => CHANGE_LABEL(c.key)).join(", ")}</div>}
                <div className="mt-1 text-[11.5px] text-stone-500">
                  {v.version === 1
                    ? `Effective ${date(v.effective)}`
                    : [
                        `Prepared by ${v.preparedBy}`,
                        v.approvedBy && `approved by ${v.approvedBy}`,
                        v.confirmedBy && `confirmed by ${v.confirmedBy}`,
                        v.rejectedBy && `rejected by ${v.rejectedBy}`,
                      ]
                        .filter(Boolean)
                        .join(", ")}
                </div>
              </li>
            ))}
          </ol>
        </Panel>
      </div>
    </div>
  );
}

function ProposeForm({ fund: f, current, by, onDone }: { fund: Fund; current: Terms; by: string; onDone: () => void }) {
  // Rates are edited as percentages and stored as fractions.
  const [values, setValues] = useState<Record<string, string>>(() =>
    Object.fromEntries(TERM_FIELDS.map((t) => [t.key, t.kind === "rate" ? String(+((current[t.key] as number) * 100).toFixed(4)) : String(current[t.key])])),
  );
  const [sources, setSources] = useState<Record<string, string>>({});
  // classes are edited as percentages and stored as fractions, like the rates above
  const [classes, setClasses] = useState(() =>
    classesOf(current).map((c) => ({ ...c, fee: String(+(c.feeDiscount * 100).toFixed(4)), carry: String(+(c.carryRate * 100).toFixed(4)) })),
  );
  const [classOf, setClassOf] = useState<Record<string, string>>(() =>
    Object.fromEntries(capitalAccounts.filter((a) => a.fundId === f.id).map((a) => [a.investorId, classFor(current, a.investorId).id])),
  );
  const [classSource, setClassSource] = useState("");
  const [reason, setReason] = useState("");
  const [effective, setEffective] = useState(today);

  const parsed = (k: (typeof TERM_FIELDS)[number]) => (k.kind === "rate" ? Number(values[k.key]) / 100 : values[k.key].trim());
  const changed = TERM_FIELDS.filter((t) => parsed(t) !== current[t.key]);
  const badRate = TERM_FIELDS.some(
    (t) => t.kind === "rate" && (values[t.key].trim() === "" || !Number.isFinite(Number(values[t.key])) || Number(values[t.key]) < 0 || Number(values[t.key]) > 100),
  );
  const newClasses: ShareClass[] = classes.map(({ id, name, eligibility, fee, carry }) => ({
    id,
    name: name.trim(),
    eligibility: eligibility.trim(),
    feeDiscount: Number(fee) / 100,
    carryRate: Number(carry) / 100,
  }));
  const proposedTerms = (): Terms => {
    const base = Object.fromEntries(TERM_FIELDS.map((t) => [t.key, parsed(t)])) as unknown as Terms;
    // a single standard class with nobody moved is the same as no classes, so a fund without classes stays without
    const plain = newClasses.length === 1 && newClasses[0].feeDiscount === 0 && newClasses[0].carryRate === base.carryRate && !current.classes;
    return plain ? base : { ...base, classes: newClasses, classOf: Object.fromEntries(Object.entries(classOf).filter(([, c]) => c !== newClasses[0].id)) };
  };
  const classesChanged = describeClasses(proposedTerms()) !== describeClasses(current) || JSON.stringify(newClasses) !== JSON.stringify(classesOf(current));
  const classOfChanged = Object.entries(classOf).some(([inv, c]) => classFor(current, inv).id !== c);
  const badClass = classes.some((c) => !c.name.trim() || [c.fee, c.carry].some((v) => v.trim() === "" || !Number.isFinite(Number(v)) || Number(v) < 0 || Number(v) > 100));
  const dupName = new Set(classes.map((c) => c.name.trim().toLowerCase())).size !== classes.length;
  const missingSource = changed.some((t) => !sources[t.key]?.trim()) || ((classesChanged || classOfChanged) && !classSource.trim());
  // classes reprice calls noticed from their effective date, so they may not reach back over a call already issued
  const lastIssued = lastIssuedNotice(f.id);
  const tooEarly = (classesChanged || classOfChanged) && !!lastIssued && effective <= lastIssued;
  const problem =
    !changed.length && !classesChanged && !classOfChanged
      ? "Change at least one term."
      : badRate
        ? "Waterfall rates must be between 0 and 100."
        : badClass
          ? "Every class needs a name, and its discount and carry must be between 0 and 100."
          : dupName
            ? "Two classes have the same name."
            : missingSource
              ? "Give the source for every term you changed."
              : tooEarly
                ? `Classes change fees from the next call. Choose an effective date after ${date(lastIssued!)}, when the last call was issued.`
                : !reason.trim()
                  ? "Say why the economics are changing."
                  : null;

  const send = () => {
    const terms = proposedTerms();
    const changes: Change[] = changed.map((t) => ({ key: t.key, from: current[t.key], to: terms[t.key], source: sources[t.key].trim() }));
    if (classesChanged) changes.push({ key: "classes", from: describeClasses(current), to: describeClasses(terms), source: classSource.trim() });
    if (classOfChanged) changes.push({ key: "classOf", from: describeClassOf(current, f.id), to: describeClassOf(terms, f.id), source: classSource.trim() });
    propose(f.id, { terms, changes, reason: reason.trim(), effective, preparedBy: by });
    onDone();
  };

  return (
    <Panel title="Propose a change">
      <div className="space-y-4">
        {TERM_FIELDS.map((t) => {
          const isChanged = changed.includes(t);
          return (
            <div key={t.key} className="grid gap-x-4 gap-y-1.5 sm:grid-cols-[200px_minmax(0,1fr)]">
              <label htmlFor={`econ-${t.key}`} className="pt-2 text-[12.5px] font-semibold text-ink-900">
                {t.label}
                <span className="mt-0.5 block text-[11.5px] font-normal text-stone-500">Now {showTerm(t.key, current[t.key])}</span>
              </label>
              <div className="space-y-1.5">
                <div className="flex items-center gap-2">
                  <input
                    id={`econ-${t.key}`}
                    value={values[t.key]}
                    onChange={(e) => setValues({ ...values, [t.key]: e.target.value })}
                    inputMode={t.kind === "rate" ? "decimal" : undefined}
                    className={cx(input, t.kind === "rate" && "max-w-[120px] text-right tabular-nums")}
                  />
                  {t.kind === "rate" && <span className="text-[13px] text-stone-500">%</span>}
                </div>
                {isChanged && (
                  <input
                    aria-label={`Source for ${t.label}`}
                    value={sources[t.key] ?? ""}
                    onChange={(e) => setSources({ ...sources, [t.key]: e.target.value })}
                    placeholder="Source, e.g. Amendment No. 2, §8.1, p. 4"
                    className={input}
                  />
                )}
                {!isChanged && <p className="text-[11.5px] text-stone-500">{t.hint}</p>}
              </div>
            </div>
          );
        })}

        <ClassEditor
          fundId={f.id}
          classes={classes}
          setClasses={setClasses}
          classOf={classOf}
          setClassOf={setClassOf}
          source={classSource}
          setSource={setClassSource}
          changed={classesChanged || classOfChanged}
          headlineCarry={Number(values.carryRate)}
        />

        <div className="grid gap-x-4 gap-y-1.5 border-t border-stone-100 pt-4 sm:grid-cols-[200px_minmax(0,1fr)]">
          <label htmlFor="econ-reason" className="pt-2 text-[12.5px] font-semibold text-ink-900">
            Reason
          </label>
          <textarea
            id="econ-reason"
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            rows={2}
            placeholder="e.g. Fee step-down after the end of the commitment period"
            className={cx(input, "h-auto py-2")}
          />
          <label htmlFor="econ-effective" className="pt-2 text-[12.5px] font-semibold text-ink-900">
            Effective from
          </label>
          <input id="econ-effective" type="date" value={effective} onChange={(e) => setEffective(e.target.value)} className={cx(input, "max-w-[180px]")} />
        </div>

        <div className="flex flex-wrap items-center justify-end gap-3 border-t border-stone-100 pt-4">
          {problem && <span className="mr-auto text-[12px] text-stone-500">{problem}</span>}
          <Button variant="ghost" onClick={onDone}>
            Cancel
          </Button>
          <Button disabled={!!problem} onClick={send}>
            Send for approval
          </Button>
        </div>
      </div>
    </Panel>
  );
}

function Decision({ fund: f, v, current }: { fund: Fund; v: Version; current: Terms }) {
  const { user, can, role, member } = usePreviewRole();
  const [note, setNote] = useState("");
  const isGp = role === "gp_principal";
  // only the principal of this vehicle's own GP confirms
  const ownGp = isGp && member.org === f.gpId;
  const firmTurn = v.status === "proposed";
  const canDecide = firmTurn ? can("economics.approve") && !isGp && user.name !== v.preparedBy : ownGp && can("economics.approve");
  const why = firmTurn
    ? isGp
      ? "The firm decides first; you confirm afterwards."
      : user.name === v.preparedBy
        ? "You prepared this change. Under the four-eyes rule another approver decides."
        : !can("economics.approve")
          ? "Your role cannot approve fund economics."
          : null
    : !ownGp
      ? `Approved by ${v.approvedBy}. Waiting for ${f.gp} to confirm.`
      : null;

  return (
    <Panel title={`Proposed change · version ${v.version}`}>
      <ol className="mb-5 flex flex-wrap gap-x-6 gap-y-2 text-[12px]">
        {[
          ["Prepared", `${v.preparedBy} · ${dateTime(v.preparedAt)}`, true],
          ["Firm approval", v.approvedBy ? `${v.approvedBy} · ${dateTime(v.approvedAt!)}` : "Waiting", !!v.approvedBy],
          ["GP confirmation", "Waiting", false],
        ].map(([step, who, done]) => (
          <li key={step as string} className="flex items-center gap-2">
            <span
              className={cx("flex h-5 w-5 items-center justify-center rounded-full border", done ? "border-ink-900 bg-ink-900 text-white" : "border-stone-300 text-transparent")}
            >
              <Check size={11} strokeWidth={2.5} />
            </span>
            <span>
              <span className="font-semibold text-ink-900">{step}</span> <span className="text-stone-500">{who}</span>
            </span>
          </li>
        ))}
      </ol>

      <div className="overflow-x-auto">
        <table className="w-full min-w-[560px] text-[12.5px]">
          <thead>
            <tr className="border-b border-stone-200 text-left text-[11.5px] text-stone-500">
              <th className="py-2 pr-3 font-semibold">Term</th>
              <th className="px-3 py-2 font-semibold">In force</th>
              <th className="px-3 py-2 font-semibold">Proposed</th>
              <th className="py-2 pl-3 font-semibold">Source</th>
            </tr>
          </thead>
          <tbody>
            {v.changes.map((c) => (
              <tr key={c.key} className="border-b border-stone-100 align-top">
                <td className="py-2.5 pr-3 font-semibold text-ink-900">{CHANGE_LABEL(c.key)}</td>
                <td className="px-3 py-2.5 text-stone-500 line-through decoration-stone-300">
                  {c.key === "classes" ? describeClasses(current) : c.key === "classOf" ? describeClassOf(current, f.id) : showTerm(c.key, current[c.key])}
                </td>
                <td className="px-3 py-2.5 text-ink-900">{c.key === "classes" || c.key === "classOf" ? c.to : showTerm(c.key, c.to)}</td>
                <td className="py-2.5 pl-3 text-stone-600">{c.source}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {v.changes.some((c) => c.key === "classes" || c.key === "classOf") && <FeeImpact fundId={f.id} before={current} after={v.terms} />}
      <p className="mt-3 text-[12.5px] text-stone-600">
        <span className="font-semibold text-ink-900">Reason:</span> {v.reason}. Effective from {date(v.effective)}.
      </p>

      <div className="mt-5 flex flex-wrap items-center gap-3 border-t border-stone-100 pt-4">
        {why ? (
          <span className="text-[12px] text-stone-500">{why}</span>
        ) : (
          <input value={note} onChange={(e) => setNote(e.target.value)} placeholder="Note if you reject (optional)" className={cx(input, "max-w-[320px]")} />
        )}
        <div className="ml-auto flex gap-2">
          <Button variant="ghost" disabled={!canDecide} onClick={() => reject(f.id, v.version, user.name, note.trim())}>
            <X size={13} strokeWidth={2} /> Reject
          </Button>
          <Button disabled={!canDecide} onClick={() => (firmTurn ? approve(f.id, v.version, user.name) : confirm(f.id, v.version, user.name))}>
            <Check size={13} strokeWidth={2} /> {firmTurn ? "Approve and send to GP" : "Confirm and apply"}
          </Button>
        </div>
      </div>
    </Panel>
  );
}

/** One term as currently in force, for pages rendered on the server that list a fund's terms. */
export function CurrentTerm({ fundId, term }: { fundId: string; term: Exclude<TermKey, "hurdleRate" | "carryRate"> }) {
  const { current } = useEconomics(fundId);
  return <>{current.terms[term]}</>;
}

type DraftClass = ShareClass & { fee: string; carry: string };
/** When the classes in force took effect: the earliest applied version from which the classes are unchanged. */
const classesSince = (vs: Version[]) => {
  const applied = vs.filter((v) => v.status === "applied");
  const key = (v: Version) => JSON.stringify([v.terms.classes ?? null, v.terms.classOf ?? null]);
  const now = applied.at(-1)!;
  let since = now;
  for (let i = applied.length - 1; i >= 0 && key(applied[i]) === key(now); i--) since = applied[i];
  return since.effective;
};
const pctOf = (v: number) => `${+(v * 100).toFixed(4)}%`;

/** Share classes as they stand, with what each partner pays a year at the class's rate. */
function ClassesInForce({ fund: f, terms, effectiveOf }: { fund: Fund; terms: Terms; effectiveOf: string }) {
  const cs = classesOf(terms);
  const sched = feeSchedule(f.id, terms);
  const ccy = f.currency;
  return (
    <Panel
      title="Share classes"
      actions={<span className="text-[12px] text-stone-500">{cs.length === 1 ? "One class: every partner pays the headline terms" : `${cs.length} classes`}</span>}
    >
      <div className="overflow-x-auto">
        <table className="w-full min-w-[620px] text-[12.5px]">
          <thead>
            <tr className="border-b border-stone-200 text-left text-[11.5px] text-stone-500">
              <th className="py-2 pr-3 font-semibold">Class</th>
              <th className="px-3 py-2 font-semibold">Who qualifies</th>
              <th className="px-3 py-2 text-right font-semibold">Management fee</th>
              <th className="px-3 py-2 text-right font-semibold">Carry</th>
              <th className="py-2 pl-3 text-right font-semibold">Partners</th>
            </tr>
          </thead>
          <tbody>
            {cs.map((c) => {
              const rows = sched.rows.filter((r) => r.cls.id === c.id);
              return (
                <tr key={c.id} className="border-b border-stone-100 align-top">
                  <td className="py-2.5 pr-3 font-semibold text-ink-900">{c.name}</td>
                  <td className="px-3 py-2.5 text-stone-600">{c.eligibility || "—"}</td>
                  <td className="whitespace-nowrap px-3 py-2.5 text-right tabular-nums text-ink-900">
                    {sched.base === null ? (c.feeDiscount ? `${pctOf(c.feeDiscount)} off` : "Headline") : pctOf(sched.base * (1 - c.feeDiscount))}
                    {c.feeDiscount > 0 && sched.base !== null && <span className="block text-[11.5px] text-stone-500">{pctOf(c.feeDiscount)} discount</span>}
                  </td>
                  <td className="px-3 py-2.5 text-right tabular-nums text-ink-900">{pctOf(c.carryRate)}</td>
                  <td className="py-2.5 pl-3 text-right tabular-nums text-ink-900">
                    {rows.length}
                    <span className="block text-[11.5px] text-stone-500">
                      {money(
                        rows.reduce((n, r) => n + r.commitment, 0),
                        ccy,
                      )}
                    </span>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      <h3 className="mt-6 text-[12.5px] font-semibold text-ink-900">Annual management fee by partner</h3>
      {sched.base === null ? (
        <p className="mt-1 text-[12px] text-stone-500">
          The management fee in force names no rate, so amounts can’t be worked out. State it as a percentage, e.g. “1.75% on commitments”.
        </p>
      ) : (
        <>
          <p className="mt-1 text-[12px] text-stone-500">
            On commitments at the headline {pctOf(sched.base)}, before any step-down. Capital calls charge these rates from {date(effectiveOf)}; calls issued earlier keep the terms
            they were issued under.
          </p>
          <div className="mt-2 overflow-x-auto">
            <table className="w-full min-w-[620px] text-[12.5px]">
              <thead>
                <tr className="border-b border-stone-200 text-left text-[11.5px] text-stone-500">
                  <th className="py-2 pr-3 font-semibold">Partner</th>
                  <th className="px-3 py-2 font-semibold">Class</th>
                  <th className="px-3 py-2 text-right font-semibold">Commitment</th>
                  <th className="px-3 py-2 text-right font-semibold">At headline</th>
                  <th className="px-3 py-2 text-right font-semibold">Discount</th>
                  <th className="py-2 pl-3 text-right font-semibold">Fee a year</th>
                </tr>
              </thead>
              <tbody>
                {sched.rows.map((r) => (
                  <tr key={r.investorId} className="border-b border-stone-100">
                    <td className="py-2 pr-3 text-ink-900">{investorById(r.investorId)?.name ?? r.investorId}</td>
                    <td className="px-3 py-2 text-stone-600">{r.cls.name}</td>
                    <td className="px-3 py-2 text-right tabular-nums text-stone-600">{money(r.commitment, ccy)}</td>
                    <td className="px-3 py-2 text-right tabular-nums text-stone-600">{money(r.headline!, ccy)}</td>
                    <td className="px-3 py-2 text-right tabular-nums text-stone-600">{r.discount ? `−${money(r.discount, ccy)}` : "—"}</td>
                    <td className="py-2 pl-3 text-right font-semibold tabular-nums text-ink-900">{money(r.net!, ccy)}</td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr className="text-[12.5px]">
                  <td className="py-2.5 pr-3 font-semibold text-ink-900" colSpan={3}>
                    {sched.rows.length} partners
                  </td>
                  <td className="px-3 py-2.5 text-right tabular-nums text-ink-900">{money(sched.headline!, ccy)}</td>
                  <td className="px-3 py-2.5 text-right tabular-nums text-ink-900">{sched.discount ? `−${money(sched.discount, ccy)}` : "—"}</td>
                  <td className="py-2.5 pl-3 text-right font-semibold tabular-nums text-ink-900">{money(sched.net!, ccy)}</td>
                </tr>
              </tfoot>
            </table>
          </div>
        </>
      )}
    </Panel>
  );
}

/** Add, rename and price classes, and put each partner in one. */
function ClassEditor({
  fundId,
  classes,
  setClasses,
  classOf,
  setClassOf,
  source,
  setSource,
  changed,
  headlineCarry,
}: {
  fundId: string;
  classes: DraftClass[];
  setClasses: (c: DraftClass[]) => void;
  classOf: Record<string, string>;
  setClassOf: (m: Record<string, string>) => void;
  source: string;
  setSource: (s: string) => void;
  changed: boolean;
  headlineCarry: number;
}) {
  const partners = capitalAccounts.filter((a) => a.fundId === fundId);
  const edit = (i: number, patch: Partial<DraftClass>) => setClasses(classes.map((c, j) => (j === i ? { ...c, ...patch } : c)));
  const add = () => {
    const letter = String.fromCharCode(65 + classes.length);
    const id = `${letter}-${Date.now().toString(36)}`;
    setClasses([...classes, { id, name: `Class ${letter}`, eligibility: "", feeDiscount: 0, carryRate: headlineCarry / 100, fee: "0", carry: String(headlineCarry) }]);
  };
  const inUse = (id: string) => Object.values(classOf).includes(id);
  return (
    <section className="border-t border-stone-100 pt-4">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h3 className="text-[12.5px] font-semibold text-ink-900">Share classes</h3>
        <span className="text-[11.5px] text-stone-500">The first class is the standard one: everyone not placed in another class.</span>
      </div>
      <div className="mt-3 space-y-2">
        {classes.map((c, i) => (
          <div key={c.id} className="grid items-start gap-2 rounded-[8px] border border-stone-200 p-2.5 sm:grid-cols-[170px_minmax(0,1fr)_128px_140px_32px]">
            <input aria-label="Class name" value={c.name} onChange={(e) => edit(i, { name: e.target.value })} className={input} />
            <input
              aria-label={`Who qualifies for ${c.name}`}
              value={c.eligibility}
              onChange={(e) => edit(i, { eligibility: e.target.value })}
              placeholder={i === 0 ? "All partners not in another class" : "e.g. First close, commitments of $10M or more"}
              className={input}
            />
            <label className="flex items-center gap-1.5 whitespace-nowrap text-[12px] text-stone-500">
              <input
                aria-label={`Management fee discount for ${c.name}`}
                value={c.fee}
                onChange={(e) => edit(i, { fee: e.target.value })}
                inputMode="decimal"
                className={cx(input, "text-right tabular-nums")}
              />
              % off
            </label>
            <label className="flex items-center gap-1.5 whitespace-nowrap text-[12px] text-stone-500">
              <input
                aria-label={`Carry rate for ${c.name}`}
                value={c.carry}
                onChange={(e) => edit(i, { carry: e.target.value })}
                inputMode="decimal"
                className={cx(input, "text-right tabular-nums")}
              />
              % carry
            </label>
            {i > 0 ? (
              <button
                type="button"
                aria-label={`Remove ${c.name}`}
                title={inUse(c.id) ? "Move its partners to another class first" : `Remove ${c.name}`}
                disabled={inUse(c.id)}
                onClick={() => setClasses(classes.filter((_, j) => j !== i))}
                className="flex h-9 items-center justify-center rounded-[8px] text-stone-400 hover:bg-stone-100 hover:text-ink-900 disabled:opacity-30"
              >
                <Trash2 size={14} />
              </button>
            ) : (
              <span />
            )}
          </div>
        ))}
      </div>
      <Button size="sm" variant="secondary" className="mt-2" onClick={add} disabled={classes.length >= 8}>
        <Plus size={13} strokeWidth={2} /> Add a class
      </Button>

      {classes.length > 1 && (
        <div className="mt-4 overflow-x-auto">
          <table className="w-full min-w-[480px] text-[12.5px]">
            <thead>
              <tr className="border-b border-stone-200 text-left text-[11.5px] text-stone-500">
                <th className="py-2 pr-3 font-semibold">Partner</th>
                <th className="px-3 py-2 text-right font-semibold">Commitment</th>
                <th className="py-2 pl-3 font-semibold">Class</th>
              </tr>
            </thead>
            <tbody>
              {partners.map((a) => (
                <tr key={a.investorId} className="border-b border-stone-100">
                  <td className="py-1.5 pr-3 text-ink-900">{investorById(a.investorId)?.name ?? a.investorId}</td>
                  <td className="px-3 py-1.5 text-right tabular-nums text-stone-600">{money(a.commitment)}</td>
                  <td className="py-1.5 pl-3">
                    <select
                      aria-label={`Class for ${investorById(a.investorId)?.name ?? a.investorId}`}
                      value={classes.some((c) => c.id === classOf[a.investorId]) ? classOf[a.investorId] : classes[0].id}
                      onChange={(e) => setClassOf({ ...classOf, [a.investorId]: e.target.value })}
                      className={cx(input, "h-8 max-w-[200px]")}
                    >
                      {classes.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.name || "Unnamed class"}
                        </option>
                      ))}
                    </select>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {changed && (
        <input
          aria-label="Source for the share classes"
          value={source}
          onChange={(e) => setSource(e.target.value)}
          placeholder="Source, e.g. LPA §3.2 (classes of interests) or the side letters dated 12 Mar 2026"
          className={cx(input, "mt-3")}
        />
      )}
    </section>
  );
}

/** What the change does to annual management fees, partner by partner where it moves. */
function FeeImpact({ fundId, before, after }: { fundId: string; before: Terms; after: Terms }) {
  const a = feeSchedule(fundId, before);
  const b = feeSchedule(fundId, after);
  if (a.net === null || b.net === null) return null;
  const moved = b.rows.filter((r) => {
    const was = a.rows.find((x) => x.investorId === r.investorId);
    return was && (was.cls.id !== r.cls.id || was.net !== r.net);
  });
  const delta = b.net - a.net;
  return (
    <div className="mt-4 rounded-[8px] border border-stone-200 p-3 text-[12.5px]">
      <div className="flex flex-wrap justify-between gap-2">
        <span className="font-semibold text-ink-900">Effect on annual management fees</span>
        <span className="tabular-nums text-ink-900">
          {money(a.net)} → {money(b.net)}{" "}
          <span className="text-stone-500">
            ({delta <= 0 ? "−" : "+"}
            {money(Math.abs(delta))}, {pct(a.net ? delta / a.net : 0)})
          </span>
        </span>
      </div>
      {moved.length > 0 && (
        <ul className="mt-2 space-y-0.5 text-stone-600">
          {moved.map((r) => {
            const was = a.rows.find((x) => x.investorId === r.investorId)!;
            return (
              <li key={r.investorId} className="flex justify-between gap-3">
                <span>
                  {investorById(r.investorId)?.name ?? r.investorId}: {was.cls.name} → {r.cls.name}
                </span>
                <span className="tabular-nums">
                  {money(was.net!)} → {money(r.net!)}
                </span>
              </li>
            );
          })}
        </ul>
      )}
      <p className="mt-2 text-[11.5px] text-stone-500">On commitments at the headline rate, before any step-down.</p>
    </div>
  );
}

/** The share classes in force, in one line, for the fund's terms panel. */
export function CurrentClasses({ fundId }: { fundId: string }) {
  const { current } = useEconomics(fundId);
  const cs = classesOf(current.terms);
  if (cs.length === 1) return <>One class</>;
  return <>{cs.map((c) => `${c.name}${c.feeDiscount ? ` (${pctOf(c.feeDiscount)} off the fee)` : ""}`).join(", ")}</>;
}
