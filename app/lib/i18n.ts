/**
 * Minimal i18n for en/ja, matching the per-locale collection pattern
 * of Nuxt Content v3 (`blog_en`, `blog_ja`, ...).
 *
 * URL shape is governed by `urlOptions.alwaysShowLocale`:
 *   true  (default): /en/blog and /ja/blog — bare /blog redirects
 *   false:           /blog (default locale) and /ja/blog
 */
import { urlOptions } from "./site.config";

export const LOCALES = ["en", "ja"] as const;
export type Locale = (typeof LOCALES)[number];
export const DEFAULT_LOCALE: Locale = "en";

export function isLocale(value: unknown): value is Locale {
  return typeof value === "string" && (LOCALES as readonly string[]).includes(value);
}

/**
 * Resolve the locale from an optional `:lang?` route param.
 * Returns the locale, `null` for 404 (unknown segment), or
 * `"redirect"` when the URL shape violates the configured option
 * (missing locale with alwaysShowLocale, or an explicit default-locale
 * prefix without it).
 */
export function localeFromParam(
  lang: string | undefined,
): Locale | null | "redirect" {
  if (lang === undefined) {
    return urlOptions.alwaysShowLocale ? "redirect" : DEFAULT_LOCALE;
  }
  if (!isLocale(lang)) return null;
  if (!urlOptions.alwaysShowLocale && lang === DEFAULT_LOCALE) return "redirect";
  return lang;
}

/** `blog` + `ja` -> `blog_ja` (per-locale collection name). */
export function collectionFor(base: string, locale: Locale): string {
  return `${base}_${locale}`;
}

/** Prefix an app path for a locale: ("/blog", "ja") -> "/ja/blog". */
export function localizePath(path: string, locale: Locale): string {
  if (!urlOptions.alwaysShowLocale && locale === DEFAULT_LOCALE) return path;
  return `/${locale}${path === "/" ? "" : path}`;
}

/** Strip the locale prefix from a URL pathname -> [locale, bare path]. */
export function splitLocalePath(pathname: string): [Locale, string] {
  for (const locale of LOCALES) {
    if (pathname === `/${locale}` || pathname.startsWith(`/${locale}/`)) {
      return [locale, pathname.slice(locale.length + 1) || "/"];
    }
  }
  return [DEFAULT_LOCALE, pathname];
}

/**
 * Loader guard: resolve the locale or throw (404 / 302 to the
 * canonical URL). `currentPath` is the locale-less app path used to
 * build the redirect target, e.g. "/blog" or `/blog/${slug}`.
 */
export function requireLocale(
  lang: string | undefined,
  currentPath: string,
  search = "",
): Locale {
  const resolved = localeFromParam(lang);
  if (resolved === null) {
    throw new Response("Not Found", { status: 404 });
  }
  if (resolved === "redirect") {
    const target = localizePath(currentPath, isLocale(lang) ? lang : DEFAULT_LOCALE);
    throw new Response(null, {
      status: 302,
      headers: { Location: `${target}${search}` },
    });
  }
  return resolved;
}

/* ------------------------- UI strings ------------------------- */

const dictionaries = {
  en: {
    blog: "Blog",
    docs: "Docs",
    api: "API",
    search: "Search",
    searchPlaceholder: "Search content…",
    searchNoResults: "No results for",
    searchHint: "Type to search across the blog and docs.",
    backToBlog: "← Back to blog",
    backToDocs: "← Back to docs",
    onThisPage: "On this page",
    home: "Home",
    heroTitle: "RR7 Content",
    heroBody:
      "Nuxt Content v3 concepts ported to React Router 7 — markdown collections, zod 4.3.6 validation, and queries backed by node:sqlite.",
    readBlog: "Read the blog →",
    browseDocs: "Browse the docs →",
    results: "results",
  },
  ja: {
    blog: "ブログ",
    docs: "ドキュメント",
    api: "API リファレンス",
    search: "検索",
    searchPlaceholder: "コンテンツを検索…",
    searchNoResults: "該当する結果がありません：",
    searchHint: "ブログとドキュメントを横断検索できます。",
    backToBlog: "← ブログ一覧へ",
    backToDocs: "← ドキュメント一覧へ",
    onThisPage: "目次",
    home: "ホーム",
    heroTitle: "RR7 コンテンツ",
    heroBody:
      "Nuxt Content v3 の仕組みを React Router 7 に移植 — Markdown コレクション、zod 4.3.6 バリデーション、node:sqlite ベースのクエリ。",
    readBlog: "ブログを読む →",
    browseDocs: "ドキュメントを見る →",
    results: "件",
  },
} satisfies Record<Locale, Record<string, string>>;

export type UIKey = keyof (typeof dictionaries)["en"];

export function t(locale: Locale, key: UIKey): string {
  return dictionaries[locale][key] ?? dictionaries.en[key];
}
