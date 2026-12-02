"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { createBrowserSupabase } from "@/lib/supabase/browser";

export default function LoginPage() {
  const router = useRouter();
  const [email, setEmail] = useState("demo@banataq.test");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function signIn(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      const supabase = createBrowserSupabase();
      const { error } = await supabase.auth.signInWithPassword({ email, password });
      if (error) throw error;
      router.push("/new");
      router.refresh();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : String(caught));
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="mx-auto grid min-h-[calc(100vh-73px)] max-w-6xl items-center gap-8 px-6 py-12 lg:grid-cols-2">
      <section className="hidden lg:block">
        <p className="eyebrow">Banataq workspace</p>
        <h1 className="mt-4 text-5xl font-black leading-[1.05] tracking-tight text-white">
          Sign in.
          <br />
          <span className="text-champagne">Keep the run moving.</span>
        </h1>
        <p className="mt-5 max-w-md text-sm leading-relaxed text-slate-400">
          Your RFQs, vendor threads, quotes and approvals live in one place. The demo workspace is
          already seeded with a completed Gwarinpa run.
        </p>
        <div className="mt-6 flex flex-wrap gap-2">
          <span className="chip">Live quotes</span>
          <span className="chip">Human approvals</span>
          <span className="chip">PO history</span>
        </div>
      </section>

      <section className="card w-full max-w-md justify-self-center">
        <p className="eyebrow">Welcome back</p>
        <h2 className="mt-2 text-2xl font-black text-white">Sign in to Banataq</h2>
        <p className="mt-1 text-sm text-slate-500">Use the demo account or your own credentials.</p>

        <form onSubmit={signIn} className="mt-6 space-y-4">
          <label className="block text-sm font-medium text-slate-300">
            Email
            <input
              className="field mt-1.5"
              type="email"
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              autoComplete="email"
              required
            />
          </label>
          <label className="block text-sm font-medium text-slate-300">
            Password
            <input
              className="field mt-1.5"
              type="password"
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              autoComplete="current-password"
              required
            />
          </label>

          {error && <p className="rounded-xl bg-red-500/15 p-3 text-sm text-red-300">{error}</p>}

          <button className="btn-primary w-full" disabled={busy} type="submit">
            {busy ? "Signing in…" : "Sign in →"}
          </button>
        </form>

        <div className="mt-5 rounded-xl border border-white/10 bg-black/20 p-3 text-xs leading-relaxed text-slate-400">
          <p className="font-bold text-slate-300">Demo workspace</p>
          <p className="mt-1">
            Email: <span className="text-slate-200">demo@banataq.test</span>
          </p>
          <p>
            Password: <span className="text-slate-200">DemoPass123!</span>
          </p>
        </div>
      </section>
    </main>
  );
}
