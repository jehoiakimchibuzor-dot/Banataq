import { NextRequest, NextResponse } from "next/server";
import { processVendorReply } from "@/lib/replies";
import { createServiceSupabase } from "@/lib/supabase/server";
import { resolveInboundThread } from "@/lib/threads";
import { optionalEnv } from "@/lib/env";
import { verifyMetaSignature } from "@/lib/whatsapp";

type MetaStatus = {
  id?: string;
  status?: string;
  errors?: Array<{ title?: string; message?: string }>;
};

type MetaMessage = {
  id?: string;
  from?: string;
  text?: { body?: string };
  button?: { text?: string };
  interactive?: { button_reply?: { title?: string }; list_reply?: { title?: string } };
  image?: { id?: string };
  audio?: { id?: string };
  document?: { id?: string };
  voice?: { id?: string };
};

function mapDeliveryStatus(status?: string) {
  switch (status) {
    case "sent":
      return "sent";
    case "delivered":
      return "delivered";
    case "read":
      return "read";
    case "failed":
      return "failed";
    default:
      return null;
  }
}

function extractText(message: MetaMessage): string {
  return (
    message.text?.body ??
    message.button?.text ??
    message.interactive?.button_reply?.title ??
    message.interactive?.list_reply?.title ??
    ""
  );
}

function extractMedia(message: MetaMessage): string | null {
  const mediaId =
    message.image?.id ?? message.audio?.id ?? message.document?.id ?? message.voice?.id;
  return mediaId
    ? `https://graph.facebook.com/${optionalEnv("META_API_VERSION", "v21.0")}/${mediaId}`
    : null;
}

export async function GET(request: NextRequest) {
  const params = new URL(request.url).searchParams;
  const mode = params.get("hub.mode");
  const token = params.get("hub.verify_token");
  const challenge = params.get("hub.challenge");

  if (
    mode === "subscribe" &&
    token === optionalEnv("WHATSAPP_WEBHOOK_VERIFY_TOKEN") &&
    challenge
  ) {
    return new NextResponse(challenge, { status: 200 });
  }

  return NextResponse.json({ error: "forbidden" }, { status: 403 });
}

export async function POST(request: NextRequest) {
  const raw = await request.text();
  if (!verifyMetaSignature(raw, request.headers.get("x-hub-signature-256"))) {
    return NextResponse.json({ error: "invalid signature" }, { status: 401 });
  }

  let payload: {
    entry?: Array<{
      changes?: Array<{
        value?: {
          metadata?: { phone_number_id?: string };
          messages?: MetaMessage[];
          statuses?: MetaStatus[];
        };
      }>;
    }>;
  };

  try {
    payload = JSON.parse(raw);
  } catch {
    return NextResponse.json({ error: "invalid JSON" }, { status: 400 });
  }

  const db = createServiceSupabase();
  const results: Array<Record<string, unknown>> = [];

  for (const entry of payload.entry ?? []) {
    for (const change of entry.changes ?? []) {
      const value = change.value ?? {};

      for (const status of value.statuses ?? []) {
        if (!status.id) continue;
        const mapped = mapDeliveryStatus(status.status);
        if (!mapped) continue;
        await db
          .from("outreach_messages")
          .update({
            status: mapped,
            error: status.errors?.map((item) => item.message ?? item.title).join("; ") ?? null,
          })
          .eq("channel", "whatsapp")
          .eq("external_message_id", status.id);
      }

      for (const message of value.messages ?? []) {
        const messageId = message.id;
        if (!messageId) continue;

        const { data: recorded, error: recordError } = await db
          .from("webhook_events")
          .upsert(
            {
              provider: "whatsapp",
              external_event_id: messageId,
              payload: message as never,
            },
            { onConflict: "provider,external_event_id" },
          )
          .select("id, processed_at")
          .maybeSingle();

        if (recordError) throw recordError;
        if (!recorded) continue;
        if (recorded.processed_at) {
          results.push({ messageId, duplicate: true });
          continue;
        }

        const text = extractText(message);
        const thread = await resolveInboundThread({ phone: message.from });

        if (!thread) {
          await db
            .from("webhook_events")
            .update({
              processed_at: new Date().toISOString(),
              error: "no active vendor thread for sender",
            })
            .eq("id", recorded.id);
          results.push({ messageId, skipped: true, reason: "no active thread" });
          continue;
        }

        if (!text) {
          await db
            .from("webhook_events")
            .update({
              processed_at: new Date().toISOString(),
              error: "non-text message queued for later OCR/transcription",
            })
            .eq("id", recorded.id);
          results.push({ messageId, skipped: true, reason: "non-text media" });
          continue;
        }

        try {
          const outcome = await processVendorReply({
            threadId: thread.id,
            provider: "whatsapp",
            externalMessageId: messageId,
            transcript: text,
            payload: { message: message as never, media_url: extractMedia(message) },
          });
          await db
            .from("webhook_events")
            .update({ processed_at: new Date().toISOString() })
            .eq("id", recorded.id);
          results.push({ messageId, ...outcome });
        } catch (error) {
          const detail = error instanceof Error ? error.message : String(error);
          await db
            .from("webhook_events")
            .update({ error: detail })
            .eq("id", recorded.id);
          results.push({ messageId, error: detail });
        }
      }
    }
  }

  return NextResponse.json({ ok: true, results });
}
