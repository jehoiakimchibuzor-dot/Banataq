import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { logOutbound, sendOnChannel } from "@/lib/channel-send";
import { createServerSupabase, createServiceSupabase } from "@/lib/supabase/server";
import { transitionRfq } from "@/lib/state-machine";
import { uuidString } from "@/lib/validation";

const bodySchema = z.object({
  action_id: uuidString,
  decision: z.enum(["approve", "reject"]),
  note: z.string().optional(),
  edited_message: z.string().optional(),
  override_reason: z.string().optional(),
});

export async function POST(request: NextRequest) {
  const body = bodySchema.parse(await request.json());
  const db = createServiceSupabase();

  const { data: action } = await db
    .from("negotiation_actions")
    .select(
      "id, thread_id, status, action_type, round, proposed_message, proposed_terms, guardrail_result, reason, rfq_vendor_threads ( id, rfq_id, vendor_id, channel, status, negotiation_round, last_message_at, vendors ( id, name, whatsapp_phone, email ) )",
    )
    .eq("id", body.action_id)
    .maybeSingle();

  if (!action) {
    return NextResponse.json({ error: "Action not found" }, { status: 404 });
  }

  const thread = Array.isArray(action.rfq_vendor_threads)
    ? action.rfq_vendor_threads[0]
    : action.rfq_vendor_threads;

  if (!thread) {
    return NextResponse.json({ error: "Thread not found" }, { status: 404 });
  }

  const { data: rfq } = await db
    .from("rfqs")
    .select("id, org_id, title, delivery_location, status, version, currency")
    .eq("id", thread.rfq_id)
    .maybeSingle();

  if (!rfq) {
    return NextResponse.json({ error: "RFQ not found" }, { status: 404 });
  }

  const supabase = await createServerSupabase();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }
  const { data: allowed } = await supabase.rpc("can_access_org", { p_org_id: rfq.org_id });
  if (!allowed) {
    return NextResponse.json({ error: "forbidden" }, { status: 403 });
  }

  const escalation = (action.guardrail_result as { escalation?: { required?: boolean } } | null)
    ?.escalation;

  if (body.decision === "reject") {
    await db
      .from("negotiation_actions")
      .update({ status: "rejected", reason: body.note ?? "rejected by buyer" })
      .eq("id", action.id);
    await db.from("approval_events").insert({
      org_id: rfq.org_id,
      entity_type: "negotiation_action",
      entity_id: action.id,
      decision: "reject",
      actor_id: user.id,
      note: body.note ?? null,
    });
    return NextResponse.json({ ok: true, status: "rejected" });
  }

  if (escalation?.required && !body.override_reason) {
    return NextResponse.json(
      { error: "escalated action requires override_reason" },
      { status: 409 },
    );
  }

  const message = body.edited_message ?? action.proposed_message ?? "";
  if (!message && action.action_type !== "no_action") {
    return NextResponse.json({ error: "no message to send" }, { status: 400 });
  }

  await db
    .from("negotiation_actions")
    .update({
      status: "approved",
      approved_by: user.id,
      approved_at: new Date().toISOString(),
      proposed_message: body.edited_message ?? action.proposed_message,
      reason: body.note ?? action.reason,
    })
    .eq("id", action.id);

  await db.from("approval_events").insert({
    org_id: rfq.org_id,
    entity_type: "negotiation_action",
    entity_id: action.id,
    decision: body.edited_message ? "edit" : "approve",
    actor_id: user.id,
    note: body.note ?? null,
  });

  if (action.action_type === "no_action" || !message) {
    return NextResponse.json({ ok: true, status: "approved", sent: false });
  }

  const vendor = Array.isArray(thread.vendors) ? thread.vendors[0] : thread.vendors;
  const lastMessageAt = thread.last_message_at ? new Date(thread.last_message_at).getTime() : 0;
  const withinSession = Date.now() - lastMessageAt < 24 * 60 * 60 * 1000;

  const outcome = await sendOnChannel({
    channel: thread.channel,
    to: thread.channel === "whatsapp" ? vendor?.whatsapp_phone : vendor?.email,
    vendorName: vendor?.name ?? "Vendor",
    message,
    subject: `Re: Quote request — ${rfq.title}`,
    templateName: "rfq_counter_offer_v1",
    templateParams: [
      vendor?.name ?? "Vendor",
      message,
      rfq.delivery_location,
    ],
    withinSession,
  });

  await logOutbound({
    threadId: thread.id,
    channel: thread.channel,
    outcome,
    templateName: thread.channel === "whatsapp" && !withinSession ? "rfq_counter_offer_v1" : null,
  });

  await db
    .from("rfq_vendor_threads")
    .update({
      status: "negotiating",
      negotiation_round: Number(thread.negotiation_round ?? 0) + 1,
      last_message_at: new Date().toISOString(),
    })
    .eq("id", thread.id);

  await db
    .from("negotiation_actions")
    .update({ status: "sent", sent_at: new Date().toISOString() })
    .eq("id", action.id);

  await db.from("audit_events").insert({
    org_id: rfq.org_id,
    rfq_id: rfq.id,
    thread_id: thread.id,
    actor_type: "user",
    event_type: "negotiation_sent",
    payload: {
      action_id: action.id,
      channel: thread.channel,
      status: outcome.status,
      round: Number(thread.negotiation_round ?? 0) + 1,
    },
  });

  if (rfq.status === "negotiating") {
    await transitionRfq(db, rfq.id, "negotiating", {
      reason: `approved negotiation round ${Number(thread.negotiation_round ?? 0) + 1}`,
      actorType: "user",
      expectedVersion: rfq.version,
    });
  }

  return NextResponse.json({ ok: true, status: "sent", delivery: outcome.status });
}
