import { describe, expect, it } from "vitest";
import { loader } from "../app/routes/api.search";

function call(params: Record<string, string>) {
  const url = new URL("http://test/api/search");
  for (const [key, value] of Object.entries(params)) url.searchParams.set(key, value);
  return loader({
    request: new Request(url),
    params: {},
    context: {},
  } as never);
}

describe("/api/search resource route (cmdk backend)", () => {
  it("returns ranked results for an English query", async () => {
    const { results } = await call({ q: "sqlite", locale: "en" });
    expect(results.length).toBeGreaterThan(0);
    expect(results[0]).toHaveProperty("id");
    expect(results[0]).toHaveProperty("title");
    expect(results[0]).toHaveProperty("titles");
    // every hit links into blog or docs
    for (const result of results) {
      expect(result.id).toMatch(/^\/(blog|docs)/);
    }
  });

  it("searches Japanese collections for ja locale", async () => {
    const { results } = await call({ q: "クエリ", locale: "ja" });
    expect(results.length).toBeGreaterThan(0);
    expect(results.some((r: { title: string }) => r.title.includes("クエリ"))).toBe(true);
  });

  it("returns empty results for empty/whitespace queries", async () => {
    expect((await call({ q: "" })).results).toEqual([]);
    expect((await call({ q: "   " })).results).toEqual([]);
  });

  it("falls back to the default locale for unknown locales", async () => {
    const { results } = await call({ q: "sqlite", locale: "xx" });
    expect(results.length).toBeGreaterThan(0);
  });

  it("caps results and trims content for the wire", async () => {
    const { results } = await call({ q: "the", locale: "en" });
    expect(results.length).toBeLessThanOrEqual(12);
    for (const result of results) {
      expect(result.content.length).toBeLessThanOrEqual(160);
    }
  });
});
