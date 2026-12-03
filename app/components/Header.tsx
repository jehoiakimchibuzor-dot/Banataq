"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";

export default function Header() {
  const pathname = usePathname();
  const [dark, setDark] = useState(false);

  useEffect(() => {
    const saved = localStorage.getItem("banataq-theme");
    const isDark = saved === "dark";
    setDark(isDark);
    document.body.setAttribute("data-theme", isDark ? "dark" : "light");
  }, []);

  function toggle() {
    const next = !dark;
    setDark(next);
    document.body.setAttribute("data-theme", next ? "dark" : "light");
    localStorage.setItem("banataq-theme", next ? "dark" : "light");
  }

  const links = [
    { href: "/", label: "Home" },
    { href: "/rfq/810f88cc-6f6e-465d-9d56-70451e1b6443", label: "Dashboard", match: "/rfq" },
    { href: "/new", label: "New RFQ" },
    { href: "/login", label: "Sign in" },
  ];

  return (
    <header className="app-header">
      <div className="header-inner">
        <Link href="/" className="brand">
          <span className="brand-mark">BQ</span>
          <span className="brand-name">BANATAQ</span>
        </Link>

        <nav className="header-nav">
          {links.map((link) => {
            const active = "match" in link && link.match
              ? pathname.startsWith(link.match)
              : pathname === link.href;
            return (
              <Link
                key={link.href}
                href={link.href}
                className={`nav-link ${active ? "nav-active" : ""}`}
              >
                {link.label}
              </Link>
            );
          })}
        </nav>

        <button
          type="button"
          className="theme-toggle"
          onClick={toggle}
          aria-label={dark ? "Switch to light mode" : "Switch to dark mode"}
          title={dark ? "Light mode" : "Dark mode"}
        >
          {dark ? "☀" : "☾"}
        </button>
      </div>
    </header>
  );
}
