/**
 * <ContentRenderer /> — now a thin wrapper around @comark/react's
 * ComarkRenderer (Comark = Components in Markdown, previously MDC).
 *
 * Keeps the Nuxt-Content-style API (`value` accepts a document or a
 * minimark tree, `components` maps tags to React components) while the
 * actual AST -> React work — attribute resolution, style parsing,
 * kebab/pascal component lookup, `:`-prefixed data bindings — is done
 * by comark.
 */
import type { ComponentType, ReactNode } from "react";
import { ComarkRenderer } from "@comark/react";
import type { MinimarkTree } from "./types";

export type ComponentsMap = Record<
  string,
  ComponentType<Record<string, unknown> & { children?: ReactNode }>
>;

export interface ContentRendererProps {
  value: { body?: MinimarkTree } | MinimarkTree | null | undefined;
  components?: ComponentsMap;
  className?: string;
  /** Extra data exposed to `:`-prefixed props in markdown (comark binding). */
  data?: Record<string, unknown>;
}

export function ContentRenderer({
  value,
  components,
  className,
  data,
}: ContentRendererProps) {
  const tree: MinimarkTree | undefined =
    value && "type" in (value as MinimarkTree) && (value as MinimarkTree).type === "minimark"
      ? (value as MinimarkTree)
      : (value as { body?: MinimarkTree } | null | undefined)?.body;

  if (!tree?.value?.length) return null;

  return (
    <ComarkRenderer
      tree={{ nodes: tree.value, frontmatter: {}, meta: {} }}
      components={components as Record<string, ComponentType<unknown>>}
      className={className}
      data={data}
    />
  );
}
