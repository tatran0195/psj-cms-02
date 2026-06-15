/**
 * Search API resource route — GET /api/search?q=…&locale=en|ja
 *                                  &scope=all|blog|docs|api&v=<version>
 * Returns ranked, scope-tagged search results as JSON for the cmdk
 * modal. Ranking runs inside SQLite (FTS5 + bm25); only the top hits
 * are materialized in JS — O(limit), not O(documents).
 */
import { searchScoped, isSearchScope } from "../lib/search-scope";
import { DEFAULT_LOCALE, isLocale } from "../lib/i18n";
import { getLatestApiVersion } from "../lib/api-versions";
import { getApiVersions } from "../lib/api-versions.server";
import type { Route } from "./+types/api.search";

export async function loader({ request }: Route.LoaderArgs) {
  const versions = await getApiVersions();
  const latestVersion = getLatestApiVersion(versions)!;
  const url = new URL(request.url);
  const query = url.searchParams.get("q")?.trim() ?? "";
  const localeParam = url.searchParams.get("locale") ?? DEFAULT_LOCALE;
  const locale = isLocale(localeParam) ? localeParam : DEFAULT_LOCALE;
  const scopeParam = url.searchParams.get("scope") ?? "all";
  const scope = isSearchScope(scopeParam) ? scopeParam : "all";
  const version = url.searchParams.get("v") ?? latestVersion.version;

  if (!query) {
    return {
      results: [],
      versions: versions.map((v) => ({ version: v.version, latest: !!v.latest })),
    };
  }

  const sections = await searchScoped({ locale, query, scope, version, limit: 12 });

  const results = sections.map((result) => ({
    id: result.id,
    url: result.url,
    title: result.title,
    titles: result.titles,
    // trim content for the wire — the modal only shows a snippet
    content: result.content.slice(0, 160),
    level: result.level,
    scope: result.scope,
    version: result.version,
  }));

  return {
    results,
    versions: versions.map((v) => ({ version: v.version, latest: !!v.latest })),
  };
}
