import { mkdtemp, mkdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  createContentStorage,
  defineCollection,
  defineContentConfig,
  z,
  type ContentStorage,
} from "../app/lib/content";

const config = defineContentConfig({
  collections: {
    blog: defineCollection({
      type: "page",
      source: "blog/**/*.md",
      schema: z.object({ draft: z.boolean().default(false) }),
    }),
  },
});

let dir: string;
let storage: ContentStorage;

beforeAll(async () => {
  dir = await mkdtemp(path.join(tmpdir(), "content-fts-"));
  await mkdir(path.join(dir, "blog"), { recursive: true });
  await writeFile(
    path.join(dir, "blog/1.alpha.md"),
    `---\ntitle: Alpha Post\ndescription: About sqlite storage.\n---\n\n# Alpha Post\n\n## Database Layer\n\nWe use sqlite with bm25 ranking for everything.\n\n## Unrelated\n\nNothing to see here.\n`,
  );
  await writeFile(
    path.join(dir, "blog/2.beta.md"),
    `---\ntitle: Beta sqlite Special\ndescription: sqlite in the title itself.\n---\n\n# Beta sqlite Special\n\nShort body.\n`,
  );
  await writeFile(
    path.join(dir, "blog/3.nihongo.md"),
    `---\ntitle: クエリビルダー\ndescription: 流暢なクエリビルダーの説明。\n---\n\n# クエリビルダー\n\n## フィルタリング\n\nwhere を使って絞り込みます。\n`,
  );
  storage = await createContentStorage(config, dir);
});

afterAll(async () => {
  storage.close();
  await rm(dir, { recursive: true, force: true });
});

describe("searchCollection (FTS5 + bm25, memory-safe)", () => {
  it("finds and ranks results — title hits above content hits", () => {
    const results = storage.searchCollection("blog", "sqlite", 10);
    expect(results.length).toBeGreaterThanOrEqual(2);
    // bm25 with title weight 8 must rank the title match first
    expect(results[0].title).toContain("sqlite");
  });

  it("respects the limit and never returns more rows", () => {
    expect(storage.searchCollection("blog", "sqlite", 1)).toHaveLength(1);
  });

  it("ANDs multiple terms", () => {
    const results = storage.searchCollection("blog", "sqlite ranking", 10);
    expect(results.length).toBeGreaterThan(0);
    for (const r of results) {
      const haystack = `${r.title} ${r.titles.join(" ")} ${r.content}`.toLowerCase();
      expect(haystack).toContain("sqlite");
      expect(haystack).toContain("ranking");
    }
    expect(storage.searchCollection("blog", "sqlite zzznope", 10)).toHaveLength(0);
  });

  it("matches Japanese text via the trigram tokenizer", () => {
    const results = storage.searchCollection("blog", "フィルタリング", 10);
    expect(results.length).toBeGreaterThan(0);
    expect(results[0].id).toContain("#");
    expect(results[0].titles).toContain("クエリビルダー");
  });

  it("falls back to LIKE for short (<3 char) terms", () => {
    // "や" etc. are below the trigram minimum — LIKE path
    const results = storage.searchCollection("blog", "を", 10);
    expect(results.length).toBeGreaterThan(0);
    expect(storage.searchCollection("blog", "zq", 10)).toHaveLength(0);
  });

  it("returns empty for blank queries", () => {
    expect(storage.searchCollection("blog", "   ", 10)).toHaveLength(0);
  });

  it("does not crash on FTS metacharacters / injection attempts", () => {
    expect(() => storage.searchCollection("blog", '"; DROP TABLE x; --', 5)).not.toThrow();
    expect(() => storage.searchCollection("blog", 'sqlite" OR 1=1', 5)).not.toThrow();
    expect(() => storage.searchCollection("blog", "a* NEAR(b)", 5)).not.toThrow();
  });

  it("queryCollectionSearchSections still returns all sections (back-compat)", async () => {
    const sections = await storage.queryCollectionSearchSections("blog");
    expect(sections.length).toBeGreaterThanOrEqual(5);
    const dbSection = sections.find((s) => s.id.endsWith("#database-layer"));
    expect(dbSection).toBeDefined();
    expect(dbSection!.titles).toEqual(["Alpha Post"]);
  });
});
