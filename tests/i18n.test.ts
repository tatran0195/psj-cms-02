import { mkdtemp, mkdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  createContentStorage,
  defineCollection,
  defineContentConfig,
  z,
  type ContentStorage,
} from "../app/lib/content";
import {
  collectionFor,
  localeFromParam,
  localizePath,
  splitLocalePath,
  t,
} from "../app/lib/i18n";

describe("i18n helpers", () => {
  it("resolves locales from the optional :lang? param (alwaysShowLocale on)", () => {
    // with alwaysShowLocale (default true) bare URLs redirect to /en/...
    expect(localeFromParam(undefined)).toBe("redirect");
    expect(localeFromParam("ja")).toBe("ja");
    expect(localeFromParam("en")).toBe("en"); // explicit default locale is canonical
    expect(localeFromParam("fr")).toBeNull();
    expect(localeFromParam("blog")).toBeNull(); // not swallowed as a locale
  });

  it("maps collections and paths per locale (locale always in URL)", () => {
    expect(collectionFor("blog", "ja")).toBe("blog_ja");
    expect(localizePath("/blog", "en")).toBe("/en/blog");
    expect(localizePath("/blog", "ja")).toBe("/ja/blog");
    expect(localizePath("/", "ja")).toBe("/ja");
    expect(localizePath("/", "en")).toBe("/en");
  });

  it("splits locale prefixes from pathnames", () => {
    expect(splitLocalePath("/ja/docs/querying")).toEqual(["ja", "/docs/querying"]);
    expect(splitLocalePath("/ja")).toEqual(["ja", "/"]);
    expect(splitLocalePath("/docs")).toEqual(["en", "/docs"]);
    expect(splitLocalePath("/javascript-tips")).toEqual(["en", "/javascript-tips"]);
  });

  it("provides translations with en fallback", () => {
    expect(t("ja", "docs")).toBe("ドキュメント");
    expect(t("en", "docs")).toBe("Docs");
  });
});

describe("per-locale collections (include source strips locale dir)", () => {
  let dir: string;
  let storage: ContentStorage;

  const config = defineContentConfig({
    collections: {
      docs_en: defineCollection({
        type: "page",
        source: { include: "en/docs/**/*.md", prefix: "docs" },
        schema: z.object({ order: z.number().default(0) }),
      }),
      docs_ja: defineCollection({
        type: "page",
        source: { include: "ja/docs/**/*.md", prefix: "docs" },
        schema: z.object({ order: z.number().default(0) }),
      }),
      // custom prefix variant: stripped base replaced by another prefix
      docs_ja_prefixed: defineCollection({
        type: "page",
        source: { include: "ja/docs/**/*.md", prefix: "japanese" },
        schema: z.object({ order: z.number().default(0) }),
      }),
    },
  });

  beforeAll(async () => {
    dir = await mkdtemp(path.join(tmpdir(), "content-i18n-"));
    await mkdir(path.join(dir, "en/docs"), { recursive: true });
    await mkdir(path.join(dir, "ja/docs"), { recursive: true });
    await writeFile(
      path.join(dir, "en/docs/index.md"),
      `---\ntitle: Documentation\n---\n\n# Documentation\n`,
    );
    await writeFile(
      path.join(dir, "en/docs/1.getting-started.md"),
      `---\ntitle: Getting Started\norder: 1\n---\n\n# Getting Started\n`,
    );
    await writeFile(
      path.join(dir, "ja/docs/index.md"),
      `---\ntitle: ドキュメント\n---\n\n# ドキュメント\n`,
    );
    await writeFile(
      path.join(dir, "ja/docs/1.getting-started.md"),
      `---\ntitle: はじめに\norder: 1\n---\n\n# はじめに\n`,
    );
    storage = await createContentStorage(config, dir);
  });

  afterAll(async () => {
    storage.close();
    await rm(dir, { recursive: true, force: true });
  });

  it("locale dirs are stripped: both locales share the same paths", async () => {
    const en = await storage.queryCollection("docs_en").path("/docs/getting-started").first();
    const ja = await storage.queryCollection("docs_ja").path("/docs/getting-started").first();
    expect(en!.title).toBe("Getting Started");
    expect(ja!.title).toBe("はじめに");
    expect(en!.path).toBe(ja!.path);
  });

  it("index.md maps to /docs in every locale", async () => {
    const ja = await storage.queryCollection("docs_ja").path("/docs").first();
    expect(ja!.title).toBe("ドキュメント");
  });

  it("collections are isolated per locale", async () => {
    expect(await storage.queryCollection("docs_en").count()).toBe(2);
    expect(await storage.queryCollection("docs_ja").count()).toBe(2);
  });

  it("supports an explicit prefix after stripping", async () => {
    const doc = await storage
      .queryCollection("docs_ja_prefixed")
      .path("/japanese/getting-started")
      .first();
    expect(doc).not.toBeNull();
    expect(doc!.title).toBe("はじめに");
  });

  it("search sections work per locale", async () => {
    const sections = await storage.queryCollectionSearchSections("docs_ja");
    expect(sections.some((s) => s.title === "はじめに")).toBe(true);
  });
});

describe("urlOptions legacy mode (alwaysShowLocale/Version = false)", () => {
  it("restores Nuxt-style unprefixed default locale and unversioned latest", async () => {
    const { urlOptions } = await import("../app/lib/site.config");
    const { localeFromParam, localizePath } = await import("../app/lib/i18n");
    const { parseApiSplat, versionedPath } = await import(
      "../app/lib/api-versions"
    );
    const MOCK_VERSIONS = [{ version: "5.1.0" }, { version: "5.2.0", latest: true }];
    const LATEST_API_VERSION = MOCK_VERSIONS[1];

    const saved = { ...urlOptions };
    try {
      urlOptions.alwaysShowLocale = false;
      urlOptions.alwaysShowVersion = false;

      expect(localeFromParam(undefined)).toBe("en"); // bare URL = default locale
      expect(localeFromParam("en")).toBe("redirect"); // /en/... redirects to bare
      expect(localizePath("/blog", "en")).toBe("/blog");
      expect(localizePath("/blog", "ja")).toBe("/ja/blog");

      const [latest, rest] = parseApiSplat("psj-utility/x", MOCK_VERSIONS);
      expect((latest as { version: string }).version).toBe(LATEST_API_VERSION.version);
      expect(rest).toBe("psj-utility/x");
      expect(versionedPath("/api/x", LATEST_API_VERSION, LATEST_API_VERSION)).toBe("/api/x");
    } finally {
      Object.assign(urlOptions, saved);
    }
  });
});
