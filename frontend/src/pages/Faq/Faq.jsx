/**
 * @file frontend/src/pages/Faq/Faq.jsx
 * @description Searchable static Question & Answer FAQ page for Daily Expenses.
 */

import React, { useEffect, useMemo, useState } from "react";
import { isCollapsibilityEnabled } from "../../hooks/useCollapsiblePreference";
import { getNavigationItems } from "../../components/Layout/Layout";
import {
  PAGE_ACCESS_CHANGED_EVENT,
  getCachedPageAccessRules,
  getCachedUserPageAccessRules,
} from "../../lib/pageAccess";
import { ChevronDown, ChevronUp, ChevronsDownUp, Search, X } from "lucide-react";

import { CATEGORY_ORDER, FAQ_ITEMS, isFaqItemAllowed } from "./faqData";
import { renderAnswer } from "./faqFormatter";

export default function Faq({ user }) {
  const [search, setSearch] = useState("");
  const [selectedCategory, setSelectedCategory] = useState("All");
  const [openIds, setOpenIds] = useState(() => new Set(["gs-1", "exp-3", "rem-2", "ges-1"]));
  const [collapsibleEnabled, setCollapsibleEnabled] = useState(() => isCollapsibilityEnabled());
  const [pageAccessRules, setPageAccessRules] = useState(() => getCachedPageAccessRules());
  const [userPageAccessRules, setUserPageAccessRules] = useState(() => getCachedUserPageAccessRules());

  useEffect(() => {
    const onAccessChanged = (e) => {
      if (e?.detail?.rules) setPageAccessRules(e.detail.rules);
      else setPageAccessRules(getCachedPageAccessRules());
      if (e?.detail?.userRules) setUserPageAccessRules(e.detail.userRules);
      else setUserPageAccessRules(getCachedUserPageAccessRules());
    };
    window.addEventListener(PAGE_ACCESS_CHANGED_EVENT, onAccessChanged);
    return () => window.removeEventListener(PAGE_ACCESS_CHANGED_EVENT, onAccessChanged);
  }, []);

  const roleLower = String(user?.role || "")
    .trim()
    .toLowerCase();
  const isAdmin = roleLower === "admin";

  const accessibleItems = useMemo(() => {
    if (isAdmin || !user) return FAQ_ITEMS;
    const allowedNav = getNavigationItems(user?.permissions, user?.role, pageAccessRules, user?.id, userPageAccessRules);
    const allowedPaths = new Set(allowedNav.map((it) => it.path));
    return FAQ_ITEMS.filter((item) => isFaqItemAllowed(item, allowedPaths, false));
  }, [user, isAdmin, pageAccessRules, userPageAccessRules]);

  const visibleCategories = useMemo(() => {
    const present = new Set(accessibleItems.map((it) => it.category));
    return CATEGORY_ORDER.filter((cat) => cat === "All" || present.has(cat));
  }, [accessibleItems]);

  useEffect(() => {
    if (selectedCategory !== "All" && !visibleCategories.includes(selectedCategory)) {
      setSelectedCategory("All");
    }
  }, [selectedCategory, visibleCategories]);

  useEffect(() => {
    const onChanged = (e) => {
      const next =
        typeof e?.detail?.enabled === "boolean" ? e.detail.enabled : isCollapsibilityEnabled();
      setCollapsibleEnabled(next);
    };
    window.addEventListener("ui:collapsible-changed", onChanged);
    return () => {
      window.removeEventListener("ui:collapsible-changed", onChanged);
    };
  }, []);

  const filteredItems = useMemo(() => {
    const q = search.trim().toLowerCase();
    return accessibleItems.filter((item) => {
      if (selectedCategory !== "All" && item.category !== selectedCategory) return false;
      if (!q) return true;
      const hay = `${item.question} ${item.category} ${item.answer}`.toLowerCase();
      return hay.includes(q);
    });
  }, [accessibleItems, search, selectedCategory]);

  const allVisibleOpen =
    filteredItems.length > 0 && filteredItems.every((item) => openIds.has(item.id));

  const toggleItem = (id) => {
    if (!collapsibleEnabled) return;
    setOpenIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const toggleExpandAll = () => {
    if (!collapsibleEnabled) return;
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
          <p className="subtitle">
            {accessibleItems.length} common questions and answers about Daily Expenses.
          </p>
        </div>
        <div className="page-heading-actions">
          <button type="button" className="secondary collapse-all-btn" onClick={toggleExpandAll}>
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
            placeholder="Search questions (e.g., share percentage, APK update, gestures, stock out)..."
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
          {visibleCategories.map((cat) => {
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
            No matching questions found for &ldquo;{search}&rdquo;. Try another keyword or ask{" "}
            <strong>Raja</strong> in the chat.
          </p>
        </section>
      ) : (
        <div style={{ display: "grid", gap: "10px" }}>
          {filteredItems.map((item) => {
            const isOpen = !collapsibleEnabled || openIds.has(item.id);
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
                    cursor: collapsibleEnabled ? "pointer" : "default",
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
                        marginBottom: "3px",
                      }}
                    >
                      {item.category}
                    </div>
                    <div style={{ fontSize: "0.96rem", fontWeight: 700, lineHeight: 1.35 }}>
                      Q: {item.question}
                    </div>
                  </div>
                  {collapsibleEnabled ? (
                    <span
                      className="collapsible-chevron"
                      style={{ flexShrink: 0, opacity: 0.75, display: "inline-flex" }}
                    >
                      {isOpen ? <ChevronUp size={18} /> : <ChevronDown size={18} />}
                    </span>
                  ) : null}
                </button>
                {isOpen ? (
                  <div
                    style={{
                      padding: "12px 16px 16px",
                      borderTop: "1px solid var(--border, rgba(127,127,127,0.18))",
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
