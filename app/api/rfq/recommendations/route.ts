import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { computeRecommendations } from "@/lib/recommendations";
import { createServiceSupabase } from "@/lib/supabase/server";
import { transitionRfq } from "@/lib/state-machine";
import { uuidString } from "@/lib/validation";

const bodySchema = z.object({ rfq_id: uuidString });

export async function POST(request: NextRequest) {
  const body = bodySchema.parse(await request.json());
  const db = createServiceSupabase();

  const { data: rfq } = await db
    .from("rfqs")
    .select("id, org_id, status, version")
    .eq("id", body.rfq_id)
    .maybeSingle();

  if (!rfq) return NextResponse.json({ error: "RFQ not found" }, { status: 404 });

  const { data: items } = await db
    .from("rfq_items")
    .select("id, quantity")
    .eq("rfq_id", rfq.id)
    .order("sort_order");
  const { data: threads } = await db
    .from("rfq_vendor_threads")
    .select("id, vendor_id, delivery_fee")
    .eq("rfq_id", rfq.id)
    .not("status", "in", '(declined,out_of_stock,timed_out)');
  const { data: quotes } = await db
    .from("vendor_item_quotes")
    .select("thread_id, rfq_item_id, unit_price, in_stock")
    .in("thread_id", (threads ?? []).map((thread) => thread.id));

  const recommendations = computeRecommendations(items ?? [], threads ?? [], quotes ?? []);

  await db
    .from("rfq_recommendations")
    .update({ is_current: false })
    .eq("rfq_id", rfq.id)
    .eq("is_current", true);

  let stored: Array<Record<string, unknown>> = [];
  if (recommendations.length) {
    const { data, error } = await db
      .from("rfq_recommendations")
      .insert(
        recommendations.map((rec) => ({
          rfq_id: rfq.id,
          kind: rec.kind,
          payload: rec.payload,
          total_amount: rec.total_amount,
          delivery_fee: rec.delivery_fee,
          savings_amount: rec.savings_amount,
          savings_pct: rec.savings_pct,
          is_current: true,
        })),
      )
      .select();
    if (error) throw error;
    stored = data ?? [];
  }

  await db.from("audit_events").insert({
    org_id: rfq.org_id,
    rfq_id: rfq.id,
    actor_type: "system",
    event_type: "recommendations_computed",
    payload: { count: recommendations.length },
  });

  if (["awaiting_quotes", "negotiating"].includes(rfq.status)) {
    await transitionRfq(db, rfq.id, "final_offers", {
      reason: "recommendations computed",
      actorType: "system",
      expectedVersion: rfq.version,
    });
  }

  return NextResponse.json({ recommendations: stored, rfqId: rfq.id });
}
