# Quick setup — first WhatsApp + Email E2E

## 1. Environment

```bash
cp .env.example .env
```

Fill in, at minimum:

- `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`
  — printed by `supabase start` (Docker required).
- `OPENAI_API_KEY` — used by Agents 1/2/3.
- `SEED_VENDOR_*_WHATSAPP` and `SEED_VENDOR_*_EMAIL` — **real test contacts** if you want live messages.
- `WHATSAPP_*` / `META_APP_SECRET` — only for live Cloud API sends. Use `manual` channel until templates approve.
- `RESEND_API_KEY` + verified `EMAIL_FROM` — for outbound email.
- `INBOUND_EMAIL_WEBHOOK_SECRET` — any random string; reused below.

Every variable is documented in `.env.example`.

## 2. Database + seed

```bash
supabase start
supabase db reset
npm install
npm run db:seed
```

Seed output gives you a demo login, org ID, RFQ ID and dashboard URL. It is
idempotent — rerunning it never resets an in-flight RFQ.

## 3. Run

Terminal 1:

```bash
npm run dev
```

Terminal 2:

```bash
npx inngest-cli@latest dev -u http://localhost:3000/api/inngest
```

Sign in with `SEED_USER_EMAIL` / `SEED_USER_PASSWORD`, open the printed RFQ
dashboard, click **Dispatch to all seeded vendors**, then reply from one of the
test WhatsApp numbers or send a test inbound email.

Dashboard polls every 5 seconds: quotes appear, Agent 3 proposes a negotiation
action, and you approve it before anything is sent. Use **Compute
recommendations** then **Approve & send PO** to finish the loop.

## 4. WhatsApp webhook

Expose localhost with ngrok/cloudflared:

```bash
ngrok http 3000
```

In Meta App Dashboard → WhatsApp → Configuration:

- Callback URL: `https://YOUR_HOST/api/webhooks/whatsapp`
- Verify token: same as `WHATSAPP_WEBHOOK_VERIFY_TOKEN`
- Subscribe fields: `messages`, `message_template_status_update`, `message_status`

Meta sends `GET ?hub.mode=subscribe&hub.challenge=...&hub.verify_token=...`;
the route answers automatically. All POSTs require `X-Hub-Signature-256`.

Approve templates named `rfq_quote_request_v1`, `rfq_follow_up_v1`,
`rfq_counter_offer_v1`, `rfq_po_confirmation_v1` before cold outreach.

## 5. Email inbound webhook test

Point your provider at `POST /api/webhooks/email`, signing the raw body with
HMAC-SHA256 and the `INBOUND_EMAIL_WEBHOOK_SECRET` in `x-inbound-signature`.
Quick local test (PowerShell):

```powershell
$secret = "choose-a-random-inbound-secret"
$body = '{"messageId":"msg_test_1","from":"vendor1@yourdomain.com","text":"Cement 9k per bag, delivery 15k, ready in 3 days"}'
$hmac = [System.Security.Cryptography.HMACSHA256]::new([Text.Encoding]::UTF8.GetBytes($secret))
$sig = "sha256=" + ([BitConverter]::ToString($hmac.ComputeHash([Text.Encoding]::UTF8.GetBytes($body))).Replace("-","").ToLower())
curl.exe -X POST http://localhost:3000/api/webhooks/email -H "Content-Type: application/json" -H "x-inbound-signature: $sig" -d $body
```

The `from` address is matched to a seeded vendor, then to that vendor's most
recent active thread. You can also pass `"threadId":"<uuid>"` explicitly.

## 6. Manual concierge fallback

If Meta approval or Resend is pending, select `manual` channel in `/new` (or
edit a seeded vendor's contact), send the exact template copy from the
WhatsApp Business app, and paste vendor replies into the email webhook above
with `provider = email`. The AI pipeline and decision table are identical.

## 7. Verification

```bash
npm run typecheck
npm test
npm run build
```

No commits, pushes or deployments are performed by setup.
