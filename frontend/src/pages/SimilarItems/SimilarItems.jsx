/**
 * @file frontend/src/pages/SimilarItems/SimilarItems.jsx
 * @description React page component for Similar Items.
 * @exports SimilarItems
 */

import React, { useEffect, useMemo, useState } from "react";
import RequiredStar from "../../components/RequiredStar/RequiredStar";
import { usePersistedModalState } from "../../hooks/usePersistedModalState";
import { Check, Edit3, Layers, Link2, Plus, Search, Sparkles, Trash2 } from "lucide-react";
import { api, showToast } from "../../lib/api";
import Modal from "../../components/Modal/Modal";
import ConfirmDialog from "../../components/ConfirmDialog/ConfirmDialog";

export default function SimilarItems() {
  const [groups, setGroups] = useState([]);
  const [suggestions, setSuggestions] = useState([]);
  const [allItems, setAllItems] = useState([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState("");

  // Modal state for creating/editing a similar items group
  const [modalOpen, setModalOpen] = usePersistedModalState("modalOpen", false);
  const [editingGroupId, setEditingGroupId] = usePersistedModalState("editingGroupId", null);
  const [groupName, setGroupName] = usePersistedModalState("groupName", "");
  const [canonicalItemId, setCanonicalItemId] = usePersistedModalState("canonicalItemId", "");
  const [selectedIds, setSelectedIds] = usePersistedModalState("selectedIds", []);
  const [itemFilter, setItemFilter] = usePersistedModalState("itemFilter", "");
  const [saving, setSaving] = useState(false);
  const [deleteTarget, setDeleteTarget] = usePersistedModalState("deleteTarget", null);

  const loadData = async ({ silent = false } = {}) => {
    if (!silent) setLoading(true);
    try {
      const res = await api("/similar-items", {
        loadingMessage: silent ? undefined : "Loading similar items…",
        silent,
      });
      setGroups(Array.isArray(res?.groups) ? res.groups : []);
      setSuggestions(Array.isArray(res?.suggestions) ? res.suggestions : []);
      setAllItems(Array.isArray(res?.items) ? res.items : []);
    } finally {
      if (!silent) setLoading(false);
    }
  };

  useEffect(() => {
    loadData().catch(() => {});
  }, []);

  const openNewModal = (preset = null) => {
    if (preset) {
      setEditingGroupId(null);
      setGroupName(preset.groupName || preset.items?.[0]?.name || "");
      const ids = (preset.items || []).map((x) => Number(x.id));
      setSelectedIds(ids);
      setCanonicalItemId(ids[0] ? String(ids[0]) : "");
    } else {
      setEditingGroupId(null);
      setGroupName("");
      setSelectedIds([]);
      setCanonicalItemId("");
    }
    setItemFilter("");
    setModalOpen(true);
  };

  const openEditModal = (group) => {
    setEditingGroupId(group.id);
    setGroupName(group.groupName || "");
    const ids = (group.members || []).map((m) => Number(m.id));
    setSelectedIds(ids);
    setCanonicalItemId(
      group.canonicalItemId ? String(group.canonicalItemId) : ids[0] ? String(ids[0]) : "",
    );
    setItemFilter("");
    setModalOpen(true);
  };

  const toggleItemSelection = (item) => {
    const id = Number(item.id);
    setSelectedIds((prev) => {
      const exists = prev.includes(id);
      const next = exists ? prev.filter((x) => x !== id) : [...prev, id];
      if (!exists && !groupName.trim()) {
        setGroupName(item.name);
      }
      if (!exists && !canonicalItemId) {
        setCanonicalItemId(String(id));
      } else if (exists && String(canonicalItemId) === String(id)) {
        setCanonicalItemId(next[0] ? String(next[0]) : "");
      }
      return next;
    });
  };

  const submitGroup = async (e) => {
    e.preventDefault();
    if (!groupName.trim()) {
      showToast("Please enter a group name.", "error");
      return;
    }
    if (selectedIds.length < 2) {
      showToast("Select at least 2 similar items from different categories.", "error");
      return;
    }
    const primaryId = Number(canonicalItemId || selectedIds[0]);
    setSaving(true);
    try {
      if (editingGroupId) {
        await api(`/similar-items/${editingGroupId}`, {
          method: "PUT",
          body: JSON.stringify({
            groupName: groupName.trim(),
            canonicalItemId: primaryId,
            itemIds: selectedIds,
          }),
          loadingMessage: "Updating similar items group…",
        });
        showToast("Similar items group updated.", "success");
      } else {
        await api("/similar-items", {
          method: "POST",
          body: JSON.stringify({
            groupName: groupName.trim(),
            canonicalItemId: primaryId,
            itemIds: selectedIds,
          }),
          loadingMessage: "Linking similar items…",
        });
        showToast("Similar items linked across categories.", "success");
      }
      setModalOpen(false);
      await loadData({ silent: true });
    } finally {
      setSaving(false);
    }
  };

  const linkSuggestion = async (suggestion) => {
    const ids = suggestion.items.map((x) => Number(x.id));
    await api("/similar-items", {
      method: "POST",
      body: JSON.stringify({
        groupName: suggestion.groupName,
        canonicalItemId: ids[0],
        itemIds: ids,
      }),
      loadingMessage: `Linking "${suggestion.groupName}"…`,
    });
    showToast(`Linked "${suggestion.groupName}" across ${ids.length} categories.`, "success");
    await loadData({ silent: true });
  };

  const filteredGroups = useMemo(() => {
    const term = search.trim().toLowerCase();
    if (!term) return groups;
    return groups.filter((g) => {
      if (g.groupName.toLowerCase().includes(term)) return true;
      return (g.members || []).some(
        (m) => m.name.toLowerCase().includes(term) || m.categoryName.toLowerCase().includes(term),
      );
    });
  }, [groups, search]);

  const filteredModalItems = useMemo(() => {
    const term = itemFilter.trim().toLowerCase();
    const selectedSet = new Set(selectedIds);
    const list = term
      ? allItems.filter(
          (it) =>
            it.name.toLowerCase().includes(term) || it.categoryName.toLowerCase().includes(term),
        )
      : allItems;
    // Keep selected items visible at the top
    const selected = allItems.filter((it) => selectedSet.has(it.id));
    const rest = list.filter((it) => !selectedSet.has(it.id)).slice(0, 120);
    return [...selected, ...rest];
  }, [allItems, itemFilter, selectedIds]);

  const selectedItemObjects = useMemo(() => {
    const byId = new Map(allItems.map((it) => [it.id, it]));
    return selectedIds.map((id) => byId.get(id)).filter(Boolean);
  }, [allItems, selectedIds]);

  return (
    <div className="page-stack">
      <div className="card">
        <div className="card-header-row">
          <div>
            <h2>
              <Layers size={20} style={{ marginRight: 8, verticalAlign: "-3px" }} />
              Similar Items
            </h2>
            <p className="muted" style={{ margin: "4px 0 0" }}>
              Mark similar items across different categories so Inventory, Recipe Master, Price
              Trend, and Order Usage treat them as the same item.
            </p>
          </div>
          <button type="button" className="primary" onClick={() => openNewModal()}>
            <Plus size={16} />
            Link Similar Items
          </button>
        </div>

        {suggestions.length > 0 ? (
          <div className="similar-suggestions-box">
            <div className="similar-suggestions-header">
              <Sparkles size={15} />
              <strong>
                Detected {suggestions.length} matching item{suggestions.length === 1 ? "" : "s"} in
                multiple categories
              </strong>
            </div>
            <div className="similar-suggestions-list">
              {suggestions.map((sug) => (
                <div key={sug.groupName} className="similar-suggestion-chip">
                  <div>
                    <strong>{sug.groupName}</strong>
                    <span className="muted" style={{ marginLeft: 8, fontSize: "0.82rem" }}>
                      {sug.items.map((x) => `${x.categoryName}: ${x.name}`).join(" · ")}
                    </span>
                  </div>
                  <div style={{ display: "flex", gap: 6 }}>
                    <button type="button" className="secondary" onClick={() => openNewModal(sug)}>
                      Customize
                    </button>
                    <button
                      type="button"
                      className="primary"
                      onClick={() => void linkSuggestion(sug)}
                    >
                      <Link2 size={14} />
                      Link
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        ) : null}

        <div
          style={{
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            gap: 12,
            flexWrap: "wrap",
            marginTop: 14,
          }}
        >
          <label className="search-box" style={{ minWidth: 260 }}>
            <Search size={15} />
            <input
              placeholder="Search linked groups, items, or categories…"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </label>
          <span className="muted" style={{ fontSize: "0.85rem" }}>
            {filteredGroups.length} group{filteredGroups.length === 1 ? "" : "s"}
          </span>
        </div>

        <div className="table-scroll" style={{ marginTop: 12 }}>
          <table className="data-table">
            <thead>
              <tr>
                <th>Group Name</th>
                <th>Primary Item</th>
                <th>Linked Items Across Categories</th>
                <th style={{ width: 120 }}>Actions</th>
              </tr>
            </thead>
            <tbody>
              {loading ? (
                <tr>
                  <td colSpan={4} className="muted" style={{ textAlign: "center", padding: 24 }}>
                    Loading similar items…
                  </td>
                </tr>
              ) : filteredGroups.length === 0 ? (
                <tr>
                  <td colSpan={4} className="muted" style={{ textAlign: "center", padding: 24 }}>
                    No similar item groups linked yet. Click <strong>Link Similar Items</strong> to
                    group items across categories.
                  </td>
                </tr>
              ) : (
                filteredGroups.map((group) => {
                  const primary = (group.members || []).find(
                    (m) => Number(m.id) === Number(group.canonicalItemId),
                  );
                  return (
                    <tr key={group.id}>
                      <td>
                        <strong>{group.groupName}</strong>
                      </td>
                      <td>
                        {primary ? (
                          <span className="similar-primary-pill">
                            {primary.name} ({primary.categoryName})
                          </span>
                        ) : (
                          "—"
                        )}
                      </td>
                      <td>
                        <div className="similar-member-pills">
                          {(group.members || []).map((m) => (
                            <span key={m.id} className="similar-member-pill">
                              <span className="muted">{m.categoryName}:</span> {m.name}
                            </span>
                          ))}
                        </div>
                      </td>
                      <td>
                        <div style={{ display: "flex", gap: 6 }}>
                          <button
                            type="button"
                            className="icon-button"
                            title="Edit group"
                            onClick={() => openEditModal(group)}
                          >
                            <Edit3 size={15} />
                          </button>
                          <button
                            type="button"
                            className="icon-button danger-soft"
                            title="Unlink group"
                            onClick={() => setDeleteTarget(group)}
                          >
                            <Trash2 size={15} />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      <Modal
        open={modalOpen}
        title={editingGroupId ? "Edit Similar Items Group" : "Link Similar Items"}
        onClose={() => setModalOpen(false)}
        footer={
          <>
            <button type="button" className="secondary" onClick={() => setModalOpen(false)}>
              Cancel
            </button>
            <button type="submit" form="similar-items-form" className="primary" disabled={saving}>
              {saving ? "Saving…" : "Save Group"}
            </button>
          </>
        }
      >
        <form id="similar-items-form" className="form-grid" onSubmit={submitGroup}>
          <label>
            <span>
              Group Name <RequiredStar />
            </span>
            <input
              required
              placeholder="e.g. Mustard Oil / Potato / Sugar"
              value={groupName}
              onChange={(e) => setGroupName(e.target.value)}
            />
          </label>
          <label>
            <span>
              Primary (Unified) Item <RequiredStar />
            </span>
            <select
              required
              value={canonicalItemId}
              onChange={(e) => setCanonicalItemId(e.target.value)}
            >
              <option value="">Select primary item from chosen items</option>
              {selectedItemObjects.map((it) => (
                <option key={it.id} value={String(it.id)}>
                  {it.name} ({it.categoryName})
                </option>
              ))}
            </select>
          </label>
          <div style={{ gridColumn: "1 / -1" }}>
            <div style={{ fontWeight: 600, marginBottom: 6 }}>
              Select Items to Treat as Same ({selectedIds.length} selected)
            </div>
            <label className="search-box" style={{ width: "100%", marginBottom: 8 }}>
              <Search size={15} />
              <input
                placeholder="Search items or categories…"
                value={itemFilter}
                onChange={(e) => setItemFilter(e.target.value)}
              />
            </label>
            <div className="ing-map-picker-list">
              {filteredModalItems.map((it) => {
                const checked = selectedIds.includes(it.id);
                return (
                  <button
                    key={it.id}
                    type="button"
                    className={`ing-map-picker-option ${checked ? "selected" : ""}`}
                    onClick={() => toggleItemSelection(it)}
                  >
                    <span>
                      <strong>{it.name}</strong>
                      <span className="muted"> · {it.categoryName}</span>
                    </span>
                    {checked ? <Check size={16} /> : null}
                  </button>
                );
              })}
            </div>
          </div>
        </form>
      </Modal>

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="Unlink Similar Items"
        message={
          deleteTarget
            ? `Unlink "${deleteTarget.groupName}"? Its items will be treated separately again.`
            : ""
        }
        confirmText="Unlink"
        onCancel={() => setDeleteTarget(null)}
        onConfirm={async () => {
          const target = deleteTarget;
          if (!target) return;
          setDeleteTarget(null);
          await api(`/similar-items/${target.id}`, {
            method: "DELETE",
            loadingMessage: "Unlinking group…",
          });
          showToast("Similar items group removed.", "success");
          await loadData({ silent: true });
        }}
      />
    </div>
  );
}
