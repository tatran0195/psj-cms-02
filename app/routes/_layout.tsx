import { useState } from "react";
import { Link, Outlet, useLocation } from "react-router";
import { SearchModal } from "../components/search-modal";
import {
  DEFAULT_LOCALE,
  LOCALES,
  localizePath,
  splitLocalePath,
  t,
} from "../lib/i18n";

export default function Layout() {
  const location = useLocation();
  const [locale, barePath] = splitLocalePath(location.pathname);
  const [searchOpen, setSearchOpen] = useState(false);

  const navLinks = [
    { key: "blog" as const, to: localizePath("/blog", locale) },
    { key: "docs" as const, to: localizePath("/docs", locale) },
    { key: "api" as const, to: localizePath("/api", locale) },
  ];

  return (
    <div className="min-h-screen bg-white dark:bg-[#0f1117]">
      {/* ── Top header ──────────────────────────────────────── */}
      <header className="fixed top-0 inset-x-0 z-40 h-14 flex items-center border-b border-gray-200/80 dark:border-gray-800/80 bg-white/90 dark:bg-[#0f1117]/90 backdrop-blur-md">
        <div className="mx-auto flex w-full max-w-screen-xl items-center gap-6 px-4 sm:px-6">
          {/* Logo */}
          <Link
            to={localizePath("/", locale)}
            className="flex items-center gap-2 font-semibold text-gray-900 dark:text-white shrink-0"
          >
            <span className="flex h-6 w-6 items-center justify-center rounded-md bg-violet-600 text-white text-xs font-bold select-none">
              P
            </span>
            <span className="text-sm">PSJ Docs</span>
          </Link>

          {/* Nav links */}
          <nav className="hidden sm:flex items-center gap-1">
            {navLinks.map(({ key, to }) => {
              const isActive =
                location.pathname === to ||
                location.pathname.startsWith(to + "/");
              return (
                <Link
                  key={key}
                  to={to}
                  className={`px-3 py-1.5 text-sm rounded-md transition-colors ${
                    isActive
                      ? "bg-gray-100 dark:bg-gray-800 text-gray-900 dark:text-white font-medium"
                      : "text-gray-600 dark:text-gray-400 hover:text-gray-900 dark:hover:text-white hover:bg-gray-50 dark:hover:bg-gray-800/60"
                  }`}
                >
                  {t(locale, key)}
                </Link>
              );
            })}
          </nav>

          {/* Right slot */}
          <div className="ml-auto flex items-center gap-2">
            {/* Search trigger */}
            <button
              type="button"
              onClick={() => setSearchOpen(true)}
              className="group flex items-center gap-2 rounded-lg border border-gray-200 dark:border-gray-700 bg-gray-50/60 dark:bg-gray-800/60 px-3 py-1.5 text-sm text-gray-400 dark:text-gray-500 hover:border-gray-300 dark:hover:border-gray-600 hover:bg-white dark:hover:bg-gray-800 transition-all w-52"
            >
              <svg
                xmlns="http://www.w3.org/2000/svg"
                viewBox="0 0 20 20"
                fill="currentColor"
                className="h-3.5 w-3.5 shrink-0"
                aria-hidden="true"
              >
                <path
                  fillRule="evenodd"
                  d="M9 3.5a5.5 5.5 0 100 11 5.5 5.5 0 000-11zM2 9a7 7 0 1112.452 4.391l3.328 3.329a.75.75 0 11-1.06 1.06l-3.329-3.328A7 7 0 012 9z"
                  clipRule="evenodd"
                />
              </svg>
              <span className="flex-1 text-left">{t(locale, "search")}…</span>
              <kbd className="rounded border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-700 px-1.5 py-0.5 text-[10px] font-sans text-gray-500 dark:text-gray-400 group-hover:border-gray-400">
                ⌘K
              </kbd>
            </button>

            {/* Divider */}
            <div className="h-4 w-px bg-gray-200 dark:bg-gray-700" />

            {/* Locale switcher */}
            <span className="flex gap-1 text-xs">
              {LOCALES.map((l) => (
                <Link
                  key={l}
                  to={localizePath(barePath, l)}
                  className={
                    l === locale
                      ? "rounded px-2 py-1 font-medium text-violet-600 dark:text-violet-400 bg-violet-50 dark:bg-violet-950/50"
                      : "rounded px-2 py-1 text-gray-500 dark:text-gray-500 hover:text-gray-700 dark:hover:text-gray-300 hover:bg-gray-100 dark:hover:bg-gray-800"
                  }
                >
                  {l.toUpperCase()}
                </Link>
              ))}
            </span>
          </div>
        </div>
      </header>

      {/* Header spacer */}
      <div className="h-14" />

      <SearchModal open={searchOpen} onOpenChange={setSearchOpen} locale={locale} />

      <Outlet />
    </div>
  );
}
