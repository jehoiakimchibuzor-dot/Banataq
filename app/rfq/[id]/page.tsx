"use client";

import { useParams } from "next/navigation";
import { useCallback, useEffect, useMemo, useState } from "react";
import type { ReactNode } from "react";

type Item = {
  id: string;
  normalized_name: string;
  quantity: number;
  unit: string;
  target_unit_price: number | null;
};

type Quote = {
  id: string;
  rfq_item_id: string;
  unit_price: number;
  in_stock: boolean;
  notes: string | null;
};

type Vendor = { id: string; name: string };

type Thread = {
  id: string;
  vendor_id: string;
  channel: string;
  status: string;
  negotiation_round: number;
  delivery_fee: number;
  estimated_delivery_time: string | null;
  total_quoted_amount: number | null;
  vendors: Vendor | Vendor[];
  quotes: Quote[];
};

type Recommendation = {
  id: string;
  kind: string;
  payload: Record<string, unknown>;
  total_amount: number;
  delivery_fee: number;
  savings_amount: number;
  savings_pct: number;
};

type Action = {
  id: string;
  thread_id: string;
  action_type: string;
  status: string;
  round: number;
  proposed_message: string | null;
  guardrail_result: {
    escalation?: { required?: boolean; reason?: string | null; severity?: string };
    violations?: string[];
  } | null;
  reason: string | null;
};

type Audit = {
  id: string;
  actor_type: string;
  event_type: string;
  payload: Record<string, unknown>;
  created_at: string;
};

type Data = {
  rfq: {
    id: string;
    org_id: string;
    title: string;
    delivery_location: string;
    currency: string;
    status: string;
    version: number;
    negotiation_aggression: string;
  };
  items: Item[];
  threads: Thread[];
  recommendations: Recommendation[];
  actions: Action[];
  audit: Audit[];
};

const STAGES = ["List parsed", "Outreach", "Quotes in", "Negotiation", "PO sent"];

function money(value: number, currency: string) {
  return `${currency} ${Number(value).toLocaleString(undefined, { maximumFractionDigits: 0 })}`;
}

function vendorName(thread: Thread) {
  return Array.isArray(thread.vendors) ? thread.vendors[0]?.name : thread.vendors?.name;
}

function titleCase(value: string) {
  return value.replace(/_/g, " ").replace(/\b\w/g, (letter) => letter.toUpperCase());
}

function stageIndex(status: string) {
  if (status === "parsed") return 0;
  if (status === "sourcing") return 1;
  if (status === "awaiting_quotes") return 2;
  if (status === "negotiating" || status === "final_offers" || status === "approved") return 3;
  if (status === "po_sent") return 4;
  return -1;
}

function statusClass(status: string) {
  if (status === "po_sent") {
    return "border-emerald-400/30 bg-emerald-400/10 text-emerald-200";
  }
  if (status === "cancelled") {
    return "border-red-400/30 bg-red-400/10 text-red-200";
  }
  if (["approved", "final_offers", "negotiating"].includes(status)) {
    return "border-champagne/30 bg-champagne/10 text-champagne";
  }
  return "border-sky-400/30 bg-sky-400/10 text-sky-200";
}

function actionClass(status: string) {
  if (status === "sent" || status === "approved") {
    return "border-emerald-400/30 bg-emerald-400/10 text-emerald-200";
  }
  if (status === "rejected") {
    return "border-red-400/30 bg-red-400/10 text-red-200";
  }
  return "border-amber-400/30 bg-amber-400/10 text-amber-200";
}

function channelClass(channel: string) {
  if (channel === "whatsapp") {
    return "border-emerald-400/25 bg-emerald-400/10 text-emerald-200";
  }
  if (channel === "email") {
    return "border-sky-400/25 bg-sky-400/10 text-sky-200";
  }
  return "border-amber-400/25 bg-amber-400/10 text-amber-200";
}

function findQuote(threads: Thread[], threadId: string, itemId: string) {
  return threads
    .find((thread) => thread.id === threadId)
    ?.quotes.find((quote) => quote.rfq_item_id === itemId);
}

function Kpi({ label, value, sub }: { label: string; value: ReactNode; sub?: string }) {
  return (
    <div className="card-soft p-4">
      <p className="text-[10px] font-bold uppercase tracking-[0.16em] text-slate-500">{label}</p>
      <p className="mt-2 text-xl font-black tracking-tight text-white">{value}</p>
      {sub && <p className="mt-1 text-xs text-slate-500">{sub}</p>}
    </div>
  );
}

export default function RfqDashboard() {
  const params = useParams<{ id: string }>();
  const [data, setData] = useState<Data | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    const res = await fetch(`/api/rfq/${params.id}`, { cache: "no-store" });
    const json = (await res.json()) as Data & { error?: string };
    if (!res.ok) return setError(json.error ?? "Load failed");
    setData(json);
    setError("");
  }, [params.id]);

  useEffect(() => {
    void load();
    const timer = setInterval(() => void load(), 5000);
    return () => clearInterval(timer);
  }, [load]);

  async function post(path: string, body: Record<string, unknown>) {
    setBusy(true);
    setError("");
    try {
      const res = await fetch(path, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const json = (await res.json()) as { error?: string };
      if (!res.ok) throw new Error(json.error ?? "Request failed");
      await load();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : String(caught));
    } finally {
      setBusy(false);
    }
  }

  async function dispatchAll() {
    if (!data) return;
    setBusy(true);
    setError("");
    try {
      const res = await fetch(`/api/vendors?org_id=${data.rfq.org_id}`);
      const json = (await res.json()) as {
        vendors?: Array<{
          id: string;
          whatsapp_phone: string | null;
          email: string | null;
        }>;
        error?: string;
      };
      if (!res.ok) throw new Error(json.error ?? "Vendor load failed");

      const vendors = json.vendors ?? [];
      if (!vendors.length) throw new Error("No vendors seeded yet");

      await post("/api/rfq/dispatch", {
        rfq_id: data.rfq.id,
        vendors: vendors.map((vendor) => ({
          vendor_id: vendor.id,
          channel: vendor.whatsapp_phone ? "whatsapp" : vendor.email ? "email" : "manual",
          phone: vendor.whatsapp_phone ?? undefined,
          email: vendor.email ?? undefined,
        })),
      });
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : String(caught));
    } finally {
      setBusy(false);
    }
  }

  const comparison = useMemo(() => {
    if (!data) {
      return {
        vendors: [] as Array<{ id: string; name: string; channel: string; thread: Thread }>,
        totals: [] as Array<{ id: string; name: string; goods: number; delivery: number; total: number }>,
        lowestTotal: null as number | null,
      };
    }

    const vendors = data.threads.map((thread) => ({
      id: thread.id,
      name: vendorName(thread) ?? "Vendor",
      channel: thread.channel,
      thread,
    }));

    const totals = vendors.map((vendor) => {
      const goods = data.items.reduce((sum, item) => {
        const quote = findQuote(data.threads, vendor.id, item.id);
        return sum + (quote ? Number(quote.unit_price) * Number(item.quantity) : 0);
      }, 0);
      const delivery = Number(vendor.thread.delivery_fee ?? 0);
      return { ...vendor, goods, delivery, total: goods + delivery };
    });

    return {
      vendors,
      totals,
      lowestTotal: totals.length ? Math.min(...totals.map((entry) => entry.total)) : null,
    };
  }, [data]);

  if (!data) {
    return (
      <main className="mx-auto max-w-7xl px-6 py-12">
        <div className="card animate-pulse">
          <div className="h-3 w-32 rounded bg-white/10" />
          <div className="mt-4 h-8 w-2/3 rounded bg-white/10" />
          <div className="mt-3 h-3 w-1/2 rounded bg-white/5" />
        </div>
        {error && <p className="mt-4 rounded-xl bg-red-500/15 p-3 text-sm text-red-300">{error}</p>}
      </main>
    );
  }

  const currency = data.rfq.currency;
  const currentStage = stageIndex(data.rfq.status);
  const quoteCount = data.threads.reduce((sum, thread) => sum + thread.quotes.length, 0);
  const proposedCount = data.actions.filter((action) => action.status === "proposed").length;
  const winner = data.recommendations.find((rec) => rec.kind === "best_single_vendor");
  const recommendationTotal = winner?.total_amount ?? comparison.lowestTotal ?? 0;

  return (
    <main className="mx-auto max-w-7xl px-6 py-8">
      <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className="eyebrow">Live procurement room</p>
          <p className="mt-1 text-sm text-slate-500">
            Auto-refreshing every 5 seconds · RFQ {data.rfq.id.slice(0, 8)}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <span className="chip">
            <span className="live-dot h-2 w-2 rounded-full bg-emerald-400" />
            Live
          </span>
          <button className="btn-secondary" disabled={busy} onClick={() => void load()}>
            Refresh
          </button>
        </div>
      </div>

      <section className="card overflow-hidden">
        <div className="pointer-events-none absolute -right-20 -top-24 h-64 w-64 rounded-full bg-champagne/10 blur-3xl" />
        <div className="relative">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div className="max-w-3xl">
              <h1 className="text-3xl font-black tracking-tight text-white md:text-4xl">
                {data.rfq.title}
              </h1>
              <p className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-slate-400">
                <span>{data.rfq.delivery_location}</span>
                <span className="text-slate-700">·</span>
                <span>{data.items.length} items</span>
                <span className="text-slate-700">·</span>
                <span>{data.threads.length} vendors contacted</span>
                <span className="text-slate-700">·</span>
                <span>tone: {data.rfq.negotiation_aggression}</span>
              </p>
            </div>
            <div className="text-left sm:text-right">
              <span className={`status-pill ${statusClass(data.rfq.status)}`}>
                <span className="h-1.5 w-1.5 rounded-full bg-current" />
                {titleCase(data.rfq.status)}
              </span>
              <p className="mt-2 text-xs text-slate-500">version {data.rfq.version}</p>
            </div>
          </div>

          <div className="mt-8 grid gap-3 md:grid-cols-5">
            {STAGES.map((stage, index) => {
              const complete = index < currentStage;
              const active = index === currentStage;
              return (
                <div key={stage} className="min-w-0">
                  <div className="flex items-center gap-2">
                    <span
                      className={`grid h-6 w-6 shrink-0 place-items-center rounded-full border text-[10px] font-black ${
                        complete
                          ? "border-emerald-400/30 bg-emerald-400/15 text-emerald-200"
                          : active
                            ? "border-champagne/40 bg-champagne/15 text-champagne"
                            : "border-white/10 bg-white/[0.03] text-slate-600"
                      }`}
                    >
                      {complete ? "✓" : index + 1}
                    </span>
                    <span
                      className={`truncate text-xs font-bold ${
                        active ? "text-white" : complete ? "text-slate-300" : "text-slate-600"
                      }`}
                    >
                      {stage}
                    </span>
                  </div>
                  <div className="mt-2 h-1 overflow-hidden rounded-full bg-white/5">
                    <div
                      className={`h-full rounded-full transition-all duration-500 ${
                        complete || active ? "bg-champagne" : "bg-transparent"
                      }`}
                      style={{ width: complete || active ? "100%" : "0%" }}
                    />
                  </div>
                </div>
              );
            })}
          </div>

          {data.rfq.status === "parsed" && (
            <button className="btn-primary mt-6" disabled={busy} onClick={dispatchAll}>
              Dispatch to all seeded vendors →
            </button>
          )}
        </div>
      </section>

      {error && <p className="mt-4 rounded-xl bg-red-500/15 p-3 text-sm text-red-300">{error}</p>}

      <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
        <Kpi label="Items" value={data.items.length} sub="normalized from messy text" />
        <Kpi label="Vendors" value={data.threads.length} sub="contacted in parallel" />
        <Kpi label="Quotes" value={quoteCount} sub="extracted from replies" />
        <Kpi
          label="Best total"
          value={money(recommendationTotal, currency)}
          sub="including delivery"
        />
        <Kpi
          label="Approvals"
          value={proposedCount}
          sub={proposedCount ? "waiting for you" : "nothing pending"}
        />
      </div>

      <div className="mt-4 grid gap-4 lg:grid-cols-5">
        <section className="card lg:col-span-2">
          <div className="section-head">
            <div>
              <p className="eyebrow">Request</p>
              <h2 className="mt-1 text-xl font-bold">What you asked for</h2>
            </div>
            <span className="chip">{data.items.length} items</span>
          </div>
          <div className="mt-4 overflow-x-auto">
            <table className="table">
              <thead>
                <tr>
                  <th className="th">Item</th>
                  <th className="th text-right">Qty</th>
                  <th className="th text-right">Target</th>
                </tr>
              </thead>
              <tbody>
                {data.items.map((item) => (
                  <tr key={item.id}>
                    <td className="td font-medium text-slate-200">{item.normalized_name}</td>
                    <td className="td text-right text-slate-300">
                      {item.quantity} {item.unit}
                    </td>
                    <td className="td text-right text-slate-400">
                      {item.target_unit_price ? money(item.target_unit_price, currency) : "—"}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        <section className="card lg:col-span-3">
          <div className="section-head">
            <div>
              <p className="eyebrow">Vendor threads</p>
              <h2 className="mt-1 text-xl font-bold">Who replied</h2>
            </div>
            <span className="chip">{data.threads.length} conversations</span>
          </div>
          <div className="mt-4 grid gap-3 md:grid-cols-2">
            {data.threads.map((thread) => (
              <div key={thread.id} className="card-soft p-4">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <p className="font-bold text-white">{vendorName(thread)}</p>
                    <p className="mt-1 text-xs text-slate-500">
                      round {thread.negotiation_round} · {thread.quotes.length} quotes
                    </p>
                  </div>
                  <span className={`rounded-full border px-2 py-0.5 text-[10px] font-bold uppercase ${channelClass(thread.channel)}`}>
                    {thread.channel}
                  </span>
                </div>
                <div className="mt-3 flex flex-wrap gap-1.5">
                  <span className="chip">{titleCase(thread.status)}</span>
                  <span className="chip">
                    delivery {money(Number(thread.delivery_fee ?? 0), currency)}
                  </span>
                </div>
                <div className="mt-3 flex flex-wrap gap-1.5">
                  {thread.quotes.map((quote) => {
                    const item = data.items.find((entry) => entry.id === quote.rfq_item_id);
                    return (
                      <span key={quote.id} className="rounded-lg bg-black/30 px-2 py-1 text-[11px] text-slate-300">
                        {item?.normalized_name ?? "item"}:{" "}
                        <span className="font-bold text-slate-100">{money(quote.unit_price, currency)}</span>
                      </span>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>
        </section>
      </div>

      <section className="card mt-4">
        <div className="section-head">
          <div>
            <p className="eyebrow">One-page decision table</p>
            <h2 className="mt-1 text-xl font-bold">Price comparison</h2>
          </div>
          <span className="chip-gold">Lowest price highlighted</span>
        </div>

        <div className="mt-4 overflow-x-auto">
          <table className="table min-w-[760px]">
            <thead>
              <tr>
                <th className="th">Item</th>
                {comparison.vendors.map((vendor) => (
                  <th key={vendor.id} className="th text-right">
                    <span className="block text-slate-300">{vendor.name}</span>
                    <span className={`mt-1 inline-flex rounded-full border px-2 py-0.5 text-[9px] ${channelClass(vendor.channel)}`}>
                      {vendor.channel}
                    </span>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {data.items.map((item) => {
                const prices = comparison.vendors.map((vendor) => ({
                  id: vendor.id,
                  price: findQuote(data.threads, vendor.id, item.id)?.unit_price ?? null,
                }));
                const available = prices.filter((entry) => entry.price !== null);
                const best = available.length
                  ? Math.min(...available.map((entry) => Number(entry.price)))
                  : null;

                return (
                  <tr key={item.id}>
                    <td className="td">
                      <p className="font-semibold text-slate-100">{item.normalized_name}</p>
                      <p className="mt-0.5 text-xs text-slate-500">
                        {item.quantity} {item.unit}
                      </p>
                    </td>
                    {prices.map((entry) => (
                      <td
                        key={entry.id}
                        className={`td text-right ${
                          entry.price !== null && entry.price === best
                            ? "bg-emerald-400/[0.07] font-bold text-emerald-200"
                            : "text-slate-300"
                        }`}
                      >
                        {entry.price !== null ? money(Number(entry.price), currency) : "—"}
                      </td>
                    ))}
                  </tr>
                );
              })}
              <tr className="bg-white/[0.025]">
                <td className="td font-semibold text-slate-300">Delivery fee</td>
                {comparison.totals.map((entry) => (
                  <td key={entry.id} className="td text-right text-slate-400">
                    {money(entry.delivery, currency)}
                  </td>
                ))}
              </tr>
              <tr className="bg-white/[0.055]">
                <td className="td font-black text-white">Total</td>
                {comparison.totals.map((entry) => (
                  <td
                    key={entry.id}
                    className={`td text-right font-black ${
                      entry.total === comparison.lowestTotal ? "text-emerald-300" : "text-slate-200"
                    }`}
                  >
                    {money(entry.total, currency)}
                    {entry.total === comparison.lowestTotal && (
                      <span className="ml-2 rounded-full bg-emerald-400/15 px-2 py-0.5 text-[9px] font-bold uppercase tracking-wide text-emerald-200">
                        Best
                      </span>
                    )}
                  </td>
                ))}
              </tr>
            </tbody>
          </table>
        </div>
      </section>

      <section className="card mt-4">
        <div className="section-head">
          <div>
            <p className="eyebrow">Negotiation</p>
            <h2 className="mt-1 text-xl font-bold">AI drafts. You approve.</h2>
            <p className="mt-1 text-sm text-slate-500">
              Nothing is sent to a vendor until a human clicks approve.
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <button
              className="btn-secondary"
              disabled={busy}
              onClick={() => post("/api/rfq/close", { rfq_id: data.rfq.id })}
            >
              Close negotiation
            </button>
            <button
              className="btn-primary"
              disabled={busy}
              onClick={() => post("/api/rfq/recommendations", { rfq_id: data.rfq.id })}
            >
              Compute recommendations
            </button>
          </div>
        </div>

        {data.actions.length === 0 && (
          <p className="mt-4 rounded-xl border border-dashed border-white/10 p-4 text-sm text-slate-500">
            No proposals yet. Once vendor replies arrive, the agent drafts counter-offers here.
          </p>
        )}

        <div className="mt-4 grid gap-3 lg:grid-cols-2">
          {data.actions.map((action) => {
            const escalation = action.guardrail_result?.escalation;
            const thread = data.threads.find((entry) => entry.id === action.thread_id);
            return (
              <div key={action.id} className="card-soft p-4">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <p className="text-sm font-bold text-white">
                      {titleCase(action.action_type)} · round {action.round}
                    </p>
                    <p className="mt-1 text-xs text-slate-500">
                      {thread ? vendorName(thread) : action.thread_id.slice(0, 8)}
                    </p>
                  </div>
                  <span className={`rounded-full border px-2.5 py-1 text-[10px] font-bold uppercase ${actionClass(action.status)}`}>
                    {action.status}
                  </span>
                </div>

                {action.reason && <p className="mt-3 text-xs leading-relaxed text-slate-400">{action.reason}</p>}

                {action.proposed_message && (
                  <p className="mt-3 rounded-xl border border-white/10 bg-black/30 p-3 text-sm leading-relaxed text-slate-200">
                    {action.proposed_message}
                  </p>
                )}

                {escalation?.required && (
                  <p className="mt-3 rounded-lg bg-amber-400/10 px-3 py-2 text-xs text-amber-200">
                    Escalated: {escalation.reason ?? "guardrail"} ({escalation.severity})
                  </p>
                )}

                {action.status === "proposed" && (
                  <div className="mt-4 flex flex-wrap gap-2">
                    <button
                      className="btn-primary"
                      disabled={busy}
                      onClick={() =>
                        post("/api/negotiation/approve", { action_id: action.id, decision: "approve" })
                      }
                    >
                      Approve & send
                    </button>
                    <button
                      className="btn-danger"
                      disabled={busy}
                      onClick={() =>
                        post("/api/negotiation/approve", { action_id: action.id, decision: "reject" })
                      }
                    >
                      Reject
                    </button>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </section>

      <section className="card mt-4">
        <div className="section-head">
          <div>
            <p className="eyebrow">Recommendation</p>
            <h2 className="mt-1 text-xl font-bold">The buying decision</h2>
          </div>
          <span className="chip">{data.recommendations.length} options</span>
        </div>

        {data.recommendations.length === 0 && (
          <p className="mt-4 text-sm text-slate-500">Compute recommendations to compare vendors.</p>
        )}

        <div className="mt-4 grid gap-4 md:grid-cols-2">
          {data.recommendations.map((rec) => {
            const isWinner = rec.kind === "best_single_vendor";
            return (
              <div
                key={rec.id}
                className={`relative overflow-hidden rounded-xl border p-5 ${
                  isWinner
                    ? "border-champagne/30 bg-champagne/[0.055]"
                    : "border-white/10 bg-white/[0.03]"
                }`}
              >
                {isWinner && (
                  <span className="absolute right-3 top-3 rounded-full bg-champagne px-2.5 py-1 text-[9px] font-black uppercase tracking-wide text-ink">
                    Recommended
                  </span>
                )}
                <p className="text-sm font-bold text-slate-200">
                  {isWinner ? "Best single vendor" : "Optimal split order"}
                </p>
                <p className="mt-3 text-3xl font-black tracking-tight text-white">
                  {money(rec.total_amount, currency)}
                </p>
                <div className="mt-3 flex flex-wrap gap-1.5">
                  <span className="chip">delivery {money(rec.delivery_fee, currency)}</span>
                  <span className="chip">
                    savings {money(rec.savings_amount, currency)} ({Number(rec.savings_pct).toFixed(1)}%)
                  </span>
                </div>
                <button
                  className="btn-primary mt-5 w-full"
                  disabled={busy || data.rfq.status !== "final_offers"}
                  onClick={() =>
                    post("/api/po/send", { rfq_id: data.rfq.id, recommendation_id: rec.id })
                  }
                >
                  {data.rfq.status === "po_sent" ? "PO sent ✓" : "Approve & send PO"}
                </button>
              </div>
            );
          })}
        </div>
      </section>

      <section className="card mt-4">
        <div className="section-head">
          <div>
            <p className="eyebrow">Audit trail</p>
            <h2 className="mt-1 text-xl font-bold">Every decision, logged</h2>
          </div>
          <span className="chip">Latest {Math.min(data.audit?.length ?? 0, 10)}</span>
        </div>
        <div className="mt-4 space-y-2">
          {(data.audit ?? []).slice(0, 10).map((entry) => (
            <div
              key={entry.id}
              className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-white/5 bg-black/20 px-3 py-2 text-xs"
            >
              <span className="flex items-center gap-2 text-slate-300">
                <span className="h-1.5 w-1.5 rounded-full bg-champagne/70" />
                <span className="font-semibold text-slate-400">{entry.actor_type}</span>
                <span>{titleCase(entry.event_type)}</span>
              </span>
              <span className="text-slate-600">{new Date(entry.created_at).toLocaleString()}</span>
            </div>
          ))}
        </div>
      </section>

      <p className="mt-6 pb-4 text-center text-xs text-slate-600">
        Banataq · human-approved procurement · suppliers never install an app
      </p>
    </main>
  );
}
