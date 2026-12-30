/**
 * @file frontend/src/components/RequirementsModal/RequirementsTreeNodes.jsx
 * @description Collapsible markdown block and section tree rendering components.
 */

import React from "react";
import { useAutoAnimate } from "@formkit/auto-animate/react";
import { ChevronDown, ChevronRight } from "lucide-react";
import { renderInlineMarkdown } from "./markdownParser.jsx";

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

export function renderBlocks(blocks, keyPrefix, { collapsedIds, onToggle }) {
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

export function CollapsibleNode({ node, collapsedIds, onToggle }) {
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

