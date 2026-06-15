import { mkdtemp, rm, writeFile, mkdir } from "node:fs/promises";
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
      schema: z.object({
        date: z.string().default(""),
        tags: z.array(z.string()).default([]),
        draft: z.boolean().default(false),
        views: z.number().default(0),
      }),
    }),
  },
});

let dir: string;
let storage: ContentStorage;

const posts = [
  { file: "blog/1.alpha.md", title: "Alpha", date: "2026-01-01", draft: false, views: 10, tags: ["a"] },
  { file: "blog/2.beta.md", title: "Beta", date: "2026-02-01", draft: false, views: 50, tags: ["a", "b"] },
  { file: "blog/3.gamma.md", title: "Gamma", date: "2026-03-01", draft: true, views: 5, tags: ["c"] },
  { file: "blog/4.delta.md", title: "Delta", date: "2026-04-01", draft: false, views: 99, tags: ["b"] },
];

beforeAll(async () => {
  dir = await mkdtemp(path.join(tmpdir(), "content-test-"));
  await mkdir(path.join(dir, "blog"), { recursive: true });
  for (const post of posts) {
    const frontmatter = [
      "---",
      `title: ${post.title}`,
      `date: "${post.date}"`,
      `draft: ${post.draft}`,
      `views: ${post.views}`,
      `tags: [${post.tags.join(", ")}]`,
      "---",
      "",
      `# ${post.title}`,
      "",
      `Body of ${post.title}.`,
    ].join("\n");
    await writeFile(path.join(dir, post.file), frontmatter);
  }
  storage = await createContentStorage(config, dir);
});

afterAll(async () => {
  storage.close();
  await rm(dir, { recursive: true, force: true });
});

describe("ContentStorage + node:sqlite query builder", () => {
  it("loads all matching documents", async () => {
    expect(await storage.queryCollection("blog").count()).toBe(4);
  });

  it("path() finds a single document with parsed body", async () => {
    const doc = await storage.queryCollection("blog").path("/blog/beta").first();
    expect(doc).not.toBeNull();
    expect(doc!.title).toBe("Beta");
    expect((doc!.body as { type: string }).type).toBe("minimark");
    expect(doc!.tags).toEqual(["a", "b"]);
    expect(doc!.views).toBe(50);
    expect(doc!.draft).toBe(false);
  });

  it("where() filters with =, >, LIKE, IN", async () => {
    const published = await storage.queryCollection("blog").where("draft", "=", false).all();
    expect(published.map((d) => d.title).sort()).toEqual(["Alpha", "Beta", "Delta"]);

    const popular = await storage.queryCollection("blog").where("views", ">", 20).all();
    expect(popular.map((d) => d.title).sort()).toEqual(["Beta", "Delta"]);

    const like = await storage.queryCollection("blog").where("title", "LIKE", "%eta%").all();
    expect(like.map((d) => d.title).sort()).toEqual(["Beta"]);

    const inSet = await storage
      .queryCollection("blog")
      .where("title", "IN", ["Alpha", "Gamma"])
      .all();
    expect(inSet).toHaveLength(2);
  });

  it("andWhere/orWhere build grouped conditions", async () => {
    const result = await storage
      .queryCollection("blog")
      .where("draft", "=", false)
      .andWhere((q) => q.where("views", ">", 90).where("views", "<", 20))
      .all();
    // (draft = false) AND (views > 90 AND views < 20) -> impossible
    expect(result).toHaveLength(0);

    const either = await storage
      .queryCollection("blog")
      .orWhere((q) => q.where("title", "=", "Alpha").where("title", "=", "Delta"))
      .all();
    expect(either.map((d) => d.title).sort()).toEqual(["Alpha", "Delta"]);
  });

  it("order/limit/skip paginate", async () => {
    const page = await storage
      .queryCollection("blog")
      .order("views", "DESC")
      .skip(1)
      .limit(2)
      .select("title", "views")
      .all();
    expect(page.map((d) => d.title)).toEqual(["Beta", "Alpha"]);
    // select() narrows columns
    expect(page[0]).not.toHaveProperty("body");
  });

  it("count() with conditions", async () => {
    expect(await storage.queryCollection("blog").where("draft", "=", true).count()).toBe(1);
  });

  it("surroundings returns prev/next by stem order, skipping drafts", async () => {
    const [prev, next] = await storage.queryCollectionItemSurroundings("blog", "/blog/beta", {
      fields: ["path", "title"],
    });
    expect((prev as { title: string }).title).toBe("Alpha");
    // Gamma is draft:true -> surroundings must skip it and link Delta
    expect((next as { title: string }).title).toBe("Delta");

    const [first] = await storage.queryCollectionItemSurroundings("blog", "/blog/alpha");
    expect(first).toBeNull();
  });

  it("rejects invalid operators and field names (no injection)", async () => {
    expect(() =>
      storage.queryCollection("blog").where("title", "= 1; DROP TABLE x; --" as never),
    ).toThrow(/Invalid SQL operator/);
    expect(() =>
      storage.queryCollection("blog").where('title"; DROP TABLE x; --', "="),
    ).toThrow(/Invalid field name/);
  });

  it("throws a zod validation error for bad frontmatter", async () => {
    const badDir = await mkdtemp(path.join(tmpdir(), "content-bad-"));
    await mkdir(path.join(badDir, "blog"), { recursive: true });
    await writeFile(
      path.join(badDir, "blog/bad.md"),
      `---\ntitle: Bad\nviews: "lots"\n---\n\ntext\n`,
    );
    await expect(createContentStorage(config, badDir)).rejects.toThrow(
      /Content validation failed/,
    );
    await rm(badDir, { recursive: true, force: true });
  });
});
