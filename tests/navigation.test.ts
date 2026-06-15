import { mkdtemp, mkdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildNavigationTree } from "../app/lib/content/navigation";
import {
  createContentStorage,
  defineCollection,
  defineContentConfig,
  z,
  type ContentStorage,
} from "../app/lib/content";

describe("buildNavigationTree", () => {
  it("nests pages under directory nodes ordered by stem", () => {
    const tree = buildNavigationTree([
      { path: "/docs", stem: "docs/index", title: "Docs" },
      { path: "/docs/install", stem: "docs/1.install", title: "Install" },
      { path: "/docs/guide/intro", stem: "docs/2.guide/1.intro", title: "Intro" },
      { path: "/docs/guide/deep", stem: "docs/2.guide/2.deep", title: "Deep" },
    ]);

    expect(tree).toHaveLength(1);
    const docs = tree[0];
    expect(docs.title).toBe("Docs");
    expect(docs.path).toBe("/docs");
    expect(docs.page).toBeUndefined(); // has index.md -> real page

    const titles = docs.children!.map((c) => c.title);
    expect(titles).toEqual(["Install", "Guide"]);

    const guide = docs.children!.find((c) => c.title === "Guide")!;
    expect(guide.page).toBe(false); // synthetic directory node
    expect(guide.children!.map((c) => c.title)).toEqual(["Intro", "Deep"]);
  });

  it("carries requested extra fields", () => {
    const tree = buildNavigationTree(
      [{ path: "/a", stem: "1.a", title: "A", order: 5 }],
      ["order"],
    );
    expect(tree[0].order).toBe(5);
  });
});

describe("queryCollectionNavigation (storage)", () => {
  let dir: string;
  let storage: ContentStorage;

  beforeAll(async () => {
    dir = await mkdtemp(path.join(tmpdir(), "content-nav-"));
    await mkdir(path.join(dir, "docs/2.guide"), { recursive: true });
    await writeFile(path.join(dir, "docs/index.md"), "---\ntitle: Docs\n---\n\n# Docs\n");
    await writeFile(
      path.join(dir, "docs/1.install.md"),
      "---\ntitle: Install\n---\n\n# Install\n",
    );
    await writeFile(
      path.join(dir, "docs/2.guide/1.intro.md"),
      "---\ntitle: Intro\n---\n\n# Intro\n",
    );
    storage = await createContentStorage(
      defineContentConfig({
        collections: {
          docs: defineCollection({
            type: "page",
            source: "docs/**/*.md",
            schema: z.object({}),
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

  it("builds the tree from the SQLite collection", async () => {
    const nav = await storage.queryCollectionNavigation("docs");
    expect(nav).toHaveLength(1);
    expect(nav[0].path).toBe("/docs");
    const children = nav[0].children!;
    expect(children.map((c) => c.path)).toEqual(["/docs/install", "/docs/guide"]);
    expect(children[1].children![0].path).toBe("/docs/guide/intro");
  });
});
