import { describe, expect, it } from "vitest";
import { defineCollection, z } from "../app/lib/content/collection";

describe("defineCollection (zod 4.3.6 fixed)", () => {
  it("pins zod to 4.3.6", async () => {
    const pkg = await import("zod/package.json");
    expect(pkg.version).toBe("4.3.6");
  });

  it("page collections include built-in page fields plus user schema", () => {
    const collection = defineCollection({
      type: "page",
      source: "blog/**/*.md",
      schema: z.object({ date: z.string(), draft: z.boolean().default(false) }),
    });

    const keys = Object.keys(collection.schema.shape);
    for (const key of ["id", "stem", "extension", "path", "title", "body", "date", "draft"]) {
      expect(keys).toContain(key);
    }
    expect(collection.extraKeys).toEqual(["date", "draft"]);
  });

  it("data collections omit page fields", () => {
    const collection = defineCollection({ type: "data", source: "data/**/*.md" });
    const keys = Object.keys(collection.schema.shape);
    expect(keys).not.toContain("body");
    expect(keys).not.toContain("path");
    expect(keys).toContain("id");
  });

  it("rejects invalid documents via zod", () => {
    const collection = defineCollection({
      type: "data",
      source: "x/**",
      schema: z.object({ count: z.number() }),
    });
    const result = collection.schema.safeParse({
      id: "x/a.md",
      stem: "x/a",
      extension: "md",
      meta: {},
      count: "not-a-number",
    });
    expect(result.success).toBe(false);
  });
});
