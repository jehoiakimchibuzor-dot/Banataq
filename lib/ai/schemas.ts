import { z } from "zod";

export const intakeSchema = z.object({
  delivery_location: z.string().nullable(),
  delivery_deadline: z.string().nullable(),
  currency: z.enum(["NGN", "USD", "GBP", "EUR"]),
  items: z.array(
    z.object({
      raw_name: z.string(),
      normalized_name: z.string(),
      quantity: z.number().positive(),
      unit: z.string(),
      target_unit_price: z.number().nullable(),
    }),
  ),
  missing_critical_info: z.array(z.string()),
});

export type IntakeResult = z.infer<typeof intakeSchema>;

export const quoteSchema = z.object({
  intent: z.enum([
    "QUOTE_PROVIDED",
    "PARTIAL_QUOTE",
    "CLARIFICATION_NEEDED",
    "OUT_OF_STOCK",
    "DECLINED",
  ]),
  quoted_items: z.array(
    z.object({
      rfq_item_id: z.string(),
      unit_price: z.number().nonnegative(),
      in_stock: z.boolean(),
      notes: z.string(),
    }),
  ),
  delivery_fee: z.number().nonnegative().nullable(),
  estimated_delivery_time: z.string().nullable(),
  question_from_vendor: z.string().nullable(),
});

export type QuoteResult = z.infer<typeof quoteSchema>;

export const negotiationSchema = z.object({
  decision: z.enum([
    "COUNTER_OFFER",
    "ACCEPT",
    "CLARIFY",
    "FOLLOW_UP",
    "ESCALATE",
    "NO_ACTION",
  ]),
  round: z.number().int().nonnegative(),
  tone: z.enum(["polite", "balanced", "firm"]),
  channel: z.enum(["whatsapp", "email", "instagram", "messenger", "manual"]),
  requires_human_approval: z.literal(true),
  proposed_message: z.string().nullable(),
  proposed_terms: z.object({
    unit_prices: z.array(
      z.object({
        rfq_item_id: z.string(),
        unit_price: z.number().nonnegative(),
        note: z.string(),
      }),
    ),
    delivery_fee: z.number().nonnegative().nullable(),
    estimated_delivery_time: z.string().nullable(),
  }),
  comparison: z.object({
    best_current_total: z.number().nullable(),
    proposed_total: z.number().nullable(),
    savings_amount: z.number().nullable(),
    savings_pct: z.number().nullable(),
  }),
  guardrails_checked: z.array(z.string()),
  violations: z.array(z.string()),
  escalation: z.object({
    required: z.boolean(),
    reason: z.string().nullable(),
    severity: z.enum(["low", "medium", "high", "none"]),
    assignee_role: z.enum(["procurement_lead", "finance", "legal", "none"]),
  }),
  audit: z.object({
    reasoning_summary: z.string(),
    source_message_id: z.string(),
    channel: z.enum(["whatsapp", "email", "instagram", "messenger", "manual"]),
    model: z.string(),
    prompt_version: z.string(),
    created_at: z.string(),
  }),
});

export type NegotiationResult = z.infer<typeof negotiationSchema>;
