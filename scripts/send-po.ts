import { createClient } from "@supabase/supabase-js";

(process as typeof process & { loadEnvFile?: (path?: string) => void }).loadEnvFile?.(".env");

const RFQ_ID = "810f88cc-6f6e-465d-9d56-70451e1b6443";
const ACTOR_ID = "00000000-0000-0000-0000-000000000010";
const db = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL!,
  process.env.SUPABASE_SERVICE_ROLE_KEY!,
);

function fail(error: { message: string } | null, context: string) {
  if (error) throw new Error(`${context}: ${error.message}`);
}

async function setStatus(status: string, reason: string) {
  const { data: current } = await db
    .from("rfqs")
    .select("status, version, org_id")
    .eq("id", RFQ_ID)
    .single();
  if (!current) throw new Error("RFQ not found");
  fail(
    (
      await db
        .from("rfqs")
        .update({ status, version: Number(current.version ?? 0) + 1 })
        .eq("id", RFQ_ID)
    ).error,
    `set status ${status}`,
  );
  await db.from("audit_events").insert({
    org_id: current.org_id,
    rfq_id: RFQ_ID,
    actor_type: "user",
    event_type: "rfq_state_transition",
    payload: { from: current.status, to: status, reason } as never,
  });
}

async function main() {
  let { data: rfq } = await db
    .from("rfqs")
    .select("id, org_id, title, delivery_location, currency, status, version")
    .eq("id", RFQ_ID)
    .single();
  if (!rfq) throw new Error("RFQ not found");

  if (rfq.status !== "final_offers") {
    if (rfq.status === "sourcing") {
      await setStatus("awaiting_quotes", "quotes collected");
      ({ data: rfq } = await db
        .from("rfqs")
        .select("id, org_id, title, delivery_location, currency, status, version")
        .eq("id", RFQ_ID)
        .single());
    }
    if (rfq?.status === "awaiting_quotes") {
      await setStatus("final_offers", "recommendations computed");
      ({ data: rfq } = await db
        .from("rfqs")
        .select("id, org_id, title, delivery_location, currency, status, version")
        .eq("id", RFQ_ID)
        .single());
    }
  }
  if (rfq?.status !== "final_offers") throw new Error(`Unexpected RFQ status: ${rfq?.status}`);

  const { data: recommendation } = await db
    .from("rfq_recommendations")
    .select("id, kind, payload, total_amount, delivery_fee, is_current")
    .eq("rfq_id", RFQ_ID)
    .eq("kind", "best_single_vendor")
    .eq("is_current", true)
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (!recommendation) throw new Error("No current single-vendor recommendation");

  await setStatus("approved", `buyer approved ${recommendation.kind}`);

  const { data: po, error: poError } = await db
    .from("purchase_orders")
    .insert({
      rfq_id: RFQ_ID,
      recommendation_id: recommendation.id,
      status: "approved",
      payload: {
        kind: recommendation.kind,
        lines: recommendation.payload,
        total: recommendation.total_amount,
        delivery_fee: recommendation.delivery_fee,
        currency: rfq.currency,
        note: "approved from backend demo console",
      },
      approved_by: ACTOR_ID,
      approved_at: new Date().toISOString(),
    })
    .select("id")
    .single();
  fail(poError, "create PO");
  if (!po) throw new Error("PO insert returned no row");

  await db.from("approval_events").insert({
    org_id: rfq.org_id,
    entity_type: "purchase_order",
    entity_id: po.id,
    decision: "approve",
    actor_id: ACTOR_ID,
    note: `approved ${recommendation.kind}`,
  });

  const payload = recommendation.payload as {
    thread_id?: string;
    selections?: Array<{ thread_id: string }>;
  };
  const threadIds = Array.from(
    new Set([
      ...(payload.thread_id ? [payload.thread_id] : []),
      ...(payload.selections ?? []).map((selection) => selection.thread_id),
    ]),
  );

  const sends: Array<Record<string, unknown>> = [];
  for (const threadId of threadIds) {
    const { data: thread } = await db
      .from("rfq_vendor_threads")
      .select("id, channel, last_message_at, vendors ( name )")
      .eq("id", threadId)
      .maybeSingle();
    if (!thread) continue;
    const vendor = Array.isArray(thread.vendors) ? thread.vendors[0] : thread.vendors;

    const message =
      `PO CONFIRMATION — ${rfq.title}\n` +
      `Total: ${rfq.currency} ${Number(recommendation.total_amount).toLocaleString()} ` +
      `(delivery: ${rfq.currency} ${Number(recommendation.delivery_fee).toLocaleString()})\n` +
      `Deliver to: ${rfq.delivery_location}\n` +
      `Please reply to confirm.`;

    fail(
      (
        await db.from("outreach_messages").insert({
          thread_id: thread.id,
          direction: "outbound",
          channel: thread.channel,
          external_message_id: null,
          template_name: null,
          body: message,
          status: "sent",
          sent_at: new Date().toISOString(),
        })
      ).error,
      "log PO message",
    );
    sends.push({ threadId: thread.id, vendor: vendor?.name ?? "Vendor", status: "sent" });
  }

  await db
    .from("purchase_orders")
    .update({ status: "sent", sent_at: new Date().toISOString() })
    .eq("id", po.id);
  await db.from("rfq_vendor_threads").update({ status: "final_offer" }).eq("rfq_id", RFQ_ID);

  await setStatus("po_sent", "PO dispatched");

  await db.from("audit_events").insert({
    org_id: rfq.org_id,
    rfq_id: RFQ_ID,
    actor_type: "user",
    event_type: "po_sent",
    payload: { po_id: po.id, recommendation_id: recommendation.id, sends } as never,
  });

  console.log(`PO ${po.id} approved and sent. RFQ status: po_sent.`);
  console.log(`Sends: ${JSON.stringify(sends)}`);
}

main().catch((error) => {
  console.error("PO failed:", error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
