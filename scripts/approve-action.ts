import { createClient } from "@supabase/supabase-js";

(process as typeof process & { loadEnvFile?: (path?: string) => void }).loadEnvFile?.(".env");

const ACTOR_ID = "00000000-0000-0000-0000-000000000010";
const db = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL!,
  process.env.SUPABASE_SERVICE_ROLE_KEY!,
);

function fail(error: { message: string } | null, context: string) {
  if (error) throw new Error(`${context}: ${error.message}`);
}

async function main() {
  const { data: actions } = await db
    .from("negotiation_actions")
    .select("id, thread_id, status, action_type, round, proposed_message, guardrail_result")
    .eq("status", "proposed")
    .order("created_at", { ascending: true });
  const action = actions?.[0];
  if (!action) throw new Error("No proposed negotiation action found");

  const guardrails = action.guardrail_result as { escalation?: { required?: boolean } } | null;
  if (guardrails?.escalation?.required) {
    throw new Error("This action requires escalation approval; refusing to auto-approve");
  }

  const { data: thread } = await db
    .from("rfq_vendor_threads")
    .select("id, rfq_id, vendor_id, channel, status, negotiation_round, last_message_at, vendors ( name )")
    .eq("id", action.thread_id)
    .single();
  if (!thread) throw new Error("Thread not found");

  const { data: rfq } = await db
    .from("rfqs")
    .select("id, org_id, title, delivery_location, status")
    .eq("id", thread.rfq_id)
    .single();
  if (!rfq) throw new Error("RFQ not found");

  const message = action.proposed_message ?? "";
  if (!message && action.action_type !== "no_action") throw new Error("No message to send");

  const now = new Date().toISOString();
  fail(
    (
      await db
        .from("negotiation_actions")
        .update({
          status: "approved",
          approved_by: ACTOR_ID,
          approved_at: now,
          reason: "approved by demo operator",
        })
        .eq("id", action.id)
    ).error,
    "approve action",
  );

  fail(
    (
      await db.from("approval_events").insert({
        org_id: rfq.org_id,
        entity_type: "negotiation_action",
        entity_id: action.id,
        decision: "approve",
        actor_id: ACTOR_ID,
        note: "approved from backend demo console",
      })
    ).error,
    "approval event",
  );

  if (action.action_type === "no_action" || !message) {
    console.log(`Approved action ${action.id} (no outbound message).`);
    return;
  }

  // Manual channel is concierge-sent: log the copy, no external API call.
  const vendor = Array.isArray(thread.vendors) ? thread.vendors[0] : thread.vendors;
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
        sent_at: now,
      })
    ).error,
    "log outbound",
  );

  const nextRound = Number(thread.negotiation_round ?? 0) + 1;
  fail(
    (
      await db
        .from("rfq_vendor_threads")
        .update({
          status: "negotiating",
          negotiation_round: nextRound,
          last_message_at: now,
        })
        .eq("id", thread.id)
    ).error,
    "update thread",
  );

  fail(
    (
      await db
        .from("negotiation_actions")
        .update({ status: "sent", sent_at: now })
        .eq("id", action.id)
    ).error,
    "mark sent",
  );

  await db.from("audit_events").insert({
    org_id: rfq.org_id,
    rfq_id: rfq.id,
    thread_id: thread.id,
    actor_type: "user",
    event_type: "negotiation_sent",
    payload: {
      action_id: action.id,
      channel: thread.channel,
      vendor: vendor?.name ?? "Vendor",
      status: "sent",
      round: nextRound,
    } as never,
  });

  console.log(`Approved and sent action ${action.id} to ${vendor?.name ?? "vendor"} (manual).`);
  console.log(`Message: ${message.slice(0, 200)}`);
}

main().catch((error) => {
  console.error("Approval failed:", error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
