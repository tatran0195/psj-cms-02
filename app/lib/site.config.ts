/**
 * Site URL options — pure data, safe for client and server imports.
 *
 * alwaysShowLocale  (default true)
 *   true:  every URL carries the locale: /en/blog, /ja/blog.
 *          Bare URLs (/blog) 302-redirect to the default locale.
 *   false: legacy mode — default locale is unprefixed (/blog),
 *          /en/... redirects to the bare path.
 *
 * alwaysShowVersion (default true)
 *   true:  API URLs always carry the version: /en/api/5.1.0/...
 *          Unversioned /api/... redirects to the latest version.
 *   false: legacy mode — latest is unversioned, old versions keep
 *          their /api/<version>/... prefix.
 */
export interface UrlOptions {
  alwaysShowLocale: boolean;
  alwaysShowVersion: boolean;
}

export const urlOptions: UrlOptions = {
  alwaysShowLocale: true,
  alwaysShowVersion: true,
};
