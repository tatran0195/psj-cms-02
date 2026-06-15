/**
 * MDX support layer — fumadocs-compatible syntax on top of comark.
 *
 * Strategy: instead of a full MDX compiler (which evaluates JS), we
 * compile the *declarative* subset of MDX that fumadocs content uses
 * into Comark/MDC syntax, which the comark parser handles natively
 * (markdown children, nesting, props):
 *
 *   <Callout title="Note" count={3}>     ::callout{title="Note" :count='3'}
 *   ...markdown children...          →   ...markdown children...
 *   </Callout>                           ::
 *
 * Supported (same authoring surface as fumadocs):
 *  - import / export statements: stripped, recorded in meta
 *  - PascalCase JSX block components with markdown children (+ nesting)
 *  - Self-closing components: <AutoTypeTable path="..." />
 *  - Inline JSX in paragraphs: <Badge color="red">New</Badge>
 *  - Expression props: n={3} ok={true} tags={["a"]} obj={{a: 1}}
 *  - Custom heading ids: ## Heading [#custom-id]
 *  - Codeblock meta: ```ts title="file.ts" (applied to AST in parser)
 *  - {/* JSX comments *​/}: stripped
 *  - <include>./other.mdx</include>: resolved by the loader
 *
 * Not supported (requires JS evaluation — fumadocs compiles, we parse):
 *  arbitrary JSX expressions in text, dynamic props referencing imports.
 */

export interface MdxEsm {
  imports: string[];
  exports: string[];
}

export interface PreprocessResult {
  content: string;
  esm: MdxEsm;
}

const FENCE = /^(\s*)(```|~~~)/;

function kebabCase(name: string): string {
  return name.replace(/([a-z0-9])([A-Z])/g, "$1-$2").toLowerCase();
}

/* ------------------------------------------------------------------ *
 *  Attribute parsing / serialization
 * ------------------------------------------------------------------ */

interface JsxAttr {
  name: string;
  /** raw value; undefined for bare attrs */
  value?: string;
  kind: "string" | "expression" | "bare";
}

export function parseJsxAttrs(src: string): JsxAttr[] {
  const attrs: JsxAttr[] = [];
  let i = 0;
  const n = src.length;
  while (i < n) {
    while (i < n && /[\s]/.test(src[i])) i++;
    if (i >= n) break;
    const nameMatch = /^[A-Za-z_][\w-]*/.exec(src.slice(i));
    if (!nameMatch) break;
    const name = nameMatch[0];
    i += name.length;
    while (i < n && /\s/.test(src[i])) i++;
    if (src[i] !== "=") {
      attrs.push({ name, kind: "bare" });
      continue;
    }
    i++; // consume '='
    while (i < n && /\s/.test(src[i])) i++;
    const quote = src[i];
    if (quote === '"' || quote === "'") {
      const end = src.indexOf(quote, i + 1);
      attrs.push({ name, value: src.slice(i + 1, end === -1 ? n : end), kind: "string" });
      i = end === -1 ? n : end + 1;
    } else if (quote === "{") {
      // balanced-brace scan, respecting quotes inside
      let depth = 0;
      let j = i;
      let inStr: string | null = null;
      for (; j < n; j++) {
        const ch = src[j];
        if (inStr) {
          if (ch === inStr && src[j - 1] !== "\\") inStr = null;
          continue;
        }
        if (ch === '"' || ch === "'" || ch === "`") inStr = ch;
        else if (ch === "{") depth++;
        else if (ch === "}") {
          depth--;
          if (depth === 0) break;
        }
      }
      attrs.push({ name, value: src.slice(i + 1, j), kind: "expression" });
      i = j + 1;
    } else {
      // unquoted value
      const valueMatch = /^[^\s>]*/.exec(src.slice(i));
      attrs.push({ name, value: valueMatch?.[0] ?? "", kind: "string" });
      i += valueMatch?.[0].length ?? 0;
    }
  }
  return attrs;
}

/** Evaluate a JSON-like JSX expression literal (numbers, strings,
 *  booleans, arrays, objects with bare keys). No code execution. */
export function evalLiteral(src: string): { ok: boolean; value?: unknown } {
  const trimmed = src.trim();
  try {
    return { ok: true, value: JSON.parse(trimmed) };
  } catch {
    /* relaxed passes below */
  }
  // single quotes -> double quotes, bare object keys -> quoted keys
  const relaxed = trimmed
    .replace(/'/g, '"')
    .replace(/([{,]\s*)([A-Za-z_$][\w$]*)\s*:/g, '$1"$2":');
  try {
    return { ok: true, value: JSON.parse(relaxed) };
  } catch {
    return { ok: false };
  }
}

/** Serialize parsed JSX attrs into an MDC props block `{...}`. */
function toMdcProps(attrs: JsxAttr[]): string {
  if (attrs.length === 0) return "";
  const parts: string[] = [];
  for (const attr of attrs) {
    if (attr.kind === "bare") {
      parts.push(`:${attr.name}='true'`);
    } else if (attr.kind === "string") {
      const value = (attr.value ?? "").replace(/"/g, "&quot;");
      parts.push(`${attr.name}="${value}"`);
    } else {
      const evaluated = evalLiteral(attr.value ?? "");
      if (evaluated.ok) {
        const json = JSON.stringify(evaluated.value).replace(/'/g, "\\u0027");
        parts.push(`:${attr.name}='${json}'`);
      } else {
        // not a literal — pass the raw source as a string prop
        parts.push(`${attr.name}="${(attr.value ?? "").replace(/"/g, "&quot;")}"`);
      }
    }
  }
  return `{${parts.join(" ")}}`;
}

/* ------------------------------------------------------------------ *
 *  ESM (import/export) extraction
 * ------------------------------------------------------------------ */

function balanced(text: string): boolean {
  let round = 0;
  let curly = 0;
  let square = 0;
  let inStr: string | null = null;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (inStr) {
      if (ch === inStr && text[i - 1] !== "\\") inStr = null;
      continue;
    }
    if (ch === '"' || ch === "'" || ch === "`") inStr = ch;
    else if (ch === "(") round++;
    else if (ch === ")") round--;
    else if (ch === "{") curly++;
    else if (ch === "}") curly--;
    else if (ch === "[") square++;
    else if (ch === "]") square--;
  }
  return round <= 0 && curly <= 0 && square <= 0 && !inStr;
}

export function extractEsm(source: string): PreprocessResult {
  const lines = source.split("\n");
  const out: string[] = [];
  const esm: MdxEsm = { imports: [], exports: [] };
  let inFence = false;
  let i = 0;

  while (i < lines.length) {
    const line = lines[i];
    if (FENCE.test(line)) {
      inFence = !inFence;
      out.push(line);
      i++;
      continue;
    }
    if (!inFence && /^(import|export)\s/.test(line)) {
      const kind = line.startsWith("import") ? "imports" : "exports";
      let statement = line;
      while (
        i + 1 < lines.length &&
        lines[i + 1].trim() !== "" &&
        !(balanced(statement) && /[;)\]}'"`\w]$/.test(statement.trim()))
      ) {
        i++;
        statement += "\n" + lines[i];
      }
      esm[kind].push(statement.trim());
      i++;
      continue;
    }
    out.push(line);
    i++;
  }
  return { content: out.join("\n"), esm };
}

/* ------------------------------------------------------------------ *
 *  JSX -> MDC transformation
 * ------------------------------------------------------------------ */

const OPEN_TAG = /^(\s*)<([A-Z][A-Za-z0-9]*)((?:[^<>"'\u0060]|"[^"]*"|'[^']*')*?)(\/?)>\s*$/;
const INLINE_PAIRED =
  /<([A-Z][A-Za-z0-9]*)((?:[^<>"']|"[^"]*"|'[^']*')*)>((?:(?!<\/?[A-Z])[^<])*)<\/\1>/g;
const INLINE_SELF = /<([A-Z][A-Za-z0-9]*)((?:[^<>"'/]|"[^"]*"|'[^']*'|\/(?!>))*)\/>/g;

function maxColonRun(text: string): number {
  let max = 0;
  for (const line of text.split("\n")) {
    const m = /^(:{2,})/.exec(line.trim());
    if (m) max = Math.max(max, m[1].length);
  }
  return max;
}

function transformInline(line: string): string {
  return line
    .replace(INLINE_PAIRED, (_, name: string, attrSrc: string, children: string) => {
      const props = toMdcProps(parseJsxAttrs(attrSrc));
      const inner = children.trim();
      return inner
        ? `:${kebabCase(name)}[${inner}]${props}`
        : `:${kebabCase(name)}${props}`;
    })
    .replace(INLINE_SELF, (_, name: string, attrSrc: string) => {
      return `:${kebabCase(name)}${toMdcProps(parseJsxAttrs(attrSrc))}`;
    });
}

/**
 * Transform block-level JSX components into MDC containers.
 * Handles multi-line opening tags, nesting (computes colon depth so
 * outer containers always use more colons), and code fences.
 */
export function transformJsx(source: string): string {
  const lines = source.split("\n");
  const out: string[] = [];
  let inFence = false;
  let i = 0;

  while (i < lines.length) {
    const line = lines[i];
    if (FENCE.test(line)) {
      inFence = !inFence;
      out.push(line);
      i++;
      continue;
    }
    if (inFence) {
      out.push(line);
      i++;
      continue;
    }

    // Multi-line opening tag: starts with <Pascal and no closing '>' yet
    let headerLines = line;
    let consumed = 0;
    if (/^\s*<[A-Z][A-Za-z0-9]*(\s|$)/.test(line) && !/[>]/.test(line)) {
      let j = i;
      while (j + 1 < lines.length && !/[>]/.test(lines[j])) {
        j++;
        headerLines += " " + lines[j].trim();
        consumed = j - i;
      }
    }

    const open = OPEN_TAG.exec(headerLines);
    if (!open) {
      out.push(transformInline(line));
      i++;
      continue;
    }

    const [, indent, name, attrSrc, selfClose] = open;
    const props = toMdcProps(parseJsxAttrs(attrSrc));
    i += consumed + 1;

    if (selfClose === "/") {
      // block-level self-closing -> empty MDC container
      out.push(`${indent}::${kebabCase(name)}${props}`, `${indent}::`);
      continue;
    }

    // find matching close tag (same component, nesting-aware)
    const closeRe = new RegExp(`^\\s*</${name}>\\s*$`);
    const openRe = new RegExp(`^\\s*<${name}(\\s|>|$)`);
    let depth = 1;
    let end = -1;
    let fenced = false;
    for (let j = i; j < lines.length; j++) {
      if (FENCE.test(lines[j])) fenced = !fenced;
      if (fenced) continue;
      if (openRe.test(lines[j]) && !/\/>\s*$/.test(lines[j])) depth++;
      if (closeRe.test(lines[j])) {
        depth--;
        if (depth === 0) {
          end = j;
          break;
        }
      }
    }

    if (end === -1) {
      // unmatched — emit as-is
      out.push(line);
      continue;
    }

    const innerSource = lines.slice(i, end).join("\n");
    const inner = transformJsx(innerSource); // recurse for nested JSX
    const colons = ":".repeat(Math.max(2, maxColonRun(inner) + 1));

    out.push(`${indent}${colons}${kebabCase(name)}${props}`);
    if (inner.trim()) out.push(inner.replace(/^\n+|\n+$/g, ""));
    out.push(`${indent}${colons}`);
    i = end + 1;
  }

  return out.join("\n");
}

/* ------------------------------------------------------------------ *
 *  Small source-level passes
 * ------------------------------------------------------------------ */

/** fumadocs custom heading ids: `## Heading [#slug]` -> `{#slug}` (comark). */
export function transformHeadingIds(source: string): string {
  const lines = source.split("\n");
  let inFence = false;
  return lines
    .map((line) => {
      if (FENCE.test(line)) inFence = !inFence;
      if (inFence) return line;
      return line.replace(/^(#{1,6}\s.*?)\s*\[#([^\]\s]+)\]\s*$/, "$1 {#$2}");
    })
    .join("\n");
}

/** Strip JSX comments outside code fences. */
function stripJsxComments(source: string): string {
  const lines = source.split("\n");
  let inFence = false;
  return lines
    .map((line) => {
      if (FENCE.test(line)) inFence = !inFence;
      if (inFence) return line;
      return line.replace(/\{\/\*[\s\S]*?\*\/\}/g, "");
    })
    .join("\n");
}

/* ------------------------------------------------------------------ *
 *  Entry point
 * ------------------------------------------------------------------ */

export function preprocessMdx(source: string): PreprocessResult {
  const { content: withoutEsm, esm } = extractEsm(source);
  const content = transformJsx(stripJsxComments(withoutEsm));
  return { content, esm };
}

/* ------------------------------------------------------------------ *
 *  AST post-passes (used by the parser for md + mdx)
 * ------------------------------------------------------------------ */

type Node = string | [string, Record<string, unknown>, ...Node[]];

/** ```ts title="file.ts" tab="Tab 1" -> pre props { title, tab } (fumadocs rehype-code meta). */
export function applyCodeMeta(nodes: Node[]): void {
  for (const node of nodes) {
    if (typeof node === "string") continue;
    const [tag, props] = node;
    if (tag === "pre" && typeof props.meta === "string" && props.meta) {
      const metaRe = /([\w-]+)(?:=(?:"([^"]*)"|'([^']*)'|(\S+)))?/g;
      let match: RegExpExecArray | null;
      while ((match = metaRe.exec(props.meta))) {
        const key = match[1];
        if (key in props) continue;
        props[key] = match[2] ?? match[3] ?? match[4] ?? true;
      }
    }
    applyCodeMeta(node.slice(2) as Node[]);
  }
}

/** Resolve leftover `{expr}` string props from inline-HTML-parsed JSX. */
export function fixExpressionProps(nodes: Node[]): void {
  for (const node of nodes) {
    if (typeof node === "string") continue;
    const [, props] = node;
    for (const [key, value] of Object.entries(props)) {
      if (typeof value === "string" && /^\{[\s\S]*\}$/.test(value)) {
        const evaluated = evalLiteral(value.slice(1, -1));
        if (evaluated.ok) props[key] = evaluated.value;
      }
    }
    fixExpressionProps(node.slice(2) as Node[]);
  }
}

/* ------------------------------------------------------------------ *
 *  <include> resolution (fumadocs `<include>./file.mdx</include>`)
 * ------------------------------------------------------------------ */

const INCLUDE_RE = /^[ \t]*<include>\s*([^<\n]+?)\s*<\/include>[ \t]*$/gm;

export async function resolveIncludes(
  source: string,
  readRelative: (relativePath: string) => Promise<string | null>,
  depth = 0,
): Promise<string> {
  if (depth >= 5 || !source.includes("<include>")) return source;

  const matches = [...source.matchAll(INCLUDE_RE)];
  let result = source;
  for (const match of matches) {
    const target = match[1];
    let included = await readRelative(target);
    if (included === null) {
      result = result.replace(match[0], `<!-- include not found: ${target} -->`);
      continue;
    }
    // strip the included file's frontmatter
    included = included.replace(/^---\n[\s\S]*?\n---\n?/, "");
    included = await resolveIncludes(included, readRelative, depth + 1);
    result = result.replace(match[0], included.trim());
  }
  return result;
}
