import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { inngest } from "@/inngest/client";
import { logOutbound, sendOnChannel } from "@/lib/channel-send";
import { createServerSupabase, createServiceSupabase } from "@/lib/supabase/server";
import { transitionRfq } from "@/lib/state-machine";
import { uuidString } from "@/lib/validation";

const bodySchema = z.object({
  rfq_id: uuidString,
  recommendation_id: uuidString,
  note: z.string().optional(),
});

type RecPayload = {
  thread_id?: string;
  selections?: Array<{ thread_id: string }>;
  goods_total?: number;
};

export async function POST(request: NextRequest) {
  const body = bodySchema.parse(await request.json());
  const db = createServiceSupabase();

  const { data: rfq } = await db
    .from("rfqs")
    .select("id, org_id, title, delivery_location, currency, status, version")
    .eq("id", body.rfq_id)
    .maybeSingle();

  if (!rfq) return NextResponse.json({ error: "RFQ not found" }, { status: 404 });
  if (rfq.status !== "final_offers") {
    return NextResponse.json({ error: "RFQ must be in final_offers" }, { status: 409 });
  }

  const { data: recommendation } = await db
    .from("rfq_recommendations")
    .select("id, kind, payload, total_amount, delivery_fee, is_current")
    .eq("id", body.recommendation_id)
    .eq("rfq_id", rfq.id)
    .maybeSingle();

  if (!recommendation) {
    return NextResponse.json({ error: "Recommendation not found" }, { status: 404 });
  }

  const supabase = await createServerSupabase();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const { data: allowed } = await supabase.rpc("can_access_org", { p_org_id: rfq.org_id });
  if (!allowed) return NextResponse.json({ error: "forbidden" }, { status: 403 });

  await transitionRfq(db, rfq.id, "approved", {
    reason: `buyer approved ${recommendation.kind}`,
    actorType: "user",
    expectedVersion: rfq.version,
  });

  const { data: po, error: poError } = await db
    .from("purchase_orders")
    .insert({
      rfq_id: rfq.id,
      recommendation_id: recommendation.id,
      status: "approved",
      payload: {
        kind: recommendation.kind,
        lines: recommendation.payload,
        total: recommendation.total_amount,
        delivery_fee: recommendation.delivery_fee,
        currency: rfq.currency,
        note: body.note ?? null,
      },
      approved_by: user.id,
      approved_at: new Date().toISOString(),
    })
    .select("id")
    .single();

  if (poError) throw poError;

  await db.from("approval_events").insert({
    org_id: rfq.org_id,
    entity_type: "purchase_order",
    entity_id: po.id,
    decision: "approve",
    actor_id: user.id,
    note: body.note ?? `approved ${recommendation.kind}`,
  });

  const payload = recommendation.payload as RecPayload;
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
      .select(
        "id, channel, last_message_at, vendors ( id, name, whatsapp_phone, email )",
      )
      .eq("id", threadId)
      .maybeSingle();

    if (!thread) continue;
    const vendor = Array.isArray(thread.vendors) ? thread.vendors[0] : thread.vendors;

    const lastMessageAt = thread.last_message_at ? new Date(thread.last_message_at).getTime() : 0;
    const withinSession = Date.now() - lastMessageAt < 24 * 60 * 60 * 1000;
    const total = Number(recommendation.total_amount).toLocaleString();

    const message =
      `PO CONFIRMATION — ${rfq.title}\n` +
      `Total: ${rfq.currency} ${total} (delivery: ${rfq.currency} ${Number(recommendation.delivery_fee).toLocaleString()})\n` +
      `Deliver to: ${rfq.delivery_location}\n` +
      `Please reply to confirm.`;

    const outcome = await sendOnChannel({
      channel: thread.channel,
      to: thread.channel === "whatsapp" ? vendor?.whatsapp_phone : vendor?.email,
      vendorName: vendor?.name ?? "Vendor",
      message,
      subject: `Purchase order: ${rfq.title}`,
      templateName: "rfq_po_confirmation_v1",
      templateParams: [vendor?.name ?? "Vendor", rfq.title, total, rfq.delivery_location],
      withinSession,
    });

    await logOutbound({
      threadId: thread.id,
      channel: thread.channel,
      outcome,
      templateName:
        thread.channel === "whatsapp" && !withinSession ? "rfq_po_confirmation_v1" : null,
    });

    sends.push({ threadId: thread.id, vendor: vendor?.name, status: outcome.status });
  }

  await db
    .from("purchase_orders")
    .update({ status: "sent", sent_at: new Date().toISOString() })
    .eq("id", po.id);

  await db.from("rfq_vendor_threads").update({ status: "final_offer" }).eq("rfq_id", rfq.id);

  await transitionRfq(db, rfq.id, "po_sent", {
    reason: "PO dispatched",
    actorType: "user",
  });

  await db.from("audit_events").insert({
    org_id: rfq.org_id,
    rfq_id: rfq.id,
    actor_type: "user",
    event_type: "po_sent",
    payload: { po_id: po.id, recommendation_id: recommendation.id, sends },
  });

  await inngest.send({
    name: "rfq/po.sent",
    data: { rfqId: rfq.id, orgId: rfq.org_id, poId: po.id },
  });

  return NextResponse.json({ ok: true, poId: po.id, sends });
}
