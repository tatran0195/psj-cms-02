import { execFile } from "node:child_process";
import { mkdtemp, mkdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  buildCloneUrl,
  createContentStorage,
  defineCollection,
  defineContentConfig,
  normalizeRepository,
  repositoryCacheKey,
  resolveSource,
  z,
  type ContentStorage,
} from "../app/lib/content";

const execFileAsync = promisify(execFile);

describe("resolveSource (Nuxt Content source semantics)", () => {
  it("string sources keep the file layout (no prefix)", () => {
    const source = resolveSource("blog/**/*.md");
    expect(source).toMatchObject({ include: "blog/**/*.md", prefix: "", staticBase: "" });
  });

  it("object sources default prefix to the static include part", () => {
    // Nuxt: "if you define /en/** source, module will auto-fill prefix with /en"
    const source = resolveSource({ include: "en/**" });
    expect(source.staticBase).toBe("en/");
    expect(source.prefix).toBe("en");
  });

  it("prefix '/' removes the prefix entirely", () => {
    const source = resolveSource({ include: "en/**", prefix: "/" });
    expect(source.prefix).toBe("");
  });

  it("explicit prefix overrides the default", () => {
    const source = resolveSource({ include: "en/docs/**", prefix: "/manual" });
    expect(source.prefix).toBe("manual");
  });

  it("carries exclude, cwd and repository through", () => {
    const source = resolveSource({
      include: "**/*.md",
      exclude: ["**/index.md"],
      cwd: "/abs/path",
      repository: "https://example.com/repo",
    });
    expect(source.exclude).toEqual(["**/index.md"]);
    expect(source.cwd).toBe("/abs/path");
    expect(source.repository).toBe("https://example.com/repo");
  });
});

describe("git source helpers", () => {
  it("normalizes string repositories", () => {
    expect(normalizeRepository("https://github.com/nuxt/content")).toEqual({
      url: "https://github.com/nuxt/content",
    });
  });

  it("builds clone URLs with basic and token auth", () => {
    expect(
      buildCloneUrl({
        url: "https://bitbucket.org/user/repo",
        auth: { username: "user", password: "pass" },
      }),
    ).toBe("https://user:pass@bitbucket.org/user/repo");
    expect(
      buildCloneUrl({
        url: "https://github.com/user/repo",
        auth: { username: "user", password: "x", token: "tok" },
      }),
    ).toBe("https://user:tok@github.com/user/repo"); // token wins
    expect(buildCloneUrl({ url: "https://github.com/u/r" })).toBe(
      "https://github.com/u/r",
    );
  });

  it("cache keys differ per url/ref but not per auth", () => {
    const a = repositoryCacheKey({ url: "https://x.com/r", branch: "main" });
    const b = repositoryCacheKey({ url: "https://x.com/r", branch: "dev" });
    const c = repositoryCacheKey({ url: "https://x.com/r", tag: "v1" });
    const d = repositoryCacheKey({
      url: "https://x.com/r",
      branch: "main",
      auth: { token: "secret" },
    });
    expect(new Set([a, b, c]).size).toBe(3);
    expect(d).toBe(a);
  });
});

describe("exclude / cwd / data formats (filesystem)", () => {
  let dir: string;
  let externalDir: string;
  let storage: ContentStorage;

  beforeAll(async () => {
    dir = await mkdtemp(path.join(tmpdir(), "content-src-"));
    externalDir = await mkdtemp(path.join(tmpdir(), "content-ext-"));

    await mkdir(path.join(dir, "docs"), { recursive: true });
    await writeFile(path.join(dir, "docs/index.md"), "---\ntitle: Index\n---\n\n# Index\n");
    await writeFile(path.join(dir, "docs/keep.md"), "---\ntitle: Keep\n---\n\n# Keep\n");
    await writeFile(path.join(dir, "docs/skip.md"), "---\ntitle: Skip\n---\n\n# Skip\n");
    await writeFile(path.join(dir, "docs/draft-x.md"), "---\ntitle: Draft\n---\n\n# D\n");

    // data files (yml + json + yaml array)
    await mkdir(path.join(dir, "data"), { recursive: true });
    await writeFile(
      path.join(dir, "data/authors.yml"),
      "title: Authors\npeople:\n  - name: Alice\n    role: admin\n  - name: Bob\n",
    );
    await writeFile(
      path.join(dir, "data/settings.json"),
      JSON.stringify({ title: "Settings", theme: "dark", flags: { beta: true } }),
    );
    await writeFile(path.join(dir, "data/tags.yaml"), "- alpha\n- beta\n");

    // external dir for cwd test
    await mkdir(path.join(externalDir, "manual"), { recursive: true });
    await writeFile(
      path.join(externalDir, "manual/guide.md"),
      "---\ntitle: External Guide\n---\n\n# External Guide\n",
    );

    storage = await createContentStorage(
      defineContentConfig({
        collections: {
          docs: defineCollection({
            type: "page",
            source: {
              include: "docs/**/*.md",
              exclude: ["docs/skip.md", "docs/draft-*.md"],
              prefix: "/",
            },
          }),
          authors: defineCollection({
            type: "data",
            source: "data/**/*.{yml,yaml,json}",
            schema: z.object({
              title: z.string().default(""),
              people: z.array(z.object({ name: z.string(), role: z.string().optional() })).default([]),
              theme: z.string().default(""),
              flags: z.record(z.string(), z.any()).default({}),
            }),
          }),
          external: defineCollection({
            type: "page",
            source: { include: "manual/**/*.md", cwd: externalDir, prefix: "/" },
          }),
        },
      }),
      dir,
    );
  });

  afterAll(async () => {
    storage.close();
    await rm(dir, { recursive: true, force: true });
    await rm(externalDir, { recursive: true, force: true });
  });

  it("exclude patterns filter files (exact + wildcard)", async () => {
    const docs = await storage.queryCollection("docs").all();
    const titles = docs.map((d) => d.title).sort();
    expect(titles).toEqual(["Index", "Keep"]);
  });

  it("prefix '/' strips the static base from paths entirely", async () => {
    // include "docs/**" + prefix "/" -> docs/keep.md becomes /keep
    const doc = await storage.queryCollection("docs").path("/keep").first();
    expect(doc).not.toBeNull();
    expect(await storage.queryCollection("docs").path("/docs/keep").first()).toBeNull();
  });

  it("loads YAML data files with typed fields", async () => {
    const authors = await storage
      .queryCollection<{ people: { name: string }[] }>("authors")
      .where("stem", "=", "data/authors")
      .first();
    expect(authors!.people.map((p) => p.name)).toEqual(["Alice", "Bob"]);
  });

  it("loads JSON data files with nested objects", async () => {
    const settings = await storage
      .queryCollection<{ theme: string; flags: { beta: boolean } }>("authors")
      .where("stem", "=", "data/settings")
      .first();
    expect(settings!.theme).toBe("dark");
    expect(settings!.flags).toEqual({ beta: true });
  });

  it("wraps YAML top-level arrays under meta", async () => {
    const tags = await storage
      .queryCollection<{ meta: { body?: unknown } }>("authors")
      .where("stem", "=", "data/tags")
      .first();
    expect(tags).not.toBeNull();
    expect((tags!.meta as { body: string[] }).body).toEqual(["alpha", "beta"]);
  });

  it("cwd sources read from outside the content directory", async () => {
    // include "manual/**" + prefix "/" -> manual/guide.md becomes /guide
    const guide = await storage.queryCollection("external").path("/guide").first();
    expect(guide).not.toBeNull();
    expect(guide!.title).toBe("External Guide");
  });
});

describe("repository source (local git remote, no network)", () => {
  let remoteDir: string;
  let workDir: string;
  let cacheBase: string;
  let storage: ContentStorage | undefined;

  const git = (cwd: string, ...args: string[]) =>
    execFileAsync("git", args, {
      cwd,
      env: {
        ...process.env,
        GIT_AUTHOR_NAME: "t",
        GIT_AUTHOR_EMAIL: "t@t",
        GIT_COMMITTER_NAME: "t",
        GIT_COMMITTER_EMAIL: "t@t",
      },
    });

  beforeAll(async () => {
    remoteDir = await mkdtemp(path.join(tmpdir(), "content-remote-"));
    workDir = await mkdtemp(path.join(tmpdir(), "content-work-"));
    cacheBase = await mkdtemp(path.join(tmpdir(), "content-gitcache-"));

    // build a "remote" repo: main branch + v1 tag with different content
    await git(remoteDir, "init", "-b", "main");
    await mkdir(path.join(remoteDir, "docs/content"), { recursive: true });
    await writeFile(
      path.join(remoteDir, "docs/content/intro.md"),
      "---\ntitle: Remote Intro v1\n---\n\n# Remote Intro v1\n",
    );
    await git(remoteDir, "add", ".");
    await git(remoteDir, "commit", "-m", "v1");
    await git(remoteDir, "tag", "v1");
    await writeFile(
      path.join(remoteDir, "docs/content/intro.md"),
      "---\ntitle: Remote Intro main\n---\n\n# Remote Intro main\n",
    );
    await git(remoteDir, "add", ".");
    await git(remoteDir, "commit", "-m", "main update");
  });

  afterAll(async () => {
    storage?.close();
    await rm(remoteDir, { recursive: true, force: true });
    await rm(workDir, { recursive: true, force: true });
    await rm(cacheBase, { recursive: true, force: true });
    await rm(path.join(process.cwd(), ".content-git"), { recursive: true, force: true });
  });

  it("clones a repository source and loads its content", async () => {
    storage = await createContentStorage(
      defineContentConfig({
        collections: {
          remote: defineCollection({
            type: "page",
            source: {
              repository: remoteDir, // local path works as a git remote
              include: "docs/content/**/*.md",
              prefix: "/",
            },
          }),
        },
      }),
      workDir,
    );
    // include "docs/content/**" + prefix "/" -> intro.md becomes /intro
    const doc = await storage.queryCollection("remote").path("/intro").first();
    expect(doc).not.toBeNull();
    expect(doc!.title).toBe("Remote Intro main");
    storage.close();
    storage = undefined;
  });

  it("clones by tag", async () => {
    storage = await createContentStorage(
      defineContentConfig({
        collections: {
          remote_v1: defineCollection({
            type: "page",
            source: {
              repository: { url: remoteDir, tag: "v1" },
              include: "docs/content/**/*.md",
              prefix: "/",
            },
          }),
        },
      }),
      workDir,
    );
    const doc = await storage.queryCollection("remote_v1").path("/intro").first();
    expect(doc).not.toBeNull();
    expect(doc!.title).toBe("Remote Intro v1");
    storage.close();
    storage = undefined;
  });

  it("fails with a clear (credential-scrubbed) error for bad repos", async () => {
    await expect(
      createContentStorage(
        defineContentConfig({
          collections: {
            broken: defineCollection({
              type: "page",
              source: {
                repository: {
                  url: path.join(remoteDir, "does-not-exist"),
                  auth: { username: "u", token: "supersecret" },
                },
                include: "**/*.md",
              },
            }),
          },
        }),
        workDir,
      ),
    ).rejects.toThrow(/Failed to clone content repository(?!.*supersecret)/s);
  });
});
