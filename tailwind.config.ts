import type { Config } from "tailwindcss";

const config: Config = {
  content: [
    "./app/**/*.{js,ts,jsx,tsx,mdx}",
    "./components/**/*.{js,ts,jsx,tsx,mdx}",
  ],
  theme: {
    extend: {
      colors: {
        // Light glass palette. `ink` is the page backdrop; `text-ink`
        // is mapped to a dark navy in globals.css for readable type.
        ink: "#F6F7FB",
        panel: "#FFFFFF",
        champagne: "#E15B52",
      },
      boxShadow: {
        lift: "0 20px 60px rgba(15,23,42,0.10)",
      },
    },
  },
  plugins: [],
};

export default config;
