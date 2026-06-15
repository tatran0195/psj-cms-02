/**
 * Built-in `draft` frontmatter support for ALL collections (blog,
 * docs, api, data) — drafts must be excluded from the FTS search
 * index, navigation and surroundings, while remaining queryable for
 * preview-style routes.
 */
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

let dir: string;
let storage: ContentStorage;

beforeAll(async () => {
  dir = await mkdtemp(path.join(tmpdir(), "content-drafts-"));
  await mkdir(path.join(dir, "docs"), { recursive: true });
  await mkdir(path.join(dir, "api"), { recursive: true });

  // docs collection WITHOUT declaring draft in its schema (built-in)
  await writeFile(
    path.join(dir, "docs/1.public.md"),
    `---\ntitle: Public Doc\n---\n\n# Public Doc\n\nsearchable-docs-token here.\n`,
  );
  await writeFile(
    path.join(dir, "docs/2.secret.md"),
    `---\ntitle: Secret Doc\ndraft: true\n---\n\n# Secret Doc\n\nsearchable-docs-token hidden draft.\n`,
  );
  await writeFile(
    path.join(dir, "docs/3.after.md"),
    `---\ntitle: After Doc\n---\n\n# After Doc\n\nsearchable-docs-token after.\n`,
  );

  // api-style collection (psjnext shape, no draft in schema either)
  await writeFile(
    path.join(dir, "api/fn-a.md"),
    `---\nid: FN-A\ntitle: FN.A()\nauthor: X\n---\n\n## Description\n\napi-token alpha function.\n`,
  );
  await writeFile(
    path.join(dir, "api/fn-b.md"),
    `---\nid: FN-B\ntitle: FN.B()\nauthor: X\ndraft: true\n---\n\n## Description\n\napi-token beta draft function.\n`,
  );

  storage = await createContentStorage(
    defineContentConfig({
      collections: {
        docs: defineCollection({
          type: "page",
          source: "docs/**/*.md",
          schema: z.object({}),
        }),
        api: defineCollection({
          type: "page",
          source: { include: "api/**/*.md", prefix: "api" },
          schema: z.object({ author: z.string().default("") }),
        }),
      },
    }),
    dir,
  );
});

afterAll(async () => {
  storage.close();
  await rm(dir, { recursive: true, force: true });
});

describe("draft is a built-in field on every collection", () => {
  it("parses draft frontmatter without declaring it in the schema", async () => {
    const secret = await storage.queryCollection("docs").path("/docs/secret").first();
    expect(secret).not.toBeNull(); // still queryable (preview use-case)
    expect(secret!.draft).toBe(true);

    const pub = await storage.queryCollection("docs").path("/docs/public").first();
    expect(pub!.draft).toBe(false);
  });

  it("supports boolean where() filters on draft", async () => {
    const visible = await storage
      .queryCollection("docs")
      .where("draft", "=", false)
      .all();
    expect(visible.map((d) => d.title).sort()).toEqual(["After Doc", "Public Doc"]);

    const drafts = await storage.queryCollection("docs").where("draft", "=", true).all();
    expect(drafts.map((d) => d.title)).toEqual(["Secret Doc"]);
  });
});

describe("drafts are excluded from search", () => {
  it("docs drafts never enter the FTS index", () => {
    const hits = storage.searchCollection("docs", "searchable-docs-token", 10);
    expect(hits.length).toBeGreaterThan(0);
    const titles = hits.map((h) => h.title);
    expect(titles).not.toContain("Secret Doc");
    expect(hits.every((h) => !h.id.includes("secret"))).toBe(true);
  });

  it("api drafts never enter the FTS index", () => {
    const hits = storage.searchCollection("api", "api-token", 10);
    expect(hits.length).toBeGreaterThan(0);
    expect(hits.every((h) => !h.title.includes("FN.B"))).toBe(true);
  });

  it("queryCollectionSearchSections excludes drafts too", async () => {
    const sections = await storage.queryCollectionSearchSections("docs");
    expect(sections.some((s) => s.title === "Public Doc")).toBe(true);
    expect(sections.some((s) => s.title === "Secret Doc")).toBe(false);
  });
});

describe("drafts are excluded from navigation and surroundings", () => {
  it("navigation tree skips drafts", async () => {
    const nav = await storage.queryCollectionNavigation("docs");
    const flat = JSON.stringify(nav);
    expect(flat).toContain("Public Doc");
    expect(flat).not.toContain("Secret Doc");
  });

  it("surroundings skip drafts (public -> after, not secret)", async () => {
    const [, next] = await storage.queryCollectionItemSurroundings("docs", "/docs/public", {
      fields: ["path", "title"],
    });
    expect((next as { title: string }).title).toBe("After Doc");
  });
});
