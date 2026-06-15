// @vitest-environment node
import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { ContentRenderer } from "../app/lib/content/renderer";
import { parseMarkdown } from "../app/lib/content/parser";

describe("ContentRenderer (backed by @comark/react)", () => {
  it("renders a minimark tree to HTML", async () => {
    const doc = await parseMarkdown(`# Hi\n\nA **bold** [link](/x).\n`, {
      id: "t.md",
      stem: "t",
    });
    const html = renderToStaticMarkup(<ContentRenderer value={doc} />);
    expect(html).toContain('<h1 id="hi">Hi</h1>');
    expect(html).toContain("<strong>bold</strong>");
    expect(html).toContain('<a href="/x">link</a>');
  });

  it("resolves HTML attributes from the AST (class etc.)", () => {
    const html = renderToStaticMarkup(
      <ContentRenderer
        value={{ type: "minimark", value: [["p", { class: "lead" }, "x"]] }}
      />,
    );
    expect(html).toContain('<p class="lead">x</p>');
  });

  it("supports component overrides per tag", async () => {
    const doc = await parseMarkdown(`para text`, { id: "p.md", stem: "p" });
    const html = renderToStaticMarkup(
      <ContentRenderer
        value={doc}
        components={{
          p: ({ children }) => <p data-custom="yes">{children}</p>,
        }}
      />,
    );
    expect(html).toContain('<p data-custom="yes">para text</p>');
  });

  it("renders MDC/Comark block components mapped to React components", async () => {
    const doc = await parseMarkdown(
      `::callout{type="info"}\nImportant **note**.\n::\n`,
      { id: "c.md", stem: "c" },
    );
    const html = renderToStaticMarkup(
      <ContentRenderer
        value={doc}
        components={{
          callout: ({ type, children }) => (
            <div className={`callout callout-${String(type)}`}>{children}</div>
          ),
        }}
      />,
    );
    expect(html).toContain('<div class="callout callout-info">');
    expect(html).toContain("<strong>note</strong>");
  });

  it("renders inline Comark components with props", async () => {
    const doc = await parseMarkdown(`Status: :badge{color="red" label="New"}\n`, {
      id: "b.md",
      stem: "b",
    });
    const html = renderToStaticMarkup(
      <ContentRenderer
        value={doc}
        components={{
          badge: ({ color, label }) => (
            <span className={`badge badge-${String(color)}`}>{String(label)}</span>
          ),
        }}
      />,
    );
    expect(html).toContain('<span class="badge badge-red">New</span>');
  });

  it("renders nothing for empty input", () => {
    expect(renderToStaticMarkup(<ContentRenderer value={null} />)).toBe("");
  });
});
