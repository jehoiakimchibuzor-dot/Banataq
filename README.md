# Banataq Procurement Agent

Autonomous procurement + vendor negotiation MVP. A messy supply list becomes
structured items, parallel vendor outreach, extracted quotes, human-approved
negotiation, and a one-page decision table.

Stack: **Next.js (App Router) + TypeScript + Supabase Postgres/pgvector + Inngest**.
Channels: WhatsApp, email, manual concierge now; Instagram/Messenger data model
ready for Phase 2.

## Local setup

```bash
cp .env.example .env     # fill in Supabase, OpenAI, Meta, Resend values
supabase start
supabase db reset        # applies supabase/migrations/0001_init.sql
npm install
npm run db:seed          # demo user, org, 3 vendors, parsed RFQ
npm run dev              # http://localhost:3000
```

Inngest dev server (separate terminal):

```bash
npx inngest-cli@latest dev -u http://localhost:3000/api/inngest
```

See `docs/SETUP.md` for webhook tunnels, Meta template setup, an HMAC-signed
email test, and the first end-to-end run. `.env.example` documents every
variable.

## Build order map

| Step | Implementation |
| --- | --- |
| 1. Intake | `POST /api/rfq/parse`, `POST /api/rfq/confirm`, Agent 1 prompt |
| 2. Dispatch | `POST /api/rfq/dispatch`, WhatsApp/email/manual threads |
| 3. Replies | `POST /api/webhooks/whatsapp`, `POST /api/webhooks/email`, Agent 2 |
| 4. Negotiation | `inngest/functions.ts`, Agent 3, `POST /api/negotiation/approve` |
| 5. Decision table | `POST /api/rfq/recommendations`, `POST /api/po/send`, `/rfq/[id]` |

## API surface

- `POST /api/rfq/parse` — raw text → preview items (idempotent)
- `POST /api/rfq/confirm` — buyer edits → `parsed`
- `POST /api/rfq/dispatch` — create threads, send outreach, queue follow-ups
- `POST /api/webhooks/whatsapp` — Meta verify + inbound + status updates
- `POST /api/webhooks/email` — normalized inbound email (HMAC signed)
- `POST /api/negotiation/approve` — human gate; sends only after approval
- `POST /api/rfq/close` — close negotiation early
- `POST /api/rfq/recommendations` — single vs split math → `final_offers`
- `POST /api/po/send` — approve + dispatch PO → `po_sent`
- `GET /api/rfq/[id]` — live dashboard data (RLS-scoped)
- `GET/POST /api/vendors` — vendor list/create
- `POST /api/inngest` — Inngest serve endpoint

## Safety rules

- Agent 3 never sends; every proposal needs `POST /api/negotiation/approve`.
- Escalated actions require an `override_reason` to bypass.
- Webhooks dedupe on provider message ID; all writes are idempotent.
- `webhook_events` is service-role only; the service key is never sent to the browser.
- RFQ transitions are atomic (`transition_rfq` RPC with row lock + version check).

## WhatsApp before template approval

Use `manual` channel in `/new`. Log outbound copy in `outreach_messages` and
paste vendor replies through the normalized email webhook or directly via
`processVendorReply` — the AI pipeline is identical.

## Verification

```bash
npm run typecheck
npm run build
```
