"use client";

import { createBrowserClient } from "@supabase/ssr";
import { config } from "@/lib/env";

export function createBrowserSupabase() {
  return createBrowserClient(config.supabaseUrl(), config.supabaseAnonKey());
}
