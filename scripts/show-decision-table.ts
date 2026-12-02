import { createClient } from "@supabase/supabase-js";

(process as typeof process & { loadEnvFile?: (path?: string) => void }).loadEnvFile?.(".env");

const RFQ_ID = "810f88cc-6f6e-465d-9d56-70451e1b6443";
const db = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL!,
  process.env.SUPABASE_SERVICE_ROLE_KEY!,
);

async function main() {
  const { data: items } = await db
    .from("rfq_items")
    .select("id, normalized_name, quantity, unit")
    .eq("rfq_id", RFQ_ID)
    .order("sort_order");
  const { data: threads } = await db
    .from("rfq_vendor_threads")
    .select("id, vendors ( name ), delivery_fee")
    .eq("rfq_id", RFQ_ID);
  const { data: quotes } = await db
    .from("vendor_item_quotes")
    .select("thread_id, rfq_item_id, unit_price")
    .in("thread_id", (threads ?? []).map((thread) => thread.id));

  const name = (threadId: string) => {
    const raw = threads?.find((thread) => thread.id === threadId)?.vendors;
    const vendor = Array.isArray(raw) ? raw[0] : raw;
    return vendor?.name ?? threadId.slice(0, 8);
  };

  for (const item of items ?? []) {
    const prices = (quotes ?? [])
      .filter((quote) => quote.rfq_item_id === item.id)
      .map((quote) => `${name(quote.thread_id)}: NGN ${Number(quote.unit_price).toLocaleString()}`)
      .join(" | ");
    console.log(`${item.quantity} ${item.unit} ${item.normalized_name} => ${prices}`);
  }
}

main();
