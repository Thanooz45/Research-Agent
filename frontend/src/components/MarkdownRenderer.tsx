import React, { useMemo, useState } from "react";
import ReactMarkdown from "react-markdown";
import rehypeKatex from "rehype-katex";
import rehypeSanitize from "rehype-sanitize";
import remarkGfm from "remark-gfm";
import remarkMath from "remark-math";
import { Check, Copy, ExternalLink, FileText } from "lucide-react";
import type { Citation } from "../types/contracts";

const SANITIZE_SCHEMA = {
  tagNames: [
    "p",
    "br",
    "strong",
    "em",
    "del",
    "code",
    "pre",
    "blockquote",
    "ul",
    "ol",
    "li",
    "h1",
    "h2",
    "h3",
    "h4",
    "table",
    "thead",
    "tbody",
    "tr",
    "th",
    "td",
    "hr",
    "a",
    "span",
    "div",
    "sup",
    "sub",
  ],
  attributes: {
    "*": ["className"],
    a: ["href", "title", "target", "rel"],
    code: ["className"],
    th: ["align"],
    td: ["align"],
  },
  protocols: {
    href: ["http", "https", "mailto"],
  },
};

function injectCitationLinks(markdown: string, citations: Citation[]): string {
  if (!citations.length) return markdown;
  const validIds = new Set(citations.map((c) => c.citation_id));
  // Split out fenced code blocks so we never rewrite [1] inside code examples.
  const parts = markdown.split(/(```[\s\S]*?```)/g);
  return parts
    .map((segment, index) => {
      if (index % 2 === 1) return segment;
      return segment.replace(/\[(\d+|(?:C|M)\d+)\](?!\()/g, (match, id: string) => {
        if (!validIds.has(id)) return match;
        return `[${id}](https://cite.local/${encodeURIComponent(id)})`;
      });
    })
    .join("");
}

function CitationChip({
  citation,
  onOpen,
}: {
  citation: Citation;
  onOpen: (citation: Citation) => void;
}) {
  const location = citation.location_label || (citation.page ? `Page ${citation.page}` : "Web source");
  return (
    <span className="cite-chip-wrap">
      <button
        type="button"
        className="cite-chip"
        aria-label={`Open source ${citation.citation_id}: ${citation.title}`}
        onClick={() => onOpen(citation)}
      >
        {citation.citation_id}
      </button>
      <span className="cite-hover-card" role="tooltip">
        <span className="cite-hover-head">
          {citation.source_kind === "rag" ? <FileText size={13} /> : <ExternalLink size={13} />}
          <strong>{citation.title}</strong>
        </span>
        <span className="cite-hover-loc">{location}</span>
        <span className="cite-hover-quote">{citation.quote.slice(0, 200)}{citation.quote.length > 200 ? "…" : ""}</span>
      </span>
    </span>
  );
}

function CodeBlock({
  className,
  children,
}: {
  className?: string;
  children?: React.ReactNode;
}) {
  const [copied, setCopied] = useState(false);
  const langMatch = /language-([a-z0-9_+-]+)/i.exec(className || "");
  const language = langMatch?.[1] || "code";
  const text = String(children ?? "").replace(/\n$/, "");

  function handleCopy() {
    void navigator.clipboard?.writeText(text).then(() => {
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1600);
    });
  }

  return (
    <div className="code-block">
      <div className="code-block-head">
        <span>{language}</span>
        <button type="button" className="code-copy-btn" onClick={handleCopy} aria-label="Copy code">
          {copied ? <Check size={14} /> : <Copy size={14} />}
          <span>{copied ? "Copied" : "Copy"}</span>
        </button>
      </div>
      <pre>
        <code className={className}>{text}</code>
      </pre>
    </div>
  );
}

export function MarkdownRenderer({
  content,
  citations = [],
  onOpenCitation,
}: {
  content: string;
  citations?: Citation[];
  onOpenCitation?: (citation: Citation) => void;
}) {
  const byId = useMemo(() => {
    const map = new Map<string, Citation>();
    citations.forEach((c) => map.set(c.citation_id, c));
    return map;
  }, [citations]);

  const processed = useMemo(() => injectCitationLinks(content, citations), [content, citations]);

  return (
    <div className="markdown-body">
      <ReactMarkdown
        remarkPlugins={[remarkGfm, remarkMath]}
        rehypePlugins={[[rehypeSanitize, SANITIZE_SCHEMA], rehypeKatex]}
        components={{
          a({ href, children }) {
            if (href?.startsWith("https://cite.local/")) {
              const id = decodeURIComponent(href.slice("https://cite.local/".length));
              const citation = byId.get(id);
              if (citation && onOpenCitation) {
                return <CitationChip citation={citation} onOpen={onOpenCitation} />;
              }
            }
            return (
              <a href={href} target="_blank" rel="noreferrer noopener">
                {children}
              </a>
            );
          },
          pre({ children }) {
            const child = React.Children.toArray(children)[0];
            if (React.isValidElement<{ className?: string; children?: React.ReactNode }>(child)) {
              return <CodeBlock className={child.props.className}>{child.props.children}</CodeBlock>;
            }
            return <pre>{children}</pre>;
          },
        }}
      >
        {processed}
      </ReactMarkdown>
    </div>
  );
}
