import React, { useMemo, useState } from "react";
import {
  ChevronDown,
  ChevronRight,
  ChevronsDownUp,
  ChevronsUpDown,
  FileText,
  Search,
} from "lucide-react";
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

function parseMarkdownBlocks(lines) {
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

function parseRequirementsTree(markdown) {
  const lines = String(markdown || "").split(/\r?\n/);
  const introLines = [];
  const sections = [];
  let currentSection = null;
  let currentSub = null;

  for (const line of lines) {
    const trimmed = line.trim();
    const h2 = trimmed.match(/^##\s+(.+)$/);
    const h3 = trimmed.match(/^###\s+(.+)$/);

    if (h2) {
      currentSub = null;
      currentSection = {
        id: `sec-${sections.length}-${h2[1].toLowerCase().replace(/[^a-z0-9]+/g, "-")}`,
        title: h2[1],
        lines: [],
        subsections: [],
      };
      sections.push(currentSection);
      continue;
    }

    if (h3 && currentSection) {
      currentSub = {
        id: `${currentSection.id}-sub-${currentSection.subsections.length}`,
        title: h3[1],
        lines: [],
      };
      currentSection.subsections.push(currentSub);
      continue;
    }

    if (currentSub) {
      currentSub.lines.push(line);
    } else if (currentSection) {
      currentSection.lines.push(line);
    } else {
      introLines.push(line);
    }
  }

  return {
    introBlocks: parseMarkdownBlocks(introLines),
    sections: sections.map((sec) => ({
      id: sec.id,
      title: sec.title,
      blocks: parseMarkdownBlocks(sec.lines),
      subsections: sec.subsections.map((sub) => ({
        id: sub.id,
        title: sub.title,
        blocks: parseMarkdownBlocks(sub.lines),
      })),
    })),
  };
}

function renderBlocks(blocks, keyPrefix) {
  return blocks.map((block, index) => {
    if (block.type === "hr") {
      return <hr key={`${keyPrefix}-hr-${index}`} />;
    }
    if (block.type === "heading") {
      const Tag = `h${Math.min(4, Math.max(1, block.level))}`;
      return (
        <Tag key={`${keyPrefix}-h-${index}`}>
          {renderInlineMarkdown(block.text, `${keyPrefix}-h-${index}`)}
        </Tag>
      );
    }
    if (block.type === "quote") {
      return (
        <blockquote key={`${keyPrefix}-q-${index}`}>
          {renderInlineMarkdown(block.text, `${keyPrefix}-q-${index}`)}
        </blockquote>
      );
    }
    if (block.type === "code") {
      return (
        <pre key={`${keyPrefix}-pre-${index}`}>
          <code>{block.text}</code>
        </pre>
      );
    }
    if (block.type === "list") {
      return (
        <ul key={`${keyPrefix}-ul-${index}`}>
          {block.items.map((item, itemIdx) => (
            <li
              key={`${keyPrefix}-li-${index}-${itemIdx}`}
              className={item.nested ? "requirements-nested-item" : ""}
            >
              {renderInlineMarkdown(item.text, `${keyPrefix}-li-${index}-${itemIdx}`)}
            </li>
          ))}
        </ul>
      );
    }
    return (
      <p key={`${keyPrefix}-p-${index}`}>
        {renderInlineMarkdown(block.text, `${keyPrefix}-p-${index}`)}
      </p>
    );
  });
}

export default function RequirementsModal({ open, onClose }) {
  const [query, setQuery] = useState("");
  const [collapsedIds, setCollapsedIds] = useState(() => new Set());

  const tree = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) {
      return parseRequirementsTree(REQUIREMENTS_MARKDOWN);
    }
    const filteredLines = String(REQUIREMENTS_MARKDOWN || "")
      .split(/\r?\n/)
      .filter((line) => {
        const trimmed = line.trim();
        return /^#{1,4}\s+/.test(trimmed) || trimmed.toLowerCase().includes(q);
      });
    const parsed = parseRequirementsTree(filteredLines.join("\n"));
    parsed.sections = parsed.sections
      .map((sec) => ({
        ...sec,
        subsections: sec.subsections.filter(
          (sub) => sub.blocks.length > 0 || sub.title.toLowerCase().includes(q),
        ),
      }))
      .filter(
        (sec) =>
          sec.blocks.length > 0 ||
          sec.subsections.length > 0 ||
          sec.title.toLowerCase().includes(q),
      );
    return parsed;
  }, [query]);

  const allToggleIds = useMemo(() => {
    const ids = [];
    tree.sections.forEach((sec) => {
      ids.push(sec.id);
      sec.subsections.forEach((sub) => ids.push(sub.id));
    });
    return ids;
  }, [tree]);

  const isSearching = Boolean(query.trim());
  const allCollapsed =
    !isSearching && allToggleIds.length > 0 && allToggleIds.every((id) => collapsedIds.has(id));

  const toggleAll = () => {
    if (allCollapsed) {
      setCollapsedIds(new Set());
    } else {
      setCollapsedIds(new Set(allToggleIds));
    }
  };

  const toggleSection = (id) => {
    setCollapsedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) {
        next.delete(id);
      } else {
        next.add(id);
      }
      return next;
    });
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={
        <span className="requirements-modal-title">
          <FileText size={16} />
          <span>Requirements &amp; Changelog · v{APP_VERSION}</span>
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
        {allToggleIds.length > 0 ? (
          <button
            type="button"
            className="icon-button requirements-toggle-all-btn"
            onClick={toggleAll}
            disabled={isSearching}
            title={allCollapsed ? "Expand all requirements" : "Collapse all requirements"}
            aria-label={allCollapsed ? "Expand all requirements" : "Collapse all requirements"}
          >
            {allCollapsed ? <ChevronsUpDown size={16} /> : <ChevronsDownUp size={16} />}
          </button>
        ) : null}
      </div>

      {!REQUIREMENTS_MARKDOWN ? (
        <div className="empty-card">REQUIREMENTS.md is not bundled in this build.</div>
      ) : tree.sections.length === 0 && tree.introBlocks.length === 0 ? (
        <div className="empty-card">No matching entries found for "{query}".</div>
      ) : (
        <article className="requirements-md">
          {!isSearching ? renderBlocks(tree.introBlocks, "intro") : null}

          {tree.sections.map((sec) => {
            const secCollapsed = !isSearching && collapsedIds.has(sec.id);
            return (
              <section key={sec.id} className="requirements-section">
                <button
                  type="button"
                  className="requirements-section-toggle"
                  aria-expanded={!secCollapsed}
                  onClick={() => toggleSection(sec.id)}
                >
                  <span className="requirements-section-heading">
                    {secCollapsed ? <ChevronRight size={16} /> : <ChevronDown size={16} />}
                    <span>{renderInlineMarkdown(sec.title, `${sec.id}-t`)}</span>
                  </span>
                </button>

                {!secCollapsed ? (
                  <div className="requirements-section-body">
                    {renderBlocks(sec.blocks, sec.id)}
                    {sec.subsections.map((sub) => {
                      const subCollapsed = !isSearching && collapsedIds.has(sub.id);
                      return (
                        <div key={sub.id} className="requirements-subsection">
                          <button
                            type="button"
                            className="requirements-subsection-toggle"
                            aria-expanded={!subCollapsed}
                            onClick={() => toggleSection(sub.id)}
                          >
                            <span className="requirements-section-heading">
                              {subCollapsed ? (
                                <ChevronRight size={14} />
                              ) : (
                                <ChevronDown size={14} />
                              )}
                              <span>{renderInlineMarkdown(sub.title, `${sub.id}-t`)}</span>
                            </span>
                          </button>
                          {!subCollapsed ? (
                            <div className="requirements-subsection-body">
                              {renderBlocks(sub.blocks, sub.id)}
                            </div>
                          ) : null}
                        </div>
                      );
                    })}
                  </div>
                ) : null}
              </section>
            );
          })}
        </article>
      )}
    </Modal>
  );
}
