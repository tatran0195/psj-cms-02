import { Link, data, useLocation } from "react-router";
import { queryCollection, queryCollectionItemSurroundings } from "../content.server";
import { ContentRenderer } from "../lib/content/renderer";
import { contentComponents } from "../components/content";
import type { ParsedContent } from "../lib/content";
import { localizePath, requireLocale, splitLocalePath, t } from "../lib/i18n";
import {
  apiCollectionName,
  isKnownVersion,
  parseApiSplat,
  versionedPath,
  getLatestApiVersion,
  type ApiVersion,
} from "../lib/api-versions";
import { getApiVersions } from "../lib/api-versions.server";
import type { Route } from "./+types/api-docs";

interface ApiNavItem {
  path: string;
  title: string;
  stem: string;
}

export async function loader({ params }: Route.LoaderArgs) {
  const versions = await getApiVersions();
  const latestVersion = getLatestApiVersion(versions)!;
  const splat = (params["*"] ?? "").replace(/\/+$/, "");
  const [parsedVersion, rest] = parseApiSplat(splat, versions);
  if (parsedVersion === null) throw data("Unknown API version", { status: 404 });

  const version = parsedVersion === "redirect" ? latestVersion : parsedVersion;
  const canonical = versionedPath(rest ? `/api/${rest}` : "/api", version, latestVersion);
  const locale = requireLocale(params.lang, canonical);

  if (parsedVersion === "redirect") {
    throw new Response(null, {
      status: 302,
      headers: { Location: localizePath(canonical, locale) },
    });
  }
  if (!isKnownVersion(version.version, versions)) throw data("Unknown API version", { status: 404 });

  const collection = apiCollectionName(version.version, locale);

  if (!rest) {
    const items = await (await queryCollection<ApiNavItem>(collection))
      .where("draft", "=", false)
      .select("path", "title", "stem")
      .order("stem", "ASC")
      .all();
    const groups = new Map<string, ApiNavItem[]>();
    for (const item of items) {
      const segment = item.path.split("/")[2] ?? "misc";
      (groups.get(segment) ?? groups.set(segment, []).get(segment)!).push(item);
    }
    return {
      kind: "index" as const,
      locale,
      version: version.version,
      groups: [...groups.entries()].map(([module, entries]) => ({
        module,
        count: entries.length,
        entries: entries.slice(0, 8),
      })),
      total: items.length,
      versions,
    };
  }

  const path = `/api/${rest}`;
  const doc = await (await queryCollection<ParsedContent>(collection)).path(path).first();
  if (!doc || doc.draft === true) throw data("API page not found", { status: 404 });

  const [prev, next] = await queryCollectionItemSurroundings<{
    path: string;
    title: string;
  }>(collection, path, { fields: ["path", "title"] });

  return { kind: "page" as const, locale, version: version.version, doc, prev, next, versions };
}

export function meta({ data }: Route.MetaArgs) {
  if (data?.kind === "page") {
    return [
      { title: `${data.doc.title} · PSJ API ${data.version}` },
      { name: "description", content: data.doc.description ?? "" },
    ];
  }
  return [{ title: `PSJ API Reference ${data?.version ?? ""}` }];
}

function VersionSwitcher({ current, locale, versions }: { current: string; locale: "en" | "ja"; versions: ApiVersion[] }) {
  const location = useLocation();
  if (versions.length < 2) {
    return (
      <span className="inline-flex items-center rounded-md border border-gray-200 dark:border-gray-700 bg-gray-50 dark:bg-gray-800 px-2.5 py-0.5 font-mono text-xs text-gray-500 dark:text-gray-400">
        v{current}
      </span>
    );
  }
  const [, localeBare] = splitLocalePath(location.pathname);
  const bare = localeBare.replace(new RegExp(`^/api/${current.replace(/\./g, "\\.")}(?=/|$)`), "/api");
  const latestVersion = getLatestApiVersion(versions)!;
  return (
    <div className="flex items-center gap-1">
      {versions.map((v) => (
        <Link
          key={v.version}
          to={localizePath(versionedPath(bare, v, latestVersion), locale)}
          className={
            v.version === current
              ? "rounded-md bg-violet-600 px-2.5 py-0.5 font-mono text-xs text-white"
              : "rounded-md border border-gray-200 dark:border-gray-700 px-2.5 py-0.5 font-mono text-xs text-gray-500 dark:text-gray-400 hover:border-violet-300 dark:hover:border-violet-700 hover:text-violet-600 dark:hover:text-violet-400 transition-colors"
          }
        >
          v{v.version}
          {v.latest ? " ✦" : ""}
        </Link>
      ))}
    </div>
  );
}

const MODULE_COLORS: Record<string, string> = {
  model: "bg-violet-50 dark:bg-violet-950/50 text-violet-700 dark:text-violet-300 border-violet-200 dark:border-violet-800/60",
  mesh: "bg-blue-50 dark:bg-blue-950/50 text-blue-700 dark:text-blue-300 border-blue-200 dark:border-blue-800/60",
  load: "bg-amber-50 dark:bg-amber-950/50 text-amber-700 dark:text-amber-300 border-amber-200 dark:border-amber-800/60",
  solver: "bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800/60",
  misc: "bg-gray-50 dark:bg-gray-900/40 text-gray-600 dark:text-gray-400 border-gray-200 dark:border-gray-700",
};

function moduleColor(mod: string) {
  return MODULE_COLORS[mod] ?? MODULE_COLORS.misc;
}

export default function ApiDocs({ loaderData }: Route.ComponentProps) {
  const { locale, version, versions } = loaderData;
  const latestVersion = getLatestApiVersion(versions)!;
  const isLatest = version === latestVersion.version;
  const versionObj = versions.find((v) => v.version === version) ?? latestVersion;
  const vPath = (p: string) => localizePath(versionedPath(p, versionObj, latestVersion), locale);

  if (loaderData.kind === "index") {
    return (
      <main className="mx-auto max-w-4xl px-4 sm:px-6 py-10">
        {/* Header */}
        <div className="border-b border-gray-100 dark:border-gray-800 pb-6 mb-8">
          <div className="flex flex-wrap items-center gap-3 mb-2">
            <h1 className="text-2xl font-bold tracking-tight text-gray-900 dark:text-white">PSJ API Reference</h1>
            <VersionSwitcher current={version} locale={locale} versions={versions} />
          </div>
          <p className="text-sm text-gray-500 dark:text-gray-400">
            {loaderData.total} functions · release/{version} ·{" "}
            <a
              href="https://github.com/tatran0195/psjnext"
              className="text-violet-600 dark:text-violet-400 hover:underline"
            >
              tatran0195/psjnext
            </a>
          </p>
        </div>

        {/* Module groups */}
        <div className="space-y-8">
          {loaderData.groups.map((group) => (
            <section key={group.module}>
              <div className="flex items-center gap-2 mb-3">
                <h2 className="text-sm font-semibold capitalize text-gray-900 dark:text-white">
                  {group.module.replace(/-/g, " ")}
                </h2>
                <span className="rounded-full bg-gray-100 dark:bg-gray-800 px-2 py-0.5 text-[11px] text-gray-500 dark:text-gray-400">
                  {group.count}
                </span>
              </div>
              <ul className="grid gap-1.5 sm:grid-cols-2">
                {group.entries.map((entry) => (
                  <li key={entry.path}>
                    <Link
                      to={vPath(entry.path)}
                      className="group flex items-center gap-2 rounded-lg border border-gray-100 dark:border-gray-800 hover:border-violet-200 dark:hover:border-violet-800/60 px-3 py-2 transition-colors"
                    >
                      <span className="h-1.5 w-1.5 rounded-full bg-gray-300 dark:bg-gray-600 group-hover:bg-violet-500 shrink-0 transition-colors" />
                      <span className="font-mono text-sm text-gray-700 dark:text-gray-300 group-hover:text-violet-600 dark:group-hover:text-violet-400 transition-colors truncate">
                        {entry.title}
                      </span>
                    </Link>
                  </li>
                ))}
                {group.count > group.entries.length && (
                  <li className="flex items-center px-3 py-2 text-sm text-gray-400 dark:text-gray-500">
                    … and {group.count - group.entries.length} more
                  </li>
                )}
              </ul>
            </section>
          ))}
        </div>
      </main>
    );
  }

  const { doc, prev, next } = loaderData;
  const toc = doc.body.toc;

  return (
    <div className="mx-auto flex max-w-screen-xl">
      {/* Main */}
      <main className="min-w-0 flex-1 px-4 sm:px-6 py-10 lg:px-10">
        <div className="max-w-2xl">
          {/* Breadcrumb */}
          <div className="flex items-center justify-between mb-6">
            <Link to={vPath("/api")} className="inline-flex items-center gap-1 text-xs text-gray-400 dark:text-gray-500 hover:text-violet-600 dark:hover:text-violet-400 transition-colors">
              <svg viewBox="0 0 16 16" fill="currentColor" className="h-3 w-3" aria-hidden="true">
                <path fillRule="evenodd" d="M9.78 4.22a.75.75 0 010 1.06L7.06 8l2.72 2.72a.75.75 0 01-1.06 1.06L5.47 8.53a.75.75 0 010-1.06l3.25-3.25a.75.75 0 011.06 0z" clipRule="evenodd" />
              </svg>
              API Reference
            </Link>
            <VersionSwitcher current={version} locale={locale} versions={versions} />
          </div>

          {/* Outdated version banner */}
          {!isLatest && (
            <div className="mb-6 flex items-start gap-3 rounded-lg border border-amber-200 dark:border-amber-800/60 bg-amber-50 dark:bg-amber-950/30 px-4 py-3 text-sm">
              <svg viewBox="0 0 20 20" fill="currentColor" className="h-4 w-4 text-amber-500 shrink-0 mt-0.5" aria-hidden="true">
                <path fillRule="evenodd" d="M8.485 2.495c.673-1.167 2.357-1.167 3.03 0l6.28 10.875c.673 1.167-.17 2.625-1.516 2.625H3.72c-1.347 0-2.189-1.458-1.515-2.625L8.485 2.495zM10 5a.75.75 0 01.75.75v3.5a.75.75 0 01-1.5 0v-3.5A.75.75 0 0110 5zm0 9a1 1 0 100-2 1 1 0 000 2z" clipRule="evenodd" />
              </svg>
              <span className="text-amber-800 dark:text-amber-200">
                You are viewing v{version}.{" "}
                <Link to={localizePath(versionedPath(doc.path, latestVersion, latestVersion), locale)} className="underline font-medium">
                  Switch to latest (v{latestVersion.version})
                </Link>
              </span>
            </div>
          )}

          {/* Function heading */}
          <h1 className="font-mono text-2xl font-bold text-gray-900 dark:text-white">{doc.title}</h1>
          {typeof doc.author === "string" && doc.author && (
            <p className="mt-1 text-sm text-gray-400 dark:text-gray-500">by {doc.author}</p>
          )}

          {/* Mobile ToC */}
          {toc && toc.links.length > 0 && (
            <nav className="xl:hidden mt-5 rounded-lg border border-gray-100 dark:border-gray-800 bg-gray-50/60 dark:bg-gray-900/40 p-4 text-sm">
              <p className="font-medium text-gray-700 dark:text-gray-300 mb-2">{t(locale, "onThisPage")}</p>
              <ul className="space-y-1">
                {toc.links.map((link) => (
                  <li key={link.id}>
                    <a href={`#${link.id}`} className="text-gray-500 dark:text-gray-400 hover:text-violet-600 dark:hover:text-violet-400">
                      {link.text}
                    </a>
                  </li>
                ))}
              </ul>
            </nav>
          )}

          <div className="mt-8 doc-prose">
            <ContentRenderer value={doc as unknown as ParsedContent} components={contentComponents} />
          </div>

          {/* Prev / Next */}
          <nav className="mt-12 grid grid-cols-2 gap-4 border-t border-gray-100 dark:border-gray-800 pt-6">
            <span>
              {prev && (
                <Link
                  to={vPath(prev.path)}
                  className="group flex flex-col gap-0.5 rounded-lg border border-gray-100 dark:border-gray-800 hover:border-violet-200 dark:hover:border-violet-800/60 p-3.5 transition-colors"
                >
                  <span className="text-[10px] font-semibold uppercase tracking-widest text-gray-400 dark:text-gray-500">Previous</span>
                  <span className="font-mono text-sm text-gray-700 dark:text-gray-300 group-hover:text-violet-600 dark:group-hover:text-violet-400 transition-colors leading-snug">{prev.title}</span>
                </Link>
              )}
            </span>
            <span>
              {next && (
                <Link
                  to={vPath(next.path)}
                  className="group flex flex-col gap-0.5 rounded-lg border border-gray-100 dark:border-gray-800 hover:border-violet-200 dark:hover:border-violet-800/60 p-3.5 text-right transition-colors"
                >
                  <span className="text-[10px] font-semibold uppercase tracking-widest text-gray-400 dark:text-gray-500">Next</span>
                  <span className="font-mono text-sm text-gray-700 dark:text-gray-300 group-hover:text-violet-600 dark:group-hover:text-violet-400 transition-colors leading-snug">{next.title}</span>
                </Link>
              )}
            </span>
          </nav>
        </div>
      </main>

      {/* Right ToC */}
      {toc && toc.links.length > 0 && (
        <aside className="hidden xl:block sticky top-14 h-[calc(100vh-3.5rem)] w-52 shrink-0 overflow-y-auto sidebar-nav">
          <div className="py-6 px-4">
            <p className="mb-2 text-[11px] font-semibold uppercase tracking-widest text-gray-400 dark:text-gray-500">
              {t(locale, "onThisPage")}
            </p>
            <ul className="space-y-1.5">
              {toc.links.map((link) => (
                <li key={link.id}>
                  <a
                    href={`#${link.id}`}
                    className="block text-sm text-gray-500 dark:text-gray-400 hover:text-violet-600 dark:hover:text-violet-400 transition-colors leading-snug"
                  >
                    {link.text}
                  </a>
                </li>
              ))}
            </ul>
          </div>
        </aside>
      )}
    </div>
  );
}
