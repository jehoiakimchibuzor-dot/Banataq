import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { parseIntake } from "@/lib/ai/agents";
import { requestHash, withIdempotency } from "@/lib/idempotency";
import { createServerSupabase, createServiceSupabase } from "@/lib/supabase/server";
import { uuidString } from "@/lib/validation";

const bodySchema = z.object({
  org_id: uuidString,
  raw_text: z.string().min(1),
  title: z.string().optional(),
  delivery_location_override: z.string().optional(),
  currency_override: z.enum(["NGN", "USD", "GBP", "EUR"]).optional(),
});

export async function POST(request: NextRequest) {
  try {
    const body = bodySchema.parse(await request.json());
    const supabase = await createServerSupabase();
    const {
      data: { user },
    } = await supabase.auth.getUser();

    if (!user) {
      return NextResponse.json({ error: "unauthorized" }, { status: 401 });
    }

    const { data: allowed } = await supabase.rpc("can_access_org", {
      p_org_id: body.org_id,
    });

    if (!allowed) {
      return NextResponse.json({ error: "forbidden" }, { status: 403 });
    }

    const hash = requestHash(body);
    const key = request.headers.get("idempotency-key") ?? `parse:${user.id}:${hash}`;

    const result = await withIdempotency({
      key,
      orgId: body.org_id,
      path: "/api/rfq/parse",
      hash,
      handler: async () => {
        const parsed = await parseIntake(body.raw_text);
        const db = createServiceSupabase();

        const { data: rfq, error: rfqError } = await db
          .from("rfqs")
          .insert({
            org_id: body.org_id,
            title: body.title ?? parsed.items[0]?.raw_name ?? "Untitled RFQ",
            delivery_location:
              body.delivery_location_override ?? parsed.delivery_location ?? "Not specified",
            delivery_deadline: parsed.delivery_deadline,
            currency: body.currency_override ?? parsed.currency,
            created_by: user.id,
            status: "draft",
          })
          .select()
          .single();

        if (rfqError) throw rfqError;

        if (parsed.items.length) {
          const { error: itemsError } = await db.from("rfq_items").insert(
            parsed.items.map((item, index) => ({
              rfq_id: rfq.id,
              raw_name: item.raw_name,
              normalized_name: item.normalized_name,
              quantity: item.quantity,
              unit: item.unit,
              target_unit_price: item.target_unit_price,
              sort_order: index,
            })),
          );
          if (itemsError) throw itemsError;
        }

        await db.from("audit_events").insert({
          org_id: body.org_id,
          rfq_id: rfq.id,
          actor_type: "agent",
          event_type: "rfq_parsed_preview",
          payload: parsed as never,
        });

        return { rfq, preview: parsed };
      },
    });

    return NextResponse.json(result);
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "invalid request" },
      { status: 400 },
    );
  }
}
