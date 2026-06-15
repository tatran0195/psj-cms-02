/**
 * Search — port of Nuxt Content v3's `queryCollectionSearchSections`.
 * Documents are split into sections at each heading; every section
 * carries its breadcrumb of parent heading titles. A simple scoring
 * function ranks sections for a query (title > breadcrumb > content).
 */
import { textContent } from "./parser";
import type { MinimarkElement, ParsedContent, SearchSection } from "./types";

const HEADING = /^h([1-6])$/;

export function splitPageIntoSections(doc: ParsedContent): SearchSection[] {
  const path = doc.path ?? "/";
  const sections: SearchSection[] = [
    {
      id: path,
      title: doc.title ?? "",
      titles: [],
      content: (doc.description ?? "").trim(),
      level: 1,
    },
  ];
  // breadcrumb of parent titles per heading level
  const parents: (string | undefined)[] = [doc.title ?? ""];
  let current = sections[0];

  for (const node of doc.body?.value ?? []) {
    if (typeof node === "string") continue;
    const el = node as MinimarkElement;
    const match = HEADING.exec(el[0]);

    if (match) {
      const level = Number(match[1]);
      const title = textContent(el).trim();
      const id = String(el[1].id ?? "");
      parents[level - 1] = title;
      parents.length = level; // drop deeper stale parents

      // h1 usually repeats the doc title — keep it as the root section
      if (level === 1 && title === current.title && sections.length === 1) {
        continue;
      }
      current = {
        id: id ? `${path}#${id}` : path,
        title,
        titles: parents.slice(0, level - 1).filter((t): t is string => !!t),
        content: "",
        level,
      };
      sections.push(current);
      continue;
    }

    const text = textContent(el).trim();
    if (!text) continue;
    // For the root section, skip text identical to the description but
    // keep all other pre-heading content (e.g. lead paragraphs, callouts)
    if (current === sections[0] && text === sections[0].content) continue;
    current.content = current.content ? `${current.content} ${text}` : text;
  }

  return sections.filter((s) => s.title || s.content);
}

export interface SearchResult extends SearchSection {
  score: number;
}

/** Rank sections against a query. Zero-dep scoring: term frequency with
 *  field weights (title 8 / breadcrumb 4 / content 1, prefix bonus). */
export function searchSections(
  sections: SearchSection[],
  query: string,
  limit = 10,
): SearchResult[] {
  const terms = query
    .toLowerCase()
    .split(/\s+/)
    .map((t) => t.trim())
    .filter(Boolean);
  if (terms.length === 0) return [];

  const results: SearchResult[] = [];
  for (const section of sections) {
    const title = section.title.toLowerCase();
    const crumbs = section.titles.join(" ").toLowerCase();
    const content = section.content.toLowerCase();

    let score = 0;
    let matchedAll = true;
    for (const term of terms) {
      let termScore = 0;
      if (title.includes(term)) termScore += title.startsWith(term) ? 12 : 8;
      if (crumbs.includes(term)) termScore += 4;
      if (content.includes(term)) {
        termScore += 1 + Math.min(3, content.split(term).length - 1);
      }
      if (termScore === 0) {
        matchedAll = false;
        break;
      }
      score += termScore;
    }
    if (matchedAll) results.push({ ...section, score });
  }

  return results.sort((a, b) => b.score - a.score).slice(0, limit);
}
