import { Link, data } from "react-router";
import { queryCollection, queryCollectionItemSurroundings } from "../content.server";
import { ContentRenderer } from "../lib/content/renderer";
import { contentComponents } from "../components/content";
import type { ParsedContent } from "../lib/content";
import { collectionFor, localizePath, requireLocale, t } from "../lib/i18n";
import type { Route } from "./+types/blog.$slug";

export async function loader({ params }: Route.LoaderArgs) {
  const locale = requireLocale(params.lang, `/blog/${params.slug}`);

  const collection = collectionFor("blog", locale);
  const path = `/blog/${params.slug}`;
  const post = await (await queryCollection<ParsedContent>(collection)).path(path).first();

  if (!post || (post as Record<string, unknown>).draft === true) {
    throw data("Post not found", { status: 404 });
  }

  const [prev, next] = await queryCollectionItemSurroundings<{
    path: string;
    title: string;
  }>(collection, path, { fields: ["path", "title"] });

  return { post, prev, next, locale };
}

export function meta({ data }: Route.MetaArgs) {
  return [
    { title: data?.post.title ?? "Post" },
    { name: "description", content: data?.post.description ?? "" },
  ];
}

export default function BlogPost({ loaderData }: Route.ComponentProps) {
  const { post, prev, next, locale } = loaderData;
  const toc = post.body.toc;

  return (
    <div className="mx-auto flex max-w-screen-lg">
      {/* Main */}
      <main className="min-w-0 flex-1 px-4 sm:px-6 py-10 lg:px-10">
        <div className="max-w-2xl mx-auto">
          {/* Back */}
          <Link
            to={localizePath("/blog", locale)}
            className="inline-flex items-center gap-1 text-xs text-gray-400 dark:text-gray-500 hover:text-violet-600 dark:hover:text-violet-400 transition-colors mb-6"
          >
            <svg viewBox="0 0 16 16" fill="currentColor" className="h-3 w-3" aria-hidden="true">
              <path fillRule="evenodd" d="M9.78 4.22a.75.75 0 010 1.06L7.06 8l2.72 2.72a.75.75 0 01-1.06 1.06L5.47 8.53a.75.75 0 010-1.06l3.25-3.25a.75.75 0 011.06 0z" clipRule="evenodd" />
            </svg>
            {t(locale, "backToBlog")}
          </Link>

          {/* Heading group */}
          <h1 className="text-2xl font-bold tracking-tight text-gray-900 dark:text-white leading-snug">
            {post.title}
          </h1>
          <div className="mt-2 flex items-center gap-3 text-sm text-gray-400 dark:text-gray-500">
            <time className="tabular-nums">{String(post.date ?? "")}</time>
            {(post as Record<string, unknown>).tags &&
              Array.isArray((post as Record<string, unknown>).tags) &&
              ((post as Record<string, unknown>).tags as string[]).map((tag: string) => (
                <span key={tag} className="rounded-md bg-gray-100 dark:bg-gray-800 px-2 py-0.5 text-xs text-gray-500 dark:text-gray-400">
                  {tag}
                </span>
              ))}
          </div>

          {/* Mobile ToC */}
          {toc && toc.links.length > 0 && (
            <nav className="xl:hidden mt-6 rounded-lg border border-gray-100 dark:border-gray-800 bg-gray-50/60 dark:bg-gray-900/40 p-4 text-sm">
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
            <ContentRenderer value={post as unknown as ParsedContent} components={contentComponents} />
          </div>

          {/* Prev / Next */}
          <nav className="mt-12 grid grid-cols-2 gap-4 border-t border-gray-100 dark:border-gray-800 pt-6">
            <span>
              {prev && (
                <Link
                  to={localizePath(prev.path, locale)}
                  className="group flex flex-col gap-0.5 rounded-lg border border-gray-100 dark:border-gray-800 hover:border-violet-200 dark:hover:border-violet-800/60 p-3.5 transition-colors"
                >
                  <span className="text-[10px] font-semibold uppercase tracking-widest text-gray-400 dark:text-gray-500">Previous</span>
                  <span className="text-sm text-gray-700 dark:text-gray-300 group-hover:text-violet-600 dark:group-hover:text-violet-400 transition-colors leading-snug">
                    {prev.title}
                  </span>
                </Link>
              )}
            </span>
            <span>
              {next && (
                <Link
                  to={localizePath(next.path, locale)}
                  className="group flex flex-col gap-0.5 rounded-lg border border-gray-100 dark:border-gray-800 hover:border-violet-200 dark:hover:border-violet-800/60 p-3.5 text-right transition-colors"
                >
                  <span className="text-[10px] font-semibold uppercase tracking-widest text-gray-400 dark:text-gray-500">Next</span>
                  <span className="text-sm text-gray-700 dark:text-gray-300 group-hover:text-violet-600 dark:group-hover:text-violet-400 transition-colors leading-snug">
                    {next.title}
                  </span>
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
