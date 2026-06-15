/**
 * Scoped search shared by /search and /api/search (cmdk modal).
 *
 * Scopes: all | blog | docs | api. The api scope (and "all") accepts a
 * `version` — any entry of API_VERSIONS — so users can search older
 * API releases. Non-API collections are version-independent.
 *
 * Results carry the source scope and, for API hits, the version, so
 * the UI can render badges and build correctly versioned links.
 */
import { searchCollections } from "../content.server";
import { collectionFor, type Locale } from "./i18n";
import {
  apiCollectionName,
  versionedPath,
  getLatestApiVersion,
} from "./api-versions";
import { getApiVersions } from "./api-versions.server";
import type { SearchSection } from "./content";

export const SEARCH_SCOPES = ["all", "blog", "docs", "api"] as const;
export type SearchScope = (typeof SEARCH_SCOPES)[number];

export function isSearchScope(value: unknown): value is SearchScope {
  return typeof value === "string" && (SEARCH_SCOPES as readonly string[]).includes(value);
}

export interface ScopedSearchResult extends SearchSection {
  /** which collection family the hit came from */
  scope: Exclude<SearchScope, "all">;
  /** API version (api hits only) */
  version?: string;
  /** public URL path (version-prefixed for API hits) */
  url: string;
}

export interface ScopedSearchOptions {
  locale: Locale;
  query: string;
  scope?: SearchScope;
  /** API version to search (defaults to latest); ignored for blog/docs */
  version?: string;
  limit?: number;
}

export async function searchScoped(
  options: ScopedSearchOptions,
): Promise<ScopedSearchResult[]> {
  const versions = await getApiVersions();
  const latestVersion = getLatestApiVersion(versions)!;
  const scope: SearchScope = isSearchScope(options.scope) ? options.scope : "all";
  const limit = options.limit ?? 12;
  const apiVersion =
    versions.find((v) => v.version === options.version) ?? latestVersion;

  const targets: { collection: string; scope: ScopedSearchResult["scope"]; version?: string }[] = [];
  if (scope === "all" || scope === "blog") {
    targets.push({ collection: collectionFor("blog", options.locale), scope: "blog" });
  }
  if (scope === "all" || scope === "docs") {
    targets.push({ collection: collectionFor("docs", options.locale), scope: "docs" });
  }
  if (scope === "all" || scope === "api") {
    targets.push({
      collection: apiCollectionName(apiVersion.version, options.locale),
      scope: "api",
      version: apiVersion.version,
    });
  }

  const perTarget: ScopedSearchResult[][] = [];
  for (const target of targets) {
    const sections = await searchCollections([target.collection], options.query, limit);
    perTarget.push(
      sections.map((section) => {
        const [pathname, hash] = section.id.split("#");
        const url =
          target.scope === "api"
            ? versionedPath(pathname, apiVersion, latestVersion) + (hash ? `#${hash}` : "")
            : section.id;
        return { ...section, scope: target.scope, version: target.version, url };
      }),
    );
  }

  if (scope !== "all") return perTarget.flat().slice(0, limit);

  // "all": round-robin across families so no scope crowds out the others,
  // with exact-title matches promoted to the top.
  const interleaved: ScopedSearchResult[] = [];
  for (let i = 0; interleaved.length < limit; i++) {
    let added = false;
    for (const bucket of perTarget) {
      if (i < bucket.length && interleaved.length < limit) {
        interleaved.push(bucket[i]);
        added = true;
      }
    }
    if (!added) break;
  }
  const q = options.query.toLowerCase();
  interleaved.sort((a, b) => {
    const aTitle = a.title.toLowerCase().includes(q) ? 0 : 1;
    const bTitle = b.title.toLowerCase().includes(q) ? 0 : 1;
    return aTitle - bTitle;
  });
  return interleaved;
}
