/**
 * Remote git repository sources — port of Nuxt Content's
 * `source.repository` (https://content.nuxt.com/docs/collections/sources).
 *
 * Supports:
 *  - plain URL string or { url, branch | tag, auth }
 *  - branch / tag checkout (shallow, single-branch clone)
 *  - basic (username/password) and token auth, injected into the
 *    clone URL at runtime — never persisted to disk config
 *
 * Clones are cached under `.content-git/<hash>`; set CONTENT_REFRESH=1
 * to force a re-clone on next load.
 */
import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdir, rm, stat } from "node:fs/promises";
import path from "node:path";
import { promisify } from "node:util";
import type { GitRepositorySource } from "./types";

const execFileAsync = promisify(execFile);

export function normalizeRepository(
  repository: string | GitRepositorySource,
): GitRepositorySource {
  return typeof repository === "string" ? { url: repository } : repository;
}

/** Build the clone URL with credentials injected (kept out of errors/logs). */
export function buildCloneUrl(spec: GitRepositorySource): string {
  if (!spec.auth) return spec.url;
  let url: URL;
  try {
    url = new URL(spec.url);
  } catch {
    // local path / scp-style remote — auth does not apply
    return spec.url;
  }
  if (spec.auth.username) url.username = spec.auth.username;
  const secret = spec.auth.token ?? spec.auth.password;
  if (secret) url.password = secret;
  return url.toString();
}

/** Stable cache key: url + ref (no credentials). */
export function repositoryCacheKey(spec: GitRepositorySource): string {
  const ref = spec.tag ?? spec.branch ?? "HEAD";
  return createHash("sha256").update(`${spec.url}#${ref}`).digest("hex").slice(0, 16);
}

/** Strip credentials from text before surfacing it in errors. */
function scrub(text: string, secrets: (string | undefined)[]): string {
  let result = text;
  for (const secret of secrets) {
    if (secret) result = result.split(secret).join("***");
  }
  return result;
}

export interface CloneOptions {
  cacheDir: string;
  /** force a fresh clone even if cached */
  refresh?: boolean;
}

async function git(
  args: string[],
  spec: GitRepositorySource,
  cwd?: string,
): Promise<string> {
  const { stdout } = await execFileAsync("git", args, {
    cwd,
    timeout: 120_000,
    env: { ...process.env, GIT_TERMINAL_PROMPT: "0" },
  });
  return stdout;
}

/** HEAD commit of the local clone (null when unreadable). */
async function localHead(dir: string, spec: GitRepositorySource): Promise<string | null> {
  try {
    return (await git(["rev-parse", "HEAD"], spec, dir)).trim();
  } catch {
    return null;
  }
}

/** Remote commit for the configured ref (null when offline/unreachable). */
async function remoteHead(spec: GitRepositorySource): Promise<string | null> {
  const ref = spec.tag ?? spec.branch;
  try {
    const out = await git(
      ["ls-remote", buildCloneUrl(spec), ref ?? "HEAD"],
      spec,
    );
    const sha = out.split(/\s/)[0]?.trim();
    return sha || null;
  } catch {
    return null; // offline — callers keep the cached clone
  }
}

/**
 * Clone (or reuse/update a cached clone of) the repository and return
 * the local directory to read content from.
 *
 * Freshness: on every load the remote HEAD of the configured ref is
 * compared with the cached clone (one cheap `ls-remote`). When the
 * branch moved, the clone is updated via shallow fetch + hard reset.
 * Tags are treated as immutable (no check). Behavior flags:
 *   CONTENT_REFRESH=1      force a full re-clone
 *   CONTENT_GIT_OFFLINE=1  skip the remote check entirely
 */
export async function cloneRepository(
  repository: string | GitRepositorySource,
  options: CloneOptions,
): Promise<string> {
  const spec = normalizeRepository(repository);
  const target = path.join(options.cacheDir, repositoryCacheKey(spec));

  const refresh = options.refresh ?? process.env.CONTENT_REFRESH === "1";
  const exists = await stat(path.join(target, ".git")).then(
    () => true,
    () => false,
  );

  if (exists && !refresh) {
    // tags are immutable; branches/HEAD must track the remote
    const offline = process.env.CONTENT_GIT_OFFLINE === "1";
    if (spec.tag || offline) return target;

    const [local, remote] = await Promise.all([
      localHead(target, spec),
      remoteHead(spec),
    ]);
    if (!remote || (local && local === remote)) return target; // offline or current

    // branch moved: shallow-update in place, fall back to re-clone
    try {
      const ref = spec.branch ?? "HEAD";
      await git(["fetch", "--depth", "1", buildCloneUrl(spec), ref], spec, target);
      await git(["reset", "--hard", "FETCH_HEAD"], spec, target);
      await git(["clean", "-dfx"], spec, target);
      return target;
    } catch {
      await rm(target, { recursive: true, force: true });
      // fall through to fresh clone
    }
  } else if (exists) {
    await rm(target, { recursive: true, force: true });
  }

  await mkdir(options.cacheDir, { recursive: true });

  const args = ["clone", "--depth", "1", "--single-branch"];
  const ref = spec.tag ?? spec.branch;
  if (ref) args.push("--branch", ref);
  args.push(buildCloneUrl(spec), target);

  try {
    await execFileAsync("git", args, {
      timeout: 120_000,
      env: {
        ...process.env,
        GIT_TERMINAL_PROMPT: "0", // never hang on credential prompts
      },
    });
  } catch (error) {
    const message = scrub(
      error instanceof Error ? error.message : String(error),
      [spec.auth?.token, spec.auth?.password],
    );
    throw new Error(
      `Failed to clone content repository "${spec.url}"${ref ? ` (${spec.tag ? "tag" : "branch"} ${ref})` : ""}: ${message}`,
    );
  }
  return target;
}
