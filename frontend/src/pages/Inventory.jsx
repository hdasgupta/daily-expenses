import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  AlertTriangle,
  ArrowDownCircle,
  ArrowUpCircle,
  LocateFixed,
  Package,
  Plus,
  RefreshCw,
  ShoppingBasket,
  SlidersHorizontal,
} from "lucide-react";
import { api, showToast } from "../lib/api";
import {
  describeAutoMatchReason,
  fetchLocationsWithGps,
  formatLocationOptionLabel,
  getCurrentGpsPosition,
  isValidCoordinates,
  pickBestLocation,
  recordLocationSelection,
} from "../lib/locationTracker";
import Modal from "../components/Modal";
import { formatDateKolkata, todayKolkata } from "../utils/dates";
import "./inventory.css";

const SOURCE_LABELS = {
  marketing_purchase: "Marketing List",
  direct_expense: "Add Expense",
  food_chart: "Food Chart",
  manual: "Manual",
};

const TXN_LABELS = {
  stock_in: "Stock In",
  stock_out: "Stock Out",
  adjustment: "Adjustment",
};

export default function Inventory() {
  const [locations, setLocations] = useState([]);
  const [categories, setCategories] = useState([]);
  const [units, setUnits] = useState([]);
  const [items, setItems] = useState([]);

  const [locationId, setLocationId] = useState("");
  const [categoryId, setCategoryId] = useState("");
  const [search, setSearch] = useState("");
  const [lowStockOnly, setLowStockOnly] = useState(false);

  const [rows, setRows] = useState([]);
  const [summary, setSummary] = useState({ totalTracked: 0, lowStockCount: 0, outOfStockCount: 0 });
  const [transactions, setTransactions] = useState([]);
  const [loading, setLoading] = useState(false);
  const [syncing, setSyncing] = useState(false);

  const [detectingGps, setDetectingGps] = useState(false);
  const [currentCoords, setCurrentCoords] = useState(null);
  const [autoLocationHint, setAutoLocationHint] = useState("");
  const userChoseLocationRef = useRef(false);

  // Stock Movement Modal
  const [txnModalOpen, setTxnModalOpen] = useState(false);
  const [txnForm, setTxnForm] = useState({
    categoryId: "",
    itemId: "",
    unitId: "",
    txnType: "stock_in",
    quantity: "",
    txnDate: todayKolkata(),
    notes: "",
  });
  const [modalItems, setModalItems] = useState([]);
  const [savingTxn, setSavingTxn] = useState(false);

  // Reorder Level Modal
  const [reorderModal, setReorderModal] = useState(null);
  const [reorderInput, setReorderInput] = useState("");
  const [savingReorder, setSavingReorder] = useState(false);

  useEffect(() => {
    let cancelled = false;
    Promise.all([
      fetchLocationsWithGps({ silent: true, fastInitial: true }).catch(() => ({ locations: [] })),
      api("/meta/categories", { silent: true }).catch(() => []),
      api("/meta/units", { silent: true }).catch(() => []),
    ]).then(([locBundle, cats, unitList]) => {
      if (cancelled) return;
      const locs = Array.isArray(locBundle?.locations) ? locBundle.locations : [];
      setLocations(locs);
      setCategories(Array.isArray(cats) ? cats : []);
      setUnits(Array.isArray(unitList) ? unitList : []);
      if (isValidCoordinates(locBundle?.coords)) {
        setCurrentCoords(locBundle.coords);
      }
      if (!userChoseLocationRef.current && locBundle?.bestLocation) {
        setLocationId(String(locBundle.bestLocation.id));
        setAutoLocationHint(describeAutoMatchReason(locBundle.bestLocation));
      }

      if (!userChoseLocationRef.current) {
        getCurrentGpsPosition({ timeout: 6000 })
          .then(async (liveCoords) => {
            if (cancelled || !isValidCoordinates(liveCoords)) return;
            setCurrentCoords(liveCoords);
            const refreshed = await fetchLocationsWithGps({ coords: liveCoords, silent: true }).catch(() => null);
            if (!cancelled && Array.isArray(refreshed?.locations) && refreshed.locations.length) {
              setLocations(refreshed.locations);
              if (!userChoseLocationRef.current && refreshed.bestLocation) {
                setLocationId(String(refreshed.bestLocation.id));
                setAutoLocationHint(describeAutoMatchReason(refreshed.bestLocation));
              }
            }
          })
          .catch(() => {});
      }
    });
    return () => {
      cancelled = true;
    };
  }, []);

  const loadInventory = useCallback(async () => {
    setLoading(true);
    try {
      const qs = new URLSearchParams();
      if (locationId) qs.set("locationId", locationId);
      if (categoryId) qs.set("categoryId", categoryId);
      if (search.trim()) qs.set("search", search.trim());
      if (lowStockOnly) qs.set("lowStockOnly", "true");

      const txnQs = new URLSearchParams({ limit: "40" });
      if (locationId) txnQs.set("locationId", locationId);

      const [balRes, txnRes] = await Promise.all([
        api(`/inventory?${qs.toString()}`, { silent: true }),
        api(`/inventory/transactions?${txnQs.toString()}`, { silent: true }),
      ]);
      setRows(Array.isArray(balRes?.rows) ? balRes.rows : []);
      setSummary(balRes?.summary || { totalTracked: 0, lowStockCount: 0, outOfStockCount: 0 });
      setTransactions(Array.isArray(txnRes) ? txnRes : []);
    } catch (e) {
      showToast(e.message || "Unable to load inventory.", "error");
    } finally {
      setLoading(false);
    }
  }, [locationId, categoryId, search, lowStockOnly]);

  useEffect(() => {
    void loadInventory();
  }, [loadInventory]);

  useEffect(() => {
    if (!txnForm.categoryId) {
      setModalItems([]);
      return;
    }
    api(`/meta/items/${txnForm.categoryId}`, { silent: true })
      .then((list) => setModalItems(Array.isArray(list) ? list : []))
      .catch(() => setModalItems([]));
  }, [txnForm.categoryId]);

  const handleUseGps = async () => {
    setDetectingGps(true);
    try {
      const coords = await getCurrentGpsPosition({ timeout: 6000 });
      if (isValidCoordinates(coords)) {
        setCurrentCoords(coords);
        const bundle = await fetchLocationsWithGps({ coords, silent: true });
        const locs = Array.isArray(bundle?.locations) ? bundle.locations : [];
        if (locs.length) {
          setLocations(locs);
          const best = pickBestLocation(locs);
          if (best) {
            userChoseLocationRef.current = false;
            setLocationId(String(best.id));
            setAutoLocationHint(describeAutoMatchReason(best));
          }
        }
      }
    } finally {
      setDetectingGps(false);
    }
  };

  const openMovementModal = (preset = {}) => {
    setTxnForm({
      categoryId: preset.categoryId ? String(preset.categoryId) : categoryId || "",
      itemId: preset.itemId ? String(preset.itemId) : "",
      unitId: preset.unitId ? String(preset.unitId) : "",
      txnType: preset.txnType || "stock_in",
      quantity: preset.quantity ?? "",
      txnDate: todayKolkata(),
      notes: "",
    });
    setTxnModalOpen(true);
  };

  const submitTransaction = async (e) => {
    e.preventDefault();
    if (!txnForm.itemId || txnForm.quantity === "" || Number(txnForm.quantity) < 0) {
      showToast("Select an item and enter a valid quantity.", "error");
      return;
    }
    setSavingTxn(true);
    try {
      await api("/inventory/transactions", {
        method: "POST",
        body: JSON.stringify({
          locationId: locationId || null,
          itemId: txnForm.itemId,
          txnType: txnForm.txnType,
          quantity: Number(txnForm.quantity),
          unitId: txnForm.unitId || null,
          txnDate: txnForm.txnDate || todayKolkata(),
          notes: txnForm.notes,
        }),
        loadingMessage: "Saving stock movement…",
      });
      setTxnModalOpen(false);
      showToast("Inventory updated.", "success");
      await loadInventory();
    } catch (err) {
      showToast(err.message || "Failed to update inventory.", "error");
    } finally {
      setSavingTxn(false);
    }
  };

  const saveReorder = async (e) => {
    e.preventDefault();
    if (!reorderModal) return;
    setSavingReorder(true);
    try {
      await api("/inventory/reorder-level", {
        method: "PUT",
        body: JSON.stringify({
          locationId: reorderModal.location_id ?? (locationId || null),
          itemId: reorderModal.item_id,
          unitId: reorderModal.unit_id,
          reorderLevel: Math.max(0, Number(reorderInput) || 0),
        }),
        loadingMessage: "Saving reorder level…",
      });
      setReorderModal(null);
      showToast("Reorder level updated.", "success");
      await loadInventory();
    } catch (err) {
      showToast(err.message || "Failed to save reorder level.", "error");
    } finally {
      setSavingReorder(false);
    }
  };

  const handleSyncPurchases = async () => {
    setSyncing(true);
    try {
      const res = await api("/inventory/sync-purchases", {
        method: "POST",
        body: JSON.stringify({ locationId, days: 30 }),
        loadingMessage: "Syncing last 30 days of purchases…",
      });
      showToast(
        res?.syncedCount > 0
          ? `Synced ${res.syncedCount} purchase${res.syncedCount === 1 ? "" : "s"} into inventory.`
          : "All recent purchases are already synced.",
        "success",
      );
      await loadInventory();
    } catch (err) {
      showToast(err.message || "Failed to sync purchases.", "error");
    } finally {
      setSyncing(false);
    }
  };

  const handleAddToMarketingList = async (row) => {
    try {
      const qty = row.reorder_level > 0 ? row.reorder_level : 1;
      await api("/marketing-list", {
        method: "POST",
        body: JSON.stringify({
          categoryId: row.category_id,
          itemId: row.item_id,
          itemName: row.item_name,
          quantity: qty,
          unitId: row.unit_id || "",
          purchaseDate: todayKolkata(),
          locationId: row.location_id || locationId || "",
        }),
        loadingMessage: "Adding to Marketing List…",
      });
      showToast(`Added ${row.item_name} to today's Marketing List.`, "success");
    } catch (err) {
      showToast(err.message || "Could not add to Marketing List.", "error");
    }
  };

  return (
    <div className="inventory-page">
      <div className="page-heading">
        <div>
          <h1>Inventory Management</h1>
          <p>
            Track stock on hand, auto-synced purchases, Food Chart deductions, and low-stock reorder alerts.
          </p>
        </div>
        <div style={{ display: "flex", flexWrap: "wrap", gap: "8px" }}>
          <button
            type="button"
            className="secondary"
            disabled={syncing}
            onClick={() => void handleSyncPurchases()}
            title="Import unlinked Marketing List & Expense purchases from the last 30 days"
          >
            <RefreshCw size={15} />
            {syncing ? "Syncing…" : "Sync Recent Purchases"}
          </button>
          <button
            type="button"
            className="primary"
            onClick={() => openMovementModal({ txnType: "stock_in" })}
          >
            <Plus size={16} />
            Record Stock Movement
          </button>
        </div>
      </div>

      <div className="inventory-kpis">
        <div className="inventory-kpi-card">
          <Package size={22} />
          <div>
            <strong>{summary.totalTracked}</strong>
            <span>Tracked items</span>
          </div>
        </div>
        <div className="inventory-kpi-card is-warn">
          <AlertTriangle size={22} />
          <div>
            <strong>{summary.lowStockCount}</strong>
            <span>Low stock alerts</span>
          </div>
        </div>
        <div className="inventory-kpi-card is-danger">
          <ArrowDownCircle size={22} />
          <div>
            <strong>{summary.outOfStockCount}</strong>
            <span>Out of stock</span>
          </div>
        </div>
      </div>

      <div className="card inventory-toolbar">
        <label>
          <span style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
            <span>Location</span>
            <button
              type="button"
              className="secondary"
              style={{ padding: "2px 7px", fontSize: "11px" }}
              disabled={detectingGps || !locations.length}
              onClick={() => void handleUseGps()}
            >
              <LocateFixed size={12} /> {detectingGps ? "…" : "GPS"}
            </button>
          </span>
          <select
            value={locationId}
            onChange={(e) => {
              const val = e.target.value;
              userChoseLocationRef.current = Boolean(val);
              setAutoLocationHint("");
              setLocationId(val);
              if (val) {
                void recordLocationSelection(val, {
                  coords: currentCoords,
                  source: "inventory_select",
                });
              }
            }}
          >
            <option value="">All locations</option>
            {locations.map((loc) => (
              <option key={loc.id} value={loc.id}>
                {formatLocationOptionLabel(loc)}
              </option>
            ))}
          </select>
          {autoLocationHint ? <small style={{ color: "var(--muted)" }}>{autoLocationHint}</small> : null}
        </label>

        <label>
          <span>Category</span>
          <select value={categoryId} onChange={(e) => setCategoryId(e.target.value)}>
            <option value="">All categories</option>
            {categories.map((cat) => (
              <option key={cat.id} value={cat.id}>
                {cat.name}
              </option>
            ))}
          </select>
        </label>

        <label>
          <span>Search item</span>
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search by item or category…"
          />
        </label>

        <label className="inventory-check-label">
          <input
            type="checkbox"
            checked={lowStockOnly}
            onChange={(e) => setLowStockOnly(e.target.checked)}
          />
          <span>Low / Out of stock only</span>
        </label>
      </div>

      <section className="card">
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "10px" }}>
          <h2 style={{ margin: 0 }}>Stock On Hand</h2>
          <span style={{ fontSize: "0.85rem", color: "var(--muted)" }}>
            {loading ? "Loading…" : `${rows.length} item${rows.length === 1 ? "" : "s"}`}
          </span>
        </div>
        {rows.length ? (
          <div className="inventory-table-wrap">
            <table className="inventory-table">
              <thead>
                <tr>
                  <th>Item</th>
                  <th>Category</th>
                  <th>Location</th>
                  <th>On Hand</th>
                  <th>Reorder Level</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((row) => (
                  <tr key={row.id}>
                    <td>
                      <div className="inventory-item-cell">
                        <strong>{row.item_name}</strong>
                        <span className={`inventory-status-pill ${row.status}`}>
                          <span className="inventory-status-dot" />
                          {row.status === "in_stock"
                            ? "In Stock"
                            : row.status === "low_stock"
                              ? "Low Stock"
                              : "Out of Stock"}
                        </span>
                      </div>
                    </td>
                    <td>{row.category_name}</td>
                    <td>{row.location_name || "All"}</td>
                    <td>
                      <strong>
                        {row.quantity_on_hand} {row.unit_name || ""}
                      </strong>
                    </td>
                    <td>
                      {row.reorder_level > 0 ? `${row.reorder_level} ${row.unit_name || ""}` : "—"}
                    </td>
                    <td>
                      <div className="inventory-row-actions">
                        <button
                          type="button"
                          className="secondary inventory-mini-btn"
                          onClick={() =>
                            openMovementModal({
                              categoryId: row.category_id,
                              itemId: row.item_id,
                              unitId: row.unit_id,
                              txnType: "stock_in",
                            })
                          }
                          title="Add stock"
                        >
                          <ArrowUpCircle size={13} /> In
                        </button>
                        <button
                          type="button"
                          className="secondary inventory-mini-btn"
                          onClick={() =>
                            openMovementModal({
                              categoryId: row.category_id,
                              itemId: row.item_id,
                              unitId: row.unit_id,
                              txnType: "stock_out",
                            })
                          }
                          title="Deduct stock"
                        >
                          <ArrowDownCircle size={13} /> Out
                        </button>
                        <button
                          type="button"
                          className="secondary inventory-mini-btn"
                          onClick={() => {
                            setReorderModal(row);
                            setReorderInput(String(row.reorder_level || 0));
                          }}
                          title="Set low-stock reorder level"
                        >
                          <SlidersHorizontal size={13} /> Reorder
                        </button>
                        {(row.status === "low_stock" || row.status === "out_of_stock") && (
                          <button
                            type="button"
                            className="primary inventory-mini-btn"
                            onClick={() => void handleAddToMarketingList(row)}
                            title="Add to today's Marketing List"
                          >
                            <ShoppingBasket size={13} /> Order
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p style={{ color: "var(--muted)", margin: "8px 0" }}>
            No inventory items yet. Click <strong>Sync Recent Purchases</strong> to import your last 30 days of purchased items, or click <strong>Record Stock Movement</strong>.
          </p>
        )}
      </section>

      <section className="card">
        <h2 style={{ marginTop: 0, marginBottom: "10px" }}>Recent Stock Movements</h2>
        {transactions.length ? (
          <div className="inventory-table-wrap">
            <table className="inventory-table">
              <thead>
                <tr>
                  <th>Date</th>
                  <th>Item</th>
                  <th>Type</th>
                  <th>Quantity</th>
                  <th>Source</th>
                  <th>Notes</th>
                </tr>
              </thead>
              <tbody>
                {transactions.map((txn) => (
                  <tr key={txn.id}>
                    <td>{formatDateKolkata(txn.txn_date)}</td>
                    <td>
                      <strong>{txn.item_name}</strong>
                      <div style={{ fontSize: "0.78rem", color: "var(--muted)" }}>
                        {txn.category_name}
                      </div>
                    </td>
                    <td>
                      <span className={`inventory-txn-badge ${txn.txn_type}`}>
                        {TXN_LABELS[txn.txn_type] || txn.txn_type}
                      </span>
                    </td>
                    <td>
                      <strong>
                        {txn.txn_type === "stock_in" ? "+" : txn.txn_type === "stock_out" ? "-" : ""}
                        {txn.quantity} {txn.unit_name || ""}
                      </strong>
                    </td>
                    <td>{SOURCE_LABELS[txn.source_type] || txn.source_type}</td>
                    <td style={{ color: "var(--muted)" }}>{txn.notes || "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p style={{ color: "var(--muted)", margin: 0 }}>No stock movements recorded yet.</p>
        )}
      </section>

      <Modal
        open={txnModalOpen}
        title="Record Stock Movement"
        onClose={() => setTxnModalOpen(false)}
        footer={
          <>
            <button type="button" className="secondary" onClick={() => setTxnModalOpen(false)}>
              Cancel
            </button>
            <button
              type="submit"
              form="inventory-txn-form"
              className="primary"
              disabled={savingTxn}
            >
              {savingTxn ? "Saving…" : "Save"}
            </button>
          </>
        }
      >
        <form id="inventory-txn-form" className="form-grid" onSubmit={submitTransaction}>
          <label>
            Movement Type
            <select
              value={txnForm.txnType}
              onChange={(e) => setTxnForm((c) => ({ ...c, txnType: e.target.value }))}
            >
              <option value="stock_in">Stock In (+ Add)</option>
              <option value="stock_out">Stock Out (- Use)</option>
              <option value="adjustment">Adjustment (Set Exact Stock)</option>
            </select>
          </label>
          <label>
            Category
            <select
              required
              value={txnForm.categoryId}
              onChange={(e) =>
                setTxnForm((c) => ({ ...c, categoryId: e.target.value, itemId: "" }))
              }
            >
              <option value="">Select category</option>
              {categories.map((cat) => (
                <option key={cat.id} value={cat.id}>
                  {cat.name}
                </option>
              ))}
            </select>
          </label>
          <label>
            Item
            <select
              required
              value={txnForm.itemId}
              onChange={(e) => setTxnForm((c) => ({ ...c, itemId: e.target.value }))}
            >
              <option value="">Select item</option>
              {modalItems.map((it) => (
                <option key={it.id} value={it.id}>
                  {it.name}
                </option>
              ))}
            </select>
          </label>
          <label>
            Quantity
            <input
              type="number"
              step="0.001"
              min={txnForm.txnType === "adjustment" ? "0" : "0.001"}
              required
              value={txnForm.quantity}
              onChange={(e) => setTxnForm((c) => ({ ...c, quantity: e.target.value }))}
            />
          </label>
          <label>
            Unit
            <select
              value={txnForm.unitId}
              onChange={(e) => setTxnForm((c) => ({ ...c, unitId: e.target.value }))}
            >
              <option value="">Select unit</option>
              {units.map((u) => (
                <option key={u.id} value={u.id}>
                  {u.name}
                </option>
              ))}
            </select>
          </label>
          <label>
            Date
            <input
              type="date"
              value={txnForm.txnDate}
              onChange={(e) => setTxnForm((c) => ({ ...c, txnDate: e.target.value }))}
            />
          </label>
          <label style={{ gridColumn: "1 / -1" }}>
            Notes
            <input
              type="text"
              value={txnForm.notes}
              onChange={(e) => setTxnForm((c) => ({ ...c, notes: e.target.value }))}
              placeholder="Optional reason or kitchen note"
            />
          </label>
        </form>
      </Modal>

      <Modal
        open={Boolean(reorderModal)}
        title={`Reorder Level — ${reorderModal?.item_name || ""}`}
        onClose={() => setReorderModal(null)}
        footer={
          <>
            <button type="button" className="secondary" onClick={() => setReorderModal(null)}>
              Cancel
            </button>
            <button
              type="submit"
              form="inventory-reorder-form"
              className="primary"
              disabled={savingReorder}
            >
              {savingReorder ? "Saving…" : "Save"}
            </button>
          </>
        }
      >
        <form id="inventory-reorder-form" onSubmit={saveReorder}>
          <label>
            Minimum quantity before Low Stock alert ({reorderModal?.unit_name || "units"})
            <input
              type="number"
              step="0.001"
              min="0"
              required
              value={reorderInput}
              onChange={(e) => setReorderInput(e.target.value)}
            />
          </label>
        </form>
      </Modal>
    </div>
  );
}
