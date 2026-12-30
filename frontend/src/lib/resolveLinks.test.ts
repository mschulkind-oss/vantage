import { describe, expect, it } from "vitest";
import { resolveLinks } from "vantage-md";

describe("resolveLinks", () => {
  it("preserves href-like text in prose, code elements, comments, and other attributes", () => {
    const html = [
      '<p>See <code>href=&quot;other.md&quot;</code> and literal href="other.md".</p>',
      '<!-- <a href="commented.md">skip</a> -->',
      '<p><a title=\'href="other.md"\' href="real.md">Link</a></p>',
    ].join("\n");

    const out = resolveLinks(html, {
      basePath: "/docs/",
      currentPath: "guides/setup.md",
    });

    expect(out).toContain("<code>href=&quot;other.md&quot;</code>");
    expect(out).toContain('literal href="other.md".');
    expect(out).toContain('<!-- <a href="commented.md">skip</a> -->');
    expect(out).toContain("title='href=\"other.md\"'");
    expect(out).toContain('href="/docs/guides/real.md"');
  });

  it("rewrites scheme-less filenames like http-guide.md while skipping real schemes, anchors, and root paths", () => {
    const html = [
      '<a href="http-guide.md">Guide</a>',
      '<a href="https://example.com/a">Ext</a>',
      '<a href="mailto:a@b.com">Mail</a>',
      '<a href="//cdn.example.com/a">Proto</a>',
      '<a href="#section">Frag</a>',
      '<a href="/root.md">Root</a>',
    ].join(" ");

    const out = resolveLinks(html, {
      basePath: "/docs",
      currentPath: "sub/index.md",
    });

    expect(out).toContain('href="/docs/sub/http-guide.md"');
    expect(out).toContain('href="https://example.com/a"');
    expect(out).toContain('href="mailto:a@b.com"');
    expect(out).toContain('href="//cdn.example.com/a"');
    expect(out).toContain('href="#section"');
    expect(out).toContain('href="/root.md"');
  });

  it("normalizes ../ segments and preserves full # fragments", () => {
    const html = '<a href="../other/page.md#part#sub">Link</a>';
    const out = resolveLinks(html, {
      basePath: "/docs/",
      currentPath: "guides/nested/setup.md",
    });

    expect(out).toBe('<a href="/docs/guides/other/page.md#part#sub">Link</a>');
  });

  it("escapes double quotes in rewritten href values", () => {
    const html = '<a href="other.md">Link</a>';
    const out = resolveLinks(html, {
      rewriter: () => 'bad"onclick="alert(1)',
    });

    expect(out).toBe('<a href="bad&quot;onclick=&quot;alert(1)">Link</a>');
  });

  it("preserves self-closing HTML tags with and without href attributes", () => {
    const html = [
      '<link href="style.css" />',
      "<link href=foo.css/>",
      '<img src="a.png" />',
      '<input type="checkbox" disabled />',
      "<br />",
      "<br/>",
    ].join("\n");

    const out = resolveLinks(html, {
      basePath: "/docs/",
      currentPath: "guides/setup.md",
    });

    expect(out).toBe(
      [
        '<link href="/docs/guides/style.css" />',
        '<link href="/docs/guides/foo.css"/>',
        '<img src="a.png" />',
        '<input type="checkbox" disabled />',
        "<br />",
        "<br/>",
      ].join("\n"),
    );
  });
});
