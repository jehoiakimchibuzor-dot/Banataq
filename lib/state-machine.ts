import type { SupabaseClient } from "@supabase/supabase-js";

export const RFQ_STATES = [
  "draft",
  "parsed",
  "sourcing",
  "awaiting_quotes",
  "negotiating",
  "final_offers",
  "approved",
  "po_sent",
  "completed",
  "cancelled",
] as const;

export type RfqStatus = (typeof RFQ_STATES)[number];

const TRANSITIONS: Record<RfqStatus, readonly RfqStatus[]> = {
  draft: ["parsed", "cancelled"],
  parsed: ["draft", "sourcing", "cancelled"],
  sourcing: ["awaiting_quotes", "parsed", "cancelled"],
  awaiting_quotes: ["negotiating", "final_offers", "cancelled"],
  negotiating: ["negotiating", "final_offers", "cancelled"],
  final_offers: ["approved", "cancelled"],
  approved: ["po_sent", "cancelled"],
  po_sent: ["completed", "cancelled"],
  completed: [],
  cancelled: [],
};

export function canTransition(from: RfqStatus, to: RfqStatus): boolean {
  return TRANSITIONS[from]?.includes(to) ?? false;
}

export async function transitionRfq(
  db: SupabaseClient,
  rfqId: string,
  to: RfqStatus,
  options: {
    reason?: string;
    actorType?: "system" | "agent" | "user" | "webhook" | "inngest";
    expectedVersion?: number;
  } = {},
) {
  const { data, error } = await db.rpc("transition_rfq", {
    p_rfq_id: rfqId,
    p_to_status: to,
    p_reason: options.reason ?? null,
    p_actor_type: options.actorType ?? "system",
    p_expected_version: options.expectedVersion ?? null,
  });

  if (error) throw error;
  return data;
}
