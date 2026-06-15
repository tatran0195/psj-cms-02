/**
 * Content loader — scans the content directory, parses markdown,
 * validates with zod (fixed; no standard-schema wide adapter), and
 * fills the node:sqlite database. Equivalent to Nuxt Content's
 * build-time dump generation, but done lazily at runtime and cached.
 */
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { load as parseYaml } from "js-yaml";
import { ContentDatabase } from "./database";
import { parseMarkdown, pathFromStem } from "./parser";
import { CollectionQueryBuilder, queryItemSurroundings } from "./query";
import { splitPageIntoSections } from "./search";
import { buildNavigationTree, type ContentNavigationItem } from "./navigation";
import { resolveIncludes } from "./mdx";
import { cloneRepository } from "./git";
import type {
  CollectionSourceObject,
  ContentConfig,
  DefinedCollection,
  ParsedContent,
  SearchSection,
} from "./types";

/** Extensions handled per collection type (mirrors Nuxt Content). */
const PAGE_EXTENSIONS = new Set(["md", "mdx"]);
const DATA_EXTENSIONS = new Set(["md", "mdx", "yml", "yaml", "json"]);

/**
 * Resolve a collection source into its full object form with Nuxt
 * Content's default-prefix semantics:
 *  - string sources stay prefix-less (file layout preserved)
 *  - object sources default `prefix` to the static part of `include`
 *    (e.g. `en/**` -> `/en`); `prefix: '/'` removes it entirely.
 */
export function resolveSource(source: string | CollectionSourceObject): {
  include: string;
  exclude: string[];
  prefix: string;
  cwd?: string;
  repository?: CollectionSourceObject["repository"];
  /** static directory part stripped from matched file stems */
  staticBase: string;
} {
  if (typeof source === "string") {
    return { include: source, exclude: [], prefix: "", staticBase: "" };
  }
  const staticBase = source.include.split(/[*{[]/)[0].replace(/[^/]*$/, "");
  // default prefix = static base ("en/blog/" -> "en/blog"); '/' clears it
  const rawPrefix = source.prefix ?? `/${staticBase.replace(/\/$/, "")}`;
  const prefix = rawPrefix.replace(/^\/+|\/+$/g, "");
  return {
    include: source.include,
    exclude: source.exclude ?? [],
    prefix,
    cwd: source.cwd,
    repository: source.repository,
    staticBase,
  };
}

function globToRegExp(glob: string): RegExp {
  // brace expansion first: {md,mdx} -> \0md\1mdx\2 placeholders
  const expanded = glob.replace(
    /\{([^}]+)\}/g,
    (_, body: string) => `\u0000${body.split(",").join("\u0001")}\u0002`,
  );
  const escaped = expanded
    .replace(/[.+^${}()|[\]\\]/g, "\\$&")
    .replace(/\*\*\//g, "(?:.+/)?")
    .replace(/\*\*/g, ".+")
    .replace(/\*/g, "[^/]*")
    .replace(/\u0000/g, "(?:")
    .replace(/\u0001/g, "|")
    .replace(/\u0002/g, ")");
  return new RegExp(`^${escaped}$`);
}

async function walk(dir: string, base = dir): Promise<string[]> {
  let entries;
  try {
    entries = await readdir(dir, { withFileTypes: true });
  } catch {
    return [];
  }
  const files: string[] = [];
  for (const entry of entries) {
    // skip VCS internals and node_modules (matters for cloned repos / cwd roots)
    if (entry.name === ".git" || entry.name === "node_modules") continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      files.push(...(await walk(full, base)));
    } else {
      files.push(path.relative(base, full).split(path.sep).join("/"));
    }
  }
  return files;
}

export class ContentStorage {
  readonly db: ContentDatabase;

  constructor(
    private config: ContentConfig,
    private contentDir: string,
    dbPath: string = ":memory:",
  ) {
    this.db = new ContentDatabase(dbPath);
  }

  /** walked-file cache per root dir (several collections often share one) */
  private walkCache = new Map<string, Promise<string[]>>();

  private walkRoot(root: string): Promise<string[]> {
    let cached = this.walkCache.get(root);
    if (!cached) {
      cached = walk(root);
      this.walkCache.set(root, cached);
    }
    return cached;
  }

  /**
   * Resolve the filesystem root for a collection source:
   *  repository (cloned & cached) > cwd (absolute path) > content dir.
   */
  private async resolveRoot(source: ReturnType<typeof resolveSource>): Promise<string> {
    if (source.repository) {
      const cloned = await cloneRepository(source.repository, {
        cacheDir: path.join(process.cwd(), ".content-git"),
      });
      return source.cwd ? path.resolve(cloned, source.cwd) : cloned;
    }
    return source.cwd ?? this.contentDir;
  }

  async load(): Promise<void> {
    for (const [name, collection] of Object.entries(this.config.collections)) {
      const source = resolveSource(collection.source);
      const root = await this.resolveRoot(source);
      const files = await this.walkRoot(root);

      // One transaction per collection: ~10x faster bulk insert and no
      // per-statement fsync/journal churn.
      this.db.db.exec("BEGIN");
      try {
        await this.loadCollection(name, collection, source, root, files);
        this.db.db.exec("COMMIT");
      } catch (error) {
        this.db.db.exec("ROLLBACK");
        throw error;
      }
    }
    this.walkCache.clear();
  }

  private async loadCollection(
    name: string,
    collection: DefinedCollection,
    source: ReturnType<typeof resolveSource>,
    root: string,
    files: string[],
  ): Promise<void> {
    this.db.createCollectionTable(name, collection);
    this.db.createSectionsTable(name);

    const matcher = globToRegExp(source.include);
    const excluders = source.exclude.map(globToRegExp);
    const allowed = collection.type === "page" ? PAGE_EXTENSIONS : DATA_EXTENSIONS;

    for (const file of files) {
      if (!matcher.test(file)) continue;
      if (excluders.some((re) => re.test(file))) continue;
      const extension = path.extname(file).slice(1).toLowerCase();
      if (!allowed.has(extension)) continue;

      let stem = file.replace(/\.[^/.]+$/, "");
      if (source.staticBase && stem.startsWith(source.staticBase)) {
        stem = stem.slice(source.staticBase.length);
      }
      if (source.prefix) stem = `${source.prefix}/${stem}`;

      const doc = await this.parseFile(name, root, file, stem, extension);
      const validated = this.validate(name, collection, doc);
      this.db.insertDocument(name, collection, validated);
      // Index search sections per document while its AST is already in
      // memory — search never needs to re-load full bodies into JS.
      // Drafts stay queryable (for preview routes) but are NEVER indexed.
      if (collection.type === "page" && validated.draft !== true) {
        this.db.insertSections(name, splitPageIntoSections(validated));
      }
    }
  }

  /** Parse one file into a document: markdown/MDX, YAML or JSON. */
  private async parseFile(
    name: string,
    root: string,
    file: string,
    stem: string,
    extension: string,
  ): Promise<ParsedContent> {
    const absolute = path.join(root, file);
    let raw = await readFile(absolute, "utf8");

    if (extension === "yml" || extension === "yaml" || extension === "json") {
      let data: unknown;
      try {
        data = extension === "json" ? JSON.parse(raw) : parseYaml(raw);
      } catch (error) {
        throw new Error(
          `Failed to parse ${extension.toUpperCase()} file "${file}": ${
            error instanceof Error ? error.message : String(error)
          }`,
        );
      }
      const record =
        data && typeof data === "object" && !Array.isArray(data)
          ? (data as Record<string, unknown>)
          : { body: data };
      return {
        id: `${name}/${file}`,
        stem,
        extension,
        path: pathFromStem(stem),
        title: typeof record.title === "string" ? record.title : "",
        description: typeof record.description === "string" ? record.description : "",
        body: { type: "minimark", value: [] },
        meta: {},
        ...record,
      } as ParsedContent;
    }

    // fumadocs `<include>./other.mdx</include>` — paths relative to the file
    if (extension === "mdx" && raw.includes("<include>")) {
      const fileDir = path.dirname(absolute);
      raw = await resolveIncludes(raw, async (rel) => {
        try {
          return await readFile(path.resolve(fileDir, rel), "utf8");
        } catch {
          return null;
        }
      });
    }
    return parseMarkdown(raw, { id: `${name}/${file}`, stem, extension });
  }

  /** zod-fixed validation + unknown-frontmatter keys routed into `meta`. */
  private validate(
    name: string,
    collection: DefinedCollection,
    parsed: ParsedContent,
  ): ParsedContent {
    const knownKeys = new Set(Object.keys(collection.schema.shape));
    const document: Record<string, unknown> = { meta: {} };
    const meta = document.meta as Record<string, unknown>;

    // carry over parser-collected meta (reserved frontmatter keys, mdxEsm)
    if (parsed.meta && typeof parsed.meta === "object") {
      Object.assign(meta, parsed.meta);
    }
    for (const [key, value] of Object.entries(parsed)) {
      if (key === "meta") continue;
      if (knownKeys.has(key)) document[key] = value;
      else meta[key] = value;
    }

    const result = collection.schema.safeParse(document);
    if (!result.success) {
      const issues = result.error.issues
        .map((issue) => `  - ${issue.path.join(".") || "(root)"}: ${issue.message}`)
        .join("\n");
      throw new Error(
        `Content validation failed for "${parsed.id}" in collection "${name}":\n${issues}`,
      );
    }
    return result.data as unknown as ParsedContent;
  }

  queryCollection<T = Record<string, unknown>>(name: string): CollectionQueryBuilder<T> {
    const collection = this.config.collections[name];
    if (!collection) throw new Error(`Unknown collection: ${name}`);
    return new CollectionQueryBuilder<T>({
      db: this.db,
      collectionName: name,
      collection,
    });
  }

  /**
   * Port of Nuxt Content's queryCollectionSearchSections.
   *
   * Reads from the FTS5 sections table (no full-body deserialization).
   * WARNING: returns *all* sections of a collection — O(collection) memory
   * by definition. For querying, prefer `searchCollection()`, which ranks
   * inside SQLite and returns only the top hits.
   */
  async queryCollectionSearchSections(name: string): Promise<SearchSection[]> {
    const table = `${this.db.tableName(name)}_fts`;
    const rows = this.db.all(
      `SELECT section_id, title, titles, content, level FROM "${table}"`,
    );
    return rows.map((row) => ({
      id: String(row.section_id),
      title: String(row.title),
      titles: row.titles ? String(row.titles).split(" › ") : [],
      content: String(row.content),
      level: Number(row.level),
    }));
  }

  /**
   * Memory-safe full-text search: bm25-ranked FTS5 MATCH executed inside
   * SQLite. Only `limit` rows ever cross into JS. Trigram tokenizer
   * handles CJK and substring matches. Falls back to LIKE for queries
   * shorter than 3 chars (trigram minimum).
   */
  searchCollection(
    name: string,
    query: string,
    limit = 10,
  ): SearchSection[] {
    const table = `${this.db.tableName(name)}_fts`;
    const terms = query.trim().split(/\s+/).filter(Boolean);
    if (terms.length === 0) return [];

    const toSection = (row: Record<string, unknown>): SearchSection => ({
      id: String(row.section_id),
      title: String(row.title),
      titles: row.titles ? String(row.titles).split(" › ") : [],
      content: String(row.content),
      level: Number(row.level),
    });

    // trigram tokenizer indexes 3-char sequences; shorter terms need LIKE
    const shortest = Math.min(...terms.map((t) => t.length));
    if (shortest < 3) {
      const where = terms
        .map(() => `(title LIKE ? OR titles LIKE ? OR content LIKE ?)`)
        .join(" AND ");
      const params = terms.flatMap((t) => {
        const pattern = `%${t.replace(/[%_]/g, "\\$&")}%`;
        return [pattern, pattern, pattern];
      });
      const rows = this.db.all(
        `SELECT section_id, title, titles, content, level FROM "${table}"
         WHERE ${where}
         ORDER BY CASE WHEN title LIKE ? THEN 0 ELSE 1 END, length(content) ASC
         LIMIT ${Math.max(1, Math.floor(limit))}`,
        [...params, `%${terms[0]}%`],
      );
      return rows.map(toSection);
    }

    // Phrase-quote each term (escape embedded quotes) and AND them.
    const match = terms
      .map((t) => `"${t.replace(/"/g, '""')}"`)
      .join(" AND ");
    // bm25 weights: title 8, breadcrumb 4, content 1 (same as the old JS scorer)
    const rows = this.db.all(
      `SELECT section_id, title, titles, content, level,
              bm25("${table}", 0, 8.0, 4.0, 1.0, 0) AS rank
       FROM "${table}"
       WHERE "${table}" MATCH ?
       ORDER BY rank
       LIMIT ${Math.max(1, Math.floor(limit))}`,
      [match],
    );
    return rows.map(toSection);
  }

  /** Port of Nuxt Content's queryCollectionNavigation. */
  async queryCollectionNavigation(
    name: string,
    extraFields: string[] = [],
  ): Promise<ContentNavigationItem[]> {
    const items = await this.queryCollection<{
      path: string;
      stem: string;
      title: string;
    }>(name)
      .where("draft", "=", 0) // drafts never appear in navigation
      .select(...new Set(["path", "stem", "title", ...extraFields]))
      .order("stem", "ASC")
      .all();
    return buildNavigationTree(items, extraFields);
  }

  queryCollectionItemSurroundings<T extends { path?: unknown }>(
    name: string,
    path: string,
    options?: { fields?: string[] },
  ): Promise<[T | null, T | null]> {
    return queryItemSurroundings<T>(
      () => this.queryCollection<T>(name),
      path,
      options?.fields,
    );
  }

  close(): void {
    this.db.close();
  }
}

export async function createContentStorage(
  config: ContentConfig,
  contentDir: string,
  dbPath?: string,
): Promise<ContentStorage> {
  const storage = new ContentStorage(config, contentDir, dbPath);
  await storage.load();
  return storage;
}
