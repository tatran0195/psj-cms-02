/**
 * Stress harness: generate N markdown docs, then exercise the same code
 * paths the app uses (load -> queryCollection -> search sections ->
 * surroundings), printing heap/RSS after each phase.
 *
 * Usage: node --import tsx scripts/stress.ts [count] [phase]
 *   phase: all | load | list | search | surround
 */
import { mkdir, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { createContentStorage } from "../app/lib/content";
import { buildContentConfig } from "../content.config";

const COUNT = Number(process.argv[2] ?? 10_000);
const PHASE = process.argv[3] ?? "all";
const DIR = path.join(process.cwd(), ".stress-content");

function mem(label: string) {
  global.gc?.();
  const m = process.memoryUsage();
  console.log(
    `${label.padEnd(28)} heap=${(m.heapUsed / 1048576).toFixed(0)}MB rss=${(m.rss / 1048576).toFixed(0)}MB external=${(m.external / 1048576).toFixed(0)}MB`,
  );
}

const SIZE_FACTOR = Number(process.env.SIZE_FACTOR ?? 1);

function makeDoc(i: number): string {
  // ~3.5 KB * SIZE_FACTOR document: frontmatter, headings, prose, code, table
  const para = `Lorem ipsum dolor sit amet consectetur adipiscing elit sed do eiusmod tempor incididunt ut labore et dolore magna aliqua document ${i} sqlite comark zod react router. `.repeat(SIZE_FACTOR);
  return `---
title: Generated Post ${i}
description: Stress test document number ${i} for memory profiling.
date: "2026-01-${String((i % 28) + 1).padStart(2, "0")}"
tags: [stress, batch${i % 10}]
draft: ${i % 7 === 0}
---

# Generated Post ${i}

${para.repeat(3)}

## Section One ${i}

${para.repeat(4)}

### Deep Dive ${i}

${para.repeat(3)}

\`\`\`ts
const value${i} = ${i};
export function compute${i}() { return value${i} * 2; }
\`\`\`

## Section Two ${i}

${para.repeat(4)}

| col | value |
| --- | ----- |
| a   | ${i}  |
`;
}

async function generate() {
  await rm(DIR, { recursive: true, force: true });
  await mkdir(path.join(DIR, "en/blog"), { recursive: true });
  await mkdir(path.join(DIR, "en/docs"), { recursive: true });
  await mkdir(path.join(DIR, "ja/blog"), { recursive: true });
  await mkdir(path.join(DIR, "ja/docs"), { recursive: true });
  const writes: Promise<void>[] = [];
  for (let i = 0; i < COUNT; i++) {
    writes.push(writeFile(path.join(DIR, `en/blog/${i}.post-${i}.md`), makeDoc(i)));
    if (writes.length >= 500) {
      await Promise.all(writes);
      writes.length = 0;
    }
  }
  await Promise.all(writes);
  console.log(`generated ${COUNT} docs (~3.5KB each, ~${((COUNT * 3500) / 1048576).toFixed(0)}MB markdown)`);
}

async function main() {
  mem("start");
  await generate();
  mem("after generate");

  const dbPath = process.env.CONTENT_DB ?? path.join(process.cwd(), ".stress.db");
  if (dbPath !== ":memory:") await rm(dbPath, { force: true });
  console.time("load");
  const versions = [{ version: "5.1.0", branch: "release/5.1.0", latest: false }, { version: "5.2.0", branch: "release/5.2.0", latest: true }];
  const config = buildContentConfig(versions);
  const storage = await createContentStorage(config, DIR, dbPath);
  console.timeEnd("load");
  mem("after load (parse+insert)");

  if (PHASE === "all" || PHASE === "list") {
    console.time("list query (select cols)");
    const posts = await storage
      .queryCollection("blog_en")
      .where("draft", "=", false)
      .order("date", "DESC")
      .select("path", "title", "description", "date", "tags")
      .all();
    console.timeEnd("list query (select cols)");
    console.log(`  -> ${posts.length} rows`);
    mem("after list query");
  }

  if (PHASE === "all" || PHASE === "search") {
    console.time("fts search x20");
    let total = 0;
    for (let i = 0; i < 20; i++) {
      total += storage.searchCollection("blog_en", `document ${i * 37} sqlite`, 12).length;
    }
    console.timeEnd("fts search x20");
    console.log(`  -> ${total} hits across 20 queries`);
    mem("after fts search");

    console.time("fts short-term search x5");
    for (let i = 0; i < 5; i++) storage.searchCollection("blog_en", "ab", 12);
    console.timeEnd("fts short-term search x5");
    mem("after short-term search");
  }

  if (PHASE === "all" || PHASE === "surround") {
    console.time("surroundings x10");
    for (let i = 0; i < 10; i++) {
      await storage.queryCollectionItemSurroundings("blog_en", `/blog/post-${i * 100}`);
    }
    console.timeEnd("surroundings x10");
    mem("after surroundings");
  }

  storage.close();
  await rm(DIR, { recursive: true, force: true });
  if (dbPath !== ":memory:") {
    await rm(dbPath, { force: true });
    await rm(`${dbPath}-wal`, { force: true });
    await rm(`${dbPath}-shm`, { force: true });
  }
  mem("end");
}

main().catch((error) => {
  console.error("FATAL:", error.message);
  process.exit(1);
});
