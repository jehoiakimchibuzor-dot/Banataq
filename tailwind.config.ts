import type { Config } from "tailwindcss";

const config: Config = {
  content: [
    "./app/**/*.{js,ts,jsx,tsx,mdx}",
    "./components/**/*.{js,ts,jsx,tsx,mdx}",
  ],
  darkMode: ["class", '[data-theme="dark"]'],
  theme: {
    extend: {
      colors: {
        // Solid concrete palette for the new non‑glass UI.
        ink: "#0f172a",
        panel: "#f8fafc",
        border: "#e2e8f0",
        card: "#f8fafc",
        accent: "#e15b52",
        // Dark-mode overrides (applied when .dark class is on <html> OR [data-theme="dark"])
        dark: {
          background: "#0f172a",
          foreground: "#f8fafc",
          muted: "#64748b",
          subtle: "#94a3b8",
          card: "#1e293b",
          card_soft: "#0f172a",
          border: "#334155",
          accent: "#f87171",
        },
      },
      boxShadow: {
        lift: "0 2px 8px rgba(0,0,0,0.04)",
      },
    },
  },
  plugins: [],
};

export default config;
