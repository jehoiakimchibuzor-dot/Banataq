"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";

type Item = {
  raw_name: string;
  normalized_name: string;
  quantity: number;
  unit: string;
  target_unit_price: number | null;
};

type Vendor = {
  id: string;
  name: string;
  whatsapp_phone: string | null;
  email: string | null;
  category: string | null;
};

type Channel = "whatsapp" | "email" | "manual";
type Selection = { vendor_id: string; channel: Channel; phone: string; email: string };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export default function NewRfqPage() {
  const router = useRouter();
  const [orgId, setOrgId] = useState("");
  const [rawText, setRawText] = useState("");
  const [items, setItems] = useState<Item[]>([]);
  const [rfqId, setRfqId] = useState("");
  const [vendors, setVendors] = useState<Vendor[]>([]);
  const [selections, setSelections] = useState<Selection[]>([]);
  const [newVendor, setNewVendor] = useState({ name: "", phone: "", email: "" });
  const [missing, setMissing] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const loadVendors = useCallback(async () => {
    if (!UUID.test(orgId)) return;
    const res = await fetch(`/api/vendors?org_id=${orgId}`);
    const json = (await res.json()) as { vendors?: Vendor[] };
    setVendors(json.vendors ?? []);
  }, [orgId]);

  useEffect(() => {
    void loadVendors();
  }, [loadVendors]);

  async function parse() {
    setError("");
    if (!UUID.test(orgId)) return setError("Enter a valid organization UUID.");
    if (!rawText.trim()) return setError("Paste a supply list first.");
    setBusy(true);
    try {
      const res = await fetch("/api/rfq/parse", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ org_id: orgId, raw_text: rawText }),
      });
      const json = (await res.json()) as {
        rfq?: { id: string };
        preview?: { items: Item[]; missing_critical_info: string[] };
        error?: string;
      };
      if (!res.ok || !json.rfq) throw new Error(json.error ?? "Parse failed");
      setRfqId(json.rfq.id);
      setItems(json.preview?.items ?? []);
      setMissing(json.preview?.missing_critical_info ?? []);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : String(caught));
    } finally {
      setBusy(false);
    }
  }

  function patchItem(index: number, patch: Partial<Item>) {
    setItems((current) => current.map((item, i) => (i === index ? { ...item, ...patch } : item)));
  }

  async function confirm() {
    setError("");
    setBusy(true);
    try {
      const res = await fetch("/api/rfq/confirm", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ rfq_id: rfqId, items }),
      });
      const json = (await res.json()) as { error?: string };
      if (!res.ok) throw new Error(json.error ?? "Confirm failed");
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : String(caught));
    } finally {
      setBusy(false);
    }
  }

  async function addVendor() {
    setError("");
    if (!newVendor.name.trim()) return setError("Vendor name required.");
    setBusy(true);
    try {
      const res = await fetch("/api/vendors", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          org_id: orgId,
          name: newVendor.name,
          whatsapp_phone: newVendor.phone || undefined,
          email: newVendor.email || undefined,
        }),
      });
      const json = (await res.json()) as { error?: string };
      if (!res.ok) throw new Error(json.error ?? "Vendor create failed");
      setNewVendor({ name: "", phone: "", email: "" });
      await loadVendors();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : String(caught));
    } finally {
      setBusy(false);
    }
  }

  function addSelection(vendorId: string) {
    const vendor = vendors.find((entry) => entry.id === vendorId);
    if (!vendor) return;
    const channel: Channel = vendor.whatsapp_phone ? "whatsapp" : vendor.email ? "email" : "manual";
    setSelections((current) => [
      ...current,
      {
        vendor_id: vendor.id,
        channel,
        phone: vendor.whatsapp_phone ?? "",
        email: vendor.email ?? "",
      },
    ]);
  }

  async function dispatch() {
    setError("");
    if (!selections.length) return setError("Select at least one vendor.");
    setBusy(true);
    try {
      const res = await fetch("/api/rfq/dispatch", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ rfq_id: rfqId, vendors: selections }),
      });
      const json = (await res.json()) as { error?: string };
      if (!res.ok) throw new Error(json.error ?? "Dispatch failed");
      router.push(`/rfq/${rfqId}`);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : String(caught));
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="mx-auto max-w-5xl px-6 py-10">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="eyebrow">New RFQ</p>
          <h1 className="mt-2 text-3xl font-black tracking-tight text-white md:text-4xl">
            Messy list → compared quotes
          </h1>
          <p className="mt-2 max-w-2xl text-sm leading-relaxed text-slate-400">
            Paste the list exactly how you would send it on WhatsApp. You can edit every item before
            any vendor is contacted.
          </p>
        </div>
        <span className="chip">Text-first · human-approved</span>
      </div>

      {error && <p className="mt-4 rounded-xl bg-red-500/15 p-3 text-sm text-red-300">{error}</p>}

      <section className="card mt-6">
        <div className="flex items-center gap-2">
          <span className="grid h-6 w-6 place-items-center rounded-full bg-champagne/15 text-[10px] font-black text-champagne">
            1
          </span>
          <p className="text-sm font-bold text-white">Tell us what you need</p>
        </div>
        <label className="mt-5 block text-sm font-medium text-slate-300">Organization UUID</label>
        <input
          className="field mt-1.5"
          value={orgId}
          onChange={(event) => setOrgId(event.target.value)}
          placeholder="00000000-0000-0000-0000-000000000000"
        />
        <label className="mt-5 block text-sm font-medium text-slate-300">
          Supply list (paste anything)
        </label>
        <textarea
          className="field mt-1.5 h-40 resize-y"
          value={rawText}
          onChange={(event) => setRawText(event.target.value)}
          placeholder="50 bags Dangote cement, 20 lengths 12mm rod, 10 buckets emulsion paint. Gwarinpa Abuja. Need by Monday. Budget 9k per bag."
        />
        <button className="btn-primary mt-4" onClick={parse} disabled={busy}>
          {busy ? "Parsing…" : "1. Parse list →"}
        </button>
      </section>

      {items.length > 0 && (
        <section className="card mt-6">
          <div className="flex items-center gap-2">
            <span className="grid h-6 w-6 place-items-center rounded-full bg-champagne/15 text-[10px] font-black text-champagne">
              2
            </span>
            <div>
              <p className="text-sm font-bold text-white">Check the parsed items</p>
              <p className="text-xs text-slate-500">Edit anything the AI got wrong before confirming.</p>
            </div>
          </div>
          {missing.length > 0 && (
            <p className="mt-3 rounded-lg bg-amber-400/10 px-3 py-2 text-sm text-amber-300">
              Missing: {missing.join(", ")}
            </p>
          )}
          <div className="mt-4 hidden gap-2 px-1 text-[10px] font-bold uppercase tracking-[0.14em] text-slate-500 md:grid md:grid-cols-4">
            <span>Item</span>
            <span>Quantity</span>
            <span>Unit</span>
            <span>Target price</span>
          </div>
          <div className="mt-2 space-y-3">
            {items.map((item, index) => (
              <div key={index} className="grid gap-2 md:grid-cols-4">
                <input
                  className="field"
                  value={item.normalized_name}
                  onChange={(event) => patchItem(index, { normalized_name: event.target.value })}
                />
                <input
                  type="number"
                  className="field"
                  value={item.quantity}
                  onChange={(event) => patchItem(index, { quantity: Number(event.target.value) })}
                />
                <input
                  className="field"
                  value={item.unit}
                  onChange={(event) => patchItem(index, { unit: event.target.value })}
                />
                <input
                  className="field"
                  placeholder="target price"
                  value={item.target_unit_price ?? ""}
                  onChange={(event) =>
                    patchItem(index, {
                      target_unit_price: event.target.value ? Number(event.target.value) : null,
                    })
                  }
                />
              </div>
            ))}
          </div>
          <button
            className="btn-primary mt-5"
            onClick={confirm}
            disabled={busy}
          >
            2. Confirm items
          </button>
        </section>
      )}

      {rfqId && (
        <section className="card mt-6">
          <div className="flex items-center gap-2">
            <span className="grid h-6 w-6 place-items-center rounded-full bg-champagne/15 text-[10px] font-black text-champagne">
              3
            </span>
            <div>
              <p className="text-sm font-bold text-white">Choose who to contact</p>
              <p className="text-xs text-slate-500">
                Add a vendor or pick from your list. Manual is the concierge fallback.
              </p>
            </div>
          </div>
          <div className="mt-4 grid gap-2 md:grid-cols-4">
            <input
              className="field"
              placeholder="Vendor name"
              value={newVendor.name}
              onChange={(event) => setNewVendor({ ...newVendor, name: event.target.value })}
            />
            <input
              className="field"
              placeholder="+234…"
              value={newVendor.phone}
              onChange={(event) => setNewVendor({ ...newVendor, phone: event.target.value })}
            />
            <input
              className="field"
              placeholder="email@example.com"
              value={newVendor.email}
              onChange={(event) => setNewVendor({ ...newVendor, email: event.target.value })}
            />
            <button
              className="btn-secondary"
              onClick={addVendor}
              disabled={busy}
            >
              Add vendor
            </button>
          </div>

          <div className="mt-5 flex gap-2">
            <select
              className="field flex-1"
              defaultValue=""
              onChange={(event) => {
                if (event.target.value) addSelection(event.target.value);
                event.target.value = "";
              }}
            >
              <option value="">Select a vendor to contact…</option>
              {vendors.map((vendor) => (
                <option key={vendor.id} value={vendor.id}>
                  {vendor.name} — {vendor.whatsapp_phone ?? vendor.email ?? "manual"}
                </option>
              ))}
            </select>
          </div>

          {selections.map((selection, index) => (
            <div key={index} className="mt-2 flex items-center gap-3 text-sm">
              <span className="text-slate-300">{vendors.find((v) => v.id === selection.vendor_id)?.name}</span>
              <select
                className="field w-auto py-1.5"
                value={selection.channel}
                onChange={(event) => {
                  const channel = event.target.value as Channel;
                  setSelections((current) =>
                    current.map((entry, i) => (i === index ? { ...entry, channel } : entry)),
                  );
                }}
              >
                <option value="whatsapp">WhatsApp</option>
                <option value="email">Email</option>
                <option value="manual">Manual</option>
              </select>
              <button
                className="text-xs font-semibold text-red-300 hover:text-red-200"
                onClick={() => setSelections((current) => current.filter((_, i) => i !== index))}
              >
                remove
              </button>
            </div>
          ))}

          <button
            className="btn-primary mt-5"
            onClick={dispatch}
            disabled={busy}
          >
            3. Dispatch RFQ to {selections.length} vendor{selections.length === 1 ? "" : "s"}
          </button>
        </section>
      )}
    </main>
  );
}
