import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { createServerSupabase, createServiceSupabase } from "@/lib/supabase/server";
import { uuidString } from "@/lib/validation";

const createSchema = z.object({
  org_id: uuidString,
  name: z.string().min(1),
  whatsapp_phone: z.string().optional(),
  email: z.string().email().optional(),
  category: z.string().optional(),
});

async function authorize(orgId: string) {
  const supabase = await createServerSupabase();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { error: "unauthorized", status: 401 } as const;
  const { data: allowed } = await supabase.rpc("can_access_org", { p_org_id: orgId });
  if (!allowed) return { error: "forbidden", status: 403 } as const;
  return { user } as const;
}

export async function GET(request: NextRequest) {
  const orgId = new URL(request.url).searchParams.get("org_id");
  if (!orgId) return NextResponse.json({ error: "org_id required" }, { status: 400 });

  const auth = await authorize(orgId);
  if ("error" in auth) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }

  const db = createServiceSupabase();
  const { data } = await db
    .from("vendors")
    .select("id, name, whatsapp_phone, email, category")
    .eq("org_id", orgId)
    .eq("is_active", true)
    .order("name");

  return NextResponse.json({ vendors: data ?? [] });
}

export async function POST(request: NextRequest) {
  const body = createSchema.parse(await request.json());
  const auth = await authorize(body.org_id);
  if ("error" in auth) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }

  const db = createServiceSupabase();
  const { data, error } = await db
    .from("vendors")
    .insert({
      org_id: body.org_id,
      name: body.name,
      whatsapp_phone: body.whatsapp_phone ?? null,
      email: body.email ?? null,
      category: body.category ?? null,
    })
    .select("id, name, whatsapp_phone, email, category")
    .single();

  if (error) throw error;
  return NextResponse.json({ vendor: data });
}
