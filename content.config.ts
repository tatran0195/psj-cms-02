import { defineCollection, defineContentConfig, z } from "./app/lib/content";
import {
  apiCollectionName,
  type ApiVersion,
} from "./app/lib/api-versions";

/**
 * Per-locale collections — the i18n pattern recommended by Nuxt Content
 * v3: one collection per locale, with `include` scoped to the locale
 * directory. The fixed part of the glob ("en/blog/") is stripped from
 * route paths and replaced by `prefix`, so both locales share the same
 * document paths (/blog/..., /docs/...) and the app router owns the
 * /ja URL prefix.
 */
// `draft` is now a built-in field on every collection (see
// app/lib/content/collection.ts) — no need to declare it per schema.
const blogSchema = z.object({
  date: z.string().default(""),
  tags: z.array(z.string()).default([]),
});

const docsSchema = z.object({
  order: z.number().default(0),
});

function blogCollection(locale: string) {
  return defineCollection({
    type: "page",
    source: { include: `${locale}/blog/**/*.{md,mdx}`, prefix: "blog" },
    schema: blogSchema,
  });
}

function docsCollection(locale: string) {
  return defineCollection({
    type: "page",
    source: { include: `${locale}/docs/**/*.{md,mdx}`, prefix: "docs" },
    schema: docsSchema,
  });
}

/**
 * PSJ API reference — external content pulled from a remote git
 * repository (https://github.com/tatran0195/psjnext). One collection
 * per (version, locale) pair; versions/branches are declared in
 * app/lib/api-versions.ts. The repo ships en/ + ja/ trees of API docs
 * whose frontmatter carries the function id (`id: JPT-ClearDraw`),
 * author and description (`authorURL` in macro/psj-command,
 * `author_url` in psj-gui/psj-utility — both modeled). Reserved
 * frontmatter keys (like `id`) are kept in `meta` — the document
 * primary key stays ours.
 *
 * Branch freshness: on each load, the remote HEAD is compared with the
 * cached clone (one ls-remote) and the clone is updated when the
 * branch moved. CONTENT_GIT_OFFLINE=1 skips the check;
 * CONTENT_REFRESH=1 forces a re-clone.
 */
const apiSchema = z.object({
  author: z.string().default(""),
  author_url: z.string().default(""),
  authorURL: z.string().default(""),
});

function apiCollection(version: ApiVersion, locale: string) {
  return defineCollection({
    type: "page",
    source: {
      repository: {
        url: "https://github.com/tatran0195/psjnext",
        ...(version.tag ? { tag: version.tag } : { branch: version.branch }),
      },
      include: `${locale}/**/*.md`,
      // skip non-content payloads shipped in the repo
      exclude: [`${locale}/index.mdx`, `${locale}/**/*.zip`, `${locale}/**/*.dat`],
      prefix: "api",
    },
    schema: apiSchema,
  });
}

export function buildContentConfig(apiVersions: ApiVersion[]) {
  const apiCollections = Object.fromEntries(
    apiVersions.flatMap((version) =>
      ["en", "ja"].map((locale) => [
        apiCollectionName(version.version, locale),
        apiCollection(version, locale),
      ]),
    ),
  );

  return defineContentConfig({
    collections: {
      blog_en: blogCollection("en"),
      blog_ja: blogCollection("ja"),
      docs_en: docsCollection("en"),
      docs_ja: docsCollection("ja"),
      ...apiCollections,
    },
  });
}
