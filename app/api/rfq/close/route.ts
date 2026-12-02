import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { createServiceSupabase } from "@/lib/supabase/server";
import { transitionRfq } from "@/lib/state-machine";
import { uuidString } from "@/lib/validation";

const bodySchema = z.object({
  rfq_id: uuidString,
  reason: z.string().optional(),
});

export async function POST(request: NextRequest) {
  const body = bodySchema.parse(await request.json());
  const db = createServiceSupabase();

  const { data: rfq } = await db
    .from("rfqs")
    .select("id, org_id, status, version")
    .eq("id", body.rfq_id)
    .maybeSingle();

  if (!rfq) return NextResponse.json({ error: "RFQ not found" }, { status: 404 });
  if (rfq.status !== "negotiating") {
    return NextResponse.json({ error: "RFQ is not negotiating" }, { status: 409 });
  }

  await db
    .from("rfq_vendor_threads")
    .update({ status: "final_offer" })
    .eq("rfq_id", rfq.id)
    .in("status", ["awaiting_quote", "quoted", "clarifying", "negotiating"]);

  await transitionRfq(db, rfq.id, "final_offers", {
    reason: body.reason ?? "buyer closed negotiation",
    actorType: "user",
    expectedVersion: rfq.version,
  });

  return NextResponse.json({ ok: true, status: "final_offers" });
}
