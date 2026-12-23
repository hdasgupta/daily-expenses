/**
 * @file frontend/src/pages/Faq/Faq.jsx
 * @description Searchable Frequently Asked Questions page grounded in the app's feature knowledge base.
 */

import React, { useMemo, useState } from "react";
import { ChevronDown, ChevronUp, ChevronsDownUp, Search, X } from "lucide-react";
import { FEATURE_KNOWLEDGE } from "../../components/RajaChatbot/rajaKnowledge";

const CATEGORY_MAP = {
  overview: "Getting Started",
  auth_rbac: "Admin & System",
  add_expenses: "Expenses & Stock",
  marketing_list: "Expenses & Stock",
  locations_gps: "Expenses & Stock",
  inventory_stock: "Expenses & Stock",
  diet_chart: "Diet & Recipes",
  recipe_master_list: "Diet & Recipes",
  diet_vs_stock: "Diet & Recipes",
  ingredient_mappings: "Diet & Recipes",
  reports_analytics: "Reports & Audit",
  audit_pack: "Reports & Audit",
  html_exports: "Reports & Audit",
  reminders_notifications: "Reminders & Updates",
  android_updater: "Reminders & Updates",
  web_auto_refresh: "Reminders & Updates",
  scheduled_jobs_email: "Admin & System",
  backup_restore: "Admin & System",
  swagger_api: "Admin & System",
  timezone: "Admin & System",
  ui_layout_theme: "Gestures & UI",
  gestures: "Gestures & UI",
  raja_help: "Getting Started",
};

const CATEGORY_ORDER = [
  "All",
  "Getting Started",
  "Expenses & Stock",
  "Diet & Recipes",
  "Reports & Audit",
  "Reminders & Updates",
  "Gestures & UI",
  "Admin & System",
];

function renderInlineFormatted(text, keyPrefix) {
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
          style={{ color: "var(--primary, #1769aa)", textDecoration: "underline", wordBreak: "break-all" }}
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

function renderAnswer(answer, id) {
  const lines = String(answer || "").split("\n").filter((l) => l.trim().length > 0);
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
        <ul style={{ margin: "4px 0 0", paddingLeft: "18px", display: "grid", gap: "6px", lineHeight: 1.5 }}>
          {bullets.map((b, i) => (
            <li key={`${id}-li-${i}`}>{renderInlineFormatted(b, `${id}-li-${i}`)}</li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}

export default function Faq() {
  const [search, setSearch] = useState("");
  const [selectedCategory, setSelectedCategory] = useState("All");
  const [openIds, setOpenIds] = useState(() => new Set(["overview", "gestures", "reminders_notifications"]));

  const items = useMemo(
    () =>
      FEATURE_KNOWLEDGE.map((item) => ({
        ...item,
        category: CATEGORY_MAP[item.id] || "Getting Started",
      })),
    [],
  );

  const filteredItems = useMemo(() => {
    const q = search.trim().toLowerCase();
    return items.filter((item) => {
      if (selectedCategory !== "All" && item.category !== selectedCategory) return false;
      if (!q) return true;
      const hay = `${item.title} ${item.category} ${(item.keywords || []).join(" ")} ${item.answer}`.toLowerCase();
      return hay.includes(q);
    });
  }, [items, search, selectedCategory]);

  const allVisibleOpen =
    filteredItems.length > 0 && filteredItems.every((item) => openIds.has(item.id));

  const toggleItem = (id) => {
    setOpenIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const toggleExpandAll = () => {
    if (allVisibleOpen) {
      setOpenIds(new Set());
    } else {
      setOpenIds(new Set(filteredItems.map((it) => it.id)));
    }
  };

  return (
    <div className="page-stack">
      <div className="page-heading">
        <div>
          <h1>FAQ</h1>
          <p className="subtitle">Quick answers about Daily Expenses features, workflows, and gestures.</p>
        </div>
        <div className="page-heading-actions">
          <button type="button" className="secondary" onClick={toggleExpandAll}>
            <ChevronsDownUp size={15} />
            <span>{allVisibleOpen ? "Collapse All" : "Expand All"}</span>
          </button>
        </div>
      </div>

      <section className="card" style={{ display: "grid", gap: "12px", padding: "14px" }}>
        <div style={{ position: "relative", display: "flex", alignItems: "center" }}>
          <Search
            size={16}
            style={{
              position: "absolute",
              left: "12px",
              opacity: 0.6,
              pointerEvents: "none",
            }}
          />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search FAQ (e.g., reminders, gestures, APK update, stock out)..."
            aria-label="Search FAQ"
            style={{
              width: "100%",
              paddingLeft: "36px",
              paddingRight: search ? "36px" : "12px",
            }}
          />
          {search ? (
            <button
              type="button"
              aria-label="Clear FAQ search"
              onClick={() => setSearch("")}
              style={{
                position: "absolute",
                right: "8px",
                background: "transparent",
                border: "none",
                padding: "4px",
                cursor: "pointer",
                display: "inline-flex",
                alignItems: "center",
              }}
            >
              <X size={15} />
            </button>
          ) : null}
        </div>

        <div style={{ display: "flex", flexWrap: "wrap", gap: "6px" }}>
          {CATEGORY_ORDER.map((cat) => {
            const active = selectedCategory === cat;
            return (
              <button
                key={cat}
                type="button"
                className={active ? "primary" : "secondary"}
                onClick={() => setSelectedCategory(cat)}
                style={{
                  padding: "5px 11px",
                  fontSize: "0.8rem",
                  whiteSpace: "nowrap",
                  borderRadius: "999px",
                }}
              >
                {cat}
              </button>
            );
          })}
        </div>
      </section>

      {filteredItems.length === 0 ? (
        <section className="card" style={{ padding: "24px", textAlign: "center" }}>
          <p style={{ margin: 0, opacity: 0.75 }}>
            No matching FAQ topics found for &ldquo;{search}&rdquo;. Try another keyword or ask <strong>Raja</strong> using the chat button.
          </p>
        </section>
      ) : (
        <div style={{ display: "grid", gap: "10px" }}>
          {filteredItems.map((item) => {
            const isOpen = openIds.has(item.id);
            return (
              <article key={item.id} className="card" style={{ padding: 0, overflow: "hidden" }}>
                <button
                  type="button"
                  onClick={() => toggleItem(item.id)}
                  aria-expanded={isOpen}
                  style={{
                    width: "100%",
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "space-between",
                    gap: "12px",
                    padding: "14px 16px",
                    background: "transparent",
                    border: "none",
                    color: "inherit",
                    textAlign: "left",
                    cursor: "pointer",
                  }}
                >
                  <div style={{ minWidth: 0 }}>
                    <div
                      style={{
                        fontSize: "0.72rem",
                        fontWeight: 700,
                        textTransform: "uppercase",
                        letterSpacing: "0.04em",
                        color: "var(--primary, #1769aa)",
                        marginBottom: "2px",
                      }}
                    >
                      {item.category}
                    </div>
                    <div style={{ fontSize: "0.98rem", fontWeight: 700 }}>{item.title}</div>
                  </div>
                  <span style={{ flexShrink: 0, opacity: 0.75, display: "inline-flex" }}>
                    {isOpen ? <ChevronUp size={18} /> : <ChevronDown size={18} />}
                  </span>
                </button>
                {isOpen ? (
                  <div
                    style={{
                      padding: "0 16px 16px",
                      borderTop: "1px solid var(--border, rgba(127,127,127,0.18))",
                      paddingTop: "12px",
                    }}
                  >
                    {renderAnswer(item.answer, item.id)}
                  </div>
                ) : null}
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}
