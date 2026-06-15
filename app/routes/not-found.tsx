import { Link, data } from "react-router";

export function loader() {
  throw data("Not Found", { status: 404 });
}

export function ErrorBoundary() {
  return (
    <main className="mx-auto max-w-2xl px-4 py-24 text-center">
      <h1 className="text-5xl font-bold">404</h1>
      <p className="mt-4 text-gray-600 dark:text-gray-400">
        The requested page could not be found.
      </p>
      <Link to="/" className="mt-8 inline-block text-blue-600 hover:underline dark:text-blue-400">
        &larr; Home
      </Link>
    </main>
  );
}

export default function NotFound() {
  return null;
}
