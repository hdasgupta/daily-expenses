/**
 * @file frontend/src/components/RequirementsModal/markdownParser.js
 * @description Markdown block/tree parser and search filter helpers for RequirementsModal.
 */

import React from "react";

export function renderInlineMarkdown(text, keyPrefix) {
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

export function parseRequirementsTree(markdown) {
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

export function collectParentBulletIds(blocks, keyPrefix, out) {
  (blocks || []).forEach((block, index) => {
    if (block.type === "list") {
      collectParentBulletIdsFromItems(block.items || [], `${keyPrefix}-ul-${index}`, out);
    }
  });
}

export function collectNodeIds(nodes, out = []) {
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

export function filterBlocks(blocks, q) {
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

export function filterTreeNodes(nodes, q) {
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

