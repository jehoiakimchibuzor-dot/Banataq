const steps = [
  {
    n: "01",
    icon: "📝",
    tile: "tile-violet",
    title: "Paste the messy list",
    body: "Write it exactly how you would send it on WhatsApp. The agent turns it into clean, editable items.",
  },
  {
    n: "02",
    icon: "💬",
    tile: "tile-coral",
    title: "Reach every supplier",
    body: "WhatsApp, email, Instagram, Messenger or manual concierge. Suppliers never install an app or sign up.",
  },
  {
    n: "03",
    icon: "📊",
    tile: "tile-sky",
    title: "Get one price table",
    body: "Replies are read automatically and turned into a side-by-side comparison with the lowest price highlighted.",
  },
  {
    n: "04",
    icon: "✅",
    tile: "tile-orange",
    title: "Approve. Then send.",
    body: "The agent drafts counter-offers and a purchase order. Nothing goes out until a human approves it.",
  },
];

export default function Home() {
  return (
    <main className="mx-auto max-w-7xl px-6 py-10 md:py-16">
      <section className="card overflow-hidden">
        <div className="pointer-events-none absolute -right-24 -top-24 h-72 w-72 rounded-full bg-champagne/10 blur-3xl" />
        <div className="relative grid gap-10 lg:grid-cols-[1.2fr_0.8fr] lg:items-end">
          <div>
            <p className="eyebrow">AI procurement · Abuja</p>
            <h1 className="mt-4 max-w-3xl text-4xl font-black leading-[1.05] tracking-tight text-white md:text-6xl">
              One messy list.
              <br />
              <span className="text-champagne">Every vendor quoted.</span>
            </h1>
            <p className="mt-5 max-w-2xl text-base leading-relaxed text-slate-300">
              Banataq messages your suppliers in parallel, pulls their prices into one clean table,
              and drafts the negotiation. You stay in control. Suppliers just reply normally.
            </p>
            <div className="mt-7 flex flex-wrap gap-3">
              <a href="/new" className="btn-primary">
                Start a free RFQ →
              </a>
              <a href="/login" className="btn-secondary">
                Open demo workspace
              </a>
            </div>
            <div className="mt-6 flex flex-wrap gap-2">
              <span className="chip">No supplier app</span>
              <span className="chip">Human-approved sends</span>
              <span className="chip">WhatsApp + email</span>
              <span className="chip">First 3 runs free</span>
            </div>
          </div>

          <div>
            <div className="hero-result mb-5 max-w-sm rounded-2xl border border-white/80 p-5">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <p className="text-[10px] font-bold uppercase tracking-[0.18em] text-slate-500">
                    The decision, in one page
                  </p>
                  <p className="mt-2 text-2xl font-black tracking-tight text-white">NGN 674,800</p>
                  <p className="mt-1 text-xs text-slate-400">Alara Build Supply · incl. delivery</p>
                </div>
                <span className="rounded-full bg-emerald-400/15 px-2.5 py-1 text-[10px] font-bold uppercase text-emerald-200">
                  Best
                </span>
              </div>
              <div className="mt-4 grid grid-cols-3 gap-2">
                {[
                  ["4", "items"],
                  ["3", "vendors"],
                  ["12", "quotes"],
                ].map(([value, label]) => (
                  <div key={label} className="rounded-lg bg-white/60 px-2 py-2 text-center">
                    <p className="text-sm font-black text-champagne">{value}</p>
                    <p className="mt-0.5 text-[9px] uppercase tracking-wide text-slate-500">{label}</p>
                  </div>
                ))}
              </div>
            </div>

            <div className="card-soft p-5">
              <p className="text-[10px] font-bold uppercase tracking-[0.18em] text-slate-500">
                Example input
              </p>
              <p className="mt-3 text-sm leading-relaxed text-slate-300">
                “ok so for the site in Gwarinpa we need like 50 bags Dangote cement, 20 lengths 12mm
                rod, 10 buckets white emulsion paint and 4 packs 2x4 planks. need delivery by Friday,
                budget about 9k per bag. send best price”
              </p>
              <div className="mt-4 rounded-xl border border-emerald-400/20 bg-emerald-400/[0.07] p-3">
                <p className="text-[10px] font-bold uppercase tracking-[0.16em] text-emerald-200">
                  Output
                </p>
                <p className="mt-2 text-sm text-slate-200">
                  4 clean items · 3 vendor threads · 12 quotes · 1 approved negotiation · 1 PO sent
                </p>
              </div>
            </div>
          </div>
        </div>
      </section>

      <section className="mt-8 grid gap-4 md:grid-cols-2 lg:grid-cols-4">
        {steps.map((step) => (
          <div key={step.n} className="card">
            <div className={`tile ${step.tile}`}>{step.icon}</div>
            <p className="eyebrow mt-3">Step {step.n}</p>
            <h2 className="mt-2 text-lg font-bold text-white">{step.title}</h2>
            <p className="mt-2 text-sm leading-relaxed text-slate-400">{step.body}</p>
          </div>
        ))}
      </section>

      <section className="mt-8 grid gap-4 lg:grid-cols-2">
        <div className="card">
          <p className="eyebrow">Why it works</p>
          <h2 className="mt-2 text-2xl font-black text-white">
            Procurement already runs on WhatsApp.
          </h2>
          <p className="mt-3 text-sm leading-relaxed text-slate-400">
            Most tools ask suppliers to adopt a new platform. Banataq meets them where they already
            are: a normal chat. That is the wedge — less friction for the vendor, faster quotes for
            the buyer.
          </p>
          <div className="mt-5 grid grid-cols-3 gap-2">
            {[
              ["3", "free runs"],
              ["0", "supplier signups"],
              ["1", "human approval gate"],
            ].map(([value, label]) => (
              <div key={label} className="rounded-xl border border-white/10 bg-black/20 p-3">
                <p className="text-xl font-black text-champagne">{value}</p>
                <p className="mt-1 text-[10px] uppercase tracking-wide text-slate-500">{label}</p>
              </div>
            ))}
          </div>
        </div>

        <div className="card">
          <p className="eyebrow">Built for the first 5 pilots</p>
          <h2 className="mt-2 text-2xl font-black text-white">Concierge mode is ready.</h2>
          <p className="mt-3 text-sm leading-relaxed text-slate-400">
            Meta templates do not need to block a pilot. The first runs can use the same engine in
            manual concierge mode: you send the outreach, Banataq extracts the replies, compares the
            quotes and drafts the negotiation.
          </p>
          <a href="/new" className="btn-secondary mt-5">
            See the intake flow →
          </a>
        </div>
      </section>

      <p className="mt-8 pb-4 text-center text-xs text-slate-600">
        Banataq · text-first procurement · human-in-the-loop by design
      </p>
    </main>
  );
}
