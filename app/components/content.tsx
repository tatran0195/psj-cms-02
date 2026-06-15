/**
 * MDC/Comark components — the React equivalent of Nuxt Content's
 * global ~/components/content Vue components.
 * Redesigned to match the Docus/Mintlify aesthetic.
 */
import type { ReactNode } from "react";
import type { ComponentsMap } from "../lib/content/renderer";

/* ── Callout ─────────────────────────────────────────────────── */
const CALLOUT_STYLES: Record<string, { wrap: string; icon: string; iconColor: string }> = {
  info: {
    wrap: "border-blue-200 bg-blue-50/60 dark:border-blue-800/60 dark:bg-blue-950/30",
    icon: "M13 16h-1v-4h-1m1-4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z",
    iconColor: "text-blue-500 dark:text-blue-400",
  },
  warning: {
    wrap: "border-amber-200 bg-amber-50/60 dark:border-amber-800/60 dark:bg-amber-950/30",
    icon: "M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z",
    iconColor: "text-amber-500 dark:text-amber-400",
  },
  tip: {
    wrap: "border-emerald-200 bg-emerald-50/60 dark:border-emerald-800/60 dark:bg-emerald-950/30",
    icon: "M9 12l2 2 4-4m6 2a9 9 0 11-18 0 9 9 0 0118 0z",
    iconColor: "text-emerald-500 dark:text-emerald-400",
  },
  danger: {
    wrap: "border-red-200 bg-red-50/60 dark:border-red-800/60 dark:bg-red-950/30",
    icon: "M10 14l2-2m0 0l2-2m-2 2l-2-2m2 2l2 2m7-2a9 9 0 11-18 0 9 9 0 0118 0z",
    iconColor: "text-red-500 dark:text-red-400",
  },
};

function Callout({ type = "info", children }: { type?: string; children?: ReactNode }) {
  const s = CALLOUT_STYLES[type] ?? CALLOUT_STYLES.info;
  return (
    <div className={`my-4 flex gap-3 rounded-lg border px-4 py-3 ${s.wrap}`} data-callout={type}>
      <svg
        xmlns="http://www.w3.org/2000/svg"
        fill="none"
        viewBox="0 0 24 24"
        strokeWidth={1.5}
        stroke="currentColor"
        className={`mt-0.5 h-4 w-4 shrink-0 ${s.iconColor}`}
        aria-hidden="true"
      >
        <path strokeLinecap="round" strokeLinejoin="round" d={s.icon} />
      </svg>
      <div className="min-w-0 flex-1 text-sm leading-relaxed [&>p]:mb-0 [&>p]:text-inherit">
        {children}
      </div>
    </div>
  );
}

/* ── Badge ───────────────────────────────────────────────────── */
const BADGE_STYLES: Record<string, string> = {
  red: "bg-red-100 text-red-700 dark:bg-red-900/50 dark:text-red-300 border border-red-200 dark:border-red-800/60",
  green: "bg-emerald-100 text-emerald-700 dark:bg-emerald-900/50 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800/60",
  blue: "bg-blue-100 text-blue-700 dark:bg-blue-900/50 dark:text-blue-300 border border-blue-200 dark:border-blue-800/60",
  amber: "bg-amber-100 text-amber-700 dark:bg-amber-900/50 dark:text-amber-300 border border-amber-200 dark:border-amber-800/60",
  violet: "bg-violet-100 text-violet-700 dark:bg-violet-900/50 dark:text-violet-300 border border-violet-200 dark:border-violet-800/60",
};

function Badge({ color = "blue", label = "" }: { color?: string; label?: string }) {
  const style = BADGE_STYLES[color] ?? BADGE_STYLES.blue;
  return (
    <span className={`inline-flex items-center rounded-md px-2 py-0.5 text-[11px] font-medium leading-none ${style}`}>
      {label}
    </span>
  );
}

/* ── Pre / codeblock ─────────────────────────────────────────── */
function Pre({
  title,
  children,
  ...rest
}: {
  title?: string;
  children?: ReactNode;
  [key: string]: unknown;
}) {
  return (
    <figure className="my-5 overflow-hidden rounded-lg border border-gray-200 dark:border-gray-700 bg-gray-50 dark:bg-gray-900">
      {title && (
        <figcaption className="flex items-center gap-2 border-b border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800/80 px-4 py-2">
          {/* File icon */}
          <svg viewBox="0 0 16 16" fill="currentColor" className="h-3.5 w-3.5 shrink-0 text-gray-400" aria-hidden="true">
            <path d="M3.5 1.75a.25.25 0 01.25-.25h6l3.5 3.5v9a.25.25 0 01-.25.25h-9.5a.25.25 0 01-.25-.25v-12.25z" />
          </svg>
          <span className="font-mono text-[11px] text-gray-500 dark:text-gray-400">{title}</span>
        </figcaption>
      )}
      <pre {...rest} className="overflow-x-auto p-4 text-[13px] leading-relaxed">
        {children}
      </pre>
    </figure>
  );
}

/* ── Steps (ordered process) ────────────────────────────────── */
function Steps({ children }: { children?: ReactNode }) {
  return (
    <div className="my-5 border-l-2 border-gray-200 dark:border-gray-700 pl-6 space-y-4">
      {children}
    </div>
  );
}

function Step({ number, title, children }: { number?: number; title?: string; children?: ReactNode }) {
  return (
    <div className="relative">
      {number !== undefined && (
        <div className="absolute -left-[2.15rem] flex h-6 w-6 items-center justify-center rounded-full bg-violet-600 text-[11px] font-bold text-white select-none">
          {number}
        </div>
      )}
      {title && <p className="font-medium text-gray-900 dark:text-white mb-1">{title}</p>}
      <div className="text-sm text-gray-600 dark:text-gray-400">{children}</div>
    </div>
  );
}

export const contentComponents: ComponentsMap = {
  callout: Callout as ComponentsMap[string],
  badge: Badge as ComponentsMap[string],
  pre: Pre as ComponentsMap[string],
  steps: Steps as ComponentsMap[string],
  step: Step as ComponentsMap[string],
};
