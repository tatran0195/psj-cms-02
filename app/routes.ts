import { type RouteConfig, layout, route } from "@react-router/dev/routes";

export default [
  // Kills the stale Nuxt Studio service worker left in browsers from a
  // previous project on this origin ("No route matches /studio-sw.js").
  route("studio-sw.js", "routes/studio-sw.ts"),

  // JSON search endpoint used by the cmdk modal
  route("api/search", "routes/api.search.ts"),

  layout("routes/_layout.tsx", [
    // ":lang?" — default locale (en) is unprefixed, ja lives under /ja
    route(":lang?", "routes/home.tsx"),
    route(":lang?/blog", "routes/blog._index.tsx"),
    route(":lang?/blog/:slug", "routes/blog.$slug.tsx"),
    route(":lang?/docs/*", "routes/docs.tsx"),
    route(":lang?/api/*", "routes/api-docs.tsx"),
    route(":lang?/search", "routes/search.tsx"),
  ]),

  // Catch-all: unmatched URLs render a 404 instead of throwing.
  route("*", "routes/not-found.tsx"),
] satisfies RouteConfig;
