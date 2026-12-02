import { proposeNegotiation } from "@/lib/ai/agents";
import { createServiceSupabase } from "@/lib/supabase/server";
import { transitionRfq } from "@/lib/state-machine";
import { bodyParams, sendWhatsAppTemplate } from "@/lib/whatsapp";
import { inngest } from "./client";

const ACTION_TYPE: Record<
  string,
  "counter_offer" | "follow_up" | "clarification" | "accept" | "escalate" | "no_action"
> = {
  COUNTER_OFFER: "counter_offer",
  FOLLOW_UP: "follow_up",
  CLARIFY: "clarification",
  ACCEPT: "accept",
  ESCALATE: "escalate",
  NO_ACTION: "no_action",
};

export const rfqFollowUp = inngest.createFunction(
  { id: "rfq-follow-up" },
  { event: "rfq/outreach.sent" },
  async ({ event, step }) => {
    const data = event.data as {
      threadId: string;
      phone?: string;
      vendorName: string;
      orgName: string;
      items: string;
      location: string;
    };

    await step.sleep("wait-two-hours", "2h");

    const db = createServiceSupabase();
    const { data: thread } = await db
      .from("rfq_vendor_threads")
      .select("status,channel")
      .eq("id", data.threadId)
      .maybeSingle();

    if (!thread || thread.status !== "awaiting_quote") {
      return { skipped: true, reason: "thread no longer awaiting quote" };
    }

    if (thread.channel === "whatsapp" && data.phone) {
      const externalId = await sendWhatsAppTemplate({
        to: data.phone,
        templateName: "rfq_follow_up_v1",
        components: bodyParams([
          data.vendorName,
          data.orgName,
          data.items,
          data.location,
        ]),
      });

      await db.from("outreach_messages").insert({
        thread_id: data.threadId,
        direction: "outbound",
        channel: "whatsapp",
        external_message_id: externalId ?? null,
        template_name: "rfq_follow_up_v1",
        body: `Follow-up to ${data.vendorName}`,
        status: externalId ? "sent" : "failed",
        sent_at: new Date().toISOString(),
      });
    }

    await db
      .from("scheduled_jobs")
      .update({ status: "completed" })
      .eq("idempotency_key", `followup:${data.threadId}`);

    return { sent: thread.channel === "whatsapp" && Boolean(data.phone) };
  },
);

export const quoteTimeout = inngest.createFunction(
  { id: "quote-timeout" },
  { event: "rfq/thread.awaiting" },
  async ({ event, step }) => {
    const data = event.data as { threadId: string; rfqId: string; orgId: string };
    await step.sleep("wait-24-hours", "24h");

    const db = createServiceSupabase();
    const { data: thread } = await db
      .from("rfq_vendor_threads")
      .select("status")
      .eq("id", data.threadId)
      .maybeSingle();

    if (!thread || !["awaiting_quote", "clarifying"].includes(thread.status)) {
      return { skipped: true };
    }

    await db
      .from("rfq_vendor_threads")
      .update({ status: "timed_out" })
      .eq("id", data.threadId);

    await db.from("audit_events").insert({
      org_id: data.orgId,
      rfq_id: data.rfqId,
      thread_id: data.threadId,
      actor_type: "inngest",
      event_type: "quote_timeout",
      payload: { thread_id: data.threadId },
    });

    const { data: openThreads } = await db
      .from("rfq_vendor_threads")
      .select("id")
      .eq("rfq_id", data.rfqId)
      .in("status", ["awaiting_quote", "quoted", "clarifying", "negotiating"]);

    if (!openThreads?.length) {
      await transitionRfq(db, data.rfqId, "final_offers", {
        reason: "all vendor threads terminal",
        actorType: "inngest",
      });
    }

    await db
      .from("scheduled_jobs")
      .update({ status: "completed" })
      .eq("idempotency_key", `quote-timeout:${data.threadId}`);

    return { timedOut: true };
  },
);

export const negotiationProposal = inngest.createFunction(
  { id: "negotiation-proposal" },
  { event: "quote.received" },
  async ({ event, step }) => {
    const data = event.data as {
      orgId: string;
      rfqId: string;
      threadId: string;
      channel: string;
      currency?: string;
      round: number;
      maxRounds: number;
      tone: string;
      items: string;
      thread: string;
      vendorMessage: string;
      bestQuotes: string;
      policy: string;
      discountCaps: string;
      sourceMessageId: string;
    };

    const proposal = await step.run("agent3-proposal", () =>
      proposeNegotiation({
        orgCurrency: data.currency ?? "NGN",
        channel: data.channel,
        round: data.round,
        maxRounds: data.maxRounds,
        tone: data.tone,
        items: data.items,
        thread: data.thread,
        vendorMessage: data.vendorMessage,
        bestQuotes: data.bestQuotes,
        policy: data.policy,
        discountCaps: data.discountCaps,
      }),
    );

    const db = createServiceSupabase();
    const { data: action, error } = await db
      .from("negotiation_actions")
      .insert({
        thread_id: data.threadId,
        action_type: ACTION_TYPE[proposal.decision] ?? "no_action",
        status: proposal.escalation.required ? "escalated" : "proposed",
        round: data.round,
        proposed_message: proposal.proposed_message,
        proposed_terms: proposal.proposed_terms,
        guardrail_result: {
          guardrails_checked: proposal.guardrails_checked,
          violations: proposal.violations,
          escalation: proposal.escalation,
          comparison: proposal.comparison,
        },
        reason: proposal.audit.reasoning_summary,
      })
      .select("id")
      .single();

    if (error) throw error;

    await db.from("audit_events").insert({
      org_id: data.orgId,
      rfq_id: data.rfqId,
      thread_id: data.threadId,
      actor_type: "agent",
      event_type: "agent3_proposed",
      payload: { ...proposal, action_id: action.id },
    });

    await inngest.send({
      name: "negotiation.proposed",
      data: {
        orgId: data.orgId,
        rfqId: data.rfqId,
        threadId: data.threadId,
        actionId: action.id,
        sourceMessageId: data.sourceMessageId,
      },
    });

    return { actionId: action.id, decision: proposal.decision };
  },
);

export const poClose = inngest.createFunction(
  { id: "po-close" },
  { event: "rfq/po.sent" },
  async ({ event, step }) => {
    const data = event.data as { rfqId: string; orgId: string; poId: string };

    await step.sleep("wait-for-confirmation", "24h");

    const db = createServiceSupabase();
    const { data: rfq } = await db
      .from("rfqs")
      .select("id, status")
      .eq("id", data.rfqId)
      .maybeSingle();

    if (!rfq || rfq.status !== "po_sent") {
      return { skipped: true };
    }

    await transitionRfq(db, data.rfqId, "completed", {
      reason: "PO confirmation SLA elapsed",
      actorType: "inngest",
    });

    await db
      .from("scheduled_jobs")
      .update({ status: "completed" })
      .eq("rfq_id", data.rfqId)
      .eq("status", "scheduled");

    await db.from("audit_events").insert({
      org_id: data.orgId,
      rfq_id: data.rfqId,
      actor_type: "inngest",
      event_type: "rfq_completed",
      payload: { po_id: data.poId },
    });

    return { completed: true };
  },
);

export const functions = [rfqFollowUp, quoteTimeout, negotiationProposal, poClose];
