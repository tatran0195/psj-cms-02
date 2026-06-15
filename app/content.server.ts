/**
 * Server-only content singleton. Loads markdown from ./content into an
 * in-memory node:sqlite database on first use (cached across requests,
 * survives Vite HMR via globalThis).
 */
import path from "node:path";
import { buildContentConfig } from "../content.config";
import { createContentStorage, type ContentStorage } from "./lib/content";
import { getApiVersions } from "./lib/api-versions.server";

const globalCache = globalThis as unknown as {
  __contentStorage?: Promise<ContentStorage>;
  __contentStorageVersions?: string;
};

export async function getContentStorage(): Promise<ContentStorage> {
  const versions = await getApiVersions();
  const versionsKey = JSON.stringify(versions.map(v => v.version));

  if (globalCache.__contentStorage && globalCache.__contentStorageVersions === versionsKey) {
    return globalCache.__contentStorage;
  }

  if (globalCache.__contentStorage) {
    globalCache.__contentStorage.then(storage => storage.close()).catch(() => {});
  }

  globalCache.__contentStorageVersions = versionsKey;
  globalCache.__contentStorage = (async () => {
    const config = buildContentConfig(versions);
    return createContentStorage(
      config,
      path.join(process.cwd(), "content"),
      // File-backed by default: SQLite pages live in the OS page cache
      // (evictable under pressure) instead of pinned process memory.
      // Set CONTENT_DB=":memory:" to opt into the in-memory database.
      process.env.CONTENT_DB ?? path.join(process.cwd(), ".content.db"),
    );
  })();

  return globalCache.__contentStorage;
}

export async function queryCollection<T = Record<string, unknown>>(name: string) {
  const storage = await getContentStorage();
  return storage.queryCollection<T>(name);
}

export async function queryCollectionItemSurroundings<T extends { path?: unknown }>(
  name: string,
  itemPath: string,
  options?: { fields?: string[] },
) {
  const storage = await getContentStorage();
  return storage.queryCollectionItemSurroundings<T>(name, itemPath, options);
}

export async function queryCollectionSearchSections(name: string) {
  const storage = await getContentStorage();
  return storage.queryCollectionSearchSections(name);
}

/** Memory-safe search: FTS5 bm25 ranking inside SQLite, top-N only. */
export async function searchCollections(
  names: string[],
  query: string,
  limit = 10,
) {
  const storage = await getContentStorage();
  const results = names.flatMap((name) =>
    storage.searchCollection(name, query, limit),
  );
  // merge per-collection top-Ns: title hits first, then shorter content
  return results.slice(0, limit * names.length);
}

export async function queryCollectionNavigation(name: string, extraFields?: string[]) {
  const storage = await getContentStorage();
  return storage.queryCollectionNavigation(name, extraFields);
}
