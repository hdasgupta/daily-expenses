/**
 * @file frontend/src/components/RequirementsModal/RequirementsModal.jsx
 * @description Shared React UI component for Requirements Modal.
 * @exports RequirementsModal
 */

import { isCollapsibilityEnabled } from "../../hooks/useCollapsiblePreference";
import React, { useEffect, useMemo, useState } from "react";
import { useAutoAnimate } from "@formkit/auto-animate/react";
import {
  ChevronDown,
  ChevronRight,
  ChevronsDownUp,
  ChevronsUpDown,
  FileText,
  Search,
} from "lucide-react";
import Modal from "../Modal/Modal";
import { APP_VERSION, REQUIREMENTS_MARKDOWN } from "../../lib/appVersion";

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

function buildListTree(flatItems) {
  const roots = [];
  const stack = [];

  for (const raw of flatItems) {
    const node = {
      indent: raw.indent,
      text: raw.text,
      children: [],
    };
    while (stack.length > 0 && stack[stack.length - 1].indent >= node.indent) {
      stack.pop();
    }
    if (stack.length > 0) {
      stack[stack.length - 1].children.push(node);
    } else {
      roots.push(node);
    }
    stack.push(node);
  }

  return roots;
}

function parseMarkdownBlocks(lines) {
  const blocks = [];
  let listItems = [];
  let quoteLines = [];
  let codeLines = null;

  const flushList = () => {
    if (listItems.length) {
      blocks.push({ type: "list", items: buildListTree(listItems) });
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
        indent: listMatch[1].replace(/\t/g, "  ").length,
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

function collectParentBulletIdsFromItems(items, keyPrefix, out) {
  items.forEach((item, idx) => {
    const bulletId = `${keyPrefix}-b-${idx}`;
    if (item.children?.length) {
      out.push(bulletId);
      collectParentBulletIdsFromItems(item.children, bulletId, out);
    }
  });
}

function collectParentBulletIds(blocks, keyPrefix, out) {
  (blocks || []).forEach((block, index) => {
    if (block.type === "list") {
      collectParentBulletIdsFromItems(block.items || [], `${keyPrefix}-ul-${index}`, out);
    }
  });
}

function collectNodeIds(nodes, out = []) {
  for (const node of nodes) {
    out.push(node.id);
    collectParentBulletIds(node.blocks || [], node.id, out);
    if (node.children?.length) {
      collectNodeIds(node.children, out);
    }
  }
  return out;
}

function filterBulletItems(items, q) {
  const result = [];
  for (const item of items || []) {
    const selfMatch = item.text.toLowerCase().includes(q);
    if (selfMatch) {
      result.push(item);
      continue;
    }
    const filteredChildren = filterBulletItems(item.children || [], q);
    if (filteredChildren.length > 0) {
      result.push({
        ...item,
        children: filteredChildren,
      });
    }
  }
  return result;
}

function filterBlocks(blocks, q) {
  const result = [];
  for (const block of blocks || []) {
    if (block.type === "list") {
      const filteredItems = filterBulletItems(block.items || [], q);
      if (filteredItems.length > 0) {
        result.push({ ...block, items: filteredItems });
      }
      continue;
    }
    if (block.type === "hr") {
      continue;
    }
    if (
      String(block.text || "")
        .toLowerCase()
        .includes(q)
    ) {
      result.push(block);
    }
  }
  return result;
}

function filterTreeNodes(nodes, q) {
  const result = [];
  for (const node of nodes) {
    const titleMatches = node.title.toLowerCase().includes(q);
    if (titleMatches) {
      result.push(node);
      continue;
    }
    const filteredBlocks = filterBlocks(node.blocks || [], q);
    const filteredChildren = filterTreeNodes(node.children || [], q);
    if (filteredBlocks.length > 0 || filteredChildren.length > 0) {
      result.push({
        ...node,
        blocks: filteredBlocks,
        children: filteredChildren,
      });
    }
  }
  return result;
}

function CollapsibleBulletItem({ item, id, collapsedIds, onToggle, depth }) {
  const [branchRef] = useAutoAnimate();
  const hasChildren = Boolean(item.children?.length);

  if (!hasChildren) {
    return (
      <li className="requirements-bullet-leaf">
        <span className="requirements-bullet-dot" aria-hidden="true" />
        <span className="requirements-bullet-text">{renderInlineMarkdown(item.text, id)}</span>
      </li>
    );
  }

  const isCollapsed = collapsedIds.has(id);
  return (
    <li ref={branchRef} className={`requirements-bullet-branch depth-${Math.min(depth, 3)}`}>
      <button
        type="button"
        className={`requirements-bullet-toggle${isCollapsed ? " is-collapsed" : ""}`}
        aria-expanded={!isCollapsed}
        onClick={() => onToggle(id)}
      >
        <span className="requirements-bullet-chevron" aria-hidden="true">
          {isCollapsed ? <ChevronRight size={13} /> : <ChevronDown size={13} />}
        </span>
        <span className="requirements-bullet-text">{renderInlineMarkdown(item.text, id)}</span>
      </button>
      {!isCollapsed ? (
        <ul className="requirements-bullet-list requirements-bullet-children">
          {item.children.map((child, childIdx) => {
            const childId = `${id}-b-${childIdx}`;
            return (
              <CollapsibleBulletItem
                key={childId}
                item={child}
                id={childId}
                collapsedIds={collapsedIds}
                onToggle={onToggle}
                depth={depth + 1}
              />
            );
          })}
        </ul>
      ) : null}
    </li>
  );
}

function renderBlocks(blocks, keyPrefix, { collapsedIds, onToggle }) {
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
      return <blockquote key={entryId}>{renderInlineMarkdown(block.text, entryId)}</blockquote>;
    }
    if (block.type === "code") {
      return (
        <pre key={`${keyPrefix}-pre-${index}`}>
          <code>{block.text}</code>
        </pre>
      );
    }
    if (block.type === "list") {
      const listPrefix = `${keyPrefix}-ul-${index}`;
      return (
        <ul key={listPrefix} className="requirements-bullet-list">
          {block.items.map((item, itemIdx) => {
            const itemId = `${listPrefix}-b-${itemIdx}`;
            return (
              <CollapsibleBulletItem
                key={itemId}
                item={item}
                id={itemId}
                collapsedIds={collapsedIds}
                onToggle={onToggle}
                depth={0}
              />
            );
          })}
        </ul>
      );
    }
    const entryId = `${keyPrefix}-p-${index}`;
    return <p key={entryId}>{renderInlineMarkdown(block.text, entryId)}</p>;
  });
}

function CollapsibleNode({ node, collapsedIds, onToggle }) {
  const [sectionRef] = useAutoAnimate();
  const isCollapsed = collapsedIds.has(node.id);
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
    <section ref={sectionRef} className={levelClass}>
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
          {renderBlocks(node.blocks, node.id, { collapsedIds, onToggle })}
          {node.children?.map((child) => (
            <CollapsibleNode
              key={child.id}
              node={child}
              collapsedIds={collapsedIds}
              onToggle={onToggle}
            />
          ))}
        </div>
      ) : null}
    </section>
  );
}

const VALID_COLLAPSE_ID_RE = /^(l2-\d+(-l3-\d+(-l4-\d+)?)?|intro)(-ul-\d+(-b-\d+)+)?$/;

export default function RequirementsModal({ open, onClose }) {
  const [query, setQuery] = useState(() => {
    try {
      return window.localStorage.getItem("ui:requirements_modal_query") || "";
    } catch {
      return "";
    }
  });
  const [globalCollapsible, setGlobalCollapsible] = useState(isCollapsibilityEnabled);
  useEffect(() => {
    const sync = () => setGlobalCollapsible(isCollapsibilityEnabled());
    window.addEventListener("ui:collapsible-changed", sync);
    return () => window.removeEventListener("ui:collapsible-changed", sync);
  }, []);

  const [collapsedIds, setCollapsedIds] = useState(() => {
    try {
      const raw = window.localStorage.getItem("ui:requirements_modal_collapsed");
      const parsed = raw ? JSON.parse(raw) : [];
      return new Set(
        Array.isArray(parsed)
          ? parsed.filter((id) => typeof id === "string" && VALID_COLLAPSE_ID_RE.test(id))
          : [],
      );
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
    const parsed = parseRequirementsTree(REQUIREMENTS_MARKDOWN);
    const q = query.trim().toLowerCase();
    if (!q) {
      return parsed;
    }
    return {
      introBlocks: [],
      sections: filterTreeNodes(parsed.sections, q),
    };
  }, [query]);

  const allToggleIds = useMemo(() => {
    const ids = [];
    collectParentBulletIds(tree.introBlocks || [], "intro", ids);
    collectNodeIds(tree.sections, ids);
    return ids;
  }, [tree]);

  const isSearching = Boolean(query.trim());
  const allCollapsed = allToggleIds.length > 0 && allToggleIds.every((id) => collapsedIds.has(id));

  const toggleAll = () => {
    if (allCollapsed) {
      setCollapsedIds(new Set());
    } else {
      setCollapsedIds(new Set(allToggleIds));
    }
  };

  const toggleSection = (id) => {
    if (!globalCollapsible) return;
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
          <span>Requirements · v{APP_VERSION}</span>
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
            placeholder="Filter requirements…"
            aria-label="Filter requirements"
          />
        </div>
        {allToggleIds.length > 0 ? (
          <button
            type="button"
            className="icon-button requirements-toggle-all-btn"
            onClick={toggleAll}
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
                collapsedIds: globalCollapsible ? collapsedIds : new Set(),
                onToggle: globalCollapsible ? toggleSection : () => {},
              })
            : null}

          {tree.sections.map((sec) => (
            <CollapsibleNode
              key={sec.id}
              node={sec}
              collapsedIds={globalCollapsible ? collapsedIds : new Set()}
              onToggle={globalCollapsible ? toggleSection : () => {}}
            />
          ))}
        </article>
      )}
    </Modal>
  );
}
