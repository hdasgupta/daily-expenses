/**
 * @file frontend/src/pages/Faq/faqFormatter.jsx
 * @description Inline markdown and structured answer renderer for FAQ entries.
 */

import React from "react";

export function renderInlineFormatted(text, keyPrefix) {
  const tokenRegex = /(\*\*[^*]+\*\*|\*[^*]+\*|`[^`]+`|https?:\/\/[^\s)]+)/g;
  const parts = [];
  let lastIndex = 0;
  let match;
  let idx = 0;

  while ((match = tokenRegex.exec(text)) !== null) {
    if (match.index > lastIndex) {
      parts.push(text.slice(lastIndex, match.index));
    }
    const token = match[0];
    if (token.startsWith("**") && token.endsWith("**")) {
      parts.push(<strong key={`${keyPrefix}-b-${idx++}`}>{token.slice(2, -2)}</strong>);
    } else if (token.startsWith("*") && token.endsWith("*")) {
      parts.push(<em key={`${keyPrefix}-i-${idx++}`}>{token.slice(1, -1)}</em>);
    } else if (token.startsWith("`") && token.endsWith("`")) {
      parts.push(
        <code
          key={`${keyPrefix}-c-${idx++}`}
          style={{
            padding: "1px 5px",
            borderRadius: "5px",
            fontSize: "0.86em",
            background: "rgba(23, 105, 170, 0.12)",
          }}
        >
          {token.slice(1, -1)}
        </code>,
      );
    } else if (token.startsWith("http")) {
      parts.push(
        <a
          key={`${keyPrefix}-a-${idx++}`}
          href={token}
          target="_blank"
          rel="noopener noreferrer"
          style={{
            color: "var(--primary, #1769aa)",
            textDecoration: "underline",
            wordBreak: "break-all",
          }}
        >
          {token}
        </a>,
      );
    }
    lastIndex = tokenRegex.lastIndex;
  }

  if (lastIndex < text.length) {
    parts.push(text.slice(lastIndex));
  }
  return parts;
}

export function renderAnswer(answer, id) {
  const lines = String(answer || "")
    .split("\n")
    .filter((l) => l.trim().length > 0);
  const bullets = [];
  const paragraphs = [];

  lines.forEach((line, i) => {
    const trimmed = line.trim();
    if (trimmed.startsWith("•")) {
      bullets.push(trimmed.slice(1).trim());
    } else {
      paragraphs.push(
        <p key={`${id}-p-${i}`} style={{ margin: "0 0 8px", lineHeight: 1.55 }}>
          {renderInlineFormatted(trimmed, `${id}-p-${i}`)}
        </p>,
      );
    }
  });

  return (
    <div style={{ fontSize: "0.92rem", color: "var(--text, inherit)" }}>
      {paragraphs}
      {bullets.length > 0 ? (
        <ul
          style={{
            margin: "4px 0 0",
            paddingLeft: "18px",
            display: "grid",
            gap: "6px",
            lineHeight: 1.5,
          }}
        >
          {bullets.map((b, i) => (
            <li key={`${id}-li-${i}`}>{renderInlineFormatted(b, `${id}-li-${i}`)}</li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}


