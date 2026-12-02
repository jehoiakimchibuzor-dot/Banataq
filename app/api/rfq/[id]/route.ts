import { NextRequest, NextResponse } from "next/server";
import { createServerSupabase } from "@/lib/supabase/server";

export async function GET(
  _request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id } = await params;
  const db = await createServerSupabase();

  const {
    data: { user },
  } = await db.auth.getUser();
  if (!user) return NextResponse.json({ error: "unauthorized" }, { status: 401 });

  const { data: rfq, error } = await db
    .from("rfqs")
    .select("id, org_id, title, delivery_location, delivery_deadline, currency, status, version, negotiation_aggression")
    .eq("id", id)
    .maybeSingle();

  if (error) throw error;
  if (!rfq) return NextResponse.json({ error: "not found" }, { status: 404 });

  const { data: items } = await db
    .from("rfq_items")
    .select("id, raw_name, normalized_name, quantity, unit, target_unit_price, sort_order")
    .eq("rfq_id", id)
    .order("sort_order");

  const { data: threads } = await db
    .from("rfq_vendor_threads")
    .select(
      "id, vendor_id, channel, status, negotiation_round, delivery_fee, estimated_delivery_time, total_quoted_amount, last_message_at, vendors ( id, name )",
    )
    .eq("rfq_id", id)
    .order("created_at");

  const { data: quotes } = await db
    .from("vendor_item_quotes")
    .select("id, thread_id, rfq_item_id, unit_price, in_stock, notes")
    .in("thread_id", (threads ?? []).map((thread) => thread.id));

  const { data: recommendations } = await db
    .from("rfq_recommendations")
    .select("id, kind, payload, total_amount, delivery_fee, savings_amount, savings_pct")
    .eq("rfq_id", id)
    .eq("is_current", true)
    .order("total_amount");

  const { data: actions } = await db
    .from("negotiation_actions")
    .select(
      "id, thread_id, action_type, status, round, proposed_message, proposed_terms, guardrail_result, reason, created_at",
    )
    .in("thread_id", (threads ?? []).map((thread) => thread.id))
    .order("created_at", { ascending: false });

  const { data: audit } = await db
    .from("audit_events")
    .select("id, actor_type, event_type, payload, created_at")
    .eq("rfq_id", id)
    .order("created_at", { ascending: false })
    .limit(30);

  return NextResponse.json({
    rfq,
    items: items ?? [],
    threads: (threads ?? []).map((thread) => ({
      ...thread,
      quotes: (quotes ?? []).filter((quote) => quote.thread_id === thread.id),
    })),
    recommendations: recommendations ?? [],
    actions: actions ?? [],
    audit: audit ?? [],
  });
}
