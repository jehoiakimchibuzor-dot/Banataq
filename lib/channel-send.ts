import { sendEmail } from "@/lib/email";
import { createServiceSupabase } from "@/lib/supabase/server";
import { bodyParams, sendWhatsAppTemplate, sendWhatsAppText } from "@/lib/whatsapp";

export type SendOutcome = {
  externalId: string | null;
  status: "sent" | "failed";
  error: string | null;
  body: string;
};

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#039;");
}

export async function sendOnChannel(args: {
  channel: string;
  to?: string | null;
  vendorName: string;
  message: string;
  subject?: string;
  templateName?: string;
  templateParams?: string[];
  withinSession?: boolean;
}): Promise<SendOutcome> {
  const body = args.message;

  try {
    if (args.channel === "whatsapp") {
      if (!args.to) throw new Error("WhatsApp recipient missing");
      const externalId = args.withinSession
        ? await sendWhatsAppText({ to: args.to, body })
        : await sendWhatsAppTemplate({
            to: args.to,
            templateName: args.templateName ?? "rfq_counter_offer_v1",
            components: bodyParams(args.templateParams ?? [args.vendorName, body]),
          });
      return { externalId: externalId ?? null, status: "sent", error: null, body };
    }

    if (args.channel === "email") {
      if (!args.to) throw new Error("Email recipient missing");
      const externalId = await sendEmail({
        to: args.to,
        subject: args.subject ?? "Banataq procurement update",
        html: `<p>${escapeHtml(body).replace(/\n/g, "<br/>")}</p>`,
      });
      return { externalId: externalId ?? null, status: "sent", error: null, body };
    }

    if (args.channel === "manual") {
      return { externalId: null, status: "sent", error: null, body };
    }

    return {
      externalId: null,
      status: "failed",
      error: `${args.channel} sending is Phase 2; use manual concierge for now`,
      body,
    };
  } catch (error) {
    return {
      externalId: null,
      status: "failed",
      error: error instanceof Error ? error.message : String(error),
      body,
    };
  }
}

export async function logOutbound(args: {
  threadId: string;
  channel: string;
  outcome: SendOutcome;
  templateName?: string | null;
}) {
  const db = createServiceSupabase();
  const { data, error } = await db
    .from("outreach_messages")
    .insert({
      thread_id: args.threadId,
      direction: "outbound",
      channel: args.channel,
      external_message_id: args.outcome.externalId,
      template_name: args.templateName ?? null,
      body: args.outcome.body,
      status: args.outcome.status,
      error: args.outcome.error,
      sent_at: args.outcome.status === "sent" ? new Date().toISOString() : null,
    })
    .select("id")
    .single();

  if (error) throw error;
  return data;
}
