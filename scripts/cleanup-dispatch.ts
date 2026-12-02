import { createClient } from "@supabase/supabase-js";

(process as typeof process & { loadEnvFile?: (path?: string) => void }).loadEnvFile?.(".env");

const RFQ_ID = "810f88cc-6f6e-465d-9d56-70451e1b6443";
const db = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL!,
  process.env.SUPABASE_SERVICE_ROLE_KEY!,
);

async function main() {
  const threadIds = (
    await db.from("rfq_vendor_threads").select("id").eq("rfq_id", RFQ_ID)
  ).data?.map((row) => row.id) ?? [];

  if (threadIds.length) {
    await db.from("outreach_messages").delete().in("thread_id", threadIds);
    await db.from("scheduled_jobs").delete().in("thread_id", threadIds);
    await db.from("rfq_vendor_threads").delete().in("id", threadIds);
  }
  await db.from("rfq_state_events").delete().eq("rfq_id", RFQ_ID);
  await db.from("audit_events").delete().eq("rfq_id", RFQ_ID);
  console.log(`Cleaned ${threadIds.length} stale thread(s) for ${RFQ_ID}`);
}

main();
