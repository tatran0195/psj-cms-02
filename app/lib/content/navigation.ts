/**
 * Navigation — port of Nuxt Content v3's `queryCollectionNavigation`.
 * Builds a nested tree of pages from their `path`/`stem`, ordered by
 * stem (which preserves `1.`/`2.` numeric filename prefixes).
 */
export interface ContentNavigationItem {
  title: string;
  path: string;
  stem?: string;
  children?: ContentNavigationItem[];
  page?: false;
  [key: string]: unknown;
}

interface NavSourceItem {
  path: string;
  stem: string;
  title: string;
  [key: string]: unknown;
}

export function buildNavigationTree(
  items: NavSourceItem[],
  extraFields: string[] = [],
): ContentNavigationItem[] {
  const sorted = [...items].sort((a, b) => a.stem.localeCompare(b.stem));
  const root: ContentNavigationItem[] = [];
  const dirMap = new Map<string, ContentNavigationItem>();

  const ensureDir = (dirPath: string, fallbackTitle: string): ContentNavigationItem[] => {
    if (dirPath === "" || dirPath === "/") return root;
    let dir = dirMap.get(dirPath);
    if (!dir) {
      const parentPath = dirPath.slice(0, dirPath.lastIndexOf("/")) || "/";
      const parentChildren = ensureDir(parentPath, parentTitle(dirPath));
      dir = { title: fallbackTitle, path: dirPath, page: false, children: [] };
      dirMap.set(dirPath, dir);
      parentChildren.push(dir);
    }
    return (dir.children ??= []);
  };

  const parentTitle = (dirPath: string): string => {
    const segment = dirPath.split("/").pop() ?? "";
    const cleaned = segment.replace(/[-_]/g, " ");
    return cleaned.charAt(0).toUpperCase() + cleaned.slice(1);
  };

  for (const item of sorted) {
    const dirPath = item.path.slice(0, item.path.lastIndexOf("/")) || "/";
    const isIndex = /(^|\/)index$/.test(item.stem.replace(/\/\d+\./g, "/"));

    const node: ContentNavigationItem = {
      title: item.title,
      path: item.path,
      stem: item.stem,
    };
    for (const field of extraFields) {
      if (item[field] !== undefined) node[field] = item[field];
    }

    if (isIndex && dirMap.has(item.path)) {
      // index page for an existing directory node: merge (becomes a page)
      const dir = dirMap.get(item.path)!;
      Object.assign(dir, node);
      delete dir.page;
      continue;
    }
    if (isIndex && item.path !== "/") {
      // index page encountered before its siblings: register as dir node
      const parentChildren = ensureDir(
        item.path.slice(0, item.path.lastIndexOf("/")) || "/",
        parentTitle(item.path),
      );
      const dir: ContentNavigationItem = { ...node, children: [] };
      dirMap.set(item.path, dir);
      parentChildren.push(dir);
      continue;
    }

    ensureDir(dirPath, parentTitle(dirPath)).push(node);
  }

  // prune empty children arrays
  const prune = (nodes: ContentNavigationItem[]): void => {
    for (const node of nodes) {
      if (node.children) {
        if (node.children.length === 0) delete node.children;
        else prune(node.children);
      }
    }
  };
  prune(root);
  return root;
}
