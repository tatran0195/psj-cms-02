import type { z } from "zod";

/**
 * Minimark — the compact AST format used by Nuxt Content v3 to store
 * parsed markdown bodies. A node is either a plain string (text) or a
 * tuple of [tag, props, ...children].
 */
export type MinimarkNode = string | MinimarkElement;
export type MinimarkElement = [string, Record<string, unknown>, ...MinimarkNode[]];

export interface MinimarkTree {
  type: "minimark";
  value: MinimarkNode[];
}

export interface TocLink {
  id: string;
  depth: number;
  text: string;
  children?: TocLink[];
}

export interface Toc {
  title: string;
  searchDepth: number;
  depth: number;
  links: TocLink[];
}

/** Fields the pipeline computes for every document (mirrors Nuxt Content). */
export interface ContentFields {
  id: string;
  stem: string;
  path: string;
  extension: string;
  title: string;
  description: string;
}

export interface ParsedContent extends ContentFields {
  body: MinimarkTree & { toc?: Toc };
  /** Frontmatter keys that are not part of the collection schema. */
  meta: Record<string, unknown>;
  [key: string]: unknown;
}

export type CollectionType = "page" | "data";

/** Authentication for a remote git repository source. */
export interface GitRepositoryAuth {
  username?: string;
  /** Basic auth password (e.g. BitBucket). */
  password?: string;
  /** Token auth (GitHub / GitLab / Forgejo). Takes precedence over password. */
  token?: string;
}

/** Remote git repository source (Nuxt Content `source.repository`). */
export interface GitRepositorySource {
  url: string;
  /** Clone a specific branch. */
  branch?: string;
  /** Clone a specific tag (takes precedence over branch). */
  tag?: string;
  auth?: GitRepositoryAuth;
}

/**
 * Object source — mirrors https://content.nuxt.com/docs/collections/sources
 *  - include   (required) glob pattern relative to the source root
 *  - exclude   glob patterns to skip
 *  - prefix    page path prefix; defaults to the static part of `include`
 *              (e.g. `en/**` -> `/en`); set `'/'` to remove it
 *  - cwd       absolute root directory outside the content folder
 *  - repository remote git repo URL or { url, branch|tag, auth }
 */
export interface CollectionSourceObject {
  include: string;
  exclude?: string[];
  prefix?: string;
  cwd?: string;
  repository?: string | GitRepositorySource;
}

/** Source for a collection: a plain glob string or a detailed object. */
export type CollectionSource = string | CollectionSourceObject;

export interface CollectionDefinition<S extends z.ZodObject = z.ZodObject> {
  type: CollectionType;
  /** Glob pattern relative to the content directory, e.g. `blog/**\/*.md` */
  source: CollectionSource;
  schema?: S;
}

export interface DefinedCollection {
  type: CollectionType;
  source: CollectionSource;
  /** Full schema: built-in content fields extended with the user schema. */
  schema: z.ZodObject;
  /** Keys contributed by the user schema (become dedicated SQL columns). */
  extraKeys: string[];
}

export interface ContentConfig {
  collections: Record<string, DefinedCollection>;
}

/** One searchable chunk of a document, split by headings — mirrors
 *  Nuxt Content's `queryCollectionSearchSections` output. */
export interface SearchSection {
  /** `${path}#${headingId}` (or just path for the lead section) */
  id: string;
  title: string;
  titles: string[];
  content: string;
  level: number;
}

export type SqlOperator =
  | "="
  | "<>"
  | "!="
  | ">"
  | "<"
  | ">="
  | "<="
  | "LIKE"
  | "NOT LIKE"
  | "IN"
  | "NOT IN"
  | "IS NULL"
  | "IS NOT NULL"
  | "BETWEEN"
  | "NOT BETWEEN";
