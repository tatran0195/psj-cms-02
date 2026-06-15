import { Link, data } from "react-router";
import { queryCollection } from "../content.server";
import { collectionFor, localizePath, requireLocale, t } from "../lib/i18n";
import type { Route } from "./+types/blog._index";

interface BlogListItem {
  path: string;
  title: string;
  description: string;
  date: string;
  tags: string[];
}

export async function loader({ params }: Route.LoaderArgs) {
  const locale = requireLocale(params.lang, "/blog");

  const posts = await (
    await queryCollection<BlogListItem>(collectionFor("blog", locale))
  )
    .where("draft", "=", false)
    .order("date", "DESC")
    .select("path", "title", "description", "date", "tags")
    .all();

  return { posts, locale };
}

export function meta({ data }: Route.MetaArgs) {
  return [{ title: t(data?.locale ?? "en", "blog") }];
}

function TagBadge({ tag }: { tag: string }) {
  return (
    <span className="rounded-md bg-gray-100 dark:bg-gray-800 px-2 py-0.5 text-xs font-medium text-gray-600 dark:text-gray-400">
      {tag}
    </span>
  );
}

export default function BlogIndex({ loaderData }: Route.ComponentProps) {
  const { posts, locale } = loaderData;
  return (
    <main className="mx-auto max-w-2xl px-4 sm:px-6 py-10">
      {/* Page header */}
      <div className="mb-10 border-b border-gray-100 dark:border-gray-800 pb-6">
        <h1 className="text-2xl font-bold tracking-tight text-gray-900 dark:text-white">
          {t(locale, "blog")}
        </h1>
        <p className="mt-1.5 text-sm text-gray-500 dark:text-gray-400">
          {posts.length} post{posts.length !== 1 ? "s" : ""}
        </p>
      </div>

      {posts.length === 0 ? (
        <div className="rounded-xl border border-dashed border-gray-200 dark:border-gray-700 py-16 text-center text-sm text-gray-400 dark:text-gray-500">
          No posts yet.
        </div>
      ) : (
        <ul className="space-y-8">
          {posts.map((post) => (
            <li key={post.path} className="group">
              <article>
                <div className="flex items-start justify-between gap-4">
                  <Link
                    to={localizePath(post.path, locale)}
                    className="text-base font-semibold text-gray-900 dark:text-white group-hover:text-violet-600 dark:group-hover:text-violet-400 transition-colors leading-snug"
                  >
                    {post.title}
                  </Link>
                  <time className="shrink-0 text-xs text-gray-400 dark:text-gray-500 mt-0.5 tabular-nums">
                    {post.date}
                  </time>
                </div>

                {post.description && (
                  <p className="mt-1.5 text-sm text-gray-500 dark:text-gray-400 leading-relaxed line-clamp-2">
                    {post.description}
                  </p>
                )}

                {post.tags?.length > 0 && (
                  <div className="mt-2.5 flex flex-wrap gap-1.5">
                    {post.tags.map((tag) => (
                      <TagBadge key={tag} tag={tag} />
                    ))}
                  </div>
                )}
              </article>

              {/* Separator */}
              <div className="mt-8 h-px bg-gray-100 dark:bg-gray-800" />
            </li>
          ))}
        </ul>
      )}
    </main>
  );
}
