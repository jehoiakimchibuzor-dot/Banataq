import { createServiceSupabase } from "@/lib/supabase/server";

export const ACTIVE_THREAD_STATUSES = [
  "awaiting_quote",
  "quoted",
  "clarifying",
  "negotiating",
] as const;

/**
 * Resolve which vendor thread an inbound message belongs to.
 * Explicit thread id wins; otherwise match by vendor phone/email and take
 * the most recent active thread.
 */
export async function resolveInboundThread(args: {
  threadId?: string;
  phone?: string;
  email?: string;
  orgId?: string;
}) {
  const db = createServiceSupabase();

  if (args.threadId) {
    const { data } = await db
      .from("rfq_vendor_threads")
      .select(
        "id, rfq_id, vendor_id, channel, negotiation_round, status, rfqs ( id, org_id, status, currency, negotiation_aggression )",
      )
      .eq("id", args.threadId)
      .maybeSingle();
    return data ?? null;
  }

  if (!args.phone && !args.email) return null;

  let vendorQuery = db.from("vendors").select("id").eq("is_active", true);
  if (args.phone) vendorQuery = vendorQuery.eq("whatsapp_phone", args.phone);
  if (args.email) vendorQuery = vendorQuery.eq("email", args.email);
  if (args.orgId) vendorQuery = vendorQuery.eq("org_id", args.orgId);

  const { data: vendors } = await vendorQuery;
  const vendorIds = (vendors ?? []).map((vendor) => vendor.id);
  if (!vendorIds.length) return null;

  const { data } = await db
    .from("rfq_vendor_threads")
    .select(
      "id, rfq_id, vendor_id, channel, negotiation_round, status, rfqs ( id, org_id, status, currency, negotiation_aggression )",
    )
    .in("vendor_id", vendorIds)
    .in("status", [...ACTIVE_THREAD_STATUSES])
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();

  return data ?? null;
}
