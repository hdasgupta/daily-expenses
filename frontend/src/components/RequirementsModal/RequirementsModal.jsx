/**
 * @file frontend/src/components/RequirementsModal/RequirementsModal.jsx
 * @description Searchable, collapsible application requirements modal.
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

import {
  collectNodeIds,
  collectParentBulletIds,
  filterBlocks,
  filterTreeNodes,
  parseRequirementsTree,
} from "./markdownParser.jsx";
import { CollapsibleNode, renderBlocks } from "./RequirementsTreeNodes";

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
