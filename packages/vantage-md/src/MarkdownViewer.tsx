/**
 * React markdown viewer component.
 *
 * Renders markdown with the full Vantage pipeline: GFM, math, syntax
 * highlighting, mermaid diagrams, line anchors, and frontmatter display.
 *
 * This is a standalone component with no dependency on Vantage's stores,
 * router, or review system.
 */

import React, { memo, useCallback, useMemo, useRef } from "react";
import ReactMarkdown, { type ExtraProps } from "react-markdown";
import { buildPipeline } from "./pipeline.js";
import { parseFrontmatter } from "./frontmatter.js";
import { MermaidDiagram } from "./MermaidDiagram.js";
import { FrontmatterDisplay } from "./FrontmatterDisplay.js";
import { useLineAnchor } from "./useLineAnchor.js";
import { parseLineAnchor } from "./lineAnchor.js";
import { scrollToLineAnchor } from "./scrollToLineAnchor.js";

const SCHEME_RE = /^[a-zA-Z][a-zA-Z0-9+.-]*:/;

function resolveRelativePath(
  currentPath: string,
  relativePath: string,
): string {
  const parts = currentPath.split("/");
  parts.pop();
  const combined =
    parts.length > 0 ? `${parts.join("/")}/${relativePath}` : relativePath;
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

function decodeFragment(fragment: string): string {
  try {
    return decodeURIComponent(fragment);
  } catch {
    return fragment;
  }
}

export interface MarkdownViewerProps {
  /** Markdown content to render */
  content: string;
  /** Current file path (used for resolving relative links and images) */
  currentPath?: string;
  /** URL hash for line anchor highlighting (e.g. "#L42") */
  hash?: string;
  /** Base URL for resolving relative links */
  baseUrl?: string;
  /** Base URL for loading images via API (e.g. "/api") */
  imageApiBase?: string;
  /** Additional CSS class names */
  className?: string;
  /** Callback when an internal link is clicked */
  onNavigate?: (path: string) => void;
  /**
   * Omit the frontmatter card, for a panel embedding the prose of a document
   * that is already titled by its own chrome.
   *
   * The card is the only thing this drops: the render chain, link and image
   * resolution, mermaid handling and line-anchor hook are unchanged, so an
   * embedded viewer is the page viewer minus the card rather than a second
   * implementation of the chain. Default `false`.
   */
  hideFrontmatter?: boolean;
}

const MarkdownViewerInner: React.FC<MarkdownViewerProps> = ({
  content,
  currentPath = "",
  hash = "",
  baseUrl = "/",
  imageApiBase,
  className,
  onNavigate,
  hideFrontmatter = false,
}) => {
  const containerRef = useRef<HTMLDivElement>(null);

  // Line anchor highlighting
  useLineAnchor(containerRef, hash);

  // Parse frontmatter from content
  const { frontmatter, body, bodyLineOffset } = useMemo(() => {
    return parseFrontmatter(content);
  }, [content]);

  // The chain lives in ./pipeline.ts so this viewer, the app's viewer, and the
  // CLI checker cannot drift apart. `bodyLineOffset` makes `data-source-line`
  // count file lines — a `#L42` link is read against the whole file, not the
  // frontmatter-stripped body rendered here.
  const { remarkPlugins, rehypePlugins } = useMemo(
    () => buildPipeline({ bodyLineOffset }),
    [bodyLineOffset],
  );

  const handleLinkClick = useCallback(
    (e: React.MouseEvent<HTMLAnchorElement>, href: string) => {
      // Anchor links within the same doc
      if (href.startsWith("#")) {
        e.preventDefault();
        if (parseLineAnchor(href)) {
          if (containerRef.current) {
            scrollToLineAnchor(containerRef.current, href);
          }
          return;
        }
        const id = decodeFragment(href.slice(1));
        const el = document.getElementById(id);
        if (el) {
          const scrollContainer =
            el.closest("[data-content-scroll]") ||
            el.closest(".overflow-y-auto");
          if (scrollContainer) {
            const offset =
              el.getBoundingClientRect().top -
              scrollContainer.getBoundingClientRect().top +
              scrollContainer.scrollTop;
            scrollContainer.scrollTo({ top: offset - 16 });
          } else {
            el.scrollIntoView();
          }
        }
        return;
      }

      // External links — let the browser handle them
      if (href.startsWith("//") || SCHEME_RE.test(href)) return;

      // Internal links — delegate to onNavigate if provided
      if (onNavigate) {
        // Respect Ctrl+click, Cmd+click
        if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;

        e.preventDefault();
        if (href.startsWith("/")) {
          onNavigate(href);
          return;
        }
        const hashIdx = href.indexOf("#");
        const pathPart = hashIdx === -1 ? href : href.slice(0, hashIdx);
        const hashPart = hashIdx === -1 ? "" : href.slice(hashIdx);
        const resolvedPath = resolveRelativePath(currentPath, pathPart);
        onNavigate(resolvedPath + hashPart);
      }
    },
    [currentPath, onNavigate],
  );

  const resolveHref = useCallback(
    (href: string | undefined): string => {
      if (!href) return "";
      if (
        href.startsWith("//") ||
        SCHEME_RE.test(href) ||
        href.startsWith("#") ||
        href.startsWith("/")
      ) {
        return href;
      }

      const hashIdx = href.indexOf("#");
      const pathPart = hashIdx === -1 ? href : href.slice(0, hashIdx);
      const hashPart = hashIdx === -1 ? "" : href.slice(hashIdx);
      const resolvedPath = resolveRelativePath(currentPath, pathPart);
      const base = baseUrl.endsWith("/") ? baseUrl : `${baseUrl}/`;
      return `${base}${resolvedPath}${hashPart}`;
    },
    [currentPath, baseUrl],
  );

  const transformImageUri = useCallback(
    (uri: string, key?: string) => {
      if (key === "href") return uri;
      if (uri.startsWith("//") || SCHEME_RE.test(uri)) return uri;

      if (uri.startsWith("/")) {
        if (imageApiBase) {
          return `${imageApiBase.replace(/\/$/, "")}/content?path=${encodeURIComponent(uri.replace(/^\/+/, ""))}`;
        }
        return uri;
      }

      const resolvedPath = resolveRelativePath(currentPath, uri);

      if (imageApiBase) {
        return `${imageApiBase.replace(/\/$/, "")}/content?path=${encodeURIComponent(resolvedPath)}`;
      }
      const base = baseUrl.endsWith("/") ? baseUrl : `${baseUrl}/`;
      return `${base}${resolvedPath}`;
    },
    [currentPath, baseUrl, imageApiBase],
  );

  // Every override takes `node` out before it spreads the rest. react-markdown
  // passes each one the hast element it renders, and that is not an attribute:
  // spread onto the DOM element, it becomes `node="[object Object]"`.
  const markdownComponents = useMemo(
    () => ({
      a({
        node,
        href,
        children,
        ...props
      }: {
        href?: string;
        children?: React.ReactNode;
      } & React.AnchorHTMLAttributes<HTMLAnchorElement> &
        ExtraProps) {
        return (
          <a
            // An `<a>` the document wrote without an `href` keeps none. An
            // empty one would make it a link to this page.
            href={href === undefined ? undefined : resolveHref(href)}
            onClick={(e) => href && handleLinkClick(e, href)}
            {...props}
          >
            {children}
          </a>
        );
      },
      code(
        props: {
          children?: React.ReactNode;
          className?: string;
        } & React.HTMLAttributes<HTMLElement> &
          ExtraProps,
      ) {
        const { node, children, className: codeClassName, ...rest } = props;
        const match = /language-(\w+)/.exec(codeClassName || "");
        if (match && match[1] === "mermaid") {
          return <MermaidDiagram code={String(children).replace(/\n$/, "")} />;
        }
        return (
          <code className={codeClassName} {...rest}>
            {children}
          </code>
        );
      },
    }),
    [handleLinkClick, resolveHref],
  );

  const proseClasses = [
    "prose prose-slate dark:prose-invert max-w-none",
    "prose-headings:font-semibold prose-headings:tracking-tight prose-headings:text-slate-900 dark:prose-headings:text-slate-100",
    "prose-h1:text-[2em] prose-h1:mb-3 prose-h1:pb-[0.3em] prose-h1:border-b prose-h1:border-slate-200 dark:prose-h1:border-slate-700",
    "prose-h2:text-[1.5em] prose-h2:mt-6 prose-h2:mb-3 prose-h2:pb-[0.3em] prose-h2:border-b prose-h2:border-slate-200 dark:prose-h2:border-slate-700",
    "prose-h3:text-[1.25em] prose-h3:mt-6 prose-h3:mb-2",
    "prose-h4:text-[1em] prose-h4:mt-6 prose-h4:mb-2",
    "prose-p:text-slate-700 dark:prose-p:text-slate-300 prose-p:leading-[1.5] prose-p:my-[16px]",
    "prose-ul:my-[16px] prose-ul:list-disc prose-li:my-0.5 prose-li:marker:text-slate-900 dark:prose-li:marker:text-slate-300",
    "prose-ol:my-[16px] prose-li:marker:text-slate-900 dark:prose-li:marker:text-slate-300",
    "prose-pre:bg-slate-50 dark:prose-pre:bg-slate-800 prose-pre:border prose-pre:border-slate-200 dark:prose-pre:border-slate-700 prose-pre:p-4 prose-pre:rounded-md prose-pre:text-[85%] prose-pre:leading-[1.45]",
    "prose-a:text-blue-600 dark:prose-a:text-blue-400 prose-a:no-underline hover:prose-a:underline",
    // Inline, not block: see the app viewer's note on the same line — badges
    // on adjacent source lines are one paragraph, and Tailwind's preflight
    // would stack them. Spacing comes from the wrapping `<p>`.
    "prose-img:inline-block prose-img:rounded-lg prose-img:my-0",
    "prose-blockquote:border-l-[0.25em] prose-blockquote:border-slate-300 dark:prose-blockquote:border-slate-600 prose-blockquote:pl-4 prose-blockquote:text-slate-600 dark:prose-blockquote:text-slate-400 prose-blockquote:italic",
    "prose-code:before:content-none prose-code:after:content-none",
    "prose-code:bg-slate-100 dark:prose-code:bg-slate-800 prose-code:px-[0.4em] prose-code:py-[0.2em] prose-code:rounded-md prose-code:text-slate-800 dark:prose-code:text-slate-200 prose-code:font-mono prose-code:text-[85%] prose-code:font-normal prose-code:border prose-code:border-slate-200/50 dark:prose-code:border-slate-700/50",
    "prose-table:text-sm",
    "prose-th:px-3 prose-th:py-1.5 prose-th:border prose-th:border-slate-200 dark:prose-th:border-slate-700",
    "prose-td:px-3 prose-td:py-1.5 prose-td:border prose-td:border-slate-200 dark:prose-td:border-slate-700",
  ].join(" ");

  return (
    <div
      ref={containerRef}
      className={className ? `${proseClasses} ${className}` : proseClasses}
    >
      {!hideFrontmatter && <FrontmatterDisplay frontmatter={frontmatter} />}
      <ReactMarkdown
        remarkPlugins={remarkPlugins}
        rehypePlugins={rehypePlugins}
        urlTransform={transformImageUri}
        components={markdownComponents}
      >
        {body}
      </ReactMarkdown>
    </div>
  );
};

// Every prop is compared, not the four that used to be here: a panel that
// changed `baseUrl`, `imageApiBase`, `onNavigate` or `hideFrontmatter` kept the
// previous render, because a comparator that omits a prop says that prop can
// never change. Callers memoize their callbacks; this must not assume it.
export const MarkdownViewer = memo(
  MarkdownViewerInner,
  (prevProps, nextProps) =>
    prevProps.content === nextProps.content &&
    prevProps.currentPath === nextProps.currentPath &&
    prevProps.hash === nextProps.hash &&
    prevProps.baseUrl === nextProps.baseUrl &&
    prevProps.imageApiBase === nextProps.imageApiBase &&
    prevProps.className === nextProps.className &&
    prevProps.onNavigate === nextProps.onNavigate &&
    prevProps.hideFrontmatter === nextProps.hideFrontmatter,
);
