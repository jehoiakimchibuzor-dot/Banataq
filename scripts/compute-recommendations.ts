import { createClient } from "@supabase/supabase-js";
import { computeRecommendations } from "../lib/recommendations";

(process as typeof process & { loadEnvFile?: (path?: string) => void }).loadEnvFile?.(".env");

const RFQ_ID = "810f88cc-6f6e-465d-9d56-70451e1b6443";
const db = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL!,
  process.env.SUPABASE_SERVICE_ROLE_KEY!,
);

async function main() {
  const { data: rfq } = await db
    .from("rfqs")
    .select("id, org_id, status, version")
    .eq("id", RFQ_ID)
    .single();
  if (!rfq) throw new Error("RFQ not found");

  const { data: items } = await db
    .from("rfq_items")
    .select("id, quantity")
    .eq("rfq_id", RFQ_ID)
    .order("sort_order");
  const { data: threads } = await db
    .from("rfq_vendor_threads")
    .select("id, vendor_id, delivery_fee")
    .eq("rfq_id", RFQ_ID)
    .not("status", "in", '(declined,out_of_stock,timed_out)');
  const { data: quotes } = await db
    .from("vendor_item_quotes")
    .select("thread_id, rfq_item_id, unit_price, in_stock")
    .in("thread_id", (threads ?? []).map((thread) => thread.id));

  const recommendations = computeRecommendations(items ?? [], threads ?? [], quotes ?? []);

  await db
    .from("rfq_recommendations")
    .update({ is_current: false })
    .eq("rfq_id", RFQ_ID)
    .eq("is_current", true);

  if (recommendations.length) {
    const { error } = await db.from("rfq_recommendations").insert(
      recommendations.map((rec) => ({
        rfq_id: RFQ_ID,
        kind: rec.kind,
        payload: rec.payload,
        total_amount: rec.total_amount,
        delivery_fee: rec.delivery_fee,
        savings_amount: rec.savings_amount,
        savings_pct: rec.savings_pct,
        is_current: true,
      })),
    );
    if (error) throw error;
  }

  await db.from("audit_events").insert({
    org_id: rfq.org_id,
    rfq_id: rfq.id,
    actor_type: "system",
    event_type: "recommendations_computed",
    payload: { count: recommendations.length } as never,
  });

  console.log(`Computed ${recommendations.length} recommendation(s).`);
  for (const rec of recommendations) {
    console.log(
      `${rec.kind} | total=${rec.total_amount} | delivery=${rec.delivery_fee} | savings=${rec.savings_amount} (${rec.savings_pct}%)`,
    );
  }
}

main().catch((error) => {
  console.error("Recommendations failed:", error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
