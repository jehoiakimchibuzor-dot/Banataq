import { createClient } from "@supabase/supabase-js";

(process as typeof process & { loadEnvFile?: (path?: string) => void }).loadEnvFile?.(".env");

const RFQ_ID = "810f88cc-6f6e-465d-9d56-70451e1b6443";
const ORG_ID = "00000000-0000-0000-0000-000000000001";
const VENDOR_IDS = [
  "00000000-0000-0000-0000-000000000031",
  "00000000-0000-0000-0000-000000000032",
  "00000000-0000-0000-0000-000000000033",
];
const db = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL!,
  process.env.SUPABASE_SERVICE_ROLE_KEY!,
);

function fail(error: { message: string } | null, context: string) {
  if (error) throw new Error(`${context}: ${error.message}`);
}

async function main() {
  const { data: rfq } = await db
    .from("rfqs")
    .select("id, org_id, title, delivery_location, status, version")
    .eq("id", RFQ_ID)
    .single();
  if (!rfq) throw new Error("RFQ not found");

  const { data: items } = await db
    .from("rfq_items")
    .select("raw_name, quantity, unit")
    .eq("rfq_id", RFQ_ID)
    .order("sort_order");
  const summary = (items ?? [])
    .map((item) => `${item.quantity} ${item.unit} ${item.raw_name}`)
    .join(", ");

  const { data: oldThreads } = await db
    .from("rfq_vendor_threads")
    .select("id")
    .eq("rfq_id", RFQ_ID);
  const oldIds = oldThreads?.map((row) => row.id) ?? [];
  if (oldIds.length) {
    await db.from("outreach_messages").delete().in("thread_id", oldIds);
    await db.from("scheduled_jobs").delete().in("thread_id", oldIds);
    await db.from("rfq_vendor_threads").delete().in("id", oldIds);
  }

  const now = new Date().toISOString();
  for (const vendorId of VENDOR_IDS) {
    const { data: thread, error } = await db
      .from("rfq_vendor_threads")
      .insert({
        rfq_id: RFQ_ID,
        vendor_id: vendorId,
        channel: "manual",
        external_thread_id: null,
        status: "awaiting_quote",
      })
      .select("id")
      .single();
    fail(error, "create thread");
    if (!thread) throw new Error("thread insert returned no row");

    fail(
      (
        await db.from("outreach_messages").insert({
          thread_id: thread.id,
          direction: "outbound",
          channel: "manual",
          external_message_id: null,
          template_name: null,
          body: `RFQ quote request: ${summary}. Delivery: ${rfq.delivery_location}`,
          status: "sent",
          sent_at: now,
        })
      ).error,
      "log outreach",
    );

    for (const [jobType, hours, prefix] of [
      ["follow_up", 2, "followup"],
      ["quote_timeout", 24, "quote-timeout"],
    ] as const) {
      fail(
        (
          await db.from("scheduled_jobs").insert({
            org_id: ORG_ID,
            rfq_id: RFQ_ID,
            thread_id: thread.id,
            job_type: jobType,
            idempotency_key: `${prefix}:${thread.id}`,
            due_at: new Date(Date.now() + hours * 60 * 60 * 1000).toISOString(),
            payload: {},
          })
        ).error,
        `schedule ${jobType}`,
      );
    }
  }

  fail(
    (
      await db
        .from("rfqs")
        .update({ status: "sourcing", version: (rfq.version ?? 0) + 1 })
        .eq("id", RFQ_ID)
    ).error,
    "update RFQ",
  );

  await db.from("audit_events").insert({
    org_id: ORG_ID,
    rfq_id: RFQ_ID,
    actor_type: "user",
    event_type: "rfq_dispatched_manual",
    payload: { vendor_ids: VENDOR_IDS, summary } as never,
  });

  console.log(`Dispatched RFQ ${RFQ_ID} to ${VENDOR_IDS.length} vendors (manual).`);
  console.log(`Dashboard: http://localhost:3000/rfq/${RFQ_ID}`);
}

main().catch((error) => {
  console.error("Force dispatch failed:", error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
