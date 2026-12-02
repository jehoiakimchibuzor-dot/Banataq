import { inngest } from "@/inngest/client";
import { extractQuote } from "@/lib/ai/agents";
import { optionalEnv } from "@/lib/env";
import { createServiceSupabase } from "@/lib/supabase/server";
import { canTransition, transitionRfq } from "@/lib/state-machine";

type ProcessReplyArgs = {
  threadId: string;
  provider: "whatsapp" | "email" | "instagram" | "messenger";
  externalMessageId: string;
  transcript: string;
  payload: Record<string, unknown>;
};

export async function processVendorReply(args: ProcessReplyArgs) {
  const db = createServiceSupabase();

  const { data: existing } = await db
    .from("raw_vendor_replies")
    .select("id, processed")
    .eq("provider", args.provider)
    .eq("external_message_id", args.externalMessageId)
    .maybeSingle();

  if (existing?.processed) return { duplicate: true };
  if (existing) {
    // Prior attempt failed before processing finished; replace it.
    await db.from("raw_vendor_replies").delete().eq("id", existing.id);
  }

  const { data: thread, error: threadError } = await db
    .from("rfq_vendor_threads")
    .select("id, rfq_id, vendor_id, channel, negotiation_round, status, rfqs ( id, org_id, status, currency, negotiation_aggression )")
    .eq("id", args.threadId)
    .maybeSingle();

  if (threadError) throw threadError;
  if (!thread) throw new Error(`Thread ${args.threadId} not found`);

  const rfq = Array.isArray(thread.rfqs) ? thread.rfqs[0] : thread.rfqs;
  if (!rfq) throw new Error("RFQ not found for thread");

  const { data: items } = await db
    .from("rfq_items")
    .select("id, raw_name, normalized_name, quantity, unit, target_unit_price")
    .eq("rfq_id", rfq.id);

  const result = await extractQuote(JSON.stringify(items ?? []), args.transcript);

  const { data: reply, error: replyError } = await db
    .from("raw_vendor_replies")
    .insert({
      thread_id: args.threadId,
      provider: args.provider,
      external_message_id: args.externalMessageId,
      transcript: args.transcript,
      payload: args.payload,
      processed: false,
    })
    .select("id")
    .single();

  if (replyError) throw replyError;

  await db.from("outreach_messages").insert({
    thread_id: args.threadId,
    direction: "inbound",
    channel: thread.channel,
    external_message_id: args.externalMessageId,
    body: args.transcript,
    status: "delivered",
    received_at: new Date().toISOString(),
  });

  await db.from("audit_events").insert({
    org_id: rfq.org_id,
    rfq_id: rfq.id,
    thread_id: args.threadId,
    actor_type: "webhook",
    event_type: "vendor_reply_received",
    payload: { intent: result.intent, provider: args.provider },
  });

  const terminal = ["DECLINED", "OUT_OF_STOCK"].includes(result.intent);

  if (terminal) {
    await db
      .from("rfq_vendor_threads")
      .update({
        status: result.intent === "DECLINED" ? "declined" : "out_of_stock",
        last_message_at: new Date().toISOString(),
      })
      .eq("id", args.threadId);
    await db.from("raw_vendor_replies").update({ processed: true }).eq("id", reply.id);
    return { intent: result.intent, terminal: true };
  }

  const itemIds = new Set((items ?? []).map((item) => item.id));
  const validQuotes = result.quoted_items.filter((quote) => itemIds.has(quote.rfq_item_id));

  if (!validQuotes.length) {
    await db
      .from("rfq_vendor_threads")
      .update({ status: "clarifying", last_message_at: new Date().toISOString() })
      .eq("id", args.threadId);
    await db.from("raw_vendor_replies").update({ processed: true }).eq("id", reply.id);
    return { intent: result.intent, terminal: false, quoted: 0 };
  }

  for (const quote of validQuotes) {
    const line = (items ?? []).find((item) => item.id === quote.rfq_item_id);
    await db.from("vendor_item_quotes").upsert(
      {
        thread_id: args.threadId,
        rfq_item_id: quote.rfq_item_id,
        unit_price: quote.unit_price,
        in_stock: quote.in_stock,
        notes: quote.notes || line?.normalized_name || null,
        updated_at: new Date().toISOString(),
      },
      { onConflict: "thread_id,rfq_item_id" },
    );
  }

  const total = validQuotes.reduce((sum, quote) => {
    const line = (items ?? []).find((item) => item.id === quote.rfq_item_id);
    return sum + quote.unit_price * Number(line?.quantity ?? 0);
  }, 0);

  const deliveryFee = result.delivery_fee ?? 0;

  await db
    .from("rfq_vendor_threads")
    .update({
      status: result.intent === "PARTIAL_QUOTE" ? "clarifying" : "quoted",
      delivery_fee: deliveryFee,
      estimated_delivery_time: result.estimated_delivery_time,
      total_quoted_amount: total + deliveryFee,
      last_message_at: new Date().toISOString(),
    })
    .eq("id", args.threadId);

  if (rfq.status === "awaiting_quotes" && canTransition(rfq.status, "negotiating")) {
    await transitionRfq(db, rfq.id, "negotiating", {
      reason: "first valid vendor quote received",
      actorType: "webhook",
    });
  }

  const { data: allThreads } = await db
    .from("rfq_vendor_threads")
    .select("id")
    .eq("rfq_id", rfq.id);

  const { data: bestQuotes } = await db
    .from("vendor_item_quotes")
    .select("thread_id, rfq_item_id, unit_price, in_stock")
    .in("thread_id", (allThreads ?? []).map((entry) => entry.id));

  await inngest.send({
    name: "quote.received",
    data: {
      orgId: rfq.org_id,
      rfqId: rfq.id,
      threadId: args.threadId,
      channel: args.provider === "whatsapp" ? thread.channel : args.provider,
      currency: rfq.currency ?? "NGN",
      round: Number(thread.negotiation_round ?? 0),
      maxRounds: Number(optionalEnv("NEGOTIATION_MAX_ROUNDS", "2")),
      tone: rfq.negotiation_aggression ?? "balanced",
      items: JSON.stringify(items ?? []),
      thread: JSON.stringify(thread),
      vendorMessage: args.transcript,
      bestQuotes: JSON.stringify(bestQuotes ?? []),
      policy: JSON.stringify({
        auto_approve_limit: Number(optionalEnv("AUTO_APPROVE_LIMIT", "250000")),
        min_confidence: 0.75,
      }),
      discountCaps: JSON.stringify({ default: 0.05, cement: 0.03, paint: 0.07 }),
      sourceMessageId: args.externalMessageId,
    },
  });

  await db.from("raw_vendor_replies").update({ processed: true }).eq("id", reply.id);

  return { intent: result.intent, quoted: validQuotes.length };
}
