/**
 * Idempotent demo seed for the first end-to-end WhatsApp + Email run.
 *
 *   cp .env.example .env   # then fill in the values
 *   npm install
 *   npm run db:seed
 *
 * Creates: demo auth user, organization + membership, three vendors,
 * and one ready-to-dispatch parsed RFQ. Rerunning never resets an
 * in-flight RFQ — it only tops up missing seed rows.
 */
import { createClient } from "@supabase/supabase-js";

try {
  (process as typeof process & { loadEnvFile?: (path?: string) => void }).loadEnvFile?.(".env");
} catch {
  // Missing .env is reported by required() below.
}

const ORG_ID = "00000000-0000-0000-0000-000000000001";
const USER_ID = "00000000-0000-0000-0000-000000000010";
const RFQ_ID = "00000000-0000-0000-0000-000000000020";
const VENDOR_IDS = [
  "00000000-0000-0000-0000-000000000031",
  "00000000-0000-0000-0000-000000000032",
  "00000000-0000-0000-0000-000000000033",
] as const;

function required(name: string): string {
  const value = process.env[name]?.trim();
  if (!value) throw new Error(`Missing required environment variable: ${name}`);
  return value;
}

function optional(name: string, fallback: string): string {
  return process.env[name]?.trim() || fallback;
}

function e164(raw: string): string {
  const cleaned = raw.replace(/[\s\-()]/g, "");
  return cleaned.startsWith("+") ? cleaned : `+${cleaned}`;
}

function assertOk(error: { message: string } | null, context: string): void {
  if (error) throw new Error(`${context}: ${error.message}`);
}

async function main() {
  const supabase = createClient(required("NEXT_PUBLIC_SUPABASE_URL"), required("SUPABASE_SERVICE_ROLE_KEY"), {
    auth: { autoRefreshToken: false, persistSession: false },
  });

  const userEmail = required("SEED_USER_EMAIL");
  const userPassword = required("SEED_USER_PASSWORD");

  const { error: userError } = await supabase.auth.admin.createUser({
    id: USER_ID,
    email: userEmail,
    password: userPassword,
    email_confirm: true,
    user_metadata: { name: "Banataq Demo Buyer" },
  });
  if (
    userError &&
    !/already (been )?(registered|exists)|email_exists|user already exists|duplicate key/i.test(
      userError.message,
    )
  ) {
    throw new Error(`create demo user: ${userError.message}`);
  }

  assertOk(
    (await supabase.from("organizations").upsert({ id: ORG_ID, name: "Banataq Demo Buyer" })).error,
    "create organization",
  );

  assertOk(
    (
      await supabase
        .from("organization_members")
        .upsert({ org_id: ORG_ID, user_id: USER_ID, role: "owner" })
    ).error,
    "create membership",
  );

  const vendorSeeds = VENDOR_IDS.map((id, index) => ({
    id,
    org_id: ORG_ID,
    name: required(`SEED_VENDOR_${index + 1}_NAME`),
    whatsapp_phone: e164(required(`SEED_VENDOR_${index + 1}_WHATSAPP`)),
    email: required(`SEED_VENDOR_${index + 1}_EMAIL`),
    category: optional(`SEED_VENDOR_${index + 1}_CATEGORY`, "general"),
    city: "Abuja",
    country: "NG",
    is_active: true,
    metadata: { seeded: true },
  }));

  assertOk((await supabase.from("vendors").upsert(vendorSeeds, { onConflict: "id" })).error, "create vendors");

  const { data: existingRfq } = await supabase
    .from("rfqs")
    .select("id, status, title")
    .eq("id", RFQ_ID)
    .maybeSingle();

  if (!existingRfq) {
    const deadline = optional(
      "SEED_DEMO_DEADLINE",
      new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString(),
    );

    assertOk(
      (
        await supabase.from("rfqs").insert({
          id: RFQ_ID,
          org_id: ORG_ID,
          title: "Demo site procurement",
          delivery_location: optional("SEED_DEMO_LOCATION", "Gwarinpa, Abuja"),
          delivery_deadline: deadline,
          currency: "NGN",
          status: "parsed",
          negotiation_aggression: "balanced",
          created_by: USER_ID,
          version: 0,
        })
      ).error,
      "create RFQ",
    );

    assertOk(
      (
        await supabase.from("rfq_items").insert([
          {
            rfq_id: RFQ_ID,
            raw_name: "50 bags Dangote cement",
            normalized_name: "Dangote cement",
            quantity: 50,
            unit: "bag",
            target_unit_price: 9000,
            sort_order: 0,
          },
          {
            rfq_id: RFQ_ID,
            raw_name: "20 lengths 12mm rod",
            normalized_name: "12mm reinforcement bar",
            quantity: 20,
            unit: "length",
            target_unit_price: 6000,
            sort_order: 1,
          },
          {
            rfq_id: RFQ_ID,
            raw_name: "10 buckets emulsion paint",
            normalized_name: "Emulsion paint",
            quantity: 10,
            unit: "bucket",
            target_unit_price: 12000,
            sort_order: 2,
          },
        ])
      ).error,
      "create RFQ items",
    );
  }

  const placeholders = vendorSeeds.filter(
    (vendor) =>
      /\+234801000000[123]$/.test(vendor.whatsapp_phone ?? "") ||
      /@yourdomain\.com$/i.test(vendor.email ?? ""),
  );

  const appUrl = optional("NEXT_PUBLIC_APP_URL", "http://localhost:3000").replace(/\/$/, "");

  console.log("\nBanataq demo seed complete.\n");
  console.log(`  Login:       ${userEmail} / ${userPassword}`);
  console.log(`  Org ID:      ${ORG_ID}`);
  console.log(`  RFQ ID:      ${RFQ_ID} (status: ${existingRfq?.status ?? "parsed"})`);
  console.log(`  Dashboard:   ${appUrl}/rfq/${RFQ_ID}`);
  console.log(`  New RFQ:     ${appUrl}/new`);
  console.log(`  WhatsApp:    ${appUrl}/api/webhooks/whatsapp`);
  console.log(`  Email:       ${appUrl}/api/webhooks/email\n`);
  console.log("Vendors:");
  for (const vendor of vendorSeeds) {
    console.log(`  - ${vendor.name}: ${vendor.whatsapp_phone} / ${vendor.email}`);
  }

  if (placeholders.length) {
    console.warn(
      `\nWarning: ${placeholders.length} vendor(s) still use placeholder contacts. ` +
        "Replace SEED_VENDOR_*_WHATSAPP and SEED_VENDOR_*_EMAIL in .env with real test contacts, " +
        "then rerun npm run db:seed.",
    );
  }

  console.log(
    "\nNext: start the app with npm run dev, sign in, then dispatch the RFQ to " +
      "the seeded vendors from the dashboard (or build a new one at /new).\n",
  );
}

main().catch((error) => {
  console.error("Seed failed:", error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
