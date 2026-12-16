import type { Root as HastRoot } from "hast";

const EMBEDDED_HAST_CACHE_LIMIT = 256;
const embeddedHastCache = new Map<string, HastRoot>();

/**
 * Number of cached embedded card HAST entries. For tests.
 */
export function embeddedHastCacheSize(): number {
  return embeddedHastCache.size;
}

/**
 * Clear the embedded card HAST cache. For tests.
 */
export function resetEmbeddedHastCache(): void {
  embeddedHastCache.clear();
}

export function stripRawHastNodes(node: {
  type: string;
  value?: string;
  children?: unknown[];
}): void {
  if (!Array.isArray(node.children)) return;
  for (let i = 0; i < node.children.length; i++) {
    const child = node.children[i] as {
      type: string;
      value?: string;
      children?: unknown[];
    };
    if (child.type === "raw") {
      node.children[i] = { type: "text", value: child.value ?? "" };
    } else {
      stripRawHastNodes(child);
    }
  }
}

export function getOrCreateEmbeddedHast(
  key: string,
  build: () => HastRoot,
): HastRoot {
  let hast = embeddedHastCache.get(key);
  if (hast !== undefined) {
    embeddedHastCache.delete(key);
    embeddedHastCache.set(key, hast);
    return hast;
  }
  hast = build();
  stripRawHastNodes(hast as unknown as { type: string; children?: unknown[] });
  if (embeddedHastCache.size >= EMBEDDED_HAST_CACHE_LIMIT) {
    const oldest = embeddedHastCache.keys().next().value;
    if (oldest !== undefined) embeddedHastCache.delete(oldest);
  }
  embeddedHastCache.set(key, hast);
  return hast;
}
