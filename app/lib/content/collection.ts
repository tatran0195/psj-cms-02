import { z } from "zod";
import type {
  CollectionDefinition,
  ContentConfig,
  DefinedCollection,
} from "./types";

/**
 * Built-in fields every document has — mirrors Nuxt Content v3's
 * metadata/page schemas. Validation is fixed to zod (no wide-adapter /
 * standard-schema indirection like @nuxt/content's zod|valibot support).
 */
const minimarkSchema = z.object({
  type: z.literal("minimark"),
  value: z.array(z.any()),
  toc: z.any().optional(),
});

const metaSchema = z.object({
  id: z.string(),
  stem: z.string(),
  extension: z.string(),
  meta: z.record(z.string(), z.any()).default({}),
  /** Built-in for every collection: drafts are excluded from the
   *  search index, navigation and surroundings at load/query time. */
  draft: z.boolean().default(false),
});

const pageSchema = z.object({
  path: z.string(),
  title: z.string().default(""),
  description: z.string().default(""),
  body: minimarkSchema,
});

export function defineCollection<S extends z.ZodObject>(
  definition: CollectionDefinition<S>,
): DefinedCollection {
  const userSchema = definition.schema ?? z.object({});
  const base =
    definition.type === "page" ? metaSchema.extend(pageSchema.shape) : metaSchema;

  return {
    type: definition.type,
    source: definition.source,
    schema: base.extend(userSchema.shape),
    extraKeys: Object.keys(userSchema.shape),
  };
}

export function defineContentConfig(config: {
  collections: Record<string, DefinedCollection>;
}): ContentConfig {
  return config;
}

export { z };
