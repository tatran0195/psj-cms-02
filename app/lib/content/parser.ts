/**
 * Markdown parsing — powered by **comark** (Components in Markdown,
 * the successor of MDC). This replaces the previous unified/remark
 * pipeline and adds full MDC/Comark component syntax:
 *
 *   ::callout{type="info"}     block components
 *   :badge{color="red"}        inline components
 *   [text]{.class}             span attributes
 *
 * comark's AST is the same compact tuple format as Nuxt Content v3's
 * minimark: a node is a string or [tag, props, ...children] — so the
 * SQLite storage format is unchanged.
 */
import { parse } from "comark";
import headings from "comark/plugins/headings";
import GithubSlugger from "github-slugger";
import {
  applyCodeMeta,
  fixExpressionProps,
  preprocessMdx,
  transformHeadingIds,
  type MdxEsm,
} from "./mdx";
import type {
  MinimarkElement,
  MinimarkNode,
  MinimarkTree,
  ParsedContent,
  Toc,
  TocLink,
} from "./types";

/* ---------------------------------------------------------------- *
 *  Helpers operating on the tuple AST
 * ---------------------------------------------------------------- */

export function textContent(node: MinimarkNode): string {
  if (typeof node === "string") return node;
  const [, , ...children] = node;
  return children.map(textContent).join("");
}

function visitElements(
  nodes: MinimarkNode[],
  fn: (el: MinimarkElement) => void,
): void {
  for (const node of nodes) {
    if (typeof node === "string") continue;
    fn(node);
    visitElements(node.slice(2) as MinimarkNode[], fn);
  }
}

/**
 * comark's slugifier strips non-word characters, which leaves Japanese
 * (and other non-ASCII) headings with degenerate ids like "" or "-".
 * Re-slug those with github-slugger (unicode-safe), keeping comark's
 * ids — including user-supplied `{#explicit-id}` attributes — intact.
 */
function fixDegenerateHeadingIds(tree: MinimarkTree): void {
  const used = new Set<string>();
  visitElements(tree.value, (el) => {
    if (/^h[1-6]$/.test(el[0]) && el[1].id) used.add(String(el[1].id));
  });

  const slugger = new GithubSlugger();
  visitElements(tree.value, (el) => {
    if (!/^h[1-6]$/.test(el[0])) return;
    const id = String(el[1].id ?? "");
    if (id && !/^[-_\d]*$/.test(id)) return; // healthy id — keep
    let slug = slugger.slug(textContent(el));
    while (used.has(slug)) slug = slugger.slug(textContent(el));
    used.add(slug);
    el[1] = { ...el[1], id: slug };
  });
}

/** Generate a table of contents from h2/h3 headings (Nuxt Content default depth: 2). */
export function generateToc(tree: MinimarkTree, title = ""): Toc {
  const links: TocLink[] = [];
  visitElements(tree.value, (el) => {
    const match = /^h([23])$/.exec(el[0]);
    if (!match) return;
    const depth = Number(match[1]);
    const link: TocLink = {
      id: String(el[1].id ?? ""),
      depth,
      text: textContent(el),
    };
    if (depth === 3 && links.length > 0) {
      (links[links.length - 1].children ??= []).push(link);
    } else if (depth === 2) {
      links.push(link);
    }
  });
  return { title, searchDepth: 2, depth: 2, links };
}

/* ---------------------------------------------------------------- *
 *  File path helpers (mirror Nuxt Content's stem/path generation)
 * ---------------------------------------------------------------- */

/** `1.getting-started/2.installation.md` -> `/getting-started/installation` */
export function pathFromStem(stem: string): string {
  const parts = stem
    .split("/")
    .map((part) => part.replace(/^\d+\./, ""))
    .map((part) =>
      part
        .toLowerCase()
        .replace(/[^a-z0-9-_.]/g, "-")
        .replace(/\.+/g, "-")
        .replace(/-+/g, "-")
        .replace(/^-|-$/g, ""),
    );
  if (parts[parts.length - 1] === "index") parts.pop();
  return "/" + parts.filter(Boolean).join("/");
}

function titleFromStem(stem: string): string {
  const last = stem.split("/").pop() ?? "";
  const cleaned = last.replace(/^\d+\./, "").replace(/[-_]/g, " ");
  return cleaned.charAt(0).toUpperCase() + cleaned.slice(1);
}

/* ---------------------------------------------------------------- *
 *  Main entry: parse one markdown file into a ParsedContent document
 * ---------------------------------------------------------------- */

export async function parseMarkdown(
  raw: string,
  options: { id: string; stem: string; extension?: string },
): Promise<ParsedContent> {
  const extension = options.extension ?? "md";
  let esm: MdxEsm | undefined;

  // MDX (fumadocs-style): custom heading ids `[#slug]` work in both
  // .md and .mdx; JSX/ESM preprocessing only applies to .mdx files.
  let source = transformHeadingIds(raw);
  if (extension === "mdx") {
    const pre = preprocessMdx(source);
    source = pre.content;
    esm = pre.esm;
  }

  // headings() extracts the leading h1 -> meta.title and the first
  // paragraph -> meta.description (nodes are kept in the tree).
  const parsed = await parse(source, { plugins: [headings()] });
  const frontmatter = parsed.frontmatter as Record<string, unknown>;

  const tree: MinimarkTree = {
    type: "minimark",
    value: parsed.nodes as MinimarkNode[],
  };
  fixDegenerateHeadingIds(tree);
  // fumadocs rehype-code parity: ```ts title="..." -> <pre title="...">
  applyCodeMeta(tree.value as never[]);
  // resolve `{expr}` props left by HTML-parsed inline JSX
  fixExpressionProps(tree.value as never[]);

  // Title: frontmatter > first h1 (comark headings plugin) > filename
  const title =
    (typeof frontmatter.title === "string" && frontmatter.title) ||
    (typeof parsed.meta.title === "string" && parsed.meta.title) ||
    titleFromStem(options.stem);

  // Description: frontmatter > first paragraph (comark headings plugin)
  const description =
    (typeof frontmatter.description === "string" && frontmatter.description) ||
    (typeof parsed.meta.description === "string" &&
      parsed.meta.description.slice(0, 300)) ||
    "";

  const toc = generateToc(tree, title);

  // Built-in fields are protected: frontmatter may not override the
  // document primary key / path machinery (e.g. psjnext API docs have
  // `id:` in frontmatter). Colliding keys are preserved under meta.
  const RESERVED = new Set(["id", "stem", "extension", "path", "body", "meta"]);
  const safeFrontmatter: Record<string, unknown> = {};
  const reservedFrontmatter: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(frontmatter)) {
    if (RESERVED.has(key)) reservedFrontmatter[key] = value;
    else safeFrontmatter[key] = value;
  }

  const meta: Record<string, unknown> = { ...reservedFrontmatter };
  if (esm && (esm.imports.length || esm.exports.length)) meta.mdxEsm = esm;

  return {
    id: options.id,
    stem: options.stem,
    extension,
    path: pathFromStem(options.stem),
    title,
    description,
    body: { ...tree, toc },
    meta,
    ...safeFrontmatter,
  };
}
