/**
 * Rewrite relative links in rendered markdown HTML.
 *
 * After `renderMarkdown()` produces HTML, relative `href` values need to
 * be mapped to the consumer's routing structure. This utility handles that
 * without requiring a DOM — it operates on the HTML string directly.
 */

export interface ResolveLinkOptions {
  /** Base path to prepend to relative links (default: "/") */
  basePath?: string;
  /**
   * Custom rewriter function. Called for every relative href.
   * Return the rewritten href, or null to leave it unchanged.
   * If provided, basePath is ignored.
   */
  rewriter?: (href: string, currentPath: string) => string | null;
  /** Current file path — used to resolve relative references like `./other.md` */
  currentPath?: string;
}

/**
 * Rewrite relative links in rendered HTML.
 *
 * Processes all `href="..."` attributes, skipping:
 * - Absolute URLs (http://, https://, mailto:, etc.)
 * - Anchor-only links (#section)
 * - Already-absolute paths (/path/to/file)
 *
 * @example
 * ```ts
 * import { renderMarkdown, resolveLinks } from "vantage-md";
 *
 * const { html } = await renderMarkdown(content);
 *
 * // Simple: prepend a base path
 * const resolved = resolveLinks(html, { basePath: "/docs/", currentPath: "guides/setup.md" });
 *
 * // Custom: full control over link rewriting
 * const resolved = resolveLinks(html, {
 *   currentPath: "guides/setup.md",
 *   rewriter: (href, currentPath) => `/kb/${currentPath}/../${href}`,
 * });
 * ```
 */
const SCHEME_RE = /^[a-zA-Z][a-zA-Z0-9+.-]*:/;

function normalizeRelativePath(currentDir: string, pathPart: string): string {
  const combined = currentDir ? `${currentDir}/${pathPart}` : pathPart;
  const out: string[] = [];
  for (const segment of combined.split("/")) {
    if (segment === "" || segment === ".") continue;
    if (segment === "..") {
      if (out.length > 0) out.pop();
      continue;
    }
    out.push(segment);
  }
  return out.join("/");
}

function escapeAttrValue(value: string): string {
  return value.replace(/"/g, "&quot;");
}

export function resolveLinks(
  html: string,
  options: ResolveLinkOptions = {},
): string {
  const { basePath = "/", rewriter, currentPath = "" } = options;

  // Resolve the directory of the current file
  const parts = currentPath.split("/");
  parts.pop(); // remove filename
  const currentDir = parts.join("/");
  const base = basePath.endsWith("/") ? basePath : `${basePath}/`;

  const rewriteHref = (href: string): string | null => {
    // Skip absolute URLs, protocol-relative URLs, anchors, and root-relative paths
    if (
      SCHEME_RE.test(href) ||
      href.startsWith("//") ||
      href.startsWith("#") ||
      href.startsWith("/")
    ) {
      return null;
    }

    if (rewriter) {
      return rewriter(href, currentPath);
    }

    // Default: resolve relative to currentPath, prepend basePath
    const hashIdx = href.indexOf("#");
    const pathPart = hashIdx === -1 ? href : href.slice(0, hashIdx);
    const hashPart = hashIdx === -1 ? "" : href.slice(hashIdx);
    const resolvedPath = normalizeRelativePath(currentDir, pathPart);

    return `${base}${resolvedPath}${hashPart}`;
  };

  // Match HTML comments (skip) or HTML start tags (rewrite href attributes only)
  return html.replace(
    /<!--[\s\S]*?-->|<([a-zA-Z][a-zA-Z0-9-]*)(\s+(?:[^>"'/]|\/(?!>)|"[^"]*"|'[^']*')*)?(\s*\/)?>/g,
    (
      tagMatch: string,
      tagName?: string,
      attrs?: string,
      selfClose?: string,
    ): string => {
      if (!tagName || !attrs) return tagMatch;

      const updatedAttrs = attrs.replace(
        /(\s+[a-zA-Z_:][a-zA-Z0-9_.:-]*)(\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g,
        (
          attrMatch: string,
          attrName: string,
          eqAndVal?: string,
          dq?: string,
          sq?: string,
          uq?: string,
        ): string => {
          if (
            eqAndVal === undefined ||
            attrName.trim().toLowerCase() !== "href"
          ) {
            return attrMatch;
          }
          const href = dq ?? sq ?? uq ?? "";
          const rewritten = rewriteHref(href);
          if (rewritten === null) return attrMatch;
          return `${attrName}="${escapeAttrValue(rewritten)}"`;
        },
      );

      return `<${tagName}${updatedAttrs}${selfClose ?? ""}>`;
    },
  );
}
