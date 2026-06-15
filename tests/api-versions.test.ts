import { execFile } from "node:child_process";
import { mkdtemp, mkdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  apiCollectionName,
  isKnownVersion,
  parseApiSplat,
  versionSlug,
  versionedPath,
  type ApiVersion,
} from "../app/lib/api-versions";
import { cloneRepository } from "../app/lib/content/git";

const execFileAsync = promisify(execFile);

describe("api version registry", () => {
  it("slugifies versions for SQL-safe collection names", () => {
    expect(versionSlug("5.1.0")).toBe("5_1_0");
    expect(apiCollectionName("5.1.0", "en")).toBe("api_5_1_0_en");
  });

  const MOCK_VERSIONS: ApiVersion[] = [
    { version: "5.1.0", branch: "release/5.1.0", latest: false },
    { version: "5.2.0", branch: "release/5.2.0", latest: true  },
  ];
  const LATEST_API_VERSION = MOCK_VERSIONS[1];

  it("parses versioned /api splats", () => {
    const [v51, restB] = parseApiSplat("5.1.0/psj-utility/cleardraw", MOCK_VERSIONS);
    expect(v51).not.toBe("redirect");
    expect((v51 as { version: string }).version).toBe("5.1.0");
    expect(restB).toBe("psj-utility/cleardraw");

    const [index, restC] = parseApiSplat("5.1.0", MOCK_VERSIONS);
    expect((index as { version: string }).version).toBe("5.1.0");
    expect(restC).toBe("");
  });

  it("unversioned splats redirect when alwaysShowVersion is on (default)", () => {
    const [result, rest] = parseApiSplat("psj-utility/cleardraw", MOCK_VERSIONS);
    expect(result).toBe("redirect");
    expect(rest).toBe("psj-utility/cleardraw");
  });

  it("flags unknown versions as null for 404 handling", () => {
    const [unknown] = parseApiSplat("9.9.9/whatever", MOCK_VERSIONS);
    expect(unknown).toBeNull();
    expect(isKnownVersion("9.9.9", MOCK_VERSIONS)).toBe(false);
    expect(isKnownVersion("5.1.0", MOCK_VERSIONS)).toBe(true);
  });

  it("builds versioned public paths (always prefixed by default)", () => {
    expect(versionedPath("/api/x", LATEST_API_VERSION, LATEST_API_VERSION)).toBe(
      `/api/${LATEST_API_VERSION.version}/x`,
    );
    expect(versionedPath("/api/x", { version: "4.0.0" }, LATEST_API_VERSION)).toBe("/api/4.0.0/x");
    expect(versionedPath("/api", { version: "4.0.0" }, LATEST_API_VERSION)).toBe("/api/4.0.0");
  });
});

describe("branch freshness (stale cache auto-update)", () => {
  let remoteDir: string;
  let cacheDir: string;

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
    remoteDir = await mkdtemp(path.join(tmpdir(), "fresh-remote-"));
    cacheDir = await mkdtemp(path.join(tmpdir(), "fresh-cache-"));
    await git(remoteDir, "init", "-b", "release/x");
    await mkdir(path.join(remoteDir, "en"), { recursive: true });
    await writeFile(path.join(remoteDir, "en/a.md"), "---\ntitle: One\n---\n\n# One v1\n");
    await git(remoteDir, "add", ".");
    await git(remoteDir, "commit", "-m", "c1");
  });

  afterAll(async () => {
    await rm(remoteDir, { recursive: true, force: true });
    await rm(cacheDir, { recursive: true, force: true });
  });

  it("re-fetches when the branch moves; no-ops when current", async () => {
    const spec = { url: remoteDir, branch: "release/x" };

    // initial clone
    const dir = await cloneRepository(spec, { cacheDir });
    const headBefore = (await git(dir, "rev-parse", "HEAD")).stdout.trim();

    // remote gains a commit
    await writeFile(path.join(remoteDir, "en/a.md"), "---\ntitle: One\n---\n\n# One v2\n");
    await git(remoteDir, "add", ".");
    await git(remoteDir, "commit", "-m", "c2");
    const remoteHead = (await git(remoteDir, "rev-parse", "HEAD")).stdout.trim();

    // second load must pick up the new commit
    const dir2 = await cloneRepository(spec, { cacheDir });
    const headAfter = (await git(dir2, "rev-parse", "HEAD")).stdout.trim();
    expect(headAfter).not.toBe(headBefore);
    expect(headAfter).toBe(remoteHead);

    // third load: already current — still returns the same head
    const dir3 = await cloneRepository(spec, { cacheDir });
    expect((await git(dir3, "rev-parse", "HEAD")).stdout.trim()).toBe(remoteHead);
  });

  it("CONTENT_GIT_OFFLINE=1 skips the remote check", async () => {
    const spec = { url: remoteDir, branch: "release/x" };
    await cloneRepository(spec, { cacheDir });

    await writeFile(path.join(remoteDir, "en/a.md"), "---\ntitle: One\n---\n\n# One v3\n");
    await git(remoteDir, "add", ".");
    await git(remoteDir, "commit", "-m", "c3");

    process.env.CONTENT_GIT_OFFLINE = "1";
    try {
      const dir = await cloneRepository(spec, { cacheDir });
      const head = (await git(dir, "rev-parse", "HEAD")).stdout.trim();
      const remoteHead = (await git(remoteDir, "rev-parse", "HEAD")).stdout.trim();
      expect(head).not.toBe(remoteHead); // intentionally stale
    } finally {
      delete process.env.CONTENT_GIT_OFFLINE;
    }
  });

  it("tags are treated as immutable (no update check)", async () => {
    await git(remoteDir, "tag", "v-test");
    const spec = { url: remoteDir, tag: "v-test" };
    const dir = await cloneRepository(spec, { cacheDir });
    const head1 = (await git(dir, "rev-parse", "HEAD")).stdout.trim();
    // more commits on the branch do not affect the tag clone
    await writeFile(path.join(remoteDir, "en/a.md"), "---\ntitle: One\n---\n\n# One v4\n");
    await git(remoteDir, "add", ".");
    await git(remoteDir, "commit", "-m", "c4");
    const dir2 = await cloneRepository(spec, { cacheDir });
    expect((await git(dir2, "rev-parse", "HEAD")).stdout.trim()).toBe(head1);
  });
});
