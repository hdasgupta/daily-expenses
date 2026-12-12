import React, { useMemo, useState } from "react";
import { FileText, Search } from "lucide-react";
import Modal from "./Modal";
import { APP_VERSION, REQUIREMENTS_MARKDOWN } from "../lib/appVersion";

function renderInlineMarkdown(text, keyPrefix) {
  const tokens = [];
  const pattern = /(\*\*[^*]+\*\*|`[^`]+`)/g;
  let lastIndex = 0;
  let match;
  let idx = 0;

  while ((match = pattern.exec(text)) !== null) {
    if (match.index > lastIndex) {
      tokens.push(text.slice(lastIndex, match.index));
    }
    const token = match[0];
    if (token.startsWith("**") && token.endsWith("**")) {
      tokens.push(<strong key={`${keyPrefix}-b-${idx++}`}>{token.slice(2, -2)}</strong>);
    } else if (token.startsWith("`") && token.endsWith("`")) {
      tokens.push(<code key={`${keyPrefix}-c-${idx++}`}>{token.slice(1, -1)}</code>);
    }
    lastIndex = pattern.lastIndex;
  }

  if (lastIndex < text.length) {
    tokens.push(text.slice(lastIndex));
  }
  return tokens.length ? tokens : text;
}

function parseMarkdownBlocks(markdown) {
  const lines = String(markdown || "").split(/\r?\n/);
  const blocks = [];
  let listItems = [];
  let quoteLines = [];
  let codeLines = null;

  const flushList = () => {
    if (listItems.length) {
      blocks.push({ type: "list", items: listItems });
      listItems = [];
    }
  };

  const flushQuote = () => {
    if (quoteLines.length) {
      blocks.push({ type: "quote", text: quoteLines.join(" ") });
      quoteLines = [];
    }
  };

  for (const rawLine of lines) {
    const trimmed = rawLine.trim();

    if (trimmed.startsWith("```")) {
      flushList();
      flushQuote();
      if (codeLines === null) {
        codeLines = [];
      } else {
        blocks.push({ type: "code", text: codeLines.join("\n") });
        codeLines = null;
      }
      continue;
    }

    if (codeLines !== null) {
      codeLines.push(rawLine);
      continue;
    }

    if (!trimmed) {
      flushList();
      flushQuote();
      continue;
    }

    if (/^---+$/.test(trimmed)) {
      flushList();
      flushQuote();
      blocks.push({ type: "hr" });
      continue;
    }

    const headingMatch = trimmed.match(/^(#{1,4})\s+(.+)$/);
    if (headingMatch) {
      flushList();
      flushQuote();
      blocks.push({
        type: "heading",
        level: headingMatch[1].length,
        text: headingMatch[2],
      });
      continue;
    }

    if (trimmed.startsWith(">")) {
      flushList();
      quoteLines.push(trimmed.replace(/^>\s?/, ""));
      continue;
    }

    const listMatch = rawLine.match(/^(\s*)-\s+(.+)$/);
    if (listMatch) {
      flushQuote();
      listItems.push({
        nested: listMatch[1].length >= 2,
        text: listMatch[2],
      });
      continue;
    }

    flushList();
    flushQuote();
    blocks.push({ type: "paragraph", text: trimmed });
  }

  flushList();
  flushQuote();
  if (codeLines !== null && codeLines.length) {
    blocks.push({ type: "code", text: codeLines.join("\n") });
  }

  return blocks;
}

export default function RequirementsModal({ open, onClose }) {
  const [query, setQuery] = useState("");

  const blocks = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) {
      return parseMarkdownBlocks(REQUIREMENTS_MARKDOWN);
    }
    const filteredLines = String(REQUIREMENTS_MARKDOWN || "")
      .split(/\r?\n/)
      .filter((line) => {
        const trimmed = line.trim();
        return /^#{1,4}\s+/.test(trimmed) || trimmed.toLowerCase().includes(q);
      });
    return parseMarkdownBlocks(filteredLines.join("\n"));
  }, [query]);

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={
        <span className="requirements-modal-title">
          <FileText size={16} />
          <span>Requirements & Changelog · v{APP_VERSION}</span>
        </span>
      }
      cardClassName="modal-card--wide requirements-modal"
      footer={
        <button type="button" className="secondary" onClick={onClose}>
          Close
        </button>
      }
    >
      <div className="requirements-toolbar">
        <div className="requirements-search-box">
          <Search size={14} />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Filter requirements or changelog…"
            aria-label="Filter requirements"
          />
        </div>
      </div>

      {!REQUIREMENTS_MARKDOWN ? (
        <div className="empty-card">REQUIREMENTS.md is not bundled in this build.</div>
      ) : blocks.length === 0 ? (
        <div className="empty-card">No matching entries found for "{query}".</div>
      ) : (
        <article className="requirements-md">
          {blocks.map((block, index) => {
            if (block.type === "hr") {
              return <hr key={`hr-${index}`} />;
            }
            if (block.type === "heading") {
              const Tag = `h${Math.min(4, Math.max(1, block.level))}`;
              return (
                <Tag key={`h-${index}`}>
                  {renderInlineMarkdown(block.text, `h-${index}`)}
                </Tag>
              );
            }
            if (block.type === "quote") {
              return (
                <blockquote key={`q-${index}`}>
                  {renderInlineMarkdown(block.text, `q-${index}`)}
                </blockquote>
              );
            }
            if (block.type === "code") {
              return (
                <pre key={`pre-${index}`}>
                  <code>{block.text}</code>
                </pre>
              );
            }
            if (block.type === "list") {
              return (
                <ul key={`ul-${index}`}>
                  {block.items.map((item, itemIdx) => (
                    <li
                      key={`li-${index}-${itemIdx}`}
                      className={item.nested ? "requirements-nested-item" : ""}
                    >
                      {renderInlineMarkdown(item.text, `li-${index}-${itemIdx}`)}
                    </li>
                  ))}
                </ul>
              );
            }
            return (
              <p key={`p-${index}`}>
                {renderInlineMarkdown(block.text, `p-${index}`)}
              </p>
            );
          })}
        </article>
      )}
    </Modal>
  );
}
