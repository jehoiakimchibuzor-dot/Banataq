import { createClient } from "@supabase/supabase-js";

(process as typeof process & { loadEnvFile?: (path?: string) => void }).loadEnvFile?.(".env");

const db = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL!,
  process.env.SUPABASE_SERVICE_ROLE_KEY!,
);

async function main() {
  const { data, error } = await db
    .from("negotiation_actions")
    .select("id, thread_id, status, action_type, round, proposed_message")
    .order("created_at", { ascending: false })
    .limit(20);
  if (error) throw error;
  console.log(`actions: ${data?.length ?? 0}`);
  for (const row of data ?? []) {
    console.log(`${row.status} | ${row.action_type} | r${row.round} | ${String(row.proposed_message).slice(0, 80)}`);
  }
}

main();
