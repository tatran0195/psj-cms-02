import { describe, expect, it } from "vitest";
import { parseMarkdown, pathFromStem, textContent } from "../app/lib/content/parser";
import type { MinimarkElement } from "../app/lib/content/types";

describe("pathFromStem", () => {
  it("strips numeric prefixes and builds clean paths", () => {
    expect(pathFromStem("blog/1.hello-world")).toBe("/blog/hello-world");
    expect(pathFromStem("1.getting-started/2.installation")).toBe(
      "/getting-started/installation",
    );
  });

  it("maps index files to the directory root", () => {
    expect(pathFromStem("docs/index")).toBe("/docs");
    expect(pathFromStem("index")).toBe("/");
  });

  it("slugifies odd characters", () => {
    expect(pathFromStem("blog/Hello World!")).toBe("/blog/hello-world");
  });
});

describe("parseMarkdown", () => {
  it("parses frontmatter and body into minimark", async () => {
    const doc = await parseMarkdown(
      `---\ntitle: Test\ndescription: A test doc\ncustom: 42\n---\n\n# Heading\n\nSome **bold** text.\n`,
      { id: "blog/test.md", stem: "blog/test" },
    );

    expect(doc.title).toBe("Test");
    expect(doc.description).toBe("A test doc");
    expect(doc.path).toBe("/blog/test");
    expect(doc.custom).toBe(42);
    expect(doc.body.type).toBe("minimark");

    const h1 = doc.body.value[0] as MinimarkElement;
    expect(h1[0]).toBe("h1");
    expect(textContent(h1)).toBe("Heading");

    const p = doc.body.value[1] as MinimarkElement;
    expect(p[0]).toBe("p");
    const bold = p.slice(2).find((n) => typeof n !== "string") as MinimarkElement;
    expect(bold[0]).toBe("strong");
    expect(textContent(bold)).toBe("bold");
  });

  it("falls back to h1 for title and first paragraph for description", async () => {
    const doc = await parseMarkdown(`# From Heading\n\nFirst paragraph here.\n`, {
      id: "blog/x.md",
      stem: "blog/x",
    });
    expect(doc.title).toBe("From Heading");
    expect(doc.description).toBe("First paragraph here.");
  });

  it("adds heading ids (hierarchical, comark-style) and builds a TOC", async () => {
    const doc = await parseMarkdown(
      `# Title\n\n## First Section\n\ntext\n\n### Sub Section\n\n## Second Section!\n`,
      { id: "d.md", stem: "d" },
    );

    const toc = doc.body.toc!;
    expect(toc.links).toHaveLength(2);
    expect(toc.links[0]).toMatchObject({ id: "first-section", depth: 2, text: "First Section" });
    // comark prefixes child heading ids with their parent: robust anchors
    expect(toc.links[0].children?.[0]).toMatchObject({
      id: "first-section-sub-section",
      depth: 3,
    });
    expect(toc.links[1].id).toBe("second-section");
  });

  it("re-slugs degenerate ids for non-ASCII (Japanese) headings", async () => {
    const doc = await parseMarkdown(`# タイトル\n\n## クエリ\n\n## フィルタリング\n`, {
      id: "ja.md",
      stem: "ja",
    });
    const toc = doc.body.toc!;
    expect(toc.links.map((l) => l.id)).toEqual(["クエリ", "フィルタリング"]);
  });

  it("respects explicit {#custom-id} heading attributes", async () => {
    const doc = await parseMarkdown(`## Custom {#explicit-id}\n`, {
      id: "c.md",
      stem: "c",
    });
    expect(doc.body.toc!.links[0].id).toBe("explicit-id");
  });

  it("parses MDC/Comark component syntax (block + inline)", async () => {
    const doc = await parseMarkdown(
      `::callout{type="info"}\nA **note** inside.\n::\n\nInline :badge{color="red"} here.\n`,
      { id: "m.md", stem: "m" },
    );
    const callout = doc.body.value.find(
      (n) => typeof n !== "string" && n[0] === "callout",
    ) as MinimarkElement;
    expect(callout).toBeDefined();
    expect(callout[1]).toMatchObject({ type: "info" });
    expect(textContent(callout)).toContain("note");

    const p = doc.body.value.find(
      (n) => typeof n !== "string" && n[0] === "p",
    ) as MinimarkElement;
    const badge = p
      .slice(2)
      .find((n) => typeof n !== "string" && n[0] === "badge") as MinimarkElement;
    expect(badge[1]).toMatchObject({ color: "red" });
  });

  it("supports GFM tables and code blocks", async () => {
    const doc = await parseMarkdown(
      "| a | b |\n| - | - |\n| 1 | 2 |\n\n```ts\nconst x = 1;\n```\n",
      { id: "g.md", stem: "g" },
    );
    const tags = doc.body.value
      .filter((n): n is MinimarkElement => typeof n !== "string")
      .map((n) => n[0]);
    expect(tags).toContain("table");
    expect(tags).toContain("pre");

    const pre = doc.body.value.find(
      (n) => typeof n !== "string" && n[0] === "pre",
    ) as MinimarkElement;
    const code = pre.slice(2).find((n) => typeof n !== "string") as MinimarkElement;
    expect(code[1].class).toContain("language-ts");
  });
});
