import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Banataq · Procurement Agent",
  description: "AI vendor outreach, quote extraction and negotiation.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body className="min-h-screen bg-ink text-slate-100 antialiased">
        <div aria-hidden="true" className="decor">
          <span className="orb orb-sun" />
          <span className="orb orb-teal" />
          <span className="orb orb-coral" />
          <span className="dot dot-1" />
          <span className="dot dot-2" />
          <span className="dot dot-3" />
          <span className="dot dot-4" />
          <span className="dot dot-5" />
        </div>
        <header className="sticky top-0 z-40 border-b border-white/10 bg-ink/85 backdrop-blur-xl">
          <div className="mx-auto flex max-w-7xl items-center justify-between gap-4 px-6 py-3.5">
            <a href="/" className="group flex items-center gap-3">
              <span className="grid h-9 w-9 place-items-center rounded-xl bg-champagne text-[11px] font-black tracking-tight text-ink shadow-[0_0_30px_rgba(212,175,90,0.25)]">
                BQ
              </span>
              <span>
                <span className="block text-sm font-black tracking-[0.16em] text-white">BANATAQ</span>
                <span className="block text-[10px] uppercase tracking-[0.22em] text-slate-500">
                  Procurement agent
                </span>
              </span>
            </a>
            <nav className="flex items-center gap-1.5 text-sm">
              <a
                href="/new"
                className="rounded-lg px-3 py-2 font-medium text-slate-300 transition hover:bg-white/5 hover:text-white"
              >
                New RFQ
              </a>
              <a
                href="/login"
                className="rounded-lg border border-white/15 px-3 py-2 font-medium text-slate-200 transition hover:bg-white/5"
              >
                Sign in
              </a>
            </nav>
          </div>
        </header>
        {children}
      </body>
    </html>
  );
}
