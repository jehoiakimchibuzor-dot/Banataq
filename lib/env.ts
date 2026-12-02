const REQUIRED = [
  "NEXT_PUBLIC_SUPABASE_URL",
  "NEXT_PUBLIC_SUPABASE_ANON_KEY",
  "SUPABASE_SERVICE_ROLE_KEY",
] as const;

export function env(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`Missing required environment variable: ${name}`);
  return value;
}

export function optionalEnv(name: string, fallback = ""): string {
  return process.env[name] ?? fallback;
}

export const config = {
  // Next.js only inlines literal process.env.NEXT_PUBLIC_* references into the
  // browser bundle, so these must not go through the dynamic env() helper.
  supabaseUrl: () => process.env.NEXT_PUBLIC_SUPABASE_URL ?? env("NEXT_PUBLIC_SUPABASE_URL"),
  supabaseAnonKey: () =>
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? env("NEXT_PUBLIC_SUPABASE_ANON_KEY"),
  serviceRoleKey: () => env("SUPABASE_SERVICE_ROLE_KEY"),
  openaiKey: () => optionalEnv("OPENAI_API_KEY"),
  openaiBaseUrl: () => optionalEnv("OPENAI_BASE_URL"),
  model: () => optionalEnv("AI_MODEL", "gpt-4o-mini"),
  strongModel: () => optionalEnv("AI_MODEL_STRONG", "gpt-4o-mini"),
  whatsappPhoneId: () => env("WHATSAPP_PHONE_NUMBER_ID"),
  whatsappToken: () => env("WHATSAPP_ACCESS_TOKEN"),
  whatsappVerifyToken: () => env("WHATSAPP_WEBHOOK_VERIFY_TOKEN"),
  metaAppSecret: () => env("META_APP_SECRET"),
  metaApiVersion: () => optionalEnv("META_API_VERSION", "v21.0"),
  resendKey: () => optionalEnv("RESEND_API_KEY"),
  emailFrom: () => optionalEnv("EMAIL_FROM", "Banataq <quotes@example.com>"),
  appUrl: () => process.env.NEXT_PUBLIC_APP_URL ?? optionalEnv("NEXT_PUBLIC_APP_URL", "http://localhost:3000"),
};

export function assertRequiredEnv(): void {
  for (const name of REQUIRED) env(name);
}
