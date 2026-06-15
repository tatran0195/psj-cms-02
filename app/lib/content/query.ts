/**
 * queryCollection() — a fluent, SQL-backed query builder mirroring the
 * @nuxt/content v3 API surface (where/andWhere/orWhere/order/select/
 * limit/skip/all/first/count, plus path helpers).
 */
import { ContentDatabase, deserializeRow } from "./database";
import type { DefinedCollection, SqlOperator } from "./types";

const SQL_OPERATORS: SqlOperator[] = [
  "=", "<>", "!=", ">", "<", ">=", "<=",
  "LIKE", "NOT LIKE", "IN", "NOT IN",
  "IS NULL", "IS NOT NULL", "BETWEEN", "NOT BETWEEN",
];

type Param = string | number | null;

interface QueryGroup {
  conditions: string[];
  params: Param[];
}

export interface QueryBuilderContext {
  db: ContentDatabase;
  collectionName: string;
  collection: DefinedCollection;
}

export class CollectionQueryBuilder<T = Record<string, unknown>> {
  private conditions: string[] = [];
  private params: Param[] = [];
  private orderClauses: string[] = [];
  private selectedFields: string[] = [];
  private limitCount?: number;
  private skipCount?: number;

  constructor(private ctx: QueryBuilderContext) {}

  private assertField(field: string): string {
    if (!/^[a-zA-Z_][a-zA-Z0-9_]*$/.test(field)) {
      throw new Error(`Invalid field name: ${field}`);
    }
    return `"${field}"`;
  }

  path(path: string): this {
    return this.where("path", "=", path);
  }

  where(field: string, operator: SqlOperator, value?: unknown): this {
    const op = operator.toUpperCase() as SqlOperator;
    if (!SQL_OPERATORS.includes(op)) {
      throw new Error(`Invalid SQL operator: ${operator}`);
    }
    const column = this.assertField(field);

    if (op === "IS NULL" || op === "IS NOT NULL") {
      this.conditions.push(`${column} ${op}`);
      return this;
    }
    if (op === "IN" || op === "NOT IN") {
      const values = Array.isArray(value) ? value : [value];
      this.conditions.push(`${column} ${op} (${values.map(() => "?").join(", ")})`);
      this.params.push(...(values as Param[]));
      return this;
    }
    if (op === "BETWEEN" || op === "NOT BETWEEN") {
      if (!Array.isArray(value) || value.length !== 2) {
        throw new Error(`${op} requires an array of exactly two values`);
      }
      this.conditions.push(`${column} ${op} ? AND ?`);
      this.params.push(value[0] as Param, value[1] as Param);
      return this;
    }
    this.conditions.push(`${column} ${op} ?`);
    this.params.push(this.normalize(value, field));
    return this;
  }

  andWhere(groupFactory: (group: QueryGroupBuilder) => QueryGroupBuilder): this {
    return this.groupWhere(groupFactory, "AND");
  }

  orWhere(groupFactory: (group: QueryGroupBuilder) => QueryGroupBuilder): this {
    return this.groupWhere(groupFactory, "OR");
  }

  private groupWhere(
    groupFactory: (group: QueryGroupBuilder) => QueryGroupBuilder,
    joiner: "AND" | "OR",
  ): this {
    const group = groupFactory(new QueryGroupBuilder());
    const built = group.build(joiner);
    if (built.conditions.length > 0) {
      this.conditions.push(`(${built.conditions.join(` ${joiner} `)})`);
      this.params.push(...built.params);
    }
    return this;
  }

  order(field: string, direction: "ASC" | "DESC" = "ASC"): this {
    const dir = direction.toUpperCase();
    if (dir !== "ASC" && dir !== "DESC") {
      throw new Error(`Invalid order direction: ${direction}`);
    }
    this.orderClauses.push(`${this.assertField(field)} ${dir}`);
    return this;
  }

  select<K extends string>(...fields: K[]): this {
    this.selectedFields.push(...fields.map((f) => this.assertField(f)));
    return this;
  }

  limit(count: number): this {
    this.limitCount = Math.max(0, Math.floor(count));
    return this;
  }

  skip(count: number): this {
    this.skipCount = Math.max(0, Math.floor(count));
    return this;
  }

  private normalize(value: unknown, field?: string): Param {
    if (value === undefined || value === null) return null;
    // built-in draft column is INTEGER 0/1 — accept booleans transparently
    if (field === "draft" && typeof value === "boolean") return value ? 1 : 0;
    if (typeof value === "boolean") return JSON.stringify(value);
    if (typeof value === "object") return JSON.stringify(value);
    return value as Param;
  }

  private buildSql(select: string): { sql: string; params: Param[] } {
    const table = this.ctx.db.tableName(this.ctx.collectionName);
    let sql = `SELECT ${select} FROM "${table}"`;
    if (this.conditions.length > 0) sql += ` WHERE ${this.conditions.join(" AND ")}`;
    if (this.orderClauses.length > 0) sql += ` ORDER BY ${this.orderClauses.join(", ")}`;
    else sql += ` ORDER BY stem ASC`;
    if (this.limitCount !== undefined) sql += ` LIMIT ${this.limitCount}`;
    if (this.skipCount !== undefined) {
      if (this.limitCount === undefined) sql += ` LIMIT -1`;
      sql += ` OFFSET ${this.skipCount}`;
    }
    return { sql, params: this.params };
  }

  async all(): Promise<T[]> {
    const select = this.selectedFields.length > 0 ? this.selectedFields.join(", ") : "*";
    const { sql, params } = this.buildSql(select);
    const rows = this.ctx.db.all(sql, params);
    return rows.map((row) => deserializeRow(row, this.ctx.collection)) as T[];
  }

  async first(): Promise<T | null> {
    this.limitCount = 1;
    const results = await this.all();
    return results[0] ?? null;
  }

  async count(field: string = "*", distinct = false): Promise<number> {
    const target = field === "*" ? "*" : this.assertField(field);
    const select = `COUNT(${distinct ? "DISTINCT " : ""}${target}) AS c`;
    const { sql, params } = this.buildSql(select);
    const rows = this.ctx.db.all(sql, params);
    return Number(rows[0]?.c ?? 0);
  }
}

export class QueryGroupBuilder {
  private group: QueryGroup = { conditions: [], params: [] };

  where(field: string, operator: SqlOperator, value?: unknown): this {
    // Reuse main builder logic via a throwaway instance is overkill;
    // duplicate the small subset needed for grouped conditions.
    const op = operator.toUpperCase() as SqlOperator;
    if (!SQL_OPERATORS.includes(op)) throw new Error(`Invalid SQL operator: ${operator}`);
    if (!/^[a-zA-Z_][a-zA-Z0-9_]*$/.test(field)) throw new Error(`Invalid field name: ${field}`);
    const column = `"${field}"`;

    if (op === "IS NULL" || op === "IS NOT NULL") {
      this.group.conditions.push(`${column} ${op}`);
    } else if (op === "IN" || op === "NOT IN") {
      const values = Array.isArray(value) ? value : [value];
      this.group.conditions.push(`${column} ${op} (${values.map(() => "?").join(", ")})`);
      this.group.params.push(...(values as Param[]));
    } else if (op === "BETWEEN" || op === "NOT BETWEEN") {
      if (!Array.isArray(value) || value.length !== 2) {
        throw new Error(`${op} requires an array of exactly two values`);
      }
      this.group.conditions.push(`${column} ${op} ? AND ?`);
      this.group.params.push(value[0], value[1]);
    } else {
      this.group.conditions.push(`${column} ${op} ?`);
      const v = value === undefined || value === null
        ? null
        : typeof value === "object" || typeof value === "boolean"
          ? JSON.stringify(value)
          : (value as Param);
      this.group.params.push(v);
    }
    return this;
  }

  build(_joiner: "AND" | "OR"): QueryGroup {
    return this.group;
  }
}

/* ---------------------------------------------------------------- *
 *  Surround helper (queryCollectionItemSurroundings equivalent)
 * ---------------------------------------------------------------- */

export async function queryItemSurroundings<T extends { path?: unknown }>(
  builderFactory: () => CollectionQueryBuilder<T>,
  path: string,
  fields: string[] = ["id", "path", "title", "description"],
): Promise<[T | null, T | null]> {
  const selected = [...new Set(["path", "stem", ...fields])];

  // Anchor row only — O(1) instead of materializing the whole collection.
  const current = await builderFactory()
    .where("path", "=", path)
    .select(...selected)
    .first();
  if (!current) return [null, null];

  const stem = (current as Record<string, unknown>).stem as string;
  const [prev, next] = await Promise.all([
    builderFactory()
      .where("stem", "<", stem)
      .where("draft", "=", 0) // never link to drafts
      .order("stem", "DESC")
      .select(...selected)
      .first(),
    builderFactory()
      .where("stem", ">", stem)
      .where("draft", "=", 0)
      .order("stem", "ASC")
      .select(...selected)
      .first(),
  ]);
  return [prev, next];
}
