import { describe, expect, it } from "vitest";
import { parseMarkdown } from "../app/lib/content/parser";
import { splitPageIntoSections, searchSections } from "../app/lib/content/search";

async function makeDoc() {
  return parseMarkdown(
    [
      "---",
      "title: Querying",
      "description: The fluent SQL-backed query builder.",
      "---",
      "",
      "# Querying",
      "",
      "## Filtering",
      "",
      "Use where with SQL operators like LIKE and IN.",
      "",
      "### Operators",
      "",
      "BETWEEN is supported too.",
      "",
      "## Pagination",
      "",
      "Chain limit and skip for pagination.",
    ].join("\n"),
    { id: "docs/querying.md", stem: "docs/3.querying" },
  );
}

describe("splitPageIntoSections (queryCollectionSearchSections port)", () => {
  it("splits a document at headings with anchor ids", async () => {
    const sections = splitPageIntoSections(await makeDoc());
    const ids = sections.map((s) => s.id);
    expect(ids).toContain("/docs/querying");
    expect(ids).toContain("/docs/querying#filtering");
    // comark uses hierarchical heading ids: parent prefix on h3+
    expect(ids).toContain("/docs/querying#filtering-operators");
    expect(ids).toContain("/docs/querying#pagination");
  });

  it("builds breadcrumb titles for nested headings", async () => {
    const sections = splitPageIntoSections(await makeDoc());
    const operators = sections.find((s) => s.id.endsWith("#filtering-operators"))!;
    expect(operators.level).toBe(3);
    expect(operators.titles).toEqual(["Querying", "Filtering"]);
    expect(operators.content).toContain("BETWEEN");
  });

  it("keeps section content scoped to its heading", async () => {
    const sections = splitPageIntoSections(await makeDoc());
    const pagination = sections.find((s) => s.id.endsWith("#pagination"))!;
    expect(pagination.content).toContain("limit and skip");
    expect(pagination.content).not.toContain("BETWEEN");
  });
});

describe("searchSections scoring", () => {
  it("ranks title matches above content matches", async () => {
    const sections = splitPageIntoSections(await makeDoc());
    // "skip" appears only in the Pagination *content*; "pagination"
    // appears in both its title and content — title hit must rank first.
    const results = searchSections(sections, "pagination");
    expect(results[0].id).toBe("/docs/querying#pagination");

    const titleVsContent = searchSections(sections, "filtering");
    expect(titleVsContent[0].id).toBe("/docs/querying#filtering");
  });

  it("requires all terms to match (AND semantics)", async () => {
    const sections = splitPageIntoSections(await makeDoc());
    expect(searchSections(sections, "filtering zzz-nonexistent")).toHaveLength(0);
    expect(searchSections(sections, "filtering operators").length).toBeGreaterThan(0);
  });

  it("matches non-ASCII (Japanese) text", async () => {
    const doc = await parseMarkdown(
      `---\ntitle: クエリ\ndescription: 流暢なクエリビルダー。\n---\n\n# クエリ\n\n## フィルタリング\n\nwhere を使います。\n`,
      { id: "ja.md", stem: "docs/3.querying" },
    );
    const sections = splitPageIntoSections(doc);
    const results = searchSections(sections, "フィルタリング");
    expect(results.length).toBeGreaterThan(0);
    expect(results[0].title).toBe("フィルタリング");
  });

  it("returns empty for an empty query and respects limit", async () => {
    const sections = splitPageIntoSections(await makeDoc());
    expect(searchSections(sections, "   ")).toHaveLength(0);
    expect(searchSections(sections, "querying", 1)).toHaveLength(1);
  });
});
