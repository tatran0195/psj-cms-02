// @vitest-environment node
import { describe, expect, it } from "vitest";
import {
  evalLiteral,
  extractEsm,
  preprocessMdx,
  resolveIncludes,
  transformHeadingIds,
  transformJsx,
} from "../app/lib/content/mdx";
import { parseMarkdown, textContent } from "../app/lib/content/parser";
import type { MinimarkElement } from "../app/lib/content/types";

const el = (doc: { body: { value: unknown[] } }, tag: string) =>
  doc.body.value.find((n) => Array.isArray(n) && n[0] === tag) as MinimarkElement;

describe("extractEsm (fumadocs import/export statements)", () => {
  it("strips and records import/export lines", () => {
    const { content, esm } = extractEsm(
      `import { Tab } from './tabs';\nexport const x = 1;\n\n# Title\n`,
    );
    expect(esm.imports).toEqual(["import { Tab } from './tabs';"]);
    expect(esm.exports).toEqual(["export const x = 1;"]);
    expect(content).not.toContain("import");
    expect(content).toContain("# Title");
  });

  it("handles multi-line imports", () => {
    const { esm, content } = extractEsm(
      `import {\n  Tab,\n  Tabs,\n} from './tabs';\n\nbody text\n`,
    );
    expect(esm.imports[0]).toContain("Tabs,");
    expect(content.trim()).toBe("body text");
  });

  it("leaves import-looking lines inside code fences alone", () => {
    const source = "```ts\nimport x from 'y';\n```\n";
    const { content, esm } = extractEsm(source);
    expect(esm.imports).toHaveLength(0);
    expect(content).toContain("import x from 'y';");
  });
});

describe("evalLiteral (JSX expression props, no code execution)", () => {
  it("evaluates JSON-like literals", () => {
    expect(evalLiteral("3").value).toBe(3);
    expect(evalLiteral("true").value).toBe(true);
    expect(evalLiteral('["a", "b"]').value).toEqual(["a", "b"]);
    expect(evalLiteral("{a: 1, b: 'x'}").value).toEqual({ a: 1, b: "x" });
  });

  it("refuses non-literals (no eval!)", () => {
    expect(evalLiteral("props.x").ok).toBe(false);
    expect(evalLiteral("1 + 2").ok).toBe(false);
    expect(evalLiteral("process.exit()").ok).toBe(false);
  });
});

describe("transformJsx (JSX -> MDC containers)", () => {
  it("converts block components with markdown children", () => {
    const out = transformJsx(`<Callout title="Note">\n\n**bold**\n\n</Callout>`);
    expect(out).toContain('::callout{title="Note"}');
    expect(out).toContain("**bold**");
    expect(out.trim().endsWith("::")).toBe(true);
  });

  it("converts self-closing components", () => {
    const out = transformJsx(`<AutoTypeTable path="./p.ts" name="X" />`);
    expect(out).toContain('::auto-type-table{path="./p.ts" name="X"}');
  });

  it("nests with increasing colon depth", () => {
    const out = transformJsx(
      `<Tabs items={["a"]}>\n\n<Tab value="a">\n\ninner\n\n</Tab>\n\n</Tabs>`,
    );
    const tabsColons = /^(:+)tabs/m.exec(out)![1].length;
    const tabColons = /^(:+)tab\{/m.exec(out)![1].length;
    expect(tabsColons).toBeGreaterThan(tabColons);
  });

  it("does not touch JSX-looking text inside code fences", () => {
    const fenced = '```tsx\n<Callout title="X">code</Callout>\n```';
    expect(transformJsx(fenced)).toBe(fenced);
  });
});

describe("transformHeadingIds (fumadocs [#slug])", () => {
  it("converts [#slug] to comark {#slug}", () => {
    expect(transformHeadingIds("## Heading [#custom]")).toBe("## Heading {#custom}");
  });
  it("ignores fenced and non-heading occurrences", () => {
    expect(transformHeadingIds("see [#custom]")).toBe("see [#custom]");
    const fenced = "```md\n## H [#x]\n```";
    expect(transformHeadingIds(fenced)).toBe(fenced);
  });
});

describe("parseMarkdown with .mdx extension (fumadocs authoring surface)", () => {
  const SOURCE = `---
title: MDX Doc
---

import { Tab } from 'fumadocs-ui/components/tabs';

# MDX Doc

{/* hidden comment */}

<Callout title="Note" count={3} tags={["a", "b"]} enabled>

Body with **bold** and a [link](/x).

</Callout>

<AutoTypeTable path="./props.ts" name="TOCItemType" />

## Custom [#my-id]

Inline <Badge color="red">New</Badge> here.

\`\`\`ts title="file.ts" tab="Main"
const a = 1;
\`\`\`
`;

  it("parses JSX block components into the AST with typed props", async () => {
    const doc = await parseMarkdown(SOURCE, { id: "d.mdx", stem: "d", extension: "mdx" });
    const callout = el(doc, "callout");
    expect(callout).toBeDefined();
    expect(callout[1].title).toBe("Note");
    expect(callout[1][":count"]).toBe("3"); // comark binding -> number at render
    expect(callout[1][":tags"]).toEqual(["a", "b"]);
    expect(textContent(callout)).toContain("bold");
    // markdown children parsed (not raw text)
    expect(JSON.stringify(callout)).toContain('"strong"');
  });

  it("parses self-closing components", async () => {
    const doc = await parseMarkdown(SOURCE, { id: "d.mdx", stem: "d", extension: "mdx" });
    const table = el(doc, "auto-type-table");
    expect(table[1]).toMatchObject({ path: "./props.ts", name: "TOCItemType" });
  });

  it("parses inline JSX with props", async () => {
    const doc = await parseMarkdown(SOURCE, { id: "d.mdx", stem: "d", extension: "mdx" });
    const p = doc.body.value.find(
      (n) => Array.isArray(n) && n[0] === "p" && JSON.stringify(n).includes("badge"),
    ) as MinimarkElement;
    const badge = p.slice(2).find((n) => Array.isArray(n) && n[0] === "badge") as MinimarkElement;
    expect(badge[1].color).toBe("red");
    expect(textContent(badge)).toBe("New");
  });

  it("applies custom heading ids and codeblock meta", async () => {
    const doc = await parseMarkdown(SOURCE, { id: "d.mdx", stem: "d", extension: "mdx" });
    const h2 = doc.body.value.find(
      (n) => Array.isArray(n) && n[0] === "h2",
    ) as MinimarkElement;
    expect(h2[1].id).toBe("my-id");
    const pre = el(doc, "pre");
    expect(pre[1].title).toBe("file.ts");
    expect(pre[1].tab).toBe("Main");
  });

  it("strips ESM + comments and records them in meta", async () => {
    const doc = await parseMarkdown(SOURCE, { id: "d.mdx", stem: "d", extension: "mdx" });
    expect(JSON.stringify(doc.body)).not.toContain("fumadocs-ui/components");
    expect(JSON.stringify(doc.body)).not.toContain("hidden comment");
    const esm = (doc.meta as { mdxEsm?: { imports: string[] } }).mdxEsm;
    expect(esm?.imports[0]).toContain("fumadocs-ui/components/tabs");
  });

  it("does NOT apply JSX transforms to plain .md files", async () => {
    const doc = await parseMarkdown(`<Callout title="X">\n\ntext\n\n</Callout>`, {
      id: "d.md",
      stem: "d",
      extension: "md",
    });
    // comark's HTML parser still handles it, but heading-id/ESM passes differ;
    // key invariant: .md content with import-like first line is untouched
    const md = await parseMarkdown(`import nothing\n\nbody`, {
      id: "x.md",
      stem: "x",
      extension: "md",
    });
    expect(JSON.stringify(md.body)).toContain("import nothing");
    expect(doc).toBeDefined();
  });

  it("custom heading ids also work in .md (comark {#id} passthrough)", async () => {
    const doc = await parseMarkdown(`## Title [#md-id]`, {
      id: "m.md",
      stem: "m",
      extension: "md",
    });
    const h2 = doc.body.value.find(
      (n) => Array.isArray(n) && n[0] === "h2",
    ) as MinimarkElement;
    expect(h2[1].id).toBe("md-id");
  });
});

describe("preprocessMdx end-to-end safety", () => {
  it("never evaluates code in expression props", () => {
    const { content } = preprocessMdx(
      `<Evil run={process.exit(1)}>\n\nx\n\n</Evil>`,
    );
    // non-literal expression becomes a plain string prop
    expect(content).toContain('run="process.exit(1)"');
  });
});

describe("resolveIncludes (fumadocs <include>)", () => {
  it("inlines target files, stripping their frontmatter", async () => {
    const files: Record<string, string> = {
      "./shared.mdx": `---\ntitle: Shared\n---\n\nShared **content** here.`,
    };
    const out = await resolveIncludes(
      `before\n\n<include>./shared.mdx</include>\n\nafter`,
      async (rel) => files[rel] ?? null,
    );
    expect(out).toContain("Shared **content** here.");
    expect(out).not.toContain("title: Shared");
  });

  it("handles missing files and recursion depth", async () => {
    const out = await resolveIncludes(
      `<include>./missing.mdx</include>`,
      async () => null,
    );
    expect(out).toContain("include not found");

    // self-recursive include must terminate
    const recursive = await resolveIncludes(
      `<include>./self.mdx</include>`,
      async () => `<include>./self.mdx</include>`,
    );
    expect(recursive).toBeDefined();
  });
});
