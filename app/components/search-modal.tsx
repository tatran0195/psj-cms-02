/**
 * Search modal — Mintlify-inspired command palette.
 * Cmd/K toggle · Esc close · Tab cycles scopes · server-side FTS
 */
import { Command } from "cmdk";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useFetcher, useNavigate } from "react-router";
import { localizePath, t, type Locale } from "../lib/i18n";
import type { SearchScope } from "../lib/search-scope";

interface ApiResult {
  id: string;
  url: string;
  title: string;
  titles: string[];
  content: string;
  level: number;
  scope: "blog" | "docs" | "api";
  version?: string;
}

interface ApiResponse {
  results: ApiResult[];
  versions: { version: string; latest: boolean }[];
}

const SCOPES: { id: SearchScope; label: string }[] = [
  { id: "all", label: "All" },
  { id: "blog", label: "Blog" },
  { id: "docs", label: "Docs" },
  { id: "api", label: "API" },
];

const SCOPE_BADGE: Record<string, string> = {
  blog: "bg-emerald-100 text-emerald-700 dark:bg-emerald-900/50 dark:text-emerald-300",
  docs: "bg-blue-100 text-blue-700 dark:bg-blue-900/50 dark:text-blue-300",
  api: "bg-violet-100 text-violet-700 dark:bg-violet-900/50 dark:text-violet-300",
};

const RECENT_KEY = "content-search-recent";

function loadRecent(): string[] {
  try {
    return JSON.parse(localStorage.getItem(RECENT_KEY) ?? "[]").slice(0, 5);
  } catch {
    return [];
  }
}
function saveRecent(query: string) {
  try {
    const next = [query, ...loadRecent().filter((q) => q !== query)].slice(0, 5);
    localStorage.setItem(RECENT_KEY, JSON.stringify(next));
  } catch { /* private mode */ }
}

function Highlight({ text, query }: { text: string; query: string }) {
  const terms = query.toLowerCase().split(/\s+/).filter((t) => t.length > 0);
  if (!terms.length) return <>{text}</>;
  const pattern = terms.map((t) => t.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|");
  const parts = text.split(new RegExp(`(${pattern})`, "ig"));
  return (
    <>
      {parts.map((part, i) =>
        terms.includes(part.toLowerCase()) ? (
          <mark key={i} className="rounded-sm bg-amber-200/70 dark:bg-amber-700/40 px-0.5 not-italic" style={{ color: "inherit" }}>
            {part}
          </mark>
        ) : (
          <span key={i}>{part}</span>
        )
      )}
    </>
  );
}

export function SearchModal({
  open,
  onOpenChange,
  locale,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  locale: Locale;
}) {
  const [query, setQuery] = useState("");
  const [scope, setScope] = useState<SearchScope>("all");
  const [version, setVersion] = useState<string | undefined>(undefined);
  const [recent, setRecent] = useState<string[]>([]);
  const fetcher = useFetcher<ApiResponse>();
  const navigate = useNavigate();
  const debounceRef = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  const versions = fetcher.data?.versions ?? [];
  const activeVersion = version ?? versions.find((v) => v.latest)?.version;

  const runSearch = useCallback(
    (value: string, nextScope: SearchScope, nextVersion?: string) => {
      clearTimeout(debounceRef.current);
      if (!value.trim()) return;
      debounceRef.current = setTimeout(() => {
        const params = new URLSearchParams({ q: value, locale, scope: nextScope });
        if (nextVersion) params.set("v", nextVersion);
        fetcher.load(`/api/search?${params}`);
      }, 150);
    },
    [fetcher, locale],
  );

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "k" && (e.metaKey || e.ctrlKey)) {
        e.preventDefault();
        onOpenChange(!open);
      }
      if (!open) return;
      if (e.key === "Escape") { e.preventDefault(); onOpenChange(false); }
      if (e.key === "Tab") {
        e.preventDefault();
        setScope((cur) => {
          const idx = SCOPES.findIndex((s) => s.id === cur);
          const next = SCOPES[(idx + (e.shiftKey ? SCOPES.length - 1 : 1)) % SCOPES.length].id;
          runSearch(query, next, version);
          return next;
        });
      }
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [open, onOpenChange, query, version, runSearch]);

  useEffect(() => {
    if (open) {
      setQuery("");
      setRecent(loadRecent());
      fetcher.load(`/api/search?q=&locale=${locale}`);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, locale]);

  const onQueryChange = useCallback(
    (value: string) => {
      setQuery(value);
      runSearch(value, scope, version);
    },
    [runSearch, scope, version],
  );

  const select = useCallback(
    (url: string) => {
      if (query.trim()) saveRecent(query.trim());
      onOpenChange(false);
      navigate(localizePath(url, locale));
    },
    [navigate, locale, onOpenChange, query],
  );

  const results = useMemo(
    () => (query.trim() ? (fetcher.data?.results ?? []) : []),
    [query, fetcher.data],
  );
  const isLoading = fetcher.state !== "idle";
  const showVersionPicker = (scope === "api" || scope === "all") && versions.length > 1;

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center bg-black/50 pt-[8vh] backdrop-blur-sm"
      onClick={() => onOpenChange(false)}
    >
      <div className="w-full max-w-xl px-4" onClick={(e) => e.stopPropagation()}>
        <Command
          label={t(locale, "search")}
          shouldFilter={false}
          className="overflow-hidden rounded-xl border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-900 shadow-2xl shadow-black/10 dark:shadow-black/40"
        >
          {/* Input row */}
          <div className="flex items-center gap-2 border-b border-gray-100 dark:border-gray-800 px-4">
            <svg
              xmlns="http://www.w3.org/2000/svg"
              viewBox="0 0 20 20"
              fill="currentColor"
              className="h-4 w-4 shrink-0 text-gray-400"
              aria-hidden="true"
            >
              <path fillRule="evenodd" d="M9 3.5a5.5 5.5 0 100 11 5.5 5.5 0 000-11zM2 9a7 7 0 1112.452 4.391l3.328 3.329a.75.75 0 11-1.06 1.06l-3.329-3.328A7 7 0 012 9z" clipRule="evenodd" />
            </svg>
            <Command.Input
              value={query}
              onValueChange={onQueryChange}
              placeholder={t(locale, "searchPlaceholder")}
              autoFocus
              className="w-full bg-transparent py-3.5 text-sm text-gray-900 dark:text-white outline-none placeholder:text-gray-400 dark:placeholder:text-gray-500"
            />
            {isLoading && (
              <svg className="h-4 w-4 animate-spin text-gray-400 shrink-0" xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" aria-hidden="true">
                <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
                <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z" />
              </svg>
            )}
          </div>

          {/* Scope tabs + version picker */}
          <div className="flex items-center gap-1 border-b border-gray-100 dark:border-gray-800 px-3 py-2">
            {SCOPES.map((entry) => (
              <button
                key={entry.id}
                type="button"
                onClick={() => { setScope(entry.id); runSearch(query, entry.id, version); }}
                className={
                  scope === entry.id
                    ? "rounded-md bg-violet-600 px-2.5 py-1 text-xs font-medium text-white"
                    : "rounded-md px-2.5 py-1 text-xs text-gray-500 dark:text-gray-400 hover:bg-gray-100 dark:hover:bg-gray-800 transition-colors"
                }
              >
                {entry.label}
              </button>
            ))}
            {showVersionPicker && (
              <select
                value={activeVersion}
                onChange={(e) => { setVersion(e.target.value); runSearch(query, scope, e.target.value); }}
                className="ml-auto rounded-md border border-gray-200 dark:border-gray-700 bg-transparent px-2 py-0.5 font-mono text-[11px] text-gray-600 dark:text-gray-300 focus:outline-none"
              >
                {versions.map((v) => (
                  <option key={v.version} value={v.version}>
                    v{v.version}{v.latest ? " (latest)" : ""}
                  </option>
                ))}
              </select>
            )}
          </div>

          {/* Results list */}
          <Command.List className="max-h-[52vh] overflow-y-auto p-2">
            {query.trim() && !isLoading && (
              <Command.Empty className="py-10 text-center text-sm text-gray-400 dark:text-gray-500">
                No results for <strong className="text-gray-700 dark:text-gray-300">"{query}"</strong>
              </Command.Empty>
            )}

            {!query.trim() && recent.length > 0 && (
              <Command.Group
                heading="Recent"
                className="[&_[cmdk-group-heading]]:px-2 [&_[cmdk-group-heading]]:py-1.5 [&_[cmdk-group-heading]]:text-[10px] [&_[cmdk-group-heading]]:font-semibold [&_[cmdk-group-heading]]:uppercase [&_[cmdk-group-heading]]:tracking-widest [&_[cmdk-group-heading]]:text-gray-400"
              >
                {recent.map((entry) => (
                  <Command.Item
                    key={entry}
                    value={`recent-${entry}`}
                    onSelect={() => onQueryChange(entry)}
                    className="flex cursor-pointer items-center gap-2 rounded-lg px-3 py-2 text-sm text-gray-600 dark:text-gray-300 data-[selected=true]:bg-gray-50 dark:data-[selected=true]:bg-gray-800"
                  >
                    <svg viewBox="0 0 16 16" fill="currentColor" className="h-3.5 w-3.5 text-gray-400 shrink-0" aria-hidden="true">
                      <path fillRule="evenodd" d="M8 2.75A5.25 5.25 0 1013.25 8 5.256 5.256 0 008 2.75zm-.75 2.5a.75.75 0 011.5 0v2.69l1.72 1.72a.75.75 0 01-1.06 1.06L7.47 8.78A.75.75 0 017.25 8.25V5.25z" clipRule="evenodd" />
                    </svg>
                    {entry}
                  </Command.Item>
                ))}
              </Command.Group>
            )}

            {!query.trim() && recent.length === 0 && (
              <p className="py-10 text-center text-sm text-gray-400 dark:text-gray-500">
                {t(locale, "searchHint")}
              </p>
            )}

            {results.map((result) => (
              <Command.Item
                key={`${result.scope}-${result.id}`}
                value={`${result.scope}-${result.id}`}
                onSelect={() => select(result.url)}
                className="cursor-pointer rounded-lg px-3 py-2.5 text-sm data-[selected=true]:bg-gray-50 dark:data-[selected=true]:bg-gray-800/60 transition-colors"
              >
                <div className="flex items-center gap-2">
                  <span className="block min-w-0 flex-1 truncate text-gray-900 dark:text-gray-100">
                    {result.titles.length > 0 && (
                      <span className="text-gray-400 dark:text-gray-500">
                        {result.titles.join(" › ")} ›{" "}
                      </span>
                    )}
                    <Highlight text={result.title} query={query} />
                  </span>
                  <span
                    className={`shrink-0 rounded-md px-1.5 py-0.5 text-[10px] font-medium uppercase ${SCOPE_BADGE[result.scope]}`}
                  >
                    {result.scope}
                    {result.version ? ` ${result.version}` : ""}
                  </span>
                </div>
                {result.content && (
                  <p className="mt-0.5 truncate text-xs text-gray-500 dark:text-gray-400">
                    <Highlight text={result.content} query={query} />
                  </p>
                )}
              </Command.Item>
            ))}
          </Command.List>

          {/* Footer */}
          <div className="flex items-center gap-3 border-t border-gray-100 dark:border-gray-800 px-4 py-2 text-[11px] text-gray-400 dark:text-gray-500">
            <span>
              <kbd className="mr-1 rounded border border-gray-200 dark:border-gray-700 px-1.5 py-0.5 font-sans text-[10px]">↑↓</kbd>
              navigate
            </span>
            <span>
              <kbd className="mr-1 rounded border border-gray-200 dark:border-gray-700 px-1.5 py-0.5 font-sans text-[10px]">↵</kbd>
              open
            </span>
            <span>
              <kbd className="mr-1 rounded border border-gray-200 dark:border-gray-700 px-1.5 py-0.5 font-sans text-[10px]">tab</kbd>
              scope
            </span>
            <span>
              <kbd className="mr-1 rounded border border-gray-200 dark:border-gray-700 px-1.5 py-0.5 font-sans text-[10px]">esc</kbd>
              close
            </span>
          </div>
        </Command>
      </div>
    </div>
  );
}
