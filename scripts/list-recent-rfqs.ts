import { createClient } from "@supabase/supabase-js";

(process as typeof process & { loadEnvFile?: (path?: string) => void }).loadEnvFile?.(".env");

const db = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL!,
  process.env.SUPABASE_SERVICE_ROLE_KEY!,
);

async function main() {
  const { data, error } = await db
    .from("rfqs")
    .select("id, title, status, created_at")
    .order("created_at", { ascending: false })
    .limit(6);
  if (error) throw error;
  for (const row of data ?? []) {
    const { count } = await db
      .from("rfq_vendor_threads")
      .select("id", { count: "exact", head: true })
      .eq("rfq_id", row.id);
    console.log(`${row.id} | ${row.status} | threads=${count ?? 0} | ${row.title}`);
  }
}

main();
