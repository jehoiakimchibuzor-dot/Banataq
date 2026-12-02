import { createServiceSupabase } from "@/lib/supabase/server";

type IdempotencyArgs<T> = {
  key: string;
  orgId: string;
  path: string;
  hash: string;
  handler: () => Promise<T>;
};

export async function withIdempotency<T>(args: IdempotencyArgs<T>): Promise<T> {
  const db = createServiceSupabase();

  const { data: existing } = await db
    .from("idempotency_keys")
    .select("status,response")
    .eq("key", args.key)
    .maybeSingle();

  if (existing?.status === "completed") {
    return existing.response as T;
  }

  // A previous attempt may have died before completing. Clear stale rows so
  // the buyer can retry the same request instead of being blocked forever.
  if (existing) {
    await db.from("idempotency_keys").delete().eq("key", args.key);
  }

  const { error: insertError } = await db.from("idempotency_keys").insert({
    key: args.key,
    org_id: args.orgId,
    request_path: args.path,
    request_hash: args.hash,
    status: "in_progress",
  });

  if (insertError) {
    throw insertError;
  }

  try {
    const response = await args.handler();
    await db
      .from("idempotency_keys")
      .update({ status: "completed", response: response as never })
      .eq("key", args.key);
    return response;
  } catch (error) {
    await db
      .from("idempotency_keys")
      .update({ status: "failed" })
      .eq("key", args.key);
    throw error;
  }
}

export function requestHash(body: unknown): string {
  return JSON.stringify(body ?? {});
}
