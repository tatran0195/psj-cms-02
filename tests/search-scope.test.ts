/**
 * Scoped + versioned search and requireLocale URL-shape guards.
 * Uses the app's real content.server singleton (local content +
 * cached psjnext clone when present); falls back gracefully when the
 * API collections are unavailable offline.
 */
import { describe, expect, it } from "vitest";
import { isSearchScope, searchScoped } from "../app/lib/search-scope";
import { requireLocale } from "../app/lib/i18n";
import { loader as apiSearchLoader } from "../app/routes/api.search";
import { getLatestApiVersion } from "../app/lib/api-versions";
import { getApiVersions } from "../app/lib/api-versions.server";

function call(params: Record<string, string>) {
  const url = new URL("http://test/api/search");
  for (const [key, value] of Object.entries(params)) url.searchParams.set(key, value);
  return apiSearchLoader({ request: new Request(url), params: {}, context: {} } as never);
}

describe("isSearchScope", () => {
  it("accepts known scopes, rejects junk", () => {
    expect(isSearchScope("all")).toBe(true);
    expect(isSearchScope("api")).toBe(true);
    expect(isSearchScope("everything")).toBe(false);
    expect(isSearchScope(undefined)).toBe(false);
  });
});

describe("requireLocale (alwaysShowLocale default true)", () => {
  it("returns the locale for explicit prefixes", () => {
    expect(requireLocale("en", "/blog")).toBe("en");
    expect(requireLocale("ja", "/blog")).toBe("ja");
  });

  it("302-redirects bare URLs to the default locale, keeping the path + query", () => {
    try {
      requireLocale(undefined, "/blog/hello", "?q=x");
      expect.unreachable();
    } catch (response) {
      expect(response).toBeInstanceOf(Response);
      expect((response as Response).status).toBe(302);
      expect((response as Response).headers.get("Location")).toBe("/en/blog/hello?q=x");
    }
  });

  it("404s unknown locale segments", () => {
    try {
      requireLocale("fr", "/blog");
      expect.unreachable();
    } catch (response) {
      expect((response as Response).status).toBe(404);
    }
  });
});

describe("searchScoped", () => {
  it("blog scope returns only blog hits", async () => {
    const results = await searchScoped({ locale: "en", query: "sqlite", scope: "blog" });
    expect(results.length).toBeGreaterThan(0);
    for (const result of results) {
      expect(result.scope).toBe("blog");
      expect(result.url).toMatch(/^\/blog/);
      expect(result.version).toBeUndefined();
    }
  });

  it("docs scope returns only docs hits", async () => {
    const results = await searchScoped({ locale: "en", query: "collection", scope: "docs" });
    expect(results.length).toBeGreaterThan(0);
    for (const result of results) expect(result.scope).toBe("docs");
  });

  it("api scope tags hits with the version and version-prefixed URLs", async () => {
    const versions = await getApiVersions();
    const latestVersion = getLatestApiVersion(versions)!;
    const results = await searchScoped({ locale: "en", query: "ClearDraw", scope: "api" });
    expect(results.length).toBeGreaterThan(0);
    for (const result of results) {
      expect(result.scope).toBe("api");
      expect(result.version).toBe(latestVersion.version);
      expect(result.url).toMatch(
        new RegExp(`^/api/${latestVersion.version.replace(/\./g, "\\.")}/`),
      );
    }
  });

  it("unknown version falls back to latest", async () => {
    const versions = await getApiVersions();
    const latestVersion = getLatestApiVersion(versions)!;
    const results = await searchScoped({
      locale: "en",
      query: "ClearDraw",
      scope: "api",
      version: "0.0.0",
    });
    expect(results.length).toBeGreaterThan(0);
    expect(results[0].version).toBe(latestVersion.version);
  });

  it("all scope mixes families and respects limit", async () => {
    const results = await searchScoped({ locale: "en", query: "the", scope: "all", limit: 6 });
    expect(results.length).toBeLessThanOrEqual(6);
    const scopes = new Set(results.map((result) => result.scope));
    expect(scopes.size).toBeGreaterThanOrEqual(2);
  });
});

describe("/api/search endpoint (scope + version params)", () => {
  it("returns scope-tagged results and the version list", async () => {
    const { results, versions } = await call({ q: "sqlite", locale: "en", scope: "blog" });
    expect(results.length).toBeGreaterThan(0);
    expect(results.every((r: { scope: string }) => r.scope === "blog")).toBe(true);
    expect(versions.some((v: { latest: boolean }) => v.latest)).toBe(true);
  });

  it("invalid scope falls back to all; empty query returns versions only", async () => {
    const bad = await call({ q: "sqlite", locale: "en", scope: "junk" });
    expect(bad.results.length).toBeGreaterThan(0);
    const empty = await call({ q: "", locale: "en" });
    expect(empty.results).toEqual([]);
    expect(empty.versions.length).toBeGreaterThan(0);
  });
});
