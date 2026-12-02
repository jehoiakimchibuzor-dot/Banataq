import { createClient } from "@supabase/supabase-js";

(process as typeof process & { loadEnvFile?: (path?: string) => void }).loadEnvFile?.(".env");

const db = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL!,
  process.env.SUPABASE_SERVICE_ROLE_KEY!,
);

async function main() {
  const { data, error } = await db
    .from("rfqs")
    .insert({
      org_id: "00000000-0000-0000-0000-000000000001",
      title: "diagnostic",
      delivery_location: "Abuja",
      currency: "NGN",
      created_by: "00000000-0000-0000-0000-000000000010",
      status: "draft",
    })
    .select()
    .single();
  console.log("RFQ insert:", error ? JSON.stringify(error) : `ok ${data?.id}`);
  if (!error && data) {
    const { error: itemError } = await db.from("rfq_items").insert({
      rfq_id: data.id,
      raw_name: "test",
      normalized_name: "test",
      quantity: 1,
      unit: "bag",
      target_unit_price: null,
      sort_order: 0,
    });
    console.log("Item insert:", itemError ? JSON.stringify(itemError) : "ok");
  }
}

main();
