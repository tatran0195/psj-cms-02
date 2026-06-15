/**
 * PSJ API version registry — pure data, safe to import from routes
 * (client bundles) and from content.config.ts (server).
 */
import { urlOptions } from "./site.config";

export interface ApiVersion {
  /** display + URL segment, e.g. "5.1.0" */
  version: string;
  /** git ref holding this version's content */
  branch?: string;
  tag?: string;
  latest?: boolean;
}

const VERSION_SEGMENT = /^\d+\.\d+(\.\d+)?$/;

/** "5.1.0" -> "5_1_0" (SQL-safe collection name segment). */
export function versionSlug(version: string): string {
  return version.replace(/[^a-zA-Z0-9]+/g, "_");
}

/** Collection name for a version + locale: api_5_1_0_en */
export function apiCollectionName(version: string, locale: string): string {
  return `api_${versionSlug(version)}_${locale}`;
}

export function isKnownVersion(segment: string, versions: ApiVersion[]): boolean {
  return versions.some((v) => v.version === segment);
}

export function getLatestApiVersion(versions: ApiVersion[]): ApiVersion | undefined {
  return versions.find((v) => v.latest) ?? versions[versions.length - 1];
}

/**
 * Split a /api/* splat into [version | "redirect" | null, rest-of-path].
 *  - "5.1.0/psj-utility/x" -> [v5.1.0, "psj-utility/x"]
 *  - "9.9.9/..."           -> [null, ...]        (unknown version: 404)
 *  - "psj-utility/x"       -> with alwaysShowVersion: ["redirect", splat]
 *                             otherwise: [latest, splat]
 */
export function parseApiSplat(
  splat: string,
  versions: ApiVersion[],
): [ApiVersion | null | "redirect", string] {
  const [first, ...rest] = splat.split("/").filter(Boolean);
  if (first && VERSION_SEGMENT.test(first)) {
    const found = versions.find((v) => v.version === first);
    return found ? [found, rest.join("/")] : [null, rest.join("/")];
  }
  if (urlOptions.alwaysShowVersion) return ["redirect", splat];
  const latest = getLatestApiVersion(versions);
  return [latest ?? null, splat];
}

/**
 * Turn a stored document path (/api/...) into the public URL for a
 * version. With alwaysShowVersion every version is explicit
 * (/api/5.1.0/...); otherwise the latest stays unversioned.
 */
export function versionedPath(docPath: string, version: ApiVersion, latestVersion: ApiVersion): string {
  if (!urlOptions.alwaysShowVersion && version.version === latestVersion.version) {
    return docPath;
  }
  return docPath.replace(/^\/api(\/|$)/, `/api/${version.version}$1`);
}
