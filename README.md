# rr7-content

React Router 7 (framework mode, scaffolded with `create-react-router`) with the
core of **[@nuxt/content](https://github.com/nuxt/content) v3** ported to React.

**Requires Node >= 22.5** (for the built-in `node:sqlite` module).

## What was ported (and what was deliberately removed)

| Nuxt Content v3 | This port |
| --- | --- |
| `defineContentConfig` / `defineCollection` | same API — `content.config.ts` |
| zod **or** valibot via standard-schema wide adapter | **fixed to `zod@4.3.6`** (exact pin) |
| db0 wide adapter (better-sqlite3 / bun / postgres / libsql / d1) | **fixed to `node:sqlite`** — zero native deps |
| markdown → minimark AST (`[tag, props, ...children]` tuples) | same tuple format, via **[comark](https://github.com/comarkdown/comark)** (Components in Markdown — the successor of MDC, by the same ecosystem) |
| MDC component syntax (`::callout`, `:badge{...}`, `[span]{.class}`) | full support via comark — mapped to React components (`app/components/content.tsx`) |
| — (fumadocs feature) **MDX syntax** in `.mdx` files | `app/lib/content/mdx.ts`: JSX block/inline/self-closing components with markdown children, expression props (`count={3}`, `tags={["a"]}` — literal-evaluated, never executed), import/export stripping (recorded in `meta.mdxEsm`), `{/* comments */}`, custom heading ids `[#slug]`, codeblock meta (` ```ts title="..." ` → `<pre title>`), `<include>./file.mdx</include>` |
| `queryCollectionNavigation` | same — nested nav tree from path/stem, with extra fields |
| title/description inference, numeric-prefix path mapping (`1.foo.md` → `/foo`), `index.md` → dir root | same |
| heading slug ids + TOC generation (depth 2/3) | same |
| `queryCollection().where/andWhere/orWhere/path/order/select/limit/skip/all/first/count` | same fluent API, parameterized SQL, operator & identifier allow-lists |
| `queryCollectionItemSurroundings` | same (prev/next by stem order) |
| `queryCollectionSearchSections` | same — pages split at headings with breadcrumb titles; sections are indexed in **SQLite FTS5 (trigram + bm25)** at load time. `searchCollection()` ranks inside SQLite and returns only top-N — O(limit) memory, verified with 10k docs under a 128 MB heap |
| i18n via per-locale collections (`source: { include, prefix }`) | same pattern — `blog_en`/`blog_ja`, locale dir stripped from paths, app router owns the `/ja` URL prefix |
| [Collection sources](https://content.nuxt.com/docs/collections/sources) | full: `include` (glob + `{a,b}` braces), `exclude` globs, `prefix` (auto-derived from static include part — `en/**` → `/en`; `'/'` clears it; explicit override), `cwd` (absolute roots outside the content dir), `repository` (remote git: URL string or `{ url, branch \| tag, auth: { username, password \| token } }`) |
| `data` collections with YAML / JSON | ✅ `*.yml` / `*.yaml` / `*.json` parsed into typed columns; top-level arrays land in `meta.body` |
| Vue `<ContentRenderer>` | React `<ContentRenderer>` wrapping `@comark/react`'s renderer (per-tag overrides, data bindings) |
| Nuxt module glue, Studio, LLMs/llms.txt, hot reload of content | not ported (out of scope) |

## Layout

```
content.config.ts            per-locale collections + zod schemas
content/en/{blog,docs}/      English markdown
content/ja/{blog,docs}/      Japanese markdown
app/lib/content/
  collection.ts              defineCollection / defineContentConfig (zod-fixed)
  parser.ts                  comark parse -> minimark AST, TOC, path/title inference
  mdx.ts                     fumadocs-style MDX: JSX->MDC compile, ESM strip,
                             [#slug] ids, code meta, <include> resolution
  database.ts                node:sqlite storage (typed columns per zod schema)
  query.ts                   fluent SQL query builder
  loader.ts                  source resolution (include/exclude/prefix/cwd/
                             repository) -> parse (md/mdx/yml/json) ->
                             zod validate -> sqlite
  git.ts                     remote repository sources: shallow cached clones,
                             branch/tag checkout, basic/token auth (scrubbed
                             from errors), CONTENT_REFRESH=1 to re-clone
  search.ts                  search sections + ranking (search-index port)
  navigation.ts              queryCollectionNavigation port (nested nav tree)
  renderer.tsx               React <ContentRenderer> (wraps @comark/react)
app/components/content.tsx   MDC/Comark components usable in markdown
                             (::callout, :badge — like ~/components/content)
app/components/search-modal.tsx  cmdk command-palette search (Ctrl/Cmd+K,
                             debounced /api/search, keyboard navigation)
app/lib/i18n.ts              en/ja locales, URL prefixing, UI strings
app/content.server.ts        server-only singleton (cached across requests/HMR)
app/routes/
  _layout.tsx                nav + search box + locale switcher
  home.tsx                   localized landing page  (/ and /ja)
  blog._index.tsx            list (draft filter, order, select)
  blog.$slug.tsx             detail (path lookup, TOC, prev/next, 404)
  docs.tsx                   splat docs route with sidebar (/docs/*)
  search.tsx                 cross-collection search page (?q=…)
  api.search.ts              JSON search endpoint (cmdk modal backend)
  studio-sw.ts               self-destroying SW for stale /studio-sw.js
  not-found.tsx              catch-all 404
tests/                       133 vitest tests
```

## Drafts

`draft: true` in frontmatter is a **built-in field on every collection**
(blog, docs, api, data — no schema declaration needed). Draft documents:

- are excluded from the FTS search index at load time (never searchable)
- are hidden from navigation trees, doc sidebars and API index listings
- are skipped by prev/next surroundings
- 404 on their page routes (blog/docs/api)
- remain queryable via `queryCollection()` for preview-style routes

## URL options

`app/lib/site.config.ts` controls URL shape (both default **true**):

- `alwaysShowLocale` — every URL carries the locale (`/en/blog`, `/ja/blog`);
  bare `/blog` 302-redirects to `/en/blog`. Set `false` for the legacy
  Nuxt-style unprefixed default locale.
- `alwaysShowVersion` — API URLs always carry the version
  (`/en/api/5.1.0/...`); unversioned `/api/...` redirects to the latest.
  Set `false` to serve the latest unversioned.

## Search filtering

Search accepts `scope=all|blog|docs|api` and `v=<api version>` on both
`/search` (filter pills + version dropdown) and `/api/search` (JSON).
`searchScoped()` round-robins families in `all` mode and tags every hit
with its scope/version for badges + correctly versioned links. The cmdk
modal adds scope tabs (Tab key cycles), a version picker, query
highlighting, and recent searches (localStorage).

## URLs

| en (default, unprefixed) | ja |
| --- | --- |
| `/` | `/ja` |
| `/blog`, `/blog/hello-world` | `/ja/blog`, `/ja/blog/hello-world` |
| `/docs`, `/docs/getting-started` | `/ja/docs`, `/ja/docs/getting-started` |
| `/api`, `/api/psj-utility/psj-utility_cleardraw` | `/ja/api`, `/ja/api/...` |
| `/search?q=sqlite` | `/ja/search?q=クエリ` |

`/api` is the **PSJ API reference** — 546 functions per locale pulled at
load time from the remote repository
[`tatran0195/psjnext`](https://github.com/tatran0195/psjnext) via the
`source.repository` feature: per-locale collections, `exclude` for
non-content payloads, shared `/api` prefix, FTS-indexed and searchable.
Frontmatter keys that collide with built-in fields (the repo uses
`id: JPT-...`) are preserved under `meta` instead of clobbering the
document primary key.

**API versioning** (`app/lib/api-versions.ts`): each product version
maps to a git branch/tag — one collection per (version, locale), e.g.
`api_5_1_0_en`. The latest version serves the unversioned `/api/...`
URLs; older ones live at `/api/<version>/...` with a version switcher
and an "older version" banner. Adding `release/5.2.0` is one line in
`API_VERSIONS`. Search indexes the latest version only.

**Branch freshness**: every load compares the cached clone's HEAD with
the remote (`git ls-remote`, ~250 ms) and shallow-updates when the
branch moved — new commits appear on next server start without manual
cache busting. Tags are treated as immutable. `CONTENT_GIT_OFFLINE=1`
skips the check (air-gapped/CI); `CONTENT_REFRESH=1` forces a re-clone.
| `/api/search?q=…&locale=en` (JSON) | `/api/search?q=…&locale=ja` (JSON) |

Press **Ctrl/Cmd+K** anywhere (or click the nav search button) to open the
cmdk-powered search modal — debounced server-side ranking, arrow-key
navigation, Enter to jump (anchors included), Esc to close.

**Note:** Node **>= 22.5** is required (`node:sqlite`). Running the dev
server with an older Node fails at import time with
`No such built-in module: node:sqlite` — which surfaces on data routes
like search. `npm run dev` now pre-checks this (`predev`).

## About /studio-sw.js

If your browser previously ran Nuxt Studio on this origin, its service
worker keeps requesting `/studio-sw.js`. This app serves a
self-destroying worker at that path: the next poll succeeds, the worker
unregisters itself, and controlled tabs reload clean.

## Usage

```ts
// loader (server-side)
const posts = await (await queryCollection("blog"))
  .where("draft", "=", false)
  .order("date", "DESC")
  .select("path", "title", "description")
  .all();
```

```tsx
<ContentRenderer value={post} components={{ p: MyParagraph }} />
```

## Commands

```bash
npm run dev        # dev server  (http://localhost:5173)
npm test           # vitest — 24 tests
npm run typecheck  # react-router typegen && tsc
npm run build      # production build
npm run start      # serve ./build/server/index.js
```

Note: documents are loaded on first query into a **file-backed** SQLite DB
(`.content.db`, WAL + capped 16 MB page cache + mmap) and cached; restart the
server to pick up content changes. Set `CONTENT_DB=":memory:"` to use an
in-memory DB instead (small sites only).

## Memory / scale (10k-document stress test)

`scripts/stress.ts` generates N realistic docs and measures each phase:

```bash
SIZE_FACTOR=8 node --max-old-space-size=128 --expose-gc --import tsx scripts/stress.ts 10000 all
```

10k docs (~28 KB markdown each) under a 128 MB heap: load streams one doc
at a time (heap stays ~12 MB), search runs as FTS5 `MATCH` + `bm25` inside
SQLite returning only top-N rows, surroundings are three O(1) indexed
queries. Before the fix, `queryCollectionSearchSections` materialized every
parsed body + all sections in JS (~800 MB+ RSS at 10k docs → OOM).
