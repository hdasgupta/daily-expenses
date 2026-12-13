import React, { useEffect, useMemo, useState } from "react";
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
  let currentL2 = null;
  let currentL3 = null;
  let currentL4 = null;

  for (const line of lines) {
    const trimmed = line.trim();
    const h2 = trimmed.match(/^##\s+(.+)$/);
    const h3 = trimmed.match(/^###\s+(.+)$/);
    const h4 = trimmed.match(/^####\s+(.+)$/);

    if (h2) {
      currentL3 = null;
      currentL4 = null;
      currentL2 = {
        id: `l2-${sections.length}`,
        level: 2,
        title: h2[1],
        lines: [],
        children: [],
      };
      sections.push(currentL2);
      continue;
    }

    if (h3 && currentL2) {
      currentL4 = null;
      currentL3 = {
        id: `${currentL2.id}-l3-${currentL2.children.length}`,
        level: 3,
        title: h3[1],
        lines: [],
        children: [],
      };
      currentL2.children.push(currentL3);
      continue;
    }

    if (h4 && (currentL3 || currentL2)) {
      const parent = currentL3 || currentL2;
      currentL4 = {
        id: `${parent.id}-l4-${parent.children.length}`,
        level: 4,
        title: h4[1],
        lines: [],
        children: [],
      };
      parent.children.push(currentL4);
      continue;
    }

    if (currentL4) {
      currentL4.lines.push(line);
    } else if (currentL3) {
      currentL3.lines.push(line);
    } else if (currentL2) {
      currentL2.lines.push(line);
    } else {
      introLines.push(line);
    }
  }

  const finalizeNode = (node) => ({
    id: node.id,
    level: node.level,
    title: node.title,
    blocks: parseMarkdownBlocks(node.lines),
    children: node.children.map(finalizeNode),
  });

  return {
    introBlocks: parseMarkdownBlocks(introLines),
    sections: sections.map(finalizeNode),
  };
}

function collectBlockLeafIds(blocks, keyPrefix, out) {
  blocks.forEach((block, index) => {
    if (block.type === "paragraph") {
      out.push(`${keyPrefix}-p-${index}`);
    } else if (block.type === "quote") {
      out.push(`${keyPrefix}-q-${index}`);
    } else if (block.type === "list") {
      block.items.forEach((_, itemIdx) => {
        out.push(`${keyPrefix}-li-${index}-${itemIdx}`);
      });
    }
  });
}

function collectNodeIds(nodes, out = []) {
  for (const node of nodes) {
    out.push(node.id);
    collectBlockLeafIds(node.blocks || [], node.id, out);
    if (node.children?.length) {
      collectNodeIds(node.children, out);
    }
  }
  return out;
}

function filterTreeNodes(nodes, q) {
  const result = [];
  for (const node of nodes) {
    const filteredChildren = filterTreeNodes(node.children || [], q);
    const matchesSelf = node.title.toLowerCase().includes(q) || node.blocks.length > 0;
    if (matchesSelf || filteredChildren.length > 0) {
      result.push({
        ...node,
        children: filteredChildren,
      });
    }
  }
  return result;
}

function CollapsibleEntry({ id, isCollapsed, onToggle, className = "", children }) {
  return (
    <button
      type="button"
      className={`requirements-entry-toggle${isCollapsed ? " is-collapsed" : ""}${className ? ` ${className}` : ""}`}
      aria-expanded={!isCollapsed}
      onClick={() => onToggle(id)}
      title={isCollapsed ? "Click to expand" : "Click to collapse"}
    >
      <span className="requirements-entry-chevron" aria-hidden="true">
        {isCollapsed ? <ChevronRight size={13} /> : <ChevronDown size={13} />}
      </span>
      <span className="requirements-entry-text">{children}</span>
    </button>
  );
}

function renderBlocks(blocks, keyPrefix, { isSearching, collapsedIds, onToggle }) {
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
      const entryId = `${keyPrefix}-q-${index}`;
      const isCollapsed = !isSearching && collapsedIds.has(entryId);
      return (
        <blockquote key={entryId} className="requirements-entry-quote">
          <CollapsibleEntry id={entryId} isCollapsed={isCollapsed} onToggle={onToggle}>
            {renderInlineMarkdown(block.text, entryId)}
          </CollapsibleEntry>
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
        <ul key={`${keyPrefix}-ul-${index}`} className="requirements-entry-list">
          {block.items.map((item, itemIdx) => {
            const entryId = `${keyPrefix}-li-${index}-${itemIdx}`;
            const isCollapsed = !isSearching && collapsedIds.has(entryId);
            return (
              <li
                key={entryId}
                className={item.nested ? "requirements-nested-item" : ""}
              >
                <CollapsibleEntry id={entryId} isCollapsed={isCollapsed} onToggle={onToggle}>
                  {renderInlineMarkdown(item.text, entryId)}
                </CollapsibleEntry>
              </li>
            );
          })}
        </ul>
      );
    }
    const entryId = `${keyPrefix}-p-${index}`;
    const isCollapsed = !isSearching && collapsedIds.has(entryId);
    return (
      <p key={entryId} className="requirements-entry-paragraph">
        <CollapsibleEntry id={entryId} isCollapsed={isCollapsed} onToggle={onToggle}>
          {renderInlineMarkdown(block.text, entryId)}
        </CollapsibleEntry>
      </p>
    );
  });
}

function CollapsibleNode({ node, isSearching, collapsedIds, onToggle }) {
  const isCollapsed = !isSearching && collapsedIds.has(node.id);
  const levelClass =
    node.level === 2
      ? "requirements-section"
      : node.level === 3
        ? "requirements-subsection"
        : "requirements-subsubsection";
  const toggleClass =
    node.level === 2
      ? "requirements-section-toggle"
      : node.level === 3
        ? "requirements-subsection-toggle"
        : "requirements-subsubsection-toggle";
  const bodyClass =
    node.level === 2
      ? "requirements-section-body"
      : node.level === 3
        ? "requirements-subsection-body"
        : "requirements-subsubsection-body";
  const iconSize = node.level === 2 ? 16 : node.level === 3 ? 14 : 13;

  return (
    <section className={levelClass}>
      <button
        type="button"
        className={toggleClass}
        aria-expanded={!isCollapsed}
        onClick={() => onToggle(node.id)}
      >
        <span className="requirements-section-heading">
          {isCollapsed ? <ChevronRight size={iconSize} /> : <ChevronDown size={iconSize} />}
          <span>{renderInlineMarkdown(node.title, `${node.id}-t`)}</span>
        </span>
      </button>

      {!isCollapsed ? (
        <div className={bodyClass}>
          {renderBlocks(node.blocks, node.id, { isSearching, collapsedIds, onToggle })}
          {node.children?.map((child) => (
            <CollapsibleNode
              key={child.id}
              node={child}
              isSearching={isSearching}
              collapsedIds={collapsedIds}
              onToggle={onToggle}
            />
          ))}
        </div>
      ) : null}
    </section>
  );
}

export default function RequirementsModal({ open, onClose }) {
  const [query, setQuery] = useState(() => {
    try {
      return window.localStorage.getItem("ui:requirements_modal_query") || "";
    } catch {
      return "";
    }
  });
  const [collapsedIds, setCollapsedIds] = useState(() => {
    try {
      const raw = window.localStorage.getItem("ui:requirements_modal_collapsed");
      const parsed = raw ? JSON.parse(raw) : [];
      return new Set(Array.isArray(parsed) ? parsed : []);
    } catch {
      return new Set();
    }
  });

  useEffect(() => {
    try {
      if (query) {
        window.localStorage.setItem("ui:requirements_modal_query", query);
      } else {
        window.localStorage.removeItem("ui:requirements_modal_query");
      }
    } catch {
      // ignore storage errors
    }
  }, [query]);

  useEffect(() => {
    try {
      window.localStorage.setItem(
        "ui:requirements_modal_collapsed",
        JSON.stringify(Array.from(collapsedIds)),
      );
    } catch {
      // ignore storage errors
    }
  }, [collapsedIds]);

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
    parsed.sections = filterTreeNodes(parsed.sections, q);
    return parsed;
  }, [query]);

  const allToggleIds = useMemo(() => {
    const ids = [];
    collectBlockLeafIds(tree.introBlocks || [], "intro", ids);
    collectNodeIds(tree.sections, ids);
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
          {!isSearching
            ? renderBlocks(tree.introBlocks, "intro", {
                isSearching,
                collapsedIds,
                onToggle: toggleSection,
              })
            : null}

          {tree.sections.map((sec) => (
            <CollapsibleNode
              key={sec.id}
              node={sec}
              isSearching={isSearching}
              collapsedIds={collapsedIds}
              onToggle={toggleSection}
            />
          ))}
        </article>
      )}
    </Modal>
  );
}
