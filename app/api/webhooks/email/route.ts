import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { env } from "@/lib/env";
import { processVendorReply } from "@/lib/replies";
import { createServiceSupabase } from "@/lib/supabase/server";
import { resolveInboundThread } from "@/lib/threads";
import { verifyHmac } from "@/lib/webhook-auth";
import { uuidString } from "@/lib/validation";

const inboundSchema = z.object({
  messageId: z.string().min(1),
  from: z.string().email(),
  threadId: uuidString.optional(),
  subject: z.string().optional(),
  text: z.string().min(1),
});

/**
 * Normalized inbound email webhook. Point your email provider (or a small
 * forwarding function) at this route and sign the raw body with
 * INBOUND_EMAIL_WEBHOOK_SECRET using HMAC-SHA256 in `x-inbound-signature`.
 */
export async function POST(request: NextRequest) {
  const raw = await request.text();

  if (
    !verifyHmac(raw, env("INBOUND_EMAIL_WEBHOOK_SECRET"), request.headers.get("x-inbound-signature"))
  ) {
    return NextResponse.json({ error: "invalid signature" }, { status: 401 });
  }

  let body: z.infer<typeof inboundSchema>;
  try {
    body = inboundSchema.parse(JSON.parse(raw));
  } catch {
    return NextResponse.json({ error: "invalid payload" }, { status: 400 });
  }

  const db = createServiceSupabase();

  const { data: recorded, error: recordError } = await db
    .from("webhook_events")
    .upsert(
      {
        provider: "email",
        external_event_id: body.messageId,
        payload: body as never,
      },
      { onConflict: "provider,external_event_id" },
    )
    .select("id, processed_at")
    .maybeSingle();

  if (recordError) throw recordError;
  if (!recorded) {
    return NextResponse.json({ ok: true, skipped: true });
  }
  if (recorded.processed_at) {
    return NextResponse.json({ ok: true, duplicate: true });
  }

  const thread = await resolveInboundThread({
    threadId: body.threadId,
    email: body.from,
  });

  if (!thread) {
    await db
      .from("webhook_events")
      .update({
        processed_at: new Date().toISOString(),
        error: "no active vendor thread for sender",
      })
      .eq("id", recorded.id);
    return NextResponse.json({ ok: true, skipped: true });
  }

  try {
    const outcome = await processVendorReply({
      threadId: thread.id,
      provider: "email",
      externalMessageId: body.messageId,
      transcript: body.text,
      payload: body as never,
    });
    await db
      .from("webhook_events")
      .update({ processed_at: new Date().toISOString() })
      .eq("id", recorded.id);
    return NextResponse.json({ ok: true, ...outcome });
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    await db.from("webhook_events").update({ error: detail }).eq("id", recorded.id);
    return NextResponse.json({ error: detail }, { status: 500 });
  }
}
