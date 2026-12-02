import { createClient } from "@supabase/supabase-js";

(process as typeof process & { loadEnvFile?: (path?: string) => void }).loadEnvFile?.(".env");

const RFQ_ID = "810f88cc-6f6e-465d-9d56-70451e1b6443";
const db = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL!,
  process.env.SUPABASE_SERVICE_ROLE_KEY!,
);

async function count(table: string) {
  const { count } = await db
    .from(table)
    .select("id", { count: "exact", head: true })
    .eq("rfq_id", RFQ_ID);
  return count ?? 0;
}

async function main() {
  console.log("quotes:", await count("vendor_item_quotes"));
  console.log("negotiation actions:", await count("negotiation_actions"));
  console.log("recommendations:", await count("rfq_recommendations"));
  const { data: actions } = await db
    .from("negotiation_actions")
    .select("id, status, action_type, round, proposed_message")
    .eq("rfq_id", RFQ_ID);
  for (const action of actions ?? []) {
    console.log(`  ${action.status} | ${action.action_type} | round ${action.round} | ${String(action.proposed_message).slice(0, 90)}`);
  }
}

main();
