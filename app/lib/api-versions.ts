/**
 * PSJ API version registry — pure data, safe to import from routes
 * (client bundles) and from content.config.ts (server).
 *
 * Each entry maps a product version to the git branch (or tag) that
 * holds its content. The `latest` version is served at the unversioned
 * /api/... URLs; older versions live under /api/<version>/...
 *
 * Adding a release is one line here — collections, routes, search and
 * the version switcher pick it up automatically.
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

export const API_VERSIONS: ApiVersion[] = [
  { version: "5.1.0", branch: "release/5.1.0", latest: false },
  { version: "5.2.0", branch: "release/5.2.0", latest: true  },
];

export const LATEST_API_VERSION: ApiVersion =
  API_VERSIONS.find((v) => v.latest) ?? API_VERSIONS[API_VERSIONS.length - 1];

const VERSION_SEGMENT = /^\d+\.\d+(\.\d+)?$/;

/** "5.1.0" -> "5_1_0" (SQL-safe collection name segment). */
export function versionSlug(version: string): string {
  return version.replace(/[^a-zA-Z0-9]+/g, "_");
}

/** Collection name for a version + locale: api_5_1_0_en */
export function apiCollectionName(version: string, locale: string): string {
  return `api_${versionSlug(version)}_${locale}`;
}

export function isKnownVersion(segment: string): boolean {
  return API_VERSIONS.some((v) => v.version === segment);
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
): [ApiVersion | null | "redirect", string] {
  const [first, ...rest] = splat.split("/").filter(Boolean);
  if (first && VERSION_SEGMENT.test(first)) {
    const found = API_VERSIONS.find((v) => v.version === first);
    return found ? [found, rest.join("/")] : [null, rest.join("/")];
  }
  if (urlOptions.alwaysShowVersion) return ["redirect", splat];
  return [LATEST_API_VERSION, splat];
}

/**
 * Turn a stored document path (/api/...) into the public URL for a
 * version. With alwaysShowVersion every version is explicit
 * (/api/5.1.0/...); otherwise the latest stays unversioned.
 */
export function versionedPath(docPath: string, version: ApiVersion): string {
  if (!urlOptions.alwaysShowVersion && version.version === LATEST_API_VERSION.version) {
    return docPath;
  }
  return docPath.replace(/^\/api(\/|$)/, `/api/${version.version}$1`);
}
