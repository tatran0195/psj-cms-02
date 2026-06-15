import { Form, Link } from "react-router";
import { searchScoped, type SearchScope } from "../lib/search-scope";
import { localizePath, requireLocale, t } from "../lib/i18n";
import { getLatestApiVersion } from "../lib/api-versions";
import { getApiVersions } from "../lib/api-versions.server";
import type { Route } from "./+types/search";

export async function loader({ params, request }: Route.LoaderArgs) {
  const versions = await getApiVersions();
  const latestVersion = getLatestApiVersion(versions)!;
  const url = new URL(request.url);
  const locale = requireLocale(params.lang, "/search", url.search);

  const query = url.searchParams.get("q")?.trim() ?? "";
  const scope = (url.searchParams.get("scope") ?? "all") as SearchScope;
  const version = url.searchParams.get("v") ?? latestVersion.version;

  if (!query) return { query, scope, version, results: [], locale, versions };

  const results = await searchScoped({ locale, query, scope, version, limit: 20 });
  return { query, scope, version, results, locale, versions };
}

export function meta({ data }: Route.MetaArgs) {
  return [{ title: t(data?.locale ?? "en", "search") }];
}

const SCOPE_LABELS = { all: "All", blog: "Blog", docs: "Docs", api: "API" } as const;

export default function SearchPage({ loaderData }: Route.ComponentProps) {
  const { query, scope, version, results, locale, versions } = loaderData;
  const showVersion = scope === "api" || scope === "all";

  return (
    <main className="mx-auto max-w-2xl px-4 py-12">
      <h1 className="text-3xl font-bold">{t(locale, "search")}</h1>

      <Form method="get" className="mt-6 space-y-3">
        <input
          type="search"
          name="q"
          defaultValue={query}
          placeholder={t(locale, "searchPlaceholder")}
          className="w-full rounded-lg border border-gray-300 px-4 py-2.5 focus:border-blue-500 focus:outline-none dark:border-gray-600 dark:bg-gray-800"
        />
        <div className="flex flex-wrap items-center gap-2 text-sm">
          {(Object.keys(SCOPE_LABELS) as (keyof typeof SCOPE_LABELS)[]).map((s) => (
            <label
              key={s}
              className={`cursor-pointer rounded-full border px-3 py-1 ${
                scope === s
                  ? "border-blue-600 bg-blue-600 text-white"
                  : "border-gray-300 text-gray-600 hover:border-blue-500 dark:border-gray-600 dark:text-gray-300"
              }`}
            >
              <input type="radio" name="scope" value={s} defaultChecked={scope === s} className="sr-only" />
              {SCOPE_LABELS[s]}
            </label>
          ))}
          {showVersion && versions.length > 0 && (
            <select
              name="v"
              defaultValue={version}
              className="ml-auto rounded-lg border border-gray-300 px-2 py-1 font-mono text-xs dark:border-gray-600 dark:bg-gray-800"
            >
              {versions.map((v) => (
                <option key={v.version} value={v.version}>
                  API v{v.version}
                  {v.latest ? " (latest)" : ""}
                </option>
              ))}
            </select>
          )}
          <button
            type="submit"
            className="rounded-lg bg-blue-600 px-4 py-1 text-white hover:bg-blue-700"
          >
            {t(locale, "search")}
          </button>
        </div>
      </Form>

      {!query && <p className="mt-6 text-gray-500">{t(locale, "searchHint")}</p>}

      {query && results.length === 0 && (
        <p className="mt-6 text-gray-500">
          {t(locale, "searchNoResults")} <strong>{query}</strong>
        </p>
      )}

      {results.length > 0 && (
        <>
          <p className="mt-6 text-sm text-gray-500">
            {results.length} {t(locale, "results")}
          </p>
          <ul className="mt-4 space-y-4">
            {results.map((result) => (
              <li key={`${result.scope}-${result.id}`} className="rounded-lg border border-gray-200 p-4 dark:border-gray-700">
                <div className="flex items-start justify-between gap-2">
                  <Link
                    to={localizePath(result.url, locale)}
                    className="font-semibold text-blue-600 hover:underline dark:text-blue-400"
                  >
                    {result.titles.length > 0 && (
                      <span className="text-gray-400">{result.titles.join(" › ")} › </span>
                    )}
                    {result.title}
                  </Link>
                  <span className="shrink-0 rounded bg-gray-100 px-1.5 py-0.5 text-[10px] font-medium uppercase text-gray-500 dark:bg-gray-800">
                    {result.scope}
                    {result.version ? ` v${result.version}` : ""}
                  </span>
                </div>
                {result.content && (
                  <p className="mt-1 line-clamp-2 text-sm text-gray-600 dark:text-gray-400">
                    {result.content.slice(0, 200)}
                  </p>
                )}
              </li>
            ))}
          </ul>
        </>
      )}
    </main>
  );
}
