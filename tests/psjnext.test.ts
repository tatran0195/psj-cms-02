/**
 * Validates loading the psjnext-style API content: frontmatter that
 * collides with built-in fields (`id:`), author metadata, ## sections,
 * and per-locale repository collections (here simulated with a local
 * git remote so CI needs no network).
 */
import { execFile } from "node:child_process";
import { mkdtemp, mkdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  createContentStorage,
  defineCollection,
  defineContentConfig,
  parseMarkdown,
  z,
  type ContentStorage,
} from "../app/lib/content";

const execFileAsync = promisify(execFile);

const API_DOC = `---
id: JPT-ClearDraw
title: JPT.ClearDraw()
author: TechnoStar Co., Ltd.
author_url: https://www.e-technostar.com/
description: Clear all the drawings in Main Window
---

## Description

Clear all the drawings in Main Window.

## Syntax

\`\`\`psj
JPT.ClearDraw()
\`\`\`

## Return Code

- A _Boolean_ specifying Succeeded or Failed.
`;

describe("reserved frontmatter keys (psjnext id: collision)", () => {
  it("frontmatter id cannot override the document primary key", async () => {
    const doc = await parseMarkdown(API_DOC, {
      id: "api_en/en/psj-utility/PSJ-Utility_ClearDraw.md",
      stem: "api/psj-utility/PSJ-Utility_ClearDraw",
      extension: "md",
    });
    expect(doc.id).toBe("api_en/en/psj-utility/PSJ-Utility_ClearDraw.md");
    expect(doc.path).toBe("/api/psj-utility/psj-utility_cleardraw");
    // the original frontmatter id is preserved in meta
    expect((doc.meta as { id?: string }).id).toBe("JPT-ClearDraw");
    expect(doc.title).toBe("JPT.ClearDraw()");
    expect(doc.author).toBe("TechnoStar Co., Ltd.");
  });

  it("reserved path/body/stem keys are also protected", async () => {
    const doc = await parseMarkdown(
      `---\npath: /evil\nstem: evil\nbody: evil\nextension: exe\n---\n\ntext`,
      { id: "x.md", stem: "safe", extension: "md" },
    );
    expect(doc.path).toBe("/safe");
    expect(doc.stem).toBe("safe");
    expect(doc.extension).toBe("md");
    expect((doc.body as { type: string }).type).toBe("minimark");
    expect(doc.meta).toMatchObject({ path: "/evil", stem: "evil", body: "evil" });
  });
});

describe("psjnext-shaped repository collections (local git remote)", () => {
  let remoteDir: string;
  let workDir: string;
  let storage: ContentStorage;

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
    remoteDir = await mkdtemp(path.join(tmpdir(), "psjnext-remote-"));
    workDir = await mkdtemp(path.join(tmpdir(), "psjnext-work-"));

    await git(remoteDir, "init", "-b", "release/5.1.0");
    for (const locale of ["en", "ja"]) {
      await mkdir(path.join(remoteDir, locale, "psj-utility"), { recursive: true });
      await writeFile(path.join(remoteDir, locale, "psj-utility/ClearDraw.md"), API_DOC);
      await writeFile(
        path.join(remoteDir, locale, "psj-utility/meta.json"),
        JSON.stringify({ title: "PSJ Utility", icon: "Component" }),
      );
      await writeFile(path.join(remoteDir, locale, "index.mdx"), "---\ntitle: X\n---\n\nx");
      await writeFile(path.join(remoteDir, locale, "payload.dat"), "binary-ish");
    }
    await git(remoteDir, "add", ".");
    await git(remoteDir, "commit", "-m", "api docs");

    const apiSchema = z.object({
      author: z.string().default(""),
      author_url: z.string().default(""),
    });
    storage = await createContentStorage(
      defineContentConfig({
        collections: {
          api_en: defineCollection({
            type: "page",
            source: {
              repository: { url: remoteDir, branch: "release/5.1.0" },
              include: "en/**/*.md",
              exclude: ["en/index.mdx", "en/**/*.dat"],
              prefix: "api",
            },
            schema: apiSchema,
          }),
          api_ja: defineCollection({
            type: "page",
            source: {
              repository: { url: remoteDir, branch: "release/5.1.0" },
              include: "ja/**/*.md",
              exclude: ["ja/index.mdx", "ja/**/*.dat"],
              prefix: "api",
            },
            schema: apiSchema,
          }),
        },
      }),
      workDir,
    );
  });

  afterAll(async () => {
    storage.close();
    await rm(remoteDir, { recursive: true, force: true });
    await rm(workDir, { recursive: true, force: true });
    await rm(path.join(process.cwd(), ".content-git"), { recursive: true, force: true });
  });

  it("loads per-locale API collections from the branch", async () => {
    expect(await storage.queryCollection("api_en").count()).toBe(1);
    expect(await storage.queryCollection("api_ja").count()).toBe(1);
  });

  it("both locales share the same /api/... path", async () => {
    const en = await storage.queryCollection("api_en").path("/api/psj-utility/cleardraw").first();
    const ja = await storage.queryCollection("api_ja").path("/api/psj-utility/cleardraw").first();
    expect(en).not.toBeNull();
    expect(ja).not.toBeNull();
    expect(en!.path).toBe(ja!.path);
  });

  it("schema fields and reserved meta survive the SQL round-trip", async () => {
    const doc = await storage
      .queryCollection<{ author: string; meta: { id?: string }; title: string }>("api_en")
      .path("/api/psj-utility/cleardraw")
      .first();
    expect(doc!.author).toBe("TechnoStar Co., Ltd.");
    expect(doc!.meta.id).toBe("JPT-ClearDraw");
    expect(doc!.title).toBe("JPT.ClearDraw()");
  });

  it("API sections are searchable via FTS", () => {
    const hits = storage.searchCollection("api_en", "drawings", 5);
    expect(hits.length).toBeGreaterThan(0);
    expect(hits[0].id).toContain("/api/psj-utility/cleardraw");
  });

  it("excluded files (index.mdx, *.dat) are not loaded", async () => {
    const all = await storage.queryCollection("api_en").select("stem").all();
    const stems = all.map((d) => d.stem as string);
    expect(stems.some((s) => s.includes("index"))).toBe(false);
    expect(stems.some((s) => s.includes("payload"))).toBe(false);
  });
});
