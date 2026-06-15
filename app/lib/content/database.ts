/**
 * Storage layer — intentionally fixed to `node:sqlite` (Node >= 22.5).
 *
 * @nuxt/content v3 uses db0 as a wide adapter so it can target
 * better-sqlite3 / bun:sqlite / postgres / libsql / d1...
 * Here that abstraction is removed: one driver, zero native deps.
 */
import { DatabaseSync } from "node:sqlite";
import type { DefinedCollection, ParsedContent } from "./types";

const FIXED_COLUMNS = [
  "id",
  "stem",
  "path",
  "extension",
  "title",
  "description",
  "draft",
] as const;
const JSON_COLUMNS = ["body", "meta"] as const;

/** Map a zod field to a SQLite column type so comparisons use the right affinity. */
function sqlTypeFor(collection: DefinedCollection, key: string): string {
  const def = collection.schema.shape[key]?.def as { type?: string; innerType?: { def?: { type?: string } } } | undefined;
  const typeName = def?.type === "default" || def?.type === "optional" || def?.type === "nullable"
    ? def.innerType?.def?.type
    : def?.type;
  if (typeName === "number" || typeName === "int") return "NUMERIC";
  return "TEXT";
}

export class ContentDatabase {
  readonly db: DatabaseSync;

  constructor(filename: string = ":memory:") {
    this.db = new DatabaseSync(filename);
    if (filename !== ":memory:") {
      this.db.exec("PRAGMA journal_mode = WAL;");
      this.db.exec("PRAGMA synchronous = NORMAL;");
      // Read via mmap: pages live in the OS page cache — fast like
      // in-memory, but evictable under pressure (doesn't pin RSS).
      this.db.exec("PRAGMA mmap_size = 268435456;"); // 256MB window
    }
    // Cap SQLite's private page cache (~16MB) so a large corpus can't
    // balloon process memory; the mmap/OS cache handles the rest.
    this.db.exec("PRAGMA cache_size = -16000;");
  }

  tableName(collection: string): string {
    if (!/^[a-zA-Z_][a-zA-Z0-9_]*$/.test(collection)) {
      throw new Error(`Invalid collection name: ${collection}`);
    }
    return `_content_${collection}`;
  }

  /**
   * FTS5 sections index (trigram tokenizer: works for CJK + partial
   * matches). Populated at load time, one document at a time — search
   * then runs entirely inside SQLite (bm25), never materializing all
   * documents/sections in JS. This is the fix for the 10k-doc OOM.
   */
  createSectionsTable(name: string): void {
    const table = `${this.tableName(name)}_fts`;
    this.db.exec(`DROP TABLE IF EXISTS "${table}"`);
    this.db.exec(`
      CREATE VIRTUAL TABLE "${table}" USING fts5(
        section_id UNINDEXED,
        title,
        titles,
        content,
        level UNINDEXED,
        tokenize='trigram'
      )
    `);
  }

  insertSections(
    name: string,
    sections: { id: string; title: string; titles: string[]; content: string; level: number }[],
  ): void {
    const table = `${this.tableName(name)}_fts`;
    const stmt = this.db.prepare(
      `INSERT INTO "${table}" (section_id, title, titles, content, level) VALUES (?, ?, ?, ?, ?)`,
    );
    for (const s of sections) {
      stmt.run(s.id, s.title, s.titles.join(" › "), s.content, s.level);
    }
  }

  createCollectionTable(name: string, collection: DefinedCollection): void {
    const table = this.tableName(name);
    const extras = collection.extraKeys
      .filter((key) => !FIXED_COLUMNS.includes(key as never) && !JSON_COLUMNS.includes(key as never))
      .map((key) => `"${key}" ${sqlTypeFor(collection, key)}`);

    this.db.exec(`DROP TABLE IF EXISTS "${table}"`);
    this.db.exec(`
      CREATE TABLE "${table}" (
        id TEXT PRIMARY KEY,
        stem TEXT NOT NULL,
        path TEXT NOT NULL,
        extension TEXT NOT NULL,
        title TEXT NOT NULL DEFAULT '',
        description TEXT NOT NULL DEFAULT '',
        draft INTEGER NOT NULL DEFAULT 0,
        body TEXT NOT NULL DEFAULT '{}',
        meta TEXT NOT NULL DEFAULT '{}'
        ${extras.length ? "," + extras.join(",") : ""}
      )
    `);
    this.db.exec(`CREATE INDEX "idx_${table}_path" ON "${table}" (path)`);
  }

  insertDocument(
    name: string,
    collection: DefinedCollection,
    doc: ParsedContent,
  ): void {
    const table = this.tableName(name);
    const extraKeys = collection.extraKeys.filter(
      (key) => !FIXED_COLUMNS.includes(key as never) && !JSON_COLUMNS.includes(key as never),
    );
    const columns = [...FIXED_COLUMNS, ...JSON_COLUMNS, ...extraKeys];
    const placeholders = columns.map(() => "?").join(", ");

    const values = columns.map((column) => {
      const value = (doc as Record<string, unknown>)[column];
      if (JSON_COLUMNS.includes(column as never)) return JSON.stringify(value ?? {});
      // draft is a built-in boolean stored as INTEGER 0/1
      if (column === "draft") return value === true || value === "true" ? 1 : 0;
      // fixed columns are NOT NULL — data collections (yml/json) may
      // omit page fields like title/description; store '' instead
      if (
        (value === undefined || value === null) &&
        FIXED_COLUMNS.includes(column as never)
      ) {
        return "";
      }
      if (value === undefined || value === null) return null;
      if (typeof value === "object" || typeof value === "boolean") {
        return JSON.stringify(value);
      }
      return value as string | number;
    });

    this.db
      .prepare(
        `INSERT OR REPLACE INTO "${table}" (${columns.map((c) => `"${c}"`).join(", ")}) VALUES (${placeholders})`,
      )
      .run(...(values as (string | number | null)[]));
  }

  all(sql: string, params: (string | number | null)[] = []): Record<string, unknown>[] {
    return this.db.prepare(sql).all(...params) as Record<string, unknown>[];
  }

  close(): void {
    this.db.close();
  }
}

/** Deserialize a SQL row back into a document. */
export function deserializeRow(
  row: Record<string, unknown>,
  collection: DefinedCollection,
): Record<string, unknown> {
  const doc: Record<string, unknown> = { ...row };
  // built-in draft column: INTEGER 0/1 -> boolean
  if ("draft" in doc && typeof doc.draft !== "boolean") {
    doc.draft = doc.draft === 1 || doc.draft === "1" || doc.draft === "true";
  }
  for (const key of JSON_COLUMNS) {
    if (typeof doc[key] === "string") {
      try {
        doc[key] = JSON.parse(doc[key] as string);
      } catch {
        /* keep raw string */
      }
    }
  }
  for (const key of collection.extraKeys) {
    const value = doc[key];
    if (typeof value !== "string") continue;
    const shape = collection.schema.shape[key];
    const typeName = shape?.def?.type;
    if (typeName === "string" || typeName === "enum" || typeName === "literal") continue;
    try {
      doc[key] = JSON.parse(value);
    } catch {
      /* keep raw string */
    }
  }
  return doc;
}
