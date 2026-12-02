import { structuredExtract } from "@/lib/ai/client";
import {
  intakeSchema,
  negotiationSchema,
  quoteSchema,
  type IntakeResult,
  type NegotiationResult,
  type QuoteResult,
} from "@/lib/ai/schemas";
import {
  intakePrompt,
  negotiationPrompt,
  quoteExtractorPrompt,
} from "@/lib/ai/prompts";

const CURRENCIES = ["NGN", "USD", "GBP", "EUR"] as const;

function normalizeIntake(raw: Record<string, unknown>): Record<string, unknown> {
  const value = String(raw.currency ?? "").trim().toUpperCase();
  const aliases: Record<string, string> = {
    NAIRA: "NGN",
    "₦": "NGN",
    NGN: "NGN",
    USD: "USD",
    DOLLAR: "USD",
    "$": "USD",
    GBP: "GBP",
    EUR: "EUR",
    EURO: "EUR",
  };
  const currency = aliases[value] ?? (CURRENCIES as readonly string[]).includes(value) ? value : "NGN";
  return { ...raw, currency: CURRENCIES.includes(currency as (typeof CURRENCIES)[number]) ? currency : "NGN" };
}

export function parseIntake(rawText: string): Promise<IntakeResult> {
  return structuredExtract({
    schema: intakeSchema,
    system: intakePrompt,
    user: rawText,
    normalize: normalizeIntake,
  });
}

export function extractQuote(
  rfqItemsJson: string,
  vendorMessage: string,
): Promise<QuoteResult> {
  return structuredExtract({
    schema: quoteSchema,
    system: quoteExtractorPrompt(rfqItemsJson),
    user: vendorMessage,
  });
}

type NegotiationContext = {
  orgCurrency: string;
  channel: string;
  round: number;
  maxRounds: number;
  tone: string;
  items: string;
  thread: string;
  vendorMessage: string;
  bestQuotes: string;
  policy: string;
  discountCaps: string;
};

function asObject(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

function normalizeNegotiation(ctx: NegotiationContext) {
  return (raw: Record<string, unknown>): Record<string, unknown> => {
    const terms = asObject(raw.proposed_terms);
    const comparison = asObject(raw.comparison);
    const escalation = asObject(raw.escalation);
    const audit = asObject(raw.audit);
    const decisions = ["COUNTER_OFFER", "ACCEPT", "CLARIFY", "FOLLOW_UP", "ESCALATE", "NO_ACTION"];
    const tones = ["polite", "balanced", "firm"];
    const channels = ["whatsapp", "email", "instagram", "messenger", "manual"];
    const severities = ["low", "medium", "high", "none"];
    const roles = ["procurement_lead", "finance", "legal", "none"];

    const pick = <T extends string>(value: unknown, allowed: readonly T[], fallback: T): T =>
      allowed.includes(value as T) ? (value as T) : fallback;

    return {
      ...raw,
      decision: pick(raw.decision, decisions, "NO_ACTION"),
      round: typeof raw.round === "number" ? raw.round : ctx.round,
      tone: pick(raw.tone, tones, ctx.tone as "balanced"),
      channel: pick(raw.channel, channels, ctx.channel as "manual"),
      requires_human_approval: true,
      proposed_message: typeof raw.proposed_message === "string" ? raw.proposed_message : null,
      proposed_terms: {
        unit_prices: Array.isArray(terms.unit_prices) ? terms.unit_prices : [],
        delivery_fee: typeof terms.delivery_fee === "number" ? terms.delivery_fee : null,
        estimated_delivery_time:
          typeof terms.estimated_delivery_time === "string" ? terms.estimated_delivery_time : null,
      },
      comparison: {
        best_current_total:
          typeof comparison.best_current_total === "number" ? comparison.best_current_total : null,
        proposed_total: typeof comparison.proposed_total === "number" ? comparison.proposed_total : null,
        savings_amount: typeof comparison.savings_amount === "number" ? comparison.savings_amount : null,
        savings_pct: typeof comparison.savings_pct === "number" ? comparison.savings_pct : null,
      },
      guardrails_checked: Array.isArray(raw.guardrails_checked) ? raw.guardrails_checked : [],
      violations: Array.isArray(raw.violations) ? raw.violations : [],
      escalation: {
        required: escalation.required === true,
        reason: typeof escalation.reason === "string" ? escalation.reason : null,
        severity: pick(escalation.severity, severities, "none"),
        assignee_role: pick(escalation.assignee_role, roles, "none"),
      },
      audit: {
        reasoning_summary:
          typeof audit.reasoning_summary === "string" ? audit.reasoning_summary : "Proposal generated",
        source_message_id:
          typeof audit.source_message_id === "string" ? audit.source_message_id : "unknown",
        channel: pick(audit.channel, channels, ctx.channel as "manual"),
        model: typeof audit.model === "string" ? audit.model : "groq",
        prompt_version: typeof audit.prompt_version === "string" ? audit.prompt_version : "v1",
        created_at: typeof audit.created_at === "string" ? audit.created_at : new Date().toISOString(),
      },
    };
  };
}

export function proposeNegotiation(ctx: NegotiationContext): Promise<NegotiationResult> {
  return structuredExtract({
    schema: negotiationSchema,
    system: negotiationPrompt(ctx),
    user: "Return the negotiation proposal JSON now.",
    strong: true,
    normalize: normalizeNegotiation(ctx),
  });
}
