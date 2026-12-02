import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { createServerSupabase, createServiceSupabase } from "@/lib/supabase/server";
import { transitionRfq } from "@/lib/state-machine";
import { uuidString } from "@/lib/validation";

const itemSchema = z.object({
  raw_name: z.string(),
  normalized_name: z.string(),
  quantity: z.number().positive(),
  unit: z.string(),
  target_unit_price: z.number().nullable().optional(),
});

const bodySchema = z.object({
  rfq_id: uuidString,
  items: z.array(itemSchema).optional(),
  expected_version: z.number().int().optional(),
});

export async function POST(request: NextRequest) {
  const body = bodySchema.parse(await request.json());
  const db = createServiceSupabase();

  const { data: rfq } = await db
    .from("rfqs")
    .select("id, org_id, status, version")
    .eq("id", body.rfq_id)
    .maybeSingle();

  if (!rfq) {
    return NextResponse.json({ error: "RFQ not found" }, { status: 404 });
  }

  const supabase = await createServerSupabase();
  const { data: allowed } = await supabase.rpc("can_access_org", {
    p_org_id: rfq.org_id,
  });
  if (!allowed) {
    return NextResponse.json({ error: "forbidden" }, { status: 403 });
  }

  if (body.items?.length) {
    await db.from("rfq_items").delete().eq("rfq_id", rfq.id);
    const { error } = await db.from("rfq_items").insert(
      body.items.map((item, index) => ({
        rfq_id: rfq.id,
        raw_name: item.raw_name,
        normalized_name: item.normalized_name,
        quantity: item.quantity,
        unit: item.unit,
        target_unit_price: item.target_unit_price ?? null,
        sort_order: index,
      })),
    );
    if (error) throw error;
  }

  if (rfq.status === "draft") {
    await transitionRfq(db, rfq.id, "parsed", {
      reason: "buyer confirmed parsed items",
      actorType: "user",
      expectedVersion: body.expected_version ?? rfq.version,
    });
  }

  const { data } = await db
    .from("rfqs")
    .select("id, status, version")
    .eq("id", rfq.id)
    .single();

  return NextResponse.json({ rfq: data });
}
