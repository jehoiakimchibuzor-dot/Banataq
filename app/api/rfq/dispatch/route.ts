import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { inngest } from "@/inngest/client";
import { sendEmail } from "@/lib/email";
import { requestHash, withIdempotency } from "@/lib/idempotency";
import { createServerSupabase, createServiceSupabase } from "@/lib/supabase/server";
import { transitionRfq } from "@/lib/state-machine";
import { bodyParams, sendWhatsAppTemplate } from "@/lib/whatsapp";
import { uuidString } from "@/lib/validation";

const vendorSchema = z.object({
  vendor_id: uuidString,
  channel: z.enum(["whatsapp", "email", "instagram", "messenger", "manual"]),
  phone: z.string().optional(),
  email: z.string().email().optional(),
});

const bodySchema = z.object({
  rfq_id: uuidString,
  vendors: z.array(vendorSchema).min(1),
  aggression: z.enum(["polite", "balanced", "firm"]).optional(),
});

export async function POST(request: NextRequest) {
  const body = bodySchema.parse(await request.json());
  const db = createServiceSupabase();

  const { data: rfq } = await db
    .from("rfqs")
    .select("id, org_id, title, delivery_location, delivery_deadline, currency, status, version")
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

  const hash = requestHash(body);
  const key = request.headers.get("idempotency-key") ?? `dispatch:${rfq.id}:${hash}`;

  const result = await withIdempotency({
    key,
    orgId: rfq.org_id,
    path: "/api/rfq/dispatch",
    hash,
    handler: async () => {
      const { data: org } = await db
        .from("organizations")
        .select("name")
        .eq("id", rfq.org_id)
        .single();

      const { data: items } = await db
        .from("rfq_items")
        .select("quantity, unit, normalized_name")
        .eq("rfq_id", rfq.id)
        .order("sort_order");

      const summary = (items ?? [])
        .map((item) => `${item.quantity} ${item.unit} ${item.normalized_name}`)
        .join(", ");

      const deadline = rfq.delivery_deadline
        ? new Date(rfq.delivery_deadline).toDateString()
        : "ASAP";

      if (body.aggression) {
        await db
          .from("rfqs")
          .update({ negotiation_aggression: body.aggression })
          .eq("id", rfq.id);
      }

      const threads: Array<{ id: string; channel: string; vendorName: string; phone?: string }> = [];

      for (const vendor of body.vendors) {
        const { data: record } = await db
          .from("vendors")
          .select("id, name, whatsapp_phone, email")
          .eq("id", vendor.vendor_id)
          .eq("org_id", rfq.org_id)
          .maybeSingle();

        if (!record) continue;

        const phone = vendor.phone ?? record.whatsapp_phone ?? undefined;
        const email = vendor.email ?? record.email ?? undefined;
        const externalThreadId =
          vendor.channel === "whatsapp" ? phone : vendor.channel === "email" ? email : null;

        const { data: thread, error: threadError } = await db
          .from("rfq_vendor_threads")
          .insert({
            rfq_id: rfq.id,
            vendor_id: vendor.vendor_id,
            channel: vendor.channel,
            external_thread_id: externalThreadId ?? null,
            status: "awaiting_quote",
          })
          .select("id")
          .single();

        if (threadError) throw threadError;

        let externalMessageId: string | null = null;
        let status: "sent" | "failed" = "sent";
        let error: string | null = null;
        let messageBody = `RFQ quote request: ${summary}`;

        try {
          if (vendor.channel === "whatsapp") {
            if (!phone) throw new Error("WhatsApp phone missing");
            externalMessageId =
              (await sendWhatsAppTemplate({
                to: phone,
                templateName: "rfq_quote_request_v1",
                components: bodyParams([
                  record.name,
                  org?.name ?? "Banataq buyer",
                  summary,
                  rfq.delivery_location,
                  deadline,
                ]),
              })) ?? null;
          } else if (vendor.channel === "email") {
            if (!email) throw new Error("Vendor email missing");
            const html = `<p>Hello ${record.name},</p><p>Please quote:</p><p>${summary}</p><p>Delivery: ${rfq.delivery_location}<br/>Needed by: ${deadline}</p>`;
            externalMessageId =
              (await sendEmail({
                to: email,
                subject: `Quote request: ${rfq.title}`,
                html,
              })) ?? null;
            messageBody = html;
          } else if (vendor.channel === "manual") {
            externalMessageId = null;
          } else {
            throw new Error(`${vendor.channel} dispatch is Phase 2; use concierge/manual for now`);
          }
        } catch (caught) {
          status = "failed";
          error = caught instanceof Error ? caught.message : String(caught);
        }

        await db.from("outreach_messages").insert({
          thread_id: thread.id,
          direction: "outbound",
          channel: vendor.channel,
          external_message_id: externalMessageId,
          template_name:
            vendor.channel === "whatsapp" ? "rfq_quote_request_v1" : null,
          body: messageBody,
          status,
          error,
          sent_at: status === "sent" ? new Date().toISOString() : null,
        });

        await db.from("scheduled_jobs").insert({
          org_id: rfq.org_id,
          rfq_id: rfq.id,
          thread_id: thread.id,
          job_type: "follow_up",
          idempotency_key: `followup:${thread.id}`,
          due_at: new Date(Date.now() + 2 * 60 * 60 * 1000).toISOString(),
          payload: {},
        });

        await db.from("scheduled_jobs").insert({
          org_id: rfq.org_id,
          rfq_id: rfq.id,
          thread_id: thread.id,
          job_type: "quote_timeout",
          idempotency_key: `quote-timeout:${thread.id}`,
          due_at: new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString(),
          payload: {},
        });

        if (status === "sent") {
          // Job events are best-effort: a missing/busy Inngest dev server must
          // not fail the whole dispatch. Scheduled jobs are already persisted.
          try {
            await inngest.send({
              name: "rfq/outreach.sent",
              data: {
                threadId: thread.id,
                phone,
                vendorName: record.name,
                orgName: org?.name ?? "Banataq buyer",
                items: summary,
                location: rfq.delivery_location,
              },
            });

            await inngest.send({
              name: "rfq/thread.awaiting",
              data: {
                threadId: thread.id,
                rfqId: rfq.id,
                orgId: rfq.org_id,
              },
            });
          } catch (eventError) {
            console.error("Inngest event publish failed:", eventError);
          }
        }

        threads.push({ id: thread.id, channel: vendor.channel, vendorName: record.name, phone });
      }

      await transitionRfq(db, rfq.id, "sourcing", {
        reason: "vendor outreach started",
        actorType: "user",
        expectedVersion: rfq.version,
      });
      await transitionRfq(db, rfq.id, "awaiting_quotes", {
        reason: "outreach queued",
        actorType: "system",
      });

      return { rfqId: rfq.id, threads };
    },
  });

  return NextResponse.json(result);
}
