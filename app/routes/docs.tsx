import { Link, data } from "react-router";
import { queryCollection } from "../content.server";
import { ContentRenderer } from "../lib/content/renderer";
import { contentComponents } from "../components/content";
import type { ParsedContent } from "../lib/content";
import { collectionFor, localizePath, requireLocale, t } from "../lib/i18n";
import type { Route } from "./+types/docs";

interface DocNavItem {
  path: string;
  title: string;
  order: number;
}

export async function loader({ params }: Route.LoaderArgs) {
  const splatForPath = (params["*"] ?? "").replace(/\/+$/, "");
  const locale = requireLocale(
    params.lang,
    splatForPath ? `/docs/${splatForPath}` : "/docs",
  );

  const collection = collectionFor("docs", locale);
  const splat = (params["*"] ?? "").replace(/\/+$/, "");
  const path = splat ? `/docs/${splat}` : "/docs";

  const doc = await (await queryCollection<ParsedContent>(collection)).path(path).first();
  if (!doc || doc.draft === true) throw data("Doc not found", { status: 404 });

  const nav = await (await queryCollection<DocNavItem>(collection))
    .where("draft", "=", false)
    .order("order", "ASC")
    .select("path", "title", "order")
    .all();

  return { doc, nav, path, locale };
}

export function meta({ data }: Route.MetaArgs) {
  return [
    { title: data ? `${data.doc.title} · Docs` : "Docs" },
    { name: "description", content: data?.doc.description ?? "" },
  ];
}

export default function DocsPage({ loaderData }: Route.ComponentProps) {
  const { doc, nav, path, locale } = loaderData;
  const toc = doc.body.toc;

  return (
    <div className="mx-auto flex max-w-screen-xl">
      {/* ── Left sidebar ──────────────────────────────────────── */}
      <aside className="hidden lg:block sticky top-14 h-[calc(100vh-3.5rem)] w-60 shrink-0 overflow-y-auto sidebar-nav border-r border-gray-100 dark:border-gray-800">
        <div className="py-6 px-4">
          <p className="mb-2 px-2 text-[11px] font-semibold uppercase tracking-widest text-gray-400 dark:text-gray-500">
            {t(locale, "docs")}
          </p>
          <ul className="space-y-0.5">
            {nav.map((item) => {
              const isActive = item.path === path;
              return (
                <li key={item.path}>
                  <Link
                    to={localizePath(item.path, locale)}
                    className={`flex items-center rounded-md px-2 py-1.5 text-sm transition-colors ${
                      isActive
                        ? "bg-violet-50 dark:bg-violet-950/50 text-violet-700 dark:text-violet-300 font-medium"
                        : "text-gray-600 dark:text-gray-400 hover:text-gray-900 dark:hover:text-white hover:bg-gray-50 dark:hover:bg-gray-800/60"
                    }`}
                  >
                    {isActive && (
                      <span className="mr-2 h-1.5 w-1.5 rounded-full bg-violet-500 shrink-0" />
                    )}
                    {item.title}
                  </Link>
                </li>
              );
            })}
          </ul>
        </div>
      </aside>

      {/* ── Main content ──────────────────────────────────────── */}
      <main className="min-w-0 flex-1 px-6 py-10 lg:px-10">
        <div className="max-w-2xl">
          {/* Breadcrumb */}
          <nav className="mb-5 flex items-center gap-1.5 text-xs text-gray-400 dark:text-gray-500">
            <Link to={localizePath("/", locale)} className="hover:text-gray-600 dark:hover:text-gray-300">{t(locale, "home")}</Link>
            <span>/</span>
            <Link to={localizePath("/docs", locale)} className="hover:text-gray-600 dark:hover:text-gray-300">{t(locale, "docs")}</Link>
            {path !== "/docs" && (
              <>
                <span>/</span>
                <span className="text-gray-700 dark:text-gray-300">{doc.title}</span>
              </>
            )}
          </nav>

          <h1 className="text-2xl font-bold tracking-tight text-gray-900 dark:text-white">{doc.title}</h1>
          {doc.description && (
            <p className="mt-2 text-gray-500 dark:text-gray-400 text-base leading-relaxed">{String(doc.description)}</p>
          )}

          {/* ToC — inline below title on mobile */}
          {toc && toc.links.length > 0 && (
            <nav className="lg:hidden mt-5 rounded-lg border border-gray-100 dark:border-gray-800 bg-gray-50/60 dark:bg-gray-900/40 p-4 text-sm">
              <p className="font-medium text-gray-700 dark:text-gray-300 mb-2">{t(locale, "onThisPage")}</p>
              <ul className="space-y-1">
                {toc.links.map((link) => (
                  <li key={link.id}>
                    <a href={`#${link.id}`} className="text-gray-500 dark:text-gray-400 hover:text-violet-600 dark:hover:text-violet-400 transition-colors">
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

          {/* Page footer nav */}
          <div className="mt-12 flex justify-between border-t border-gray-100 dark:border-gray-800 pt-6 text-sm">
            <span className="text-gray-400 dark:text-gray-500 text-xs">
              Last updated · <time>{new Date().getFullYear()}</time>
            </span>
          </div>
        </div>
      </main>

      {/* ── Right ToC sidebar ──────────────────────────────────── */}
      {toc && toc.links.length > 0 && (
        <aside className="hidden xl:block sticky top-14 h-[calc(100vh-3.5rem)] w-56 shrink-0 overflow-y-auto sidebar-nav">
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
