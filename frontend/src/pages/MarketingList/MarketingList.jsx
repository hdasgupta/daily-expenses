import { isGesturesEnabled } from "../../hooks/useGesturesPreference";
import { useGlobalLocationFilter } from "../../hooks/useGlobalLocationFilter";
import { usePaginationEnabled } from "../../hooks/usePaginationPreference";
import { IS_LITE_APP } from "../../lib/appRole";
/**
 * @file frontend/src/pages/MarketingList/MarketingList.jsx
 * @description React page component for Marketing List.
 * @exports MarketingList
 */

import { useHolidayTheme } from "../../hooks/useHolidayTheme";
import { useOfflineStatus } from "../../hooks/useOfflineStatus";
import "./marketing.css";
import MarketModeView from "./MarketModeView";
import MarketModePurchaseModal from "./MarketModePurchaseModal";
import RequiredStar from "../../components/RequiredStar/RequiredStar";
import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { usePersistedModalState } from "../../hooks/usePersistedModalState";
import { useAnimatedPresence } from "../../hooks/useAnimatedPresence";
import {
  AlertTriangle,
  Calendar,
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronDown,
  ChevronRight,
  Clock3,
  CloudOff,
  Eye,
  FileText,
  Layers,
  LocateFixed,
  MapPin,
  Pencil,
  RotateCcw,
  ShoppingBasket,
  ShoppingCart,
  Trash2,
  Wallet,
  X,
} from "lucide-react";
import { api, showToast } from "../../lib/api";
import { triggerHaptic } from "../../lib/haptics";
import {
  OFFLINE_QUEUE_EVENT,
  listOfflineJobs,
  removeOfflineJobWithDependents,
} from "../../lib/offlineJobQueue";
import {
  describeAutoMatchReason,
  fetchLocationsWithGps,
  formatLocationOptionLabel,
  getCurrentGpsPosition,
  isValidCoordinates,
  pickBestLocation,
  recordLocationSelection,
} from "../../lib/locationTracker";
import Modal from "../../components/Modal/Modal";
import Pagination from "../../components/Pagination/Pagination";
import ProofViewer from "../../components/ProofViewer/ProofViewer";
import { usePagination } from "../../hooks/usePagination";
import { useCollapsibleState, useGlobalCollapsibility } from "../../hooks/useCollapsiblePreference";
import { useSwipePagination } from "../../hooks/useSwipePagination";
import { useSwipeTransition } from "../../hooks/useSwipeTransition";
import {
  WEEKDAY_OPTIONS,
  formatMarketingWeekdays,
  normalizeMarketingWeekdays,
} from "../../utils/marketingDates";
import {
  formatLongDateWithWeekday,
  isOneWeekOldOrOlder,
  shiftIsoDate,
  todayKolkata,
} from "../../utils/dates.js";
import { shareOnWhatsApp } from "../../lib/whatsappShare";
import WhatsAppIcon from "../../components/WhatsAppIcon/WhatsAppIcon";

const empty = () => ({
  categoryId: "",
  itemId: "",
  itemName: "",
  quantity: "",
  unitId: "",
  approximateCost: "",
  purchaseDate: todayKolkata(),
  locationId: "",
});

const sortOptions = [
  { value: "id", label: "Entry order" },
  { value: "purchase_date", label: "Purchase date" },
  { value: "category_name", label: "Category" },
  { value: "item_name", label: "Item" },
  { value: "approximate_cost", label: "Original price" },
  { value: "location_name", label: "Location" },
  { value: "status", label: "Status" },
];

function displayDate(value) {
  if (!value) return "Date not set";
  const date = new Date(`${String(value).slice(0, 10)}T12:00:00`);
  return Number.isNaN(date.getTime())
    ? String(value).slice(0, 10)
    : date.toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" });
}

function displayDateTime(value) {
  if (!value) return null;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return null;
  return date.toLocaleString("en-IN", {
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function normalizeUnitFamily(unitName) {
  const raw = String(unitName || "")
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]/g, "");
  if (!raw) return null;
  if (["kg", "kgs", "kilogram", "kilograms", "kilo", "kilos"].includes(raw)) {
    return { family: "mass", factor: 1000 };
  }
  if (["g", "gm", "gms", "gram", "grams"].includes(raw)) {
    return { family: "mass", factor: 1 };
  }
  if (["mg", "milligram", "milligrams"].includes(raw)) {
    return { family: "mass", factor: 0.001 };
  }
  if (["l", "ltr", "ltrs", "litre", "litres", "liter", "liters"].includes(raw)) {
    return { family: "volume", factor: 1000 };
  }
  if (["ml", "millilitre", "millilitres", "milliliter", "milliliters"].includes(raw)) {
    return { family: "volume", factor: 1 };
  }
  if (["doz", "dozen", "dozens"].includes(raw)) {
    return { family: "count", factor: 12 };
  }
  if (
    ["pc", "pcs", "piece", "pieces", "no", "nos", "number", "numbers", "unit", "units"].includes(
      raw,
    )
  ) {
    return { family: "count", factor: 1 };
  }
  return { family: `exact:${raw}`, factor: 1 };
}

function computeUnitConversionRatio(fromUnitId, fromUnitName, toUnitId, toUnitName) {
  if (fromUnitId && toUnitId && String(fromUnitId) === String(toUnitId)) {
    return 1;
  }
  const fromNorm = normalizeUnitFamily(fromUnitName);
  const toNorm = normalizeUnitFamily(toUnitName);
  if (fromNorm && toNorm && fromNorm.family === toNorm.family && fromNorm.factor > 0) {
    return toNorm.factor / fromNorm.factor;
  }
  return null;
}

function getRowSavedApproximateCost(row) {
  if (!row) return null;
  const linkedCount = Number(row.expense_linked_item_count || 1);
  const rawCandidates = [
    row.approximate_cost,
    row.approximateCost,
    linkedCount === 1 ? row.expense_price : null,
    linkedCount === 1 ? row.expense_total_cost : null,
  ];
  for (const raw of rawCandidates) {
    if (raw === null || raw === undefined || String(raw).trim() === "") continue;
    const cleaned = String(raw).replace(/[^0-9.-]/g, "");
    const parsed = Number(cleaned);
    if (Number.isFinite(parsed) && parsed > 0) {
      return Number(parsed.toFixed(2));
    }
  }
  return null;
}

function formatCostInputValue(value) {
  if (value === null || value === undefined || String(value).trim() === "") return "";
  const parsed = Number(String(value).replace(/[^0-9.-]/g, ""));
  if (!Number.isFinite(parsed) || parsed <= 0) return "";
  return String(Number(parsed.toFixed(2)));
}

function formatQuantityInputValue(value) {
  if (value === null || value === undefined || String(value).trim() === "") return "";
  const parsed = Number(value);
  if (!Number.isFinite(parsed) || parsed <= 0) return String(value);
  return String(parsed);
}

function calculateApproximateCostFromHistory(draftForm, allRows, allUnits, editingId = null) {
  const qty = Number(draftForm.quantity);
  const unitId = String(draftForm.unitId || "").trim();
  const itemId = String(draftForm.itemId || "").trim();
  const itemName = String(draftForm.itemName || "")
    .trim()
    .toLowerCase();

  if (!Number.isFinite(qty) || qty <= 0 || !unitId || (!itemId && !itemName)) {
    return { value: "", hint: "" };
  }

  const targetUnit = (allUnits || []).find((u) => String(u.id) === unitId);
  const targetUnitName = targetUnit?.name || "";

  const otherCandidates = [];
  const selfCandidates = [];

  for (const row of allRows || []) {
    const isSelf = Boolean(editingId && String(row.id) === String(editingId));

    const rowItemId = String(row.item_id || "").trim();
    const rowItemName = String(row.item_name || "")
      .trim()
      .toLowerCase();
    const matchesItem =
      (itemId && rowItemId && itemId === rowItemId) ||
      (itemName && rowItemName && itemName === rowItemName);
    if (!matchesItem) continue;

    const refCost = getRowSavedApproximateCost(row) || 0;
    if (!(refCost > 0)) continue;

    const approxCost = Number(row.approximate_cost ?? row.approximateCost);
    const usePlanned =
      Number.isFinite(approxCost) && approxCost > 0 && Number(row.quantity) > 0 && row.unit_id;
    const refQty = usePlanned
      ? Number(row.quantity)
      : Number(row.purchased_quantity) > 0
        ? Number(row.purchased_quantity)
        : Number(row.quantity);
    const refUnitId = usePlanned
      ? String(row.unit_id || "")
      : String(row.purchased_unit_id || row.unit_id || "");
    const refUnitName = usePlanned
      ? row.unit_name || ""
      : row.purchased_unit_name || row.unit_name || "";

    if (!(refQty > 0) || !refUnitId) continue;

    const ratio = computeUnitConversionRatio(refUnitId, refUnitName, unitId, targetUnitName);
    if (ratio === null) continue;

    const candidate = {
      row,
      refCost,
      refQty,
      refUnitId,
      refUnitName: refUnitName || targetUnitName,
      ratio,
      exactUnitMatch: refUnitId === unitId,
    };

    if (isSelf) {
      selfCandidates.push(candidate);
    } else {
      otherCandidates.push(candidate);
    }
  }

  const candidates = otherCandidates.length ? otherCandidates : selfCandidates;
  if (!candidates.length) {
    return { value: "", hint: "" };
  }

  // Prefer the most recent entry with the exact same unit, otherwise the most recent convertible unit entry
  const chosen = candidates.find((c) => c.exactUnitMatch) || candidates[0];
  const estimated = (chosen.refCost / chosen.refQty) * (qty * chosen.ratio);
  if (!Number.isFinite(estimated) || estimated <= 0) {
    return { value: "", hint: "" };
  }

  const rounded = Number(estimated.toFixed(2));
  return {
    value: String(rounded),
    hint: `Calculated from last entry (${chosen.refQty} ${chosen.refUnitName} @ ₹${chosen.refCost.toFixed(2)})`,
  };
}

function getEffectiveRowApproximateCost(row, allRows, allUnits) {
  const direct = getRowSavedApproximateCost(row);
  if (direct !== null && direct > 0) {
    return direct;
  }
  if (row && row.status === "pending") {
    const estimated = calculateApproximateCostFromHistory(
      {
        itemId: String(row.item_id || ""),
        itemName: row.item_name || "",
        quantity: row.quantity ?? "",
        unitId: String(row.unit_id || ""),
      },
      allRows,
      allUnits,
      row.id,
    );
    const estNum = Number(estimated.value);
    if (Number.isFinite(estNum) && estNum > 0) {
      return estNum;
    }
  }
  return null;
}

function pickMostFrequentKey(statsMap) {
  let bestKey = "";
  let best = null;
  for (const [key, info] of statsMap.entries()) {
    if (
      !best ||
      info.count > best.count ||
      (info.count === best.count && info.latestDate > best.latestDate) ||
      (info.count === best.count &&
        info.latestDate === best.latestDate &&
        info.latestId > best.latestId)
    ) {
      best = info;
      bestKey = key;
    }
  }
  return bestKey;
}

function recordFreq(statsMap, key, rowDate, rowId) {
  const existing = statsMap.get(key);
  if (!existing) {
    statsMap.set(key, { count: 1, latestDate: rowDate, latestId: rowId });
  } else {
    existing.count += 1;
    if (
      rowDate > existing.latestDate ||
      (rowDate === existing.latestDate && rowId > existing.latestId)
    ) {
      existing.latestDate = rowDate;
      existing.latestId = rowId;
    }
  }
}

function findMostUsedDefaultsForItem(itemId, itemName, categoryId, rows, units) {
  const validUnitIds = new Set((units || []).map((u) => String(u.id)));
  const cleanItemId = String(itemId || "").trim();
  const cleanName = String(itemName || "")
    .trim()
    .toLowerCase();
  const cleanCatId = String(categoryId || "").trim();
  if (!cleanItemId && !cleanName) return { unitId: "", quantity: "" };

  const matchedRows = [];
  const unitStats = new Map();

  for (const row of rows || []) {
    if (row.status === "removed") continue;
    const idMatch = cleanItemId && row.item_id != null && String(row.item_id) === cleanItemId;
    const nameMatch =
      !idMatch &&
      cleanName &&
      String(row.item_name || "")
        .trim()
        .toLowerCase() === cleanName &&
      (!cleanCatId || String(row.category_id || "") === cleanCatId);

    if (!idMatch && !nameMatch) continue;

    const rowDate = String(row.purchase_date || "").slice(0, 10);
    const rowId = Number(row.id || 0);
    const uid = row.unit_id != null && row.unit_id !== "" ? String(row.unit_id) : "";
    const qtyNum = Number(row.quantity);
    const cleanQty = Number.isFinite(qtyNum) && qtyNum > 0 ? String(Number(qtyNum.toFixed(4))) : "";

    matchedRows.push({ uid, cleanQty, rowDate, rowId });
    if (uid && validUnitIds.has(uid)) {
      recordFreq(unitStats, uid, rowDate, rowId);
    }
  }

  const bestUnitId = pickMostFrequentKey(unitStats);

  // Pick the most frequently used quantity for the chosen unit first so units & quantities stay consistent
  const qtyStatsForUnit = new Map();
  const qtyStatsAll = new Map();
  for (const entry of matchedRows) {
    if (!entry.cleanQty) continue;
    recordFreq(qtyStatsAll, entry.cleanQty, entry.rowDate, entry.rowId);
    if (bestUnitId && entry.uid === bestUnitId) {
      recordFreq(qtyStatsForUnit, entry.cleanQty, entry.rowDate, entry.rowId);
    }
  }

  const bestQuantity =
    pickMostFrequentKey(qtyStatsForUnit) || pickMostFrequentKey(qtyStatsAll) || "";

  return { unitId: bestUnitId, quantity: bestQuantity };
}

function getSundayToSaturdayBounds(isoDate) {
  const clean = String(isoDate || todayKolkata()).slice(0, 10);
  const match = clean.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match) return { weekStart: clean, weekEnd: clean };
  const utc = Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
  const dow = new Date(utc).getUTCDay(); // 0 = Sun .. 6 = Sat
  const weekStart = new Date(utc - dow * 86400000).toISOString().slice(0, 10);
  const weekEnd = new Date(utc + (6 - dow) * 86400000).toISOString().slice(0, 10);
  return { weekStart, weekEnd };
}

function analyzeWeeklyDuplicatesAndOverOrders(allRows, allUnits, targetDate, locationId) {
  const { weekStart, weekEnd } = getSundayToSaturdayBounds(targetDate);
  const cleanLoc = String(locationId || "").trim();

  const weekRows = (allRows || []).filter((row) => {
    if (row.status === "removed") return false;
    const d = String(row.purchase_date || "").slice(0, 10);
    if (d < weekStart || d > weekEnd) return false;
    if (cleanLoc && row.location_id != null && String(row.location_id) !== cleanLoc) return false;
    return true;
  });

  const groups = new Map();
  for (const row of weekRows) {
    const key =
      row.item_id != null && row.item_id !== ""
        ? `id:${row.item_id}`
        : `name:${String(row.item_name || "")
            .trim()
            .toLowerCase()}`;
    if (!groups.has(key)) {
      groups.set(key, {
        key,
        itemId: row.item_id != null ? String(row.item_id) : "",
        itemName: row.item_name || "Item",
        entries: [],
      });
    }
    groups.get(key).entries.push(row);
  }

  const [wsY, wsM, wsD] = weekStart.split("-").map(Number);
  const prevSatUtc = Date.UTC(wsY, wsM - 1, wsD) - 86400000;

  const alerts = [];
  for (const group of groups.values()) {
    const isDuplicate = group.entries.length >= 2;

    const refEntry = group.entries.find((e) => e.unit_id) || group.entries[0];
    const targetUnitId = String(refEntry?.unit_id || "");
    const targetUnitObj = (allUnits || []).find((u) => String(u.id) === targetUnitId);
    const targetUnitName = refEntry?.unit_name || targetUnitObj?.name || "";

    let weekTotalQty = 0;
    for (const entry of group.entries) {
      const usePurchased =
        entry.status === "purchased" &&
        Number(entry.purchased_quantity) > 0 &&
        entry.purchased_unit_id;
      const qty = Number(usePurchased ? entry.purchased_quantity : entry.quantity);
      if (!Number.isFinite(qty) || qty <= 0) continue;
      const srcUnitId = String(usePurchased ? entry.purchased_unit_id : entry.unit_id || "");
      const srcUnitName = usePurchased ? entry.purchased_unit_name || "" : entry.unit_name || "";
      const ratio =
        targetUnitId && srcUnitId
          ? computeUnitConversionRatio(srcUnitId, srcUnitName, targetUnitId, targetUnitName)
          : 1;
      if (ratio !== null) {
        weekTotalQty += qty * ratio;
      }
    }

    let histTotalQty = 0;
    let earliestHistWeekStart = "";
    const groupNameLower = String(group.itemName || "")
      .trim()
      .toLowerCase();

    for (const row of allRows || []) {
      if (row.status !== "purchased") continue;
      const d = String(row.purchase_date || "").slice(0, 10);
      if (!d || d >= weekStart) continue;
      if (cleanLoc && row.location_id != null && String(row.location_id) !== cleanLoc) continue;

      const rowItemId = row.item_id != null ? String(row.item_id) : "";
      const rowNameLower = String(row.item_name || "")
        .trim()
        .toLowerCase();
      const matches =
        (group.itemId && rowItemId && group.itemId === rowItemId) ||
        (groupNameLower && rowNameLower && groupNameLower === rowNameLower);
      if (!matches) continue;

      const usePurchased = Number(row.purchased_quantity) > 0 && row.purchased_unit_id;
      const qty = Number(usePurchased ? row.purchased_quantity : row.quantity);
      if (!Number.isFinite(qty) || qty <= 0) continue;
      const srcUnitId = String(usePurchased ? row.purchased_unit_id : row.unit_id || "");
      const srcUnitName = usePurchased ? row.purchased_unit_name || "" : row.unit_name || "";
      const ratio =
        targetUnitId && srcUnitId
          ? computeUnitConversionRatio(srcUnitId, srcUnitName, targetUnitId, targetUnitName)
          : 1;
      if (ratio === null) continue;

      histTotalQty += qty * ratio;
      const { weekStart: hwStart } = getSundayToSaturdayBounds(d);
      if (!earliestHistWeekStart || hwStart < earliestHistWeekStart) {
        earliestHistWeekStart = hwStart;
      }
    }

    let usualWeeklyQty = 0;
    if (histTotalQty > 0 && earliestHistWeekStart) {
      const [hy, hm, hd] = earliestHistWeekStart.split("-").map(Number);
      const firstSunUtc = Date.UTC(hy, hm - 1, hd);
      const continuousDays = Math.max(7, Math.floor((prevSatUtc - firstSunUtc) / 86400000) + 1);
      usualWeeklyQty = (histTotalQty / continuousDays) * 7;
    }

    const isOverOrder = usualWeeklyQty > 0 && weekTotalQty > usualWeeklyQty * 1.25;
    const excessPct =
      usualWeeklyQty > 0 ? Math.round(((weekTotalQty - usualWeeklyQty) / usualWeeklyQty) * 100) : 0;

    if (isDuplicate || isOverOrder) {
      alerts.push({
        ...group,
        isDuplicate,
        isOverOrder,
        weekTotalQty: Number(weekTotalQty.toFixed(2)),
        usualWeeklyQty: Number(usualWeeklyQty.toFixed(2)),
        excessPct,
        unitName: targetUnitName,
      });
    }
  }

  return { weekStart, weekEnd, alerts };
}

export default function MarketingList({ user, navigate }) {
  const isEditor =
    String(user?.role || "")
      .trim()
      .toLowerCase() === "editor";
  const isProtectedForEditor = (row) => {
    if (!isEditor) return false;
    const creatorRole = String(row?.created_by_role || row?.createdByRole || "")
      .trim()
      .toLowerCase();
    return creatorRole === "admin" || creatorRole === "manager";
  };
  const [rows, setRows] = useState([]);
  const isOffline = useOfflineStatus();
  const [offlineJobs, setOfflineJobs] = useState([]);

  useEffect(() => {
    if (!isOffline) return;
    const todayIso = todayKolkata();
    setForm((current) =>
      current.purchaseDate === todayIso ? current : { ...current, purchaseDate: todayIso },
    );
  }, [isOffline]);

  const refreshOfflineJobs = useCallback(async () => {
    const jobs = await listOfflineJobs();
    const creates = jobs.filter((job) => {
      const clean = String(job?.path || "").split("?")[0].toLowerCase();
      return job.method === "POST" && clean === "/marketing-list";
    });
    const purchasedTempIds = new Set();
    for (const job of jobs) {
      if (job.method !== "POST") continue;
      const clean = String(job?.path || "").split("?")[0];
      const match = clean.match(/^\/marketing-list\/(offline_temp:[^/]+)\/purchased$/i);
      if (match) purchasedTempIds.add(match[1]);
      if (clean.toLowerCase() === "/marketing-list/purchased-bulk" && job.body) {
        try {
          const parsed = JSON.parse(job.body);
          for (const id of parsed?.itemIds || []) {
            if (typeof id === "string" && id.startsWith("offline_temp:")) purchasedTempIds.add(id);
          }
        } catch {}
      }
    }
    setOfflineJobs(
      creates.map((j) => ({
        ...j,
        _offlinePurchased: j.tempId ? purchasedTempIds.has(j.tempId) : false,
      })),
    );
  }, []);
  const [categories, setCategories] = useState([]);
  const [units, setUnits] = useState([]);
  const globalLocation = useGlobalLocationFilter();
  const [locations, setLocations] = useState([]);
  const [savingWeekdays, setSavingWeekdays] = useState(false);
  const [weekdaysModalOpen, setWeekdaysModalOpen] = useState(false);
  const [draftWeekdays, setDraftWeekdays] = useState([]);
  const [items, setItems] = useState([]);
  const [form, setForm] = useState(empty);
  useEffect(() => {
    if (!globalLocation.isLocked) return;
    userChoseLocationRef.current = true;
    setAutoLocationHint("Locked by Settings location filter");
    setForm((prev) =>
      String(prev.locationId) === globalLocation.id
        ? prev
        : { ...prev, locationId: globalLocation.id },
    );
    setPage(1);
  }, [globalLocation.isLocked, globalLocation.id, form.locationId]);
  const holidayInfo = useHolidayTheme(form.purchaseDate);
  const [currentCoords, setCurrentCoords] = useState(null);
  const [autoLocationHint, setAutoLocationHint] = useState("");
  const [autoCostHint, setAutoCostHint] = useState("");
  const [detectingGps, setDetectingGps] = useState(false);
  const [editing, setEditing] = useState(null);
  const [purchasedEditRow, setPurchasedEditRow] = usePersistedModalState("purchasedEditRow", null);
  const [purchasedEditForm, setPurchasedEditForm] = usePersistedModalState("purchasedEditForm", {
    quantity: "",
    unitId: "",
    approximateCost: "",
  });
  const [savingPurchasedEdit, setSavingPurchasedEdit] = useState(false);

  const toKolkataIsoDate = (val) => {
    if (!val) return "";
    const str = String(val).trim();
    if (/^\d{4}-\d{2}-\d{2}$/.test(str)) return str;
    try {
      const d = new Date(str);
      if (Number.isNaN(d.getTime())) return str.slice(0, 10);
      return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(d);
    } catch {
      return str.slice(0, 10);
    }
  };

  const addedItemsForDateLocation = useMemo(() => {
    const ids = new Set();
    const names = new Set();
    const targetDate = String(form.purchaseDate || "").slice(0, 10);
    const targetLoc = String(form.locationId || "").trim();
    if (!targetDate) return { ids, names };
    for (const row of rows) {
      if (!row || row.status !== "pending") continue;
      if (editing && String(row.id) === String(editing.id)) continue;
      const rowDate = toKolkataIsoDate(row.purchase_date);
      if (rowDate !== targetDate) continue;
      if (String(row.location_id || "").trim() !== targetLoc) continue;
      if (row.item_id != null && row.item_id !== "") {
        ids.add(String(row.item_id));
      }
      const cleanName = String(row.item_name || "")
        .trim()
        .toLowerCase();
      if (cleanName) {
        names.add(cleanName);
      }
    }
    return { ids, names };
  }, [rows, form.purchaseDate, form.locationId, editing]);

  const isSameDayPurchased = (row) => {
    if (!row || row.status !== "purchased") return false;
    const today = todayKolkata();
    return (
      toKolkataIsoDate(row.purchase_date) === today ||
      toKolkataIsoDate(row.expense_date) === today ||
      toKolkataIsoDate(row.updated_at) === today
    );
  };

  const reorderPurchasedItem = (row) => {
    if (!row) return;
    setError("");
    setEditing(null);
    userEditedCostRef.current = Boolean(
      row.approximate_cost != null && Number(row.approximate_cost) > 0,
    );
    setAutoCostHint("");
    setForm((current) => ({
      ...empty(),
      categoryId: String(row.category_id || ""),
      itemId: String(row.item_id || ""),
      itemName: row.item_name || "",
      quantity: formatQuantityInputValue(row.purchased_quantity ?? row.quantity ?? ""),
      unitId: String(row.purchased_unit_id || row.unit_id || ""),
      approximateCost:
        row.approximate_cost != null ? formatCostInputValue(row.approximate_cost) : "",
      purchaseDate: toKolkataIsoDate(row.purchase_date) || current.purchaseDate,
      locationId: String(row.location_id || current.locationId || ""),
    }));
    setFormCollapsed(false);
    if (typeof window !== "undefined") {
      window.scrollTo({ top: 0, behavior: "smooth" });
    }
    showToast(`Prefilled "${row.item_name || "item"}" for re-order on the same day and location.`);
  };

  const openPurchasedEdit = (row) => {
    const qtyVal =
      Number(row.quantity) > 0
        ? row.quantity
        : Number(row.purchased_quantity) > 0
          ? row.purchased_quantity
          : "";
    const unitVal = row.unit_id || row.purchased_unit_id || "";
    const approxVal =
      row.approximate_cost != null ? formatCostInputValue(row.approximate_cost) : "";
    setPurchasedEditRow(row);
    setPurchasedEditForm({
      quantity: formatQuantityInputValue(qtyVal),
      unitId: String(unitVal || ""),
      approximateCost: approxVal,
    });
  };

  useEffect(() => {
    if (!purchasedEditRow) return;
    if (
      purchasedEditForm.quantity !== "" ||
      purchasedEditForm.unitId !== "" ||
      purchasedEditForm.approximateCost !== ""
    ) {
      return;
    }
    const qtyVal =
      Number(purchasedEditRow.quantity) > 0
        ? purchasedEditRow.quantity
        : Number(purchasedEditRow.purchased_quantity) > 0
          ? purchasedEditRow.purchased_quantity
          : "";
    const unitVal = purchasedEditRow.unit_id || purchasedEditRow.purchased_unit_id || "";
    const approxVal =
      purchasedEditRow.approximate_cost != null
        ? formatCostInputValue(purchasedEditRow.approximate_cost)
        : "";
    setPurchasedEditForm({
      quantity: formatQuantityInputValue(qtyVal),
      unitId: String(unitVal || ""),
      approximateCost: approxVal,
    });
  }, [purchasedEditRow]);

  const closePurchasedEdit = () => {
    if (savingPurchasedEdit) return;
    setPurchasedEditRow(null);
    setPurchasedEditForm({
      quantity: "",
      unitId: "",
      approximateCost: "",
    });
  };

  const submitPurchasedEdit = async (e) => {
    e.preventDefault();
    if (!purchasedEditRow) return;
    setSavingPurchasedEdit(true);
    try {
      await api(`/marketing-list/${purchasedEditRow.id}`, {
        method: "PUT",
        baseRecord: purchasedEditRow,
        baseUpdatedAt: purchasedEditRow.updated_at || null,
        body: JSON.stringify({
          quantity: purchasedEditForm.quantity,
          unitId: purchasedEditForm.unitId,
          approximateCost: purchasedEditForm.approximateCost,
        }),
        loadingMessage: "Updating purchased item…",
      });
      setPurchasedEditRow(null);
      setPurchasedEditForm({
        quantity: "",
        unitId: "",
        approximateCost: "",
      });
      await load();
    } catch (err) {
      setError(err.message || "Unable to update purchased item");
    } finally {
      setSavingPurchasedEdit(false);
    }
  };
  const [pendingRemoval, setPendingRemoval] = usePersistedModalState("pendingRemoval", null);
  const pendingRemovalPresence = useAnimatedPresence(pendingRemoval, 190);
  const [removing, setRemoving] = useState(false);
  const [detailItem, setDetailItem] = usePersistedModalState("detailItem", null);
  const detailItemPresence = useAnimatedPresence(detailItem, 190);
  const [detailExpense, setDetailExpense] = useState(null);
  const [loadingDetailExpense, setLoadingDetailExpense] = useState(false);
  const [proofViewerUrl, setProofViewerUrl] = useState("");
  const [proofViewerExpenseId, setProofViewerExpenseId] = usePersistedModalState(
    "proofViewerExpenseId",
    null,
  );
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [page, setPage] = useState(1);
  const [selectedIds, setSelectedIds] = useState([]);
  const [pendingBulkRemoval, setPendingBulkRemoval] = usePersistedModalState(
    "pendingBulkRemoval",
    false,
  );
  const bulkRemovalPresence = useAnimatedPresence(pendingBulkRemoval, 190);
  const [removingBulk, setRemovingBulk] = useState(false);
  const [changeDateModalOpen, setChangeDateModalOpen] = usePersistedModalState(
    "changeDateModalOpen",
    false,
  );
  const changeDatePresence = useAnimatedPresence(changeDateModalOpen, 190);
  const [weeklyAuditOpen, setWeeklyAuditOpen] = usePersistedModalState("weeklyAuditOpen", false);
  const weeklyAuditPresence = useAnimatedPresence(weeklyAuditOpen, 190);
  const [weeklyQtyEdits, setWeeklyQtyEdits] = usePersistedModalState("weeklyQtyEdits", {});
  const [auditBusyId, setAuditBusyId] = useState(null);
  const [acceptedWeeklyMap, setAcceptedWeeklyMap] = useState({});
  const [targetDate, setTargetDate] = usePersistedModalState("changeDateTargetDate", "");
  const [changingDate, setChangingDate] = useState(false);
  const userChoseLocationRef = useRef(false);
  const userEditedCostRef = useRef(false);
  const mktListRef = useRef(null);
  const triggerMktDateSwipe = useSwipeTransition(form.purchaseDate, mktListRef);
  const pagination = usePagination("marketing-list", "id");
  const [groupByCategory, setGroupByCategory] = useState(() => {
    try {
      return localStorage.getItem("marketing-list:group-by-category:v1") === "true";
    } catch {
      return false;
    }
  });

  const applyBestLocationIfUnset = (locList, bestLoc, force = false) => {
    if (!bestLoc) return;
    setForm((current) => {
      if (!force && current.locationId && userChoseLocationRef.current) {
        return current;
      }
      if (
        !force &&
        current.locationId &&
        locList.some((l) => String(l.id) === String(current.locationId))
      ) {
        return current;
      }
      setAutoLocationHint(describeAutoMatchReason(bestLoc));
      return {
        ...current,
        locationId: String(bestLoc.id),
      };
    });
  };

  const load = async () => {
    setLoading(true);
    try {
      const [r, c, u, locBundle] = await Promise.all([
        api("/marketing-list"),
        api("/meta/categories"),
        api("/meta/units"),
        fetchLocationsWithGps({ coords: currentCoords, silent: true, fastInitial: true }),
      ]);
      setRows(Array.isArray(r) ? r : []);
      setCategories(Array.isArray(c) ? c : []);
      setUnits(Array.isArray(u) ? u : []);
      const locList = Array.isArray(locBundle?.locations) ? locBundle.locations : [];
      setLocations(locList);
      if (isValidCoordinates(locBundle?.coords)) {
        setCurrentCoords(locBundle.coords);
      }
      applyBestLocationIfUnset(locList, locBundle?.bestLocation);
      setError("");

      // Refresh with live GPS coordinates in the background to refine nearest/most-frequent mapping
      getCurrentGpsPosition({ timeout: 6000 }).then(async (liveCoords) => {
        if (!isValidCoordinates(liveCoords)) return;
        setCurrentCoords(liveCoords);
        try {
          const refreshed = await fetchLocationsWithGps({ coords: liveCoords, silent: true });
          if (Array.isArray(refreshed?.locations) && refreshed.locations.length) {
            setLocations(refreshed.locations);
            if (!userChoseLocationRef.current && refreshed.bestLocation) {
              setForm((current) => ({
                ...current,
                locationId: String(refreshed.bestLocation.id),
              }));
              setAutoLocationHint(describeAutoMatchReason(refreshed.bestLocation));
            }
          }
        } catch {
          const localRefined = pickBestLocation(locList, liveCoords);
          setLocations(localRefined.locations);
          if (!userChoseLocationRef.current && localRefined.bestLocation) {
            setForm((current) => ({
              ...current,
              locationId: String(localRefined.bestLocation.id),
            }));
            setAutoLocationHint(describeAutoMatchReason(localRefined.bestLocation));
          }
        }
      });
    } catch (e) {
      setError(e.message || "Unable to load marketing list");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, []);
  useEffect(() => {
    if (!form.categoryId) {
      setItems([]);
      return;
    }
    api(`/meta/items/${form.categoryId}`, { silent: true })
      .then((result) => setItems(Array.isArray(result) ? result : []))
      .catch(() => setItems([]));
  }, [form.categoryId]);

  const activeLocationObj = useMemo(
    () => locations.find((l) => String(l.id) === String(form.locationId)) || null,
    [locations, form.locationId],
  );
  const activeLocationWeekdays = useMemo(
    () => normalizeMarketingWeekdays(activeLocationObj?.marketing_weekdays),
    [activeLocationObj],
  );

  function openWeekdaysModal() {
    if (!activeLocationObj?.id) return;
    setDraftWeekdays(normalizeMarketingWeekdays(activeLocationObj.marketing_weekdays));
    setWeekdaysModalOpen(true);
  }

  function toggleDraftWeekday(dayValue) {
    setDraftWeekdays((curr) =>
      curr.includes(dayValue)
        ? curr.filter((d) => d !== dayValue)
        : [...curr, dayValue].sort((a, b) => a - b),
    );
  }

  async function handleSaveMarketingWeekdays() {
    if (!activeLocationObj?.id || savingWeekdays) return;
    const prevDays = normalizeMarketingWeekdays(activeLocationObj.marketing_weekdays);
    const nextDays = normalizeMarketingWeekdays(draftWeekdays);

    setSavingWeekdays(true);
    setLocations((curr) =>
      curr.map((loc) =>
        String(loc.id) === String(activeLocationObj.id)
          ? { ...loc, marketing_weekdays: nextDays }
          : loc,
      ),
    );
    try {
      const updated = await api(`/marketing-locations/${activeLocationObj.id}/marketing-weekdays`, {
        method: "PUT",
        body: JSON.stringify({ marketingWeekdays: nextDays }),
      });
      const confirmed = normalizeMarketingWeekdays(updated?.marketing_weekdays ?? nextDays);
      setLocations((curr) =>
        curr.map((loc) =>
          String(loc.id) === String(activeLocationObj.id)
            ? { ...loc, marketing_weekdays: confirmed }
            : loc,
        ),
      );
      setWeekdaysModalOpen(false);
      showToast(
        confirmed.length
          ? `${activeLocationObj.name}: ${formatMarketingWeekdays(confirmed)}`
          : `${activeLocationObj.name}: marketing weekdays cleared`,
        "success",
      );
    } catch (err) {
      setLocations((curr) =>
        curr.map((loc) =>
          String(loc.id) === String(activeLocationObj.id)
            ? { ...loc, marketing_weekdays: prevDays }
            : loc,
        ),
      );
      showToast(err?.message || "Could not update marketing weekdays", "error");
    } finally {
      setSavingWeekdays(false);
    }
  }

  const handleAutoDetectNearestLocation = async () => {
    setDetectingGps(true);
    try {
      const coords = await getCurrentGpsPosition({
        timeout: 8000,
        maximumAge: 0,
        enableHighAccuracy: true,
      });
      setCurrentCoords(coords);
      const refreshed = await fetchLocationsWithGps({ coords, silent: true });
      const locList = Array.isArray(refreshed?.locations) ? refreshed.locations : locations;
      setLocations(locList);
      if (refreshed?.bestLocation) {
        userChoseLocationRef.current = false;
        setForm((current) => ({
          ...current,
          locationId: String(refreshed.bestLocation.id),
        }));
        const reason = describeAutoMatchReason(refreshed.bestLocation);
        setAutoLocationHint(reason);
        showToast("success", `${refreshed.bestLocation.name} selected (${reason}).`);
      }
    } catch (e) {
      showToast("warning", e.message || "Unable to auto-detect location.");
    } finally {
      setDetectingGps(false);
    }
  };

  const openExpenseDetails = async (row) => {
    setDetailItem(row);
    const hasEmbeddedExpense =
      row.expense_type !== undefined ||
      row.expense_comment !== undefined ||
      Array.isArray(row.expense_shares);

    if (hasEmbeddedExpense) {
      setDetailExpense({
        id: row.expense_id,
        expense_date: row.expense_date || row.purchase_date,
        total_cost: row.expense_total_cost ?? row.expense_price,
        expense_type: row.expense_type,
        comment: row.expense_comment,
        quantity: row.expense_quantity,
        unit: row.expense_unit_name,
        category: row.expense_category_name || row.category_name,
        item: row.expense_item_name || row.expense_other_item || null,
        proof_key: row.expense_proof_key,
        created_by_name: row.expense_created_by_name || row.purchased_by_name,
        created_at: row.expense_created_at || row.updated_at,
        shares: Array.isArray(row.expense_shares) ? row.expense_shares : [],
      });
    } else {
      setDetailExpense(null);
    }

    if (!row.expense_id) return;

    const searchDate = String(row.expense_date || row.purchase_date || "").slice(0, 10);
    if (!searchDate) return;

    setLoadingDetailExpense(true);
    try {
      const res = await api(
        `/expenses?date=${encodeURIComponent(searchDate)}&page=1&pageSize=50&sortColumn=expense_date&sortDirection=desc`,
        { silent: true, silentToast: true },
      );
      const list = Array.isArray(res?.rows) ? res.rows : [];
      const matched = list.find((exp) => String(exp.id) === String(row.expense_id));
      if (matched) {
        setDetailExpense((prev) => ({
          ...(prev || {}),
          ...matched,
          shares: Array.isArray(matched.shares)
            ? matched.shares
            : Array.isArray(prev?.shares)
              ? prev.shares
              : [],
        }));
      }
    } catch {
      // Keep any embedded or marketing-row fallback details if the secondary fetch fails
    } finally {
      setLoadingDetailExpense(false);
    }
  };

  useEffect(() => {
    if (!detailItem) return;
    let cancelled = false;
    const hasEmbeddedExpense =
      detailItem.expense_type !== undefined ||
      detailItem.expense_comment !== undefined ||
      Array.isArray(detailItem.expense_shares);
    if (hasEmbeddedExpense && !detailExpense) {
      setDetailExpense({
        id: detailItemPresence.value?.expense_id,
        expense_date: detailItem.expense_date,
        type: detailItem.expense_type,
        amount: detailItem.expense_amount,
        quantity: detailItem.expense_quantity,
        unit_name: detailItem.expense_unit_name,
        location_name: detailItem.expense_location_name,
        category_name: detailItem.category_name,
        item_name: detailItem.item_name,
        comment: detailItem.expense_comment,
        shares: detailItem.expense_shares || [],
        proof_key: detailItem.expense_proof_key,
        proof_original_name: detailItem.expense_proof_original_name,
        proof_mime_type: detailItem.expense_proof_mime_type,
      });
    }
    if (!detailItemPresence.value?.expense_id) return;
    setLoadingDetailExpense(!detailExpense && !hasEmbeddedExpense);
    api(`/expenses/${detailItemPresence.value?.expense_id}`, { silent: true })
      .then((fresh) => {
        if (!cancelled && fresh) setDetailExpense(fresh);
      })
      .catch(() => {})
      .finally(() => {
        if (!cancelled) setLoadingDetailExpense(false);
      });
    return () => {
      cancelled = true;
    };
  }, [detailItem]);

  const closeExpenseDetails = () => {
    setDetailItem(null);
    setDetailExpense(null);
    setLoadingDetailExpense(false);
  };

  const openExpenseProof = (expenseId) => {
    if (!expenseId) return;
    setProofViewerExpenseId(expenseId);
    setProofViewerUrl("");
  };

  const marketingDates = useMemo(() => {
    const dates = new Set();
    for (const row of rows) {
      const d = String(row.purchase_date || "").slice(0, 10);
      if (/^\d{4}-\d{2}-\d{2}$/.test(d)) {
        dates.add(d);
      }
    }
    return [...dates].sort();
  }, [rows]);

  const currentPurchaseDate = String(form.purchaseDate || "").slice(0, 10);

  const previousMarketingDate = useMemo(() => {
    for (let i = marketingDates.length - 1; i >= 0; i -= 1) {
      if (marketingDates[i] < currentPurchaseDate) {
        return marketingDates[i];
      }
    }
    return null;
  }, [marketingDates, currentPurchaseDate]);

  const nextMarketingDate = useMemo(
    () => marketingDates.find((d) => d > currentPurchaseDate) || null,
    [marketingDates, currentPurchaseDate],
  );

  const goToMarketingDate = (targetDate) => {
    if (!targetDate) return;
    change("purchaseDate", targetDate);
    setPage(1);
  };

  useEffect(() => {
    const onVoice = (event) => {
      const detail = event?.detail;
      if (!detail) return;
      if (detail.type === "refresh-marketing-list") {
        if (detail.date) change("purchaseDate", detail.date);
        void load();
      } else if (detail.type === "date-step") {
        if (detail.direction === "today") {
          change("purchaseDate", todayKolkata());
          setPage(1);
        } else if (detail.direction === "prev" && previousMarketingDate) {
          goToMarketingDate(previousMarketingDate);
        } else if (detail.direction === "next" && nextMarketingDate) {
          goToMarketingDate(nextMarketingDate);
        }
      }
    };
    window.addEventListener("app:voice-action", onVoice);
    return () => window.removeEventListener("app:voice-action", onVoice);
  }, [previousMarketingDate, nextMarketingDate]);

  const [showAllUnpurchased, setShowAllUnpurchased] = useState(false);
  const [purchaseValidationIssues, setPurchaseValidationIssues] = useState([]);
  const [savingPurchaseIssues, setSavingPurchaseIssues] = useState(false);
  const [purchaseIssuesError, setPurchaseIssuesError] = useState("");
  const isTodaySelected = String(form.purchaseDate || "").slice(0, 10) === todayKolkata();
  const isDayBeforeYesterdayOrOlder = (() => {
    const selected = String(form.purchaseDate || "").slice(0, 10);
    return Boolean(selected) && selected <= shiftIsoDate(todayKolkata(), -2);
  })();
  const hideItemDetailsFields = isDayBeforeYesterdayOrOlder && !editing;
  const showingAllUnpurchased = isTodaySelected && showAllUnpurchased;

  useEffect(() => {
    if (!isTodaySelected && showAllUnpurchased) {
      setShowAllUnpurchased(false);
    }
  }, [isTodaySelected, showAllUnpurchased]);

  const allUnpurchasedCount = useMemo(() => {
    const today = todayKolkata();
    let count = 0;
    for (let i = 0; i < rows.length; i += 1) {
      const row = rows[i];
      if (String(row.purchase_date || "").slice(0, 10) !== today) continue;
      if (String(row.status || "").toLowerCase() !== "pending") continue;
      if (form.locationId && String(row.location_id || "") !== String(form.locationId)) continue;
      count += 1;
    }
    return count;
  }, [rows, form.locationId]);

  const { dateLocationCount, dateLocationCategoryCounts } = useMemo(() => {
    const selectedDate = String(form.purchaseDate || "").slice(0, 10);
    let count = 0;
    const byCat = new Map();
    for (let i = 0; i < rows.length; i += 1) {
      const row = rows[i];
      if (String(row.purchase_date || "").slice(0, 10) !== selectedDate) continue;
      if (showingAllUnpurchased && String(row.status || "").toLowerCase() !== "pending") continue;
      if (form.locationId && String(row.location_id || "") !== String(form.locationId)) continue;
      count += 1;
      const catKey = String(row.category_id || "");
      if (catKey) {
        byCat.set(catKey, (byCat.get(catKey) || 0) + 1);
      }
    }
    return { dateLocationCount: count, dateLocationCategoryCounts: byCat };
  }, [rows, form.purchaseDate, form.locationId, showingAllUnpurchased]);

  const loadRef = useRef(load);
  loadRef.current = load;

  useEffect(() => {
    void refreshOfflineJobs();
    const onQueueChange = (e) => {
      void refreshOfflineJobs();
      const d = e?.detail || {};
      if (Number(d.succeeded || 0) > 0 || d.syncing === false || d.online === true) {
        void loadRef.current?.();
      }
    };
    const onOnlineRefresh = () => {
      void loadRef.current?.();
    };
    window.addEventListener(OFFLINE_QUEUE_EVENT, onQueueChange);
    window.addEventListener("online", onOnlineRefresh);
    return () => {
      window.removeEventListener(OFFLINE_QUEUE_EVENT, onQueueChange);
      window.removeEventListener("online", onOnlineRefresh);
    };
  }, [refreshOfflineJobs]);

  const offlineMarketingRows = useMemo(() => {
    return offlineJobs
      .map((job) => {
        let payload = {};
        try {
          payload = job.body ? JSON.parse(job.body) : {};
        } catch {
          payload = {};
        }
        const itemName = String(payload.itemName || "").trim();
        if (!itemName) return null;
        const cat = categories.find((c) => String(c.id) === String(payload.categoryId));
        const unit = units.find((u) => String(u.id) === String(payload.unitId));
        const loc = locations.find((l) => String(l.id) === String(payload.locationId));
        return {
          id: job.tempId || `offline:${job.id}`,
          offlineJobId: job.id,
          isOffline: true,
          offlineStatus: job.status || "pending",
          offlineError: job.lastError || null,
          purchase_date: String(payload.purchaseDate || "").slice(0, 10),
          location_id: payload.locationId || "",
          location_name: loc?.name || "",
          category_id: payload.categoryId || "",
          category_name: cat?.name || "",
          item_id: payload.itemId || "",
          item_name: itemName,
          quantity: payload.quantity || "",
          unit_id: payload.unitId || "",
          unit_name: unit?.name || "",
          approximate_cost: payload.approximateCost || null,
          status: job._offlinePurchased ? "purchased" : "pending",
          created_at: new Date(job.createdAt || Date.now()).toISOString(),
        };
      })
      .filter(Boolean);
  }, [offlineJobs, categories, units, locations]);

  const [marketModeOverride, setMarketModeOverride] = useState(null);
  useEffect(() => {
    setMarketModeOverride(null);
  }, [form.purchaseDate]);
  const marketMode = isTodaySelected && (marketModeOverride !== null ? marketModeOverride : true);
  const disableSearchAndSortInLite = IS_LITE_APP && (groupByCategory || marketMode);

  const filteredRows = useMemo(() => {
    const term = disableSearchAndSortInLite
      ? ""
      : String(pagination.search || "")
          .trim()
          .toLowerCase();
    const selectedDate = String(form.purchaseDate || "").slice(0, 10);
    const mergedRows = offlineMarketingRows.length ? [...offlineMarketingRows, ...rows] : rows;
    const filtered = mergedRows.filter((row) => {
      if (String(row.purchase_date || "").slice(0, 10) !== selectedDate) return false;
      if (showingAllUnpurchased && String(row.status || "").toLowerCase() !== "pending")
        return false;
      if (form.locationId && String(row.location_id || "") !== String(form.locationId))
        return false;
      if (form.categoryId && String(row.category_id || "") !== String(form.categoryId))
        return false;
      const haystack = [
        row.item_name,
        row.category_name,
        row.location_name,
        row.unit_name,
        row.status,
        row.purchase_date,
        row.quantity,
        row.approximate_cost,
        row.expense_price,
      ]
        .map((value) => String(value ?? ""))
        .join(" ")
        .toLowerCase();
      return !term || haystack.includes(term);
    });
    if (!disableSearchAndSortInLite && pagination.sortColumn) {
      const column = pagination.sortColumn;
      filtered.sort((a, b) => {
        const result =
          column === "id" || column === "approximate_cost"
            ? Number(a[column] || 0) - Number(b[column] || 0)
            : String(a[column] ?? "")
                .toLowerCase()
                .localeCompare(String(b[column] ?? "").toLowerCase(), undefined, { numeric: true });
        return pagination.sortDirection === "desc" ? -result : result;
      });
    }
    return filtered;
  }, [
    rows,
    offlineMarketingRows,
    form.purchaseDate,
    form.locationId,
    form.categoryId,
    showingAllUnpurchased,
    disableSearchAndSortInLite,
    pagination.search,
    pagination.sortColumn,
    pagination.sortDirection,
  ]);

  const itemOrderMeta = useMemo(() => {
    const byIdCount = new Map();
    const byNameCount = new Map();
    const byIdLatest = new Map();
    const byNameLatest = new Map();
    const selectedCat = String(form.categoryId || "");
    const selectedLoc = String(form.locationId || "");

    const unitNameById = new Map(units.map((u) => [String(u.id), String(u.name || "").trim()]));
    const GRAM_SET = new Set(["g", "gm", "gms", "gram", "grams"]);
    const ML_SET = new Set(["ml", "milliliter", "millilitre", "milliliters", "millilitres"]);

    const computeNormalizedUnitPrice = (row) => {
      const approx = Number(row.approximate_cost);
      const qty = Number(row.quantity);
      if (!Number.isFinite(approx) || approx <= 0 || !Number.isFinite(qty) || qty <= 0) {
        return null;
      }
      const rawUnit = String(
        row.unit_name || unitNameById.get(String(row.unit_id || "")) || "",
      ).trim();
      const normUnit = rawUnit.toLowerCase().replace(/[^a-z]/g, "");
      let unitPrice = approx / qty;
      let displayUnit = rawUnit || "unit";

      if (GRAM_SET.has(normUnit)) {
        unitPrice = approx / (qty / 1000);
        displayUnit = "kg";
      } else if (ML_SET.has(normUnit)) {
        unitPrice = approx / (qty / 1000);
        displayUnit = "L";
      }

      if (!Number.isFinite(unitPrice) || unitPrice <= 0) return null;
      const rounded = Number(unitPrice.toFixed(2));
      const priceStr = Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(2);
      return {
        label: `₹${priceStr}/${displayUnit}`,
        date: String(row.purchase_date || "").slice(0, 10),
        id: Number(row.id || 0),
        locMatch: selectedLoc && String(row.location_id || "") === selectedLoc ? 1 : 0,
      };
    };

    const isBetterCandidate = (next, current) => {
      if (!next) return false;
      if (!current) return true;
      if (next.locMatch !== current.locMatch) return next.locMatch > current.locMatch;
      const dateCmp = next.date.localeCompare(current.date);
      if (dateCmp !== 0) return dateCmp > 0;
      return next.id > current.id;
    };

    for (const row of rows) {
      if (row.status === "removed") continue;
      const hasItemId = row.item_id != null && row.item_id !== "";
      const nameKey = String(row.item_name || "")
        .trim()
        .toLowerCase();
      const catMatches = !selectedCat || String(row.category_id || "") === selectedCat;

      if (hasItemId) {
        const key = String(row.item_id);
        byIdCount.set(key, (byIdCount.get(key) || 0) + 1);
      } else if (nameKey && catMatches) {
        byNameCount.set(nameKey, (byNameCount.get(nameKey) || 0) + 1);
      }

      const cand = computeNormalizedUnitPrice(row);
      if (cand) {
        if (hasItemId) {
          const key = String(row.item_id);
          if (isBetterCandidate(cand, byIdLatest.get(key))) {
            byIdLatest.set(key, cand);
          }
        }
        if (nameKey && catMatches) {
          if (isBetterCandidate(cand, byNameLatest.get(nameKey))) {
            byNameLatest.set(nameKey, cand);
          }
        }
      }
    }

    return (item) => {
      const idKey = String(item.id);
      const nameKey = String(item.name || "")
        .trim()
        .toLowerCase();
      const count = (byIdCount.get(idKey) || 0) + (byNameCount.get(nameKey) || 0);
      const idLatest = byIdLatest.get(idKey);
      const nameLatest = byNameLatest.get(nameKey);
      const bestPrice = isBetterCandidate(idLatest, nameLatest) ? idLatest : nameLatest;
      return {
        count,
        priceLabel: bestPrice?.label || "",
      };
    };
  }, [rows, form.categoryId, form.locationId, units]);

  const filteredCostSummary = useMemo(() => {
    let totalCost = 0;
    let costItemCount = 0;
    let purchasedCost = 0;
    let purchasedItemCount = 0;
    const seenExpenseIds = new Set();
    for (const row of filteredRows) {
      const approx = getEffectiveRowApproximateCost(row, rows, units);
      if (approx !== null && approx > 0) {
        totalCost += approx;
        costItemCount += 1;
      }
      if (row.status === "purchased") {
        purchasedItemCount += 1;
        const rawExpensePrice = Number(row.expense_total_cost ?? row.expense_price ?? 0);
        if (Number.isFinite(rawExpensePrice) && rawExpensePrice > 0) {
          const expKey = row.expense_id ? String(row.expense_id) : null;
          if (!expKey || !seenExpenseIds.has(expKey)) {
            if (expKey) seenExpenseIds.add(expKey);
            purchasedCost += rawExpensePrice;
          }
        }
      }
    }
    return {
      totalCost,
      costItemCount,
      purchasedCost,
      purchasedItemCount,
    };
  }, [filteredRows, rows, units]);

  const pageSize = Number(pagination.pageSize) || 10;
  const pageCount = Math.max(1, Math.ceil(filteredRows.length / pageSize));
  const safePage = Math.min(page, pageCount);
  const visibleRows = filteredRows.slice((safePage - 1) * pageSize, safePage * pageSize);
  const pendingFilteredRows = filteredRows.filter((row) => row.status === "pending");
  const nonPendingFilteredRows = useMemo(
    () => filteredRows.filter((row) => row.status !== "pending"),
    [filteredRows],
  );
  const paginationEnabled = usePaginationEnabled();
  const toggleMarketMode = () => {
    if (!isTodaySelected) return;
    triggerHaptic("light");
    setMarketModeOverride(!marketMode);
  };

  const handleMarketModeSavePrice = async (row, nextPrice) => {
    const priceStr = Number(nextPrice).toFixed(2);
    await api(`/marketing-list/${row.id}`, {
      method: "PUT",
      body: JSON.stringify({
        categoryId: String(row.category_id || ""),
        itemId: String(row.item_id || ""),
        itemName: row.item_name || "",
        quantity: formatQuantityInputValue(row.quantity),
        unitId: String(row.unit_id || ""),
        approximateCost: priceStr,
        purchaseDate: String(row.purchase_date || "").slice(0, 10),
        locationId: String(row.location_id || ""),
      }),
      silent: true,
    });
    setRows((prev) =>
      prev.map((r) =>
        String(r.id) === String(row.id) ? { ...r, approximate_cost: Number(priceStr) } : r,
      ),
    );
  };

  const handleMarketModeSaveQuantity = async (row, nextQty, nextPrice = null) => {
    const qtyStr = formatQuantityInputValue(nextQty);
    const hasNextPrice = Number.isFinite(Number(nextPrice)) && Number(nextPrice) > 0;
    const priceStr = hasNextPrice
      ? Number(nextPrice).toFixed(2)
      : row.approximate_cost !== null &&
          row.approximate_cost !== undefined &&
          String(row.approximate_cost).trim() !== ""
        ? String(row.approximate_cost)
        : "";
    await api(`/marketing-list/${row.id}`, {
      method: "PUT",
      body: JSON.stringify({
        categoryId: String(row.category_id || ""),
        itemId: String(row.item_id || ""),
        itemName: row.item_name || "",
        quantity: qtyStr,
        unitId: String(row.unit_id || ""),
        approximateCost: priceStr,
        purchaseDate: String(row.purchase_date || "").slice(0, 10),
        locationId: String(row.location_id || ""),
      }),
      silent: true,
    });
    setRows((prev) =>
      prev.map((r) =>
        String(r.id) === String(row.id)
          ? {
              ...r,
              quantity: Number(qtyStr),
              ...(hasNextPrice ? { approximate_cost: Number(priceStr) } : {}),
            }
          : r,
      ),
    );
  };

  const [marketPurchaseRows, setMarketPurchaseRows] = useState(null);

  const handleMarketModeCheckout = (checkedRows, multiCategory) => {
    if (multiCategory) {
      showToast("error", "Select items from one category at a time to log expense.");
      return;
    }
    if (!Array.isArray(checkedRows) || checkedRows.length === 0) return;
    setMarketPurchaseRows(checkedRows);
  };

  const effectiveGroupByCategory = IS_LITE_APP
    ? groupByCategory
    : !paginationEnabled && groupByCategory;
  const collapsibleEnabled = useGlobalCollapsibility();
  const [collapsedAisles, setCollapsedAisles] = useState({});

  const toggleGroupByCategory = () => {
    if (!IS_LITE_APP && paginationEnabled) return;
    setGroupByCategory((prev) => {
      const next = !prev;
      try {
        localStorage.setItem("marketing-list:group-by-category:v1", next ? "true" : "false");
      } catch {
        // ignore storage errors
      }
      return next;
    });
  };

  const toggleAisleCollapse = (aisleKey) => {
    if (!collapsibleEnabled) return;
    setCollapsedAisles((prev) => ({ ...prev, [aisleKey]: !prev[aisleKey] }));
  };

  const pendingAisleGroups = useMemo(() => {
    const map = new Map();
    for (const row of pendingFilteredRows) {
      const rawName = String(row.category_name || "").trim();
      const categoryName = rawName || "Uncategorized";
      const key = categoryName.toLowerCase();
      if (!map.has(key)) {
        map.set(key, {
          key,
          categoryName,
          items: [],
          selectableIds: [],
          selectedCount: 0,
          subtotal: 0,
          costItemCount: 0,
        });
      }
      const grp = map.get(key);
      grp.items.push(row);
      const idStr = String(row.id);
      const isSelectable = !isOneWeekOldOrOlder(row.purchase_date) && !isProtectedForEditor(row);
      if (isSelectable) grp.selectableIds.push(idStr);
      if (selectedIds.includes(idStr)) grp.selectedCount += 1;
      const approx = getEffectiveRowApproximateCost(row, rows, units);
      if (approx !== null && approx > 0) {
        grp.subtotal += approx;
        grp.costItemCount += 1;
      }
    }
    return Array.from(map.values()).sort((a, b) => {
      if (a.categoryName === "Uncategorized" && b.categoryName !== "Uncategorized") return 1;
      if (b.categoryName === "Uncategorized" && a.categoryName !== "Uncategorized") return -1;
      return a.categoryName.localeCompare(b.categoryName);
    });
  }, [pendingFilteredRows, selectedIds, rows, units, isProtectedForEditor]);

  const toggleAisleSelection = (selectableIds) => {
    if (!selectableIds.length) return;
    const allInAisleSelected = selectableIds.every((id) => selectedIds.includes(id));
    setSelectedIds((current) =>
      allInAisleSelected
        ? current.filter((id) => !selectableIds.includes(id))
        : [...new Set([...current, ...selectableIds])],
    );
  };

  const setAllAislesCollapsed = (collapsed) => {
    if (!collapsibleEnabled) return;
    const next = {};
    for (const grp of pendingAisleGroups) {
      next[grp.key] = collapsed;
    }
    if (nonPendingFilteredRows.length > 0) {
      next.__purchased__ = collapsed;
    }
    setCollapsedAisles(next);
  };
  const rawWeeklyAudit = useMemo(() => {
    const targetDate =
      form.purchaseDate && form.purchaseDate >= getSundayToSaturdayBounds(todayKolkata()).weekStart
        ? form.purchaseDate
        : todayKolkata();
    return analyzeWeeklyDuplicatesAndOverOrders(rows, units, targetDate, form.locationId);
  }, [rows, units, form.purchaseDate, form.locationId]);

  useEffect(() => {
    let cancelled = false;
    if (!rawWeeklyAudit.weekStart) return undefined;
    const qs = new URLSearchParams({ weekStart: rawWeeklyAudit.weekStart });
    if (form.locationId) qs.set("locationId", String(form.locationId));
    api(`/marketing-list/weekly-acceptances?${qs.toString()}`, { silent: true })
      .then((res) => {
        if (!cancelled) {
          const map =
            res?.acceptances && typeof res.acceptances === "object" ? res.acceptances : {};
          setAcceptedWeeklyMap(map);
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [rawWeeklyAudit.weekStart, form.locationId]);

  const weeklyAudit = useMemo(() => {
    return {
      ...rawWeeklyAudit,
      alerts: rawWeeklyAudit.alerts.filter((alert) => {
        const acc = acceptedWeeklyMap[alert.key];
        if (!acc) return true;
        // Hide warning as long as current quantity & entry count do not exceed what was accepted
        const qtyUnchanged =
          Number(alert.weekTotalQty || 0) <= Number(acc.acceptedQty || 0) + 0.0001;
        const countUnchanged = alert.entries.length <= Number(acc.acceptedCount || 0);
        return !(qtyUnchanged && countUnchanged);
      }),
    };
  }, [rawWeeklyAudit, acceptedWeeklyMap]);

  const handleAcceptWeeklyAlert = async (alert) => {
    if (!alert?.key || !weeklyAudit.weekStart) return;
    setAuditBusyId(`accept:${alert.key}`);
    setError("");
    try {
      await api("/marketing-list/weekly-acceptances", {
        method: "POST",
        body: JSON.stringify({
          weekStart: weeklyAudit.weekStart,
          locationId: String(form.locationId || ""),
          itemKey: alert.key,
          acceptedQty: alert.weekTotalQty,
          acceptedCount: alert.entries.length,
        }),
        toast: {
          type: "success",
          message: `Accepted ${alert.itemName} (${alert.weekTotalQty} ${alert.unitName}).`,
        },
      });
      setAcceptedWeeklyMap((prev) => ({
        ...prev,
        [alert.key]: {
          acceptedQty: alert.weekTotalQty,
          acceptedCount: alert.entries.length,
        },
      }));
    } catch (e) {
      setError(e.message || "Unable to accept weekly alert");
    } finally {
      setAuditBusyId(null);
    }
  };

  const handleAuditQtySave = async (row) => {
    const nextQty = weeklyQtyEdits[String(row.id)];
    if (nextQty === undefined || nextQty === "" || Number(nextQty) < 0) return;
    setAuditBusyId(String(row.id));
    setError("");
    try {
      await api(`/marketing-list/${row.id}`, {
        method: "PUT",
        body: JSON.stringify({
          categoryId: String(row.category_id || ""),
          itemId: String(row.item_id || ""),
          itemName: row.item_name || "",
          quantity: String(nextQty),
          unitId: String(row.unit_id || ""),
          approximateCost:
            row.approximate_cost != null && row.approximate_cost !== ""
              ? String(row.approximate_cost)
              : "",
          purchaseDate: String(row.purchase_date || "").slice(0, 10),
          locationId: String(row.location_id || ""),
        }),
        toast: { type: "success", message: `Updated quantity for ${row.item_name}.` },
      });
      await load();
    } catch (e) {
      setError(e.message || "Unable to update quantity");
    } finally {
      setAuditBusyId(null);
    }
  };

  const handleAuditRemove = async (row) => {
    setAuditBusyId(String(row.id));
    setError("");
    try {
      const delRes = await api(`/marketing-list/${row.id}`, {
        method: "DELETE",
        silentToast: true,
      });
      await load();
      triggerHaptic("warning");
      if (!delRes?.offlineQueued) {
        showToast("success", `Removed ${row.item_name}.`, {
          durationMs: 5000,
          action: {
            label: "Undo",
            onClick: async () => {
              await api(`/marketing-list/${row.id}/restore`, {
                method: "POST",
                silentToast: true,
              });
              await load();
              showToast("success", `Restored ${row.item_name}.`);
            },
          },
        });
      }
    } catch (e) {
      setError(e.message || "Unable to remove item");
    } finally {
      setAuditBusyId(null);
    }
  };

  const selectedPendingRows = useMemo(
    () => pendingFilteredRows.filter((row) => selectedIds.includes(String(row.id))),
    [pendingFilteredRows, selectedIds],
  );

  const selectedCostSummary = useMemo(() => {
    let totalCost = 0;
    let costItemCount = 0;
    for (const row of selectedPendingRows) {
      const approx = getEffectiveRowApproximateCost(row, rows, units);
      if (approx !== null && approx > 0) {
        totalCost += approx;
        costItemCount += 1;
      }
    }
    return {
      totalCost,
      costItemCount,
    };
  }, [selectedPendingRows, rows, units]);
  const allFilteredSelected =
    pendingFilteredRows.length > 0 &&
    pendingFilteredRows.every((row) => selectedIds.includes(String(row.id)));
  const selectedCategoryIds = [
    ...new Set(selectedPendingRows.map((row) => String(row.category_id || ""))),
  ];
  const selectedCategoryCompatible =
    selectedPendingRows.length > 0 &&
    selectedCategoryIds.length === 1 &&
    Boolean(selectedCategoryIds[0]);
  const toggleAll = () =>
    setSelectedIds((current) =>
      allFilteredSelected
        ? current.filter((id) => !pendingFilteredRows.some((row) => String(row.id) === id))
        : [...new Set([...current, ...pendingFilteredRows.map((row) => String(row.id))])],
    );
  const toggleOne = (id) =>
    setSelectedIds((current) =>
      current.includes(String(id))
        ? current.filter((value) => value !== String(id))
        : [...current, String(id)],
    );
  useEffect(() => {
    setSelectedIds([]);
  }, [form.purchaseDate, form.locationId, form.categoryId, pagination.search]);
  useEffect(() => {
    if (page !== safePage) setPage(safePage);
  }, [page, safePage]);

  const change = (key, value) => {
    if (key === "locationId") {
      userChoseLocationRef.current = Boolean(value);
      setAutoLocationHint("");
      if (value) {
        void recordLocationSelection(value, {
          coords: currentCoords,
          source: "marketing_list_select",
        });
      }
    }

    if (key === "approximateCost") {
      userEditedCostRef.current = true;
      setAutoCostHint("");
      setForm((current) => ({
        ...current,
        approximateCost: value,
      }));
      return;
    }

    if (key === "itemId") {
      userEditedCostRef.current = false;
    }

    setForm((current) => {
      let itemPatch = {};
      if (key === "itemId") {
        const picked = items.find((item) => String(item.id) === String(value));
        const nextItemName = picked?.name || current.itemName;
        const defaults = value
          ? findMostUsedDefaultsForItem(value, nextItemName, current.categoryId, rows, units)
          : { unitId: "", quantity: "" };
        itemPatch = {
          itemName: nextItemName,
          ...(defaults.unitId ? { unitId: defaults.unitId } : {}),
          ...(defaults.quantity ? { quantity: defaults.quantity } : {}),
        };
      }

      const next = {
        ...current,
        [key]: value,
        ...itemPatch,
      };

      if (
        ["itemId", "itemName", "quantity", "unitId"].includes(key) &&
        !userEditedCostRef.current
      ) {
        const estimated = calculateApproximateCostFromHistory(next, rows, units, editing);
        if (estimated.value || !editing) {
          next.approximateCost = estimated.value;
          setAutoCostHint(estimated.hint);
        }
      }

      return next;
    });
  };

  const resetForm = ({ preserveSelection = true } = {}) => {
    const selection = preserveSelection
      ? {
          categoryId: form.categoryId,
          purchaseDate: form.purchaseDate,
          locationId: form.locationId,
        }
      : {};
    setEditing(null);
    userEditedCostRef.current = false;
    setAutoCostHint("");
    setForm({ ...empty(), ...selection });
  };

  const handleResetToDefault = async () => {
    setEditing(null);
    setError("");
    userEditedCostRef.current = false;
    userChoseLocationRef.current = false;
    setAutoCostHint("");
    setAutoLocationHint("");
    setPage(1);

    const defaults = empty();
    const cachedPick = isValidCoordinates(currentCoords)
      ? pickBestLocation(locations, currentCoords)
      : null;

    setForm({
      ...defaults,
      locationId: cachedPick?.bestLocation ? String(cachedPick.bestLocation.id) : "",
    });
    if (cachedPick?.bestLocation) {
      setLocations(cachedPick.locations);
      setAutoLocationHint(describeAutoMatchReason(cachedPick.bestLocation));
    }

    setDetectingGps(true);
    try {
      const coords = await getCurrentGpsPosition({
        timeout: 8000,
        maximumAge: 0,
        enableHighAccuracy: true,
      });
      setCurrentCoords(coords);
      const refreshed = await fetchLocationsWithGps({ coords, silent: true });
      const locList = Array.isArray(refreshed?.locations) ? refreshed.locations : locations;
      setLocations(locList);
      const bestLoc = refreshed?.bestLocation || pickBestLocation(locList, coords).bestLocation;
      if (bestLoc && !userChoseLocationRef.current) {
        setForm((current) => ({
          ...current,
          locationId: String(bestLoc.id),
        }));
        setAutoLocationHint(describeAutoMatchReason(bestLoc));
      }
    } catch {
      const fallback = pickBestLocation(locations, currentCoords);
      if (fallback?.bestLocation && !userChoseLocationRef.current) {
        setLocations(fallback.locations);
        setForm((current) => ({
          ...current,
          locationId: String(fallback.bestLocation.id),
        }));
        setAutoLocationHint(describeAutoMatchReason(fallback.bestLocation));
      }
    } finally {
      setDetectingGps(false);
    }
  };
  const save = async (event) => {
    event.preventDefault();
    setError("");
    if (isSelectedDateLocked) {
      setError("Marketing list items that are 1 week old or older cannot be edited.");
      return;
    }
    if (!form.locationId) {
      setError("Shopping location is required.");
      return;
    }
    if (!form.categoryId) {
      setError("Category is required.");
      return;
    }
    if (!editing) {
      const cleanTypedName = String(form.itemName || "")
        .trim()
        .toLowerCase();
      const dupById = form.itemId && addedItemsForDateLocation.ids.has(String(form.itemId));
      const dupByName = cleanTypedName && addedItemsForDateLocation.names.has(cleanTypedName);
      if (dupById || dupByName) {
        setError("This item is already added to the marketing list for this date and location.");
        return;
      }
    }
    try {
      const coords = isValidCoordinates(currentCoords)
        ? currentCoords
        : await getCurrentGpsPosition({ timeout: 2500 });
      if (isValidCoordinates(coords)) {
        setCurrentCoords(coords);
      }
      const approxNum = Number(form.approximateCost);
      const hasValidApprox = Number.isFinite(approxNum) && approxNum > 0;
      const payload = {
        ...form,
        itemName: form.itemName.trim(),
        approximateCost: hasValidApprox ? String(Number(approxNum.toFixed(2))) : "",
        autoCalculateCost: !userEditedCostRef.current,
        latitude: coords ? coords.latitude : null,
        longitude: coords ? coords.longitude : null,
      };
      const editingBaseRow = editing
        ? (rows || []).find((r) => String(r.id) === String(editing)) || null
        : null;
      await api(editing ? `/marketing-list/${editing}` : "/marketing-list", {
        method: editing ? "PUT" : "POST",
        baseRecord: editingBaseRow,
        baseUpdatedAt: editingBaseRow?.updated_at || null,
        body: JSON.stringify(payload),
      });
      void recordLocationSelection(form.locationId, { coords, source: "marketing_list_save" });
      void refreshOfflineJobs();
      userEditedCostRef.current = false;
      setAutoCostHint("");
      if (editing) {
        resetForm();
      } else {
        // Keep the selected date, category, and location so multiple items can be added quickly.
        setEditing(null);
        setForm({
          ...empty(),
          categoryId: form.categoryId,
          purchaseDate: form.purchaseDate,
          locationId: form.locationId,
        });
      }
      setPage(1);
      await load();
    } catch (e) {
      setError(e.message || "Unable to save item");
    }
  };

  const remove = async () => {
    const row = pendingRemoval;
    if (!row || row.status !== "pending" || removing) return;
    setRemoving(true);
    setError("");
    try {
      if (row.isOffline && row.offlineJobId) {
        await removeOfflineJobWithDependents(row.offlineJobId);
        await refreshOfflineJobs();
        if (String(editing) === String(row.id)) resetForm();
        setSelectedIds((current) => current.filter((id) => id !== String(row.id)));
        setPendingRemoval(null);
        return;
      }
      const delRes = await api(`/marketing-list/${row.id}`, {
        method: "DELETE",
        silentToast: true,
      });
      if (String(editing) === String(row.id)) resetForm();
      setSelectedIds((current) => current.filter((id) => id !== String(row.id)));
      setPendingRemoval(null);
      await load();
      triggerHaptic("warning");
      if (!delRes?.offlineQueued) {
        const label = row.item_name || "marketing item";
        showToast("success", `Removed ${label}.`, {
          durationMs: 5000,
          action: {
            label: "Undo",
            onClick: async () => {
              await api(`/marketing-list/${row.id}/restore`, {
                method: "POST",
                silentToast: true,
              });
              await load();
              showToast("success", `Restored ${label}.`);
            },
          },
        });
      }
    } catch (e) {
      setError(e.message || "Unable to permanently delete marketing item");
    } finally {
      setRemoving(false);
    }
  };

  const edit = (row) => {
    if (row.status !== "pending") return;
    setEditing(row.id);
    userChoseLocationRef.current = true;
    userEditedCostRef.current = false;

    if (row.item_id && row.item_name) {
      setItems((current) =>
        current.some((it) => String(it.id) === String(row.item_id))
          ? current
          : [...current, { id: row.item_id, name: row.item_name }],
      );
    }

    const savedCost = getRowSavedApproximateCost(row);
    const hasExistingCost = savedCost !== null && savedCost > 0;

    const draft = {
      categoryId: String(row.category_id || ""),
      itemId: String(row.item_id || ""),
      itemName: row.item_name || "",
      quantity: formatQuantityInputValue(row.quantity),
      unitId: String(row.unit_id || ""),
      approximateCost: hasExistingCost ? formatCostInputValue(savedCost) : "",
      purchaseDate: String(row.purchase_date).slice(0, 10),
      locationId: String(row.location_id || ""),
    };

    if (!hasExistingCost) {
      const estimated = calculateApproximateCostFromHistory(draft, rows, units, row.id);
      draft.approximateCost = formatCostInputValue(estimated.value);
      setAutoCostHint(estimated.hint);
    } else {
      setAutoCostHint("");
    }

    setForm(draft);
    setError("");
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  const proceedToPurchase = (targetRows) => {
    const first = targetRows[0];
    if (!first) return;
    let totalApproxCost = 0;
    const comment = targetRows
      .map((row) => {
        const unitLabel =
          row.unit_name ||
          units.find((u) => String(u.id) === String(row.unit_id || ""))?.name ||
          "";
        const quantity =
          row.quantity === null || row.quantity === undefined || row.quantity === ""
            ? ""
            : ` — ${row.quantity}${unitLabel ? ` ${unitLabel}` : ""}`;
        const approx = getEffectiveRowApproximateCost(row, rows, units);
        if (approx !== null && Number.isFinite(approx) && approx > 0) {
          totalApproxCost += approx;
        }
        const approxText = approx !== null && approx > 0 ? ` (₹${approx.toFixed(2)})` : "";
        return `• ${row.item_name}${quantity}${approxText}`;
      })
      .join("\n");
    const totalCostPrefill = totalApproxCost > 0 ? totalApproxCost.toFixed(2) : "";
    const isSingle = targetRows.length === 1;
    localStorage.setItem(
      "marketing-purchase-prefill",
      JSON.stringify(
        isSingle
          ? {
              marketingItemId: String(first.id),
              locationId: String(first.location_id || form.locationId || ""),
              categoryId: String(first.category_id || ""),
              itemId: String(first.item_id || ""),
              itemName: String(first.item_name || ""),
              quantity: formatQuantityInputValue(first.quantity),
              unitId: String(first.unit_id || ""),
              totalCost: totalCostPrefill,
              expenseDate: String(first.purchase_date || form.purchaseDate || todayKolkata()).slice(
                0,
                10,
              ),
              comment: `Marketing list item:\n${comment}`,
            }
          : {
              marketingItemIds: targetRows.map((row) => String(row.id)),
              locationId: String(first.location_id || form.locationId || ""),
              categoryId: String(first.category_id || ""),
              totalCost: totalCostPrefill,
              expenseDate: String(form.purchaseDate || todayKolkata()).slice(0, 10),
              comment: `Marketing list items:\n${comment}`,
            },
      ),
    );
    navigate("/add-expense");
  };

  const buySelected = () => {
    if (!selectedPendingRows.length) return;
    if (!selectedCategoryCompatible) {
      setError(
        "Select items from one category at a time. Use the Category filter to narrow the list.",
      );
      return;
    }
    const missingDetails = [];
    for (const row of selectedPendingRows) {
      const missing = [];
      const qtyNum = Number(row.quantity);
      if (
        row.quantity === null ||
        row.quantity === undefined ||
        String(row.quantity).trim() === "" ||
        !Number.isFinite(qtyNum) ||
        qtyNum <= 0
      ) {
        missing.push("quantity");
      }
      if (!String(row.unit_id || "").trim()) {
        missing.push("unit");
      }
      const approx = getEffectiveRowApproximateCost(row, rows, units);
      if (approx === null || !Number.isFinite(approx) || approx <= 0) {
        missing.push("price");
      }
      if (missing.length > 0) {
        missingDetails.push({
          id: String(row.id),
          row,
          name: String(row.item_name || "Unnamed item").trim() || "Unnamed item",
          missing,
          quantity: formatQuantityInputValue(row.quantity),
          unitId: String(row.unit_id || ""),
          approximateCost:
            approx !== null && Number.isFinite(approx) && approx > 0
              ? formatCostInputValue(approx)
              : "",
        });
      }
    }
    if (missingDetails.length > 0) {
      setPurchaseIssuesError("");
      setPurchaseValidationIssues(missingDetails);
      return;
    }
    proceedToPurchase(selectedPendingRows);
  };

  const updatePurchaseIssueField = (issueId, field, value) => {
    setPurchaseIssuesError("");
    setPurchaseValidationIssues((prev) =>
      prev.map((item) => (item.id === issueId ? { ...item, [field]: value } : item)),
    );
  };

  const saveAndProceedPurchase = async () => {
    if (!purchaseValidationIssues.length || savingPurchaseIssues) return;
    const stillInvalid = [];
    for (const issue of purchaseValidationIssues) {
      const bad = [];
      const qVal = Number(issue.quantity);
      if (!String(issue.quantity ?? "").trim() || !Number.isFinite(qVal) || qVal <= 0) {
        bad.push("quantity");
      }
      if (!String(issue.unitId || "").trim()) {
        bad.push("unit");
      }
      const pVal = Number(issue.approximateCost);
      if (!String(issue.approximateCost ?? "").trim() || !Number.isFinite(pVal) || pVal <= 0) {
        bad.push("price");
      }
      if (bad.length > 0) {
        stillInvalid.push(`${issue.name} (${bad.join(", ")})`);
      }
    }
    if (stillInvalid.length > 0) {
      setPurchaseIssuesError(`Please fill valid values for: ${stillInvalid.join("; ")}`);
      return;
    }

    setSavingPurchaseIssues(true);
    setPurchaseIssuesError("");
    try {
      const patchedById = new Map();
      for (const issue of purchaseValidationIssues) {
        const src = issue.row;
        const unitObj = units.find((u) => String(u.id) === String(issue.unitId));
        await api(`/marketing-list/${src.id}`, {
          method: "PUT",
          body: JSON.stringify({
            categoryId: String(src.category_id || ""),
            itemId: String(src.item_id || ""),
            itemName: src.item_name || "",
            quantity: String(issue.quantity).trim(),
            unitId: String(issue.unitId),
            approximateCost: String(issue.approximateCost).trim(),
            purchaseDate: String(src.purchase_date || "").slice(0, 10),
            locationId: String(src.location_id || ""),
          }),
        });
        patchedById.set(String(src.id), {
          ...src,
          quantity: Number(issue.quantity),
          unit_id: issue.unitId,
          unit_name: unitObj?.name || src.unit_name || "",
          approximate_cost: Number(issue.approximateCost),
        });
      }
      const updatedTargets = selectedPendingRows.map(
        (row) => patchedById.get(String(row.id)) || row,
      );
      setPurchaseValidationIssues([]);
      await load();
      proceedToPurchase(updatedTargets);
    } catch (e) {
      setPurchaseIssuesError(e.message || "Unable to save item details. Please try again.");
    } finally {
      setSavingPurchaseIssues(false);
    }
  };

  const confirmBulkRemove = async () => {
    if (!selectedPendingRows.length || removingBulk) return;
    setRemovingBulk(true);
    setError("");
    const targetRows = [...selectedPendingRows];
    const targetIds = targetRows.map((r) => String(r.id));
    try {
      let bulkRes = null;
      try {
        bulkRes = await api("/marketing-list/remove-bulk", {
          method: "POST",
          body: JSON.stringify({ itemIds: targetIds }),
          silentToast: true,
        });
      } catch (endpointError) {
        await Promise.all(
          targetIds.map((id) =>
            api(`/marketing-list/${id}`, { method: "DELETE", silentToast: true }),
          ),
        );
      }
      if (editing && targetIds.includes(String(editing))) {
        resetForm();
      }
      setSelectedIds((current) => current.filter((id) => !targetIds.includes(id)));
      setPendingBulkRemoval(false);
      await load();
      triggerHaptic("warning");
      if (!bulkRes?.offlineQueued) {
        const deletedIds =
          Array.isArray(bulkRes?.itemIds) && bulkRes.itemIds.length
            ? bulkRes.itemIds.map((id) => String(id))
            : targetIds;
        const count = deletedIds.length;
        showToast("success", `Removed ${count} ${count === 1 ? "item" : "items"}.`, {
          durationMs: 5000,
          action: {
            label: "Undo",
            onClick: async () => {
              await api("/marketing-list/restore-bulk", {
                method: "POST",
                body: JSON.stringify({ itemIds: deletedIds }),
                silentToast: true,
              });
              await load();
              showToast("success", `Restored ${count} ${count === 1 ? "item" : "items"}.`);
            },
          },
        });
      }
    } catch (e) {
      setError(e.message || "Unable to permanently delete selected items");
    } finally {
      setRemovingBulk(false);
    }
  };

  const openChangeDateModal = () => {
    if (!selectedPendingRows.length) return;
    setTargetDate(String(form.purchaseDate || todayKolkata()).slice(0, 10));
    setChangeDateModalOpen(true);
  };

  const confirmChangeDate = async () => {
    const newDate = String(targetDate || "").slice(0, 10);
    if (!selectedPendingRows.length || changingDate || !newDate) return;
    setChangingDate(true);
    setError("");
    const targetRows = [...selectedPendingRows];
    const targetIds = targetRows.map((r) => String(r.id));
    try {
      try {
        await api("/marketing-list/change-date-bulk", {
          method: "POST",
          body: JSON.stringify({ itemIds: targetIds, purchaseDate: newDate }),
        });
      } catch (endpointError) {
        await Promise.all(
          targetRows.map((row) =>
            api(`/marketing-list/${row.id}`, {
              method: "PUT",
              body: JSON.stringify({
                categoryId: row.category_id || "",
                itemId: row.item_id || "",
                itemName: row.item_name,
                quantity: row.quantity ?? "",
                unitId: row.unit_id || "",
                approximateCost: row.approximate_cost ?? "",
                autoCalculateCost: false,
                purchaseDate: newDate,
                locationId: row.location_id || "",
              }),
            }),
          ),
        );
      }
      setSelectedIds((current) => current.filter((id) => !targetIds.includes(id)));
      setChangeDateModalOpen(false);
      showToast(
        "success",
        `Moved ${targetIds.length} ${targetIds.length === 1 ? "item" : "items"} to ${displayDate(newDate)}.`,
      );
      await load();
    } catch (e) {
      setError(e.message || "Unable to change date for selected items");
    } finally {
      setChangingDate(false);
    }
  };

  const isSelectedDateLocked = isOneWeekOldOrOlder(form.purchaseDate);
  const canAddExpenseForSelectedDate =
    !isSelectedDateLocked && String(form.purchaseDate || "").slice(0, 10) <= todayKolkata();

  const canSelectMarketingItems = true;

  const canShowSelectionControls = !marketMode && pendingFilteredRows.length > 0;

  const selectionControls = (position) =>
    canShowSelectionControls ? (
      <div className={`marketing-bulk-toolbar marketing-bulk-toolbar-${position}`}>
        <label className="marketing-select-all">
          <input
            type="checkbox"
            checked={allFilteredSelected}
            onChange={toggleAll}
            disabled={!pendingFilteredRows.length}
          />
          <span>{allFilteredSelected ? "Deselect all" : "Select all pending items"}</span>
        </label>
        {selectedPendingRows.length > 0 && (
          <div className="marketing-selection-count">
            {selectedPendingRows.length} selected · ₹{selectedCostSummary.totalCost.toFixed(2)}
          </div>
        )}
        {selectedPendingRows.length > 0 && (
          <div className="marketing-selection-actions">
            <button
              type="button"
              className="marketing-bulk-remove-btn"
              onClick={() => setPendingBulkRemoval(true)}
              title="Remove all selected items"
            >
              <Trash2 size={15} /> Remove All
            </button>
            <button
              type="button"
              className="marketing-bulk-date-btn"
              onClick={openChangeDateModal}
              title="Move all selected items to another date"
            >
              <Calendar size={15} /> Change Date
            </button>
            {canAddExpenseForSelectedDate ? (
              <button
                type="button"
                className="primary"
                onClick={buySelected}
                disabled={!selectedCategoryCompatible}
                title={
                  !selectedCategoryCompatible
                    ? "Select items from one category at a time to record expense"
                    : "Add expense for selected items"
                }
              >
                <CheckCircle2 size={15} /> Purchased all / Add expense
              </button>
            ) : (
              <span className="marketing-selection-hint" role="status">
                You can add to expense in future
              </span>
            )}
          </div>
        )}
        {selectedPendingRows.length > 0 &&
          !selectedCategoryCompatible &&
          canAddExpenseForSelectedDate && (
            <div className="marketing-selection-hint">
              Select items from one category at a time to record as an expense.
            </div>
          )}
      </div>
    ) : null;

  const selectedShareRows = useMemo(
    () => filteredRows.filter((row) => selectedIds.includes(String(row.id))),
    [filteredRows, selectedIds],
  );

  const purchasedShareRows = useMemo(
    () => filteredRows.filter((row) => row.status === "purchased"),
    [filteredRows],
  );

  const getShareLocationAndDate = () => {
    const locName = form.locationId
      ? locations.find((l) => String(l.id) === String(form.locationId))?.name || "Selected location"
      : "All locations";
    const dateText = form.purchaseDate ? formatLongDateWithWeekday(form.purchaseDate) : "All dates";
    return { locName, dateText };
  };

  const handleShareWhatsApp = () => {
    const itemsToShare = selectedShareRows.length ? selectedShareRows : filteredRows;
    if (!itemsToShare.length) {
      void shareOnWhatsApp("", "No marketing list items to share for this view.");
      return;
    }
    const { locName, dateText } = getShareLocationAndDate();
    const lines = [`*Marketing List — ${dateText}*`, `Location: ${locName}`, ""];
    let approxTotal = 0;
    let purchasedTotal = 0;
    const groupedByCategory = new Map();
    itemsToShare.forEach((row) => {
      const catName = String(row.category_name || "Uncategorized").trim() || "Uncategorized";
      if (!groupedByCategory.has(catName)) {
        groupedByCategory.set(catName, []);
      }
      groupedByCategory.get(catName).push(row);
    });
    const sortedCategories = Array.from(groupedByCategory.entries()).sort((a, b) =>
      a[0].localeCompare(b[0]),
    );
    sortedCategories.forEach(([catName, catRows], catIdx) => {
      if (catIdx > 0) lines.push("");
      lines.push(`*${catName}*`);
      catRows.forEach((row, idx) => {
        const isPurchased = row.status === "purchased";
        const qty = isPurchased
          ? (row.purchased_quantity ?? row.quantity ?? "")
          : (row.quantity ?? "");
        const unit = isPurchased
          ? row.purchased_unit_name || row.unit_name || ""
          : row.unit_name || "";
        const approx = getEffectiveRowApproximateCost(row, rows, units);
        const itemCost =
          approx !== null && approx > 0 ? approx : isPurchased ? Number(row.expense_price || 0) : 0;
        if (isPurchased && itemCost > 0) {
          purchasedTotal += itemCost;
        } else if (itemCost > 0) {
          approxTotal += itemCost;
        }
        const qtyText = [qty, unit].filter(Boolean).join(" ");
        const costText = itemCost > 0 ? ` (₹${itemCost.toFixed(2)})` : "";
        const statusTag = isPurchased ? " [Purchased]" : "";
        lines.push(
          `${idx + 1}. ${row.item_name || "Item"}${qtyText ? ` — ${qtyText}` : ""}${costText}${statusTag}`,
        );
      });
    });
    const summaryParts = [`Total items: ${itemsToShare.length}`];
    if (purchasedTotal > 0) summaryParts.push(`Purchased: ₹${purchasedTotal.toFixed(2)}`);
    if (approxTotal > 0) summaryParts.push(`Original price: ₹${approxTotal.toFixed(2)}`);
    lines.push("", summaryParts.join(" | "));
    void shareOnWhatsApp(lines.join("\n"));
  };

  const handleSharePurchasedWhatsApp = () => {
    if (!purchasedShareRows.length) {
      void shareOnWhatsApp("", "No purchased items to share for this view.");
      return;
    }
    const { locName, dateText } = getShareLocationAndDate();
    const lines = [`*Expenses of ${dateText}*`, `Location: ${locName}`, ""];
    let purchasedTotal = 0;
    const groupedByCategory = new Map();
    purchasedShareRows.forEach((row) => {
      const catName = String(row.category_name || "Uncategorized").trim() || "Uncategorized";
      if (!groupedByCategory.has(catName)) {
        groupedByCategory.set(catName, []);
      }
      groupedByCategory.get(catName).push(row);
    });
    const sortedCategories = Array.from(groupedByCategory.entries()).sort((a, b) =>
      a[0].localeCompare(b[0]),
    );
    sortedCategories.forEach(([catName, catRows], catIdx) => {
      if (catIdx > 0) lines.push("");
      lines.push(`*${catName}*`);
      catRows.forEach((row, idx) => {
        const qty = row.purchased_quantity ?? row.quantity ?? "";
        const unit = row.purchased_unit_name || row.unit_name || "";
        const approx = getEffectiveRowApproximateCost(row, rows, units);
        const cost = approx !== null && approx > 0 ? approx : Number(row.expense_price || 0);
        if (cost > 0) purchasedTotal += cost;
        const qtyText = [qty, unit].filter(Boolean).join(" ");
        const costText = cost > 0 ? ` — ₹${cost.toFixed(2)}` : "";
        lines.push(
          `${idx + 1}. ${row.item_name || "Item"}${qtyText ? ` (${qtyText})` : ""}${costText}`,
        );
      });
    });
    lines.push(
      "",
      `Purchased items: ${purchasedShareRows.length} | Total cost: ₹${purchasedTotal.toFixed(2)}`,
    );
    void shareOnWhatsApp(lines.join("\n"));
  };

  const handleSharePurchasedItemWhatsApp = (row) => {
    if (!row) return;
    const { locName, dateText } = getShareLocationAndDate();
    const itemDate = row.purchase_date ? formatLongDateWithWeekday(row.purchase_date) : dateText;
    const itemLocation = row.location_name || locName;
    const qty = row.purchased_quantity ?? row.quantity ?? "";
    const unit = row.purchased_unit_name || row.unit_name || "";
    const qtyText = [qty, unit].filter(Boolean).join(" ");
    const approx = getEffectiveRowApproximateCost(row, rows, units);
    const cost = approx !== null && approx > 0 ? approx : Number(row.expense_price || 0);
    const lines = [
      `*Purchased Item — ${itemDate}*`,
      `Location: ${itemLocation}`,
      `Category: ${row.category_name || "Uncategorized"}`,
      `Item: ${row.item_name || "Item"}${qtyText ? ` (${qtyText})` : ""}`,
      `Cost: ₹${cost.toFixed(2)}`,
    ];
    void shareOnWhatsApp(lines.join("\n"));
  };

  const siblingPurchasedItems = useMemo(() => {
    if (!detailItem?.expense_id) return [];
    return rows.filter(
      (r) => String(r.expense_id || "") === String(detailItemPresence.value?.expense_id),
    );
  }, [rows, detailItem]);

  const [stickyHeaderOffset, setStickyHeaderOffset] = useState(64);
  const [showFloatingDate, setShowFloatingDate] = useState(false);
  const [formCollapsed, setFormCollapsed] = useCollapsibleState("marketing-list", false);
  useEffect(() => {
    if (editing) setFormCollapsed(false);
  }, [editing]);
  const listSwipeProps = useSwipePagination({
    page: safePage,
    total: filteredRows.length,
    pageSize: pagination.pageSize,
    setPage,
    stopPropagationOnSwipe: true,
  });
  const dateFieldRef = useRef(null);
  const formCardRef = useRef(null);
  const touchSwipeRef = useRef({ x: 0, y: 0, t: 0, ignore: true });
  const lastTapRef = useRef({ t: 0, x: 0, y: 0 });
  const jumpToToday = () => {
    const target = todayKolkata();
    if (form.purchaseDate !== target) goToMarketingDate(target);
  };
  const handleDoubleClick = (e) => {
    const target = e.target;
    if (
      target &&
      typeof target.closest === "function" &&
      target.closest(
        "button, a, input, select, textarea, label, .modal-backdrop, .marketing-confirm-overlay",
      )
    ) {
      return;
    }
    jumpToToday();
  };

  useEffect(() => {
    const headerEl = document.querySelector(".site-header");
    const updateOffset = () => {
      const h = headerEl ? Math.round(headerEl.getBoundingClientRect().height || 0) : 64;
      const offset = h > 0 ? h : 64;
      setStickyHeaderOffset(offset);
      const targetEl = dateFieldRef.current || formCardRef.current;
      if (targetEl) {
        const rect = targetEl.getBoundingClientRect();
        setShowFloatingDate(rect.bottom <= offset + 2);
      }
    };
    updateOffset();
    let ro = null;
    if (headerEl && typeof ResizeObserver !== "undefined") {
      ro = new ResizeObserver(updateOffset);
      ro.observe(headerEl);
    }
    window.addEventListener("scroll", updateOffset, { passive: true, capture: true });
    window.addEventListener("resize", updateOffset);
    return () => {
      if (ro) ro.disconnect();
      window.removeEventListener("scroll", updateOffset, { capture: true });
      window.removeEventListener("resize", updateOffset);
    };
  }, [formCollapsed]);

  const handleTouchStart = (e) => {
    if (!isGesturesEnabled()) return;
    if (
      e.touches.length !== 1 ||
      Boolean(pendingRemoval) ||
      Boolean(detailItem) ||
      Boolean(purchasedEditRow) ||
      pendingBulkRemoval ||
      changeDateModalOpen ||
      weeklyAuditOpen ||
      Boolean(proofViewerUrl || proofViewerExpenseId)
    ) {
      touchSwipeRef.current = { x: 0, y: 0, t: 0, ignore: true };
      return;
    }
    const target = e.target;
    if (
      target &&
      typeof target.closest === "function" &&
      target.closest(
        "input, select, textarea, .table-scroll, .modal-backdrop, .marketing-confirm-overlay",
      )
    ) {
      touchSwipeRef.current = { x: 0, y: 0, t: 0, ignore: true };
      return;
    }
    const touch = e.touches[0];
    touchSwipeRef.current = {
      x: touch.clientX,
      y: touch.clientY,
      t: Date.now(),
      ignore: false,
    };
  };

  const handleTouchEnd = (e) => {
    const start = touchSwipeRef.current;
    if (!start || start.ignore || !e.changedTouches || !e.changedTouches.length) return;
    touchSwipeRef.current.ignore = true;
    const touch = e.changedTouches[0];
    const dx = touch.clientX - start.x;
    const dy = touch.clientY - start.y;
    const dt = Date.now() - start.t;
    if (dt < 300 && Math.abs(dx) < 12 && Math.abs(dy) < 12) {
      const target = e.target;
      if (!(
        target &&
        typeof target.closest === "function" &&
        target.closest(
          "button, a, input, select, textarea, label, .modal-backdrop, .marketing-confirm-overlay",
        )
      )) {
        const now = Date.now();
        const prev = lastTapRef.current;
        if (now - prev.t < 320 && Math.hypot(touch.clientX - prev.x, touch.clientY - prev.y) < 40) {
          lastTapRef.current = { t: 0, x: 0, y: 0 };
          jumpToToday();
          return;
        }
        lastTapRef.current = { t: now, x: touch.clientX, y: touch.clientY };
      }
      return;
    }
    if (dt > 700 || Math.abs(dx) < 60 || Math.abs(dx) <= Math.abs(dy) * 1.5) {
      return;
    }
    const baseDate = form.purchaseDate || todayKolkata();
    if (dx > 0) {
      goToMarketingDate(shiftIsoDate(baseDate, -1));
    } else {
      goToMarketingDate(shiftIsoDate(baseDate, 1));
    }
  };

  return (
    <div
      className="marketing-page marketing-list-page"
      style={{ touchAction: "pan-y" }}
      onTouchStart={handleTouchStart}
      onTouchEnd={handleTouchEnd}
      onDoubleClick={handleDoubleClick}
    >
      {showFloatingDate && (form.purchaseDate || form.locationId || form.categoryId) ? (
        <div className="marketing-sticky-date-banner" style={{ top: `${stickyHeaderOffset}px` }}>
          <Calendar size={16} />
          <span>
            {[
              form.purchaseDate ? formatLongDateWithWeekday(form.purchaseDate) : null,
              (() => {
                const loc = locations.find((l) => String(l.id) === String(form.locationId));
                return loc?.name ? `Location: ${loc.name}` : null;
              })(),
              (() => {
                const cat = categories.find((c) => String(c.id) === String(form.categoryId));
                return cat?.name ? `Category: ${cat.name}` : "Category: All";
              })(),
              showingAllUnpurchased ? `Unpurchased only (${allUnpurchasedCount})` : null,
            ]
              .filter(Boolean)
              .join(" · ")}
          </span>
        </div>
      ) : null}
      <div className="page-heading">
        <div>
          <h1>Marketing List</h1>
          <p>
            One shared shopping list for everyone. Purchased and removed items remain available for
            reference.
          </p>
        </div>
      </div>
      {error && (
        <div className="marketing-error" role="alert">
          {error}
        </div>
      )}

      <form
        ref={formCardRef}
        className="card marketing-form-grid marketing-list-form"
        onSubmit={save}
      >
        <button
          type="button"
          className="collapsible-form-toggle marketing-form-title"
          aria-expanded={!formCollapsed}
          onClick={() => setFormCollapsed((v) => !v)}
        >
          <span className="collapsible-form-toggle-left">
            <ShoppingBasket size={20} />
            <h2>{editing ? "Edit marketing item" : "Add an item to the list"}</h2>
          </span>
          <span className="collapsible-form-toggle-left">
            {formCollapsed && form.purchaseDate ? (
              <span className="collapsible-form-toggle-hint">
                {formatLongDateWithWeekday(form.purchaseDate)}
              </span>
            ) : null}
            {formCollapsed ? <ChevronRight size={18} /> : <ChevronDown size={18} />}
          </span>
        </button>
        {!formCollapsed ? (
          <>
            <label className="marketing-date-field" ref={dateFieldRef}>
              <span>
                Date <RequiredStar />
              </span>
              <input
                required
                type="date"
                value={form.purchaseDate}
                disabled={isOffline}
                onChange={(event) => {
                  if (isOffline) return;
                  change("purchaseDate", event.target.value);
                  setPage(1);
                }}
              />
              {form.purchaseDate ? (
                <span className="date-long-preview">
                  {formatLongDateWithWeekday(form.purchaseDate)}
                </span>
              ) : null}
              {holidayInfo.isHolidayTheme ? (
                <span
                  className="holiday-date-pill"
                  style={{ marginTop: "0.25rem", width: "fit-content" }}
                >
                  {holidayInfo.label}
                </span>
              ) : null}
              <div className="date-nav-row">
                <button
                  type="button"
                  className="secondary date-nav-btn"
                  onClick={() =>
                    triggerMktDateSwipe("prev", () => goToMarketingDate(previousMarketingDate))
                  }
                  disabled={isOffline || !previousMarketingDate}
                  title={
                    previousMarketingDate
                      ? `Go to ${displayDate(previousMarketingDate)}`
                      : "No previous date with marketing list items"
                  }
                >
                  <ChevronLeft size={14} />
                  <span>Previous date</span>
                </button>
                <button
                  type="button"
                  className="secondary date-nav-btn"
                  disabled={isOffline || form.purchaseDate === todayKolkata()}
                  onClick={() => goToMarketingDate(todayKolkata())}
                  title="Reset date to today"
                >
                  <span>Today</span>
                </button>
                <button
                  type="button"
                  className="secondary date-nav-btn"
                  onClick={() =>
                    triggerMktDateSwipe("next", () => goToMarketingDate(nextMarketingDate))
                  }
                  disabled={isOffline || !nextMarketingDate}
                  title={
                    nextMarketingDate
                      ? `Go to ${displayDate(nextMarketingDate)}`
                      : "No next date with marketing list items"
                  }
                >
                  <span>Next date</span>
                  <ChevronRight size={14} />
                </button>
                {isTodaySelected ? (
                  <button
                    type="button"
                    className={
                      showAllUnpurchased ? "primary date-nav-btn" : "secondary date-nav-btn"
                    }
                    aria-pressed={showAllUnpurchased}
                    onClick={() => {
                      setShowAllUnpurchased((prev) => !prev);
                      setPage(1);
                    }}
                    title="Show only unpurchased (pending) items for today and the selected location"
                  >
                    <span>
                      {showAllUnpurchased
                        ? `Today's unpurchased: ON (${allUnpurchasedCount})`
                        : `Today's unpurchased (${allUnpurchasedCount})`}
                    </span>
                  </button>
                ) : null}
              </div>
            </label>
            <label>
              <span className="location-label-row">
                <span>
                  Shopping location <RequiredStar />
                </span>
                <button
                  type="button"
                  className="gps-auto-button"
                  onClick={handleAutoDetectNearestLocation}
                  disabled={globalLocation.isLocked || detectingGps || !locations.length}
                  title="Automatically select nearest & most frequent location from current GPS"
                >
                  <LocateFixed size={13} />
                  <span>{detectingGps ? "Locating…" : "Auto GPS"}</span>
                </button>
              </span>
              <select
                required
                disabled={globalLocation.isLocked}
                value={globalLocation.isLocked ? globalLocation.id : form.locationId}
                onChange={(event) => {
                  if (globalLocation.isLocked) return;
                  change("locationId", event.target.value);
                  setPage(1);
                }}
              >
                <option value="">Choose location</option>
                {locations.map((location) => (
                  <option key={location.id} value={location.id}>
                    {formatLocationOptionLabel(location)}
                  </option>
                ))}
              </select>
              {autoLocationHint && <small className="location-auto-hint">{autoLocationHint}</small>}
              {activeLocationObj ? (
                <div className="marketing-weekdays-trigger-row">
                  <button
                    type="button"
                    className="marketing-weekdays-trigger-btn"
                    onClick={(event) => {
                      event.preventDefault();
                      openWeekdaysModal();
                    }}
                  >
                    <Calendar size={13} />
                    <span>
                      Marketing days:{" "}
                      {activeLocationWeekdays.length
                        ? formatMarketingWeekdays(activeLocationWeekdays)
                        : "Set weekdays"}
                    </span>
                  </button>
                </div>
              ) : null}
            </label>
            <div className="marketing-category-field" style={{ display: "grid", gap: "6px" }}>
              <label htmlFor="marketing-category-select">
                <span>
                  Category <RequiredStar />
                </span>
              </label>
              <div className="marketing-category-row">
                <select
                  id="marketing-category-select"
                  required
                  value={String(form.categoryId || "")}
                  onChange={(event) => {
                    change("categoryId", event.target.value);
                    setPage(1);
                  }}
                >
                  <option value="">
                    Choose category{dateLocationCount > 0 ? ` (${dateLocationCount})` : ""}
                  </option>
                  {categories.map((category) => {
                    const catCount = dateLocationCategoryCounts.get(String(category.id)) || 0;
                    return (
                      <option key={category.id} value={String(category.id)}>
                        {category.name}
                        {catCount > 0 ? ` (${catCount})` : ""}
                      </option>
                    );
                  })}
                </select>
                <button
                  type="button"
                  className="secondary marketing-category-reset-btn"
                  disabled={
                    !form.categoryId &&
                    !form.itemId &&
                    !form.itemName &&
                    !form.quantity &&
                    !form.unitId &&
                    !form.approximateCost
                  }
                  onClick={(event) => {
                    event.preventDefault();
                    event.stopPropagation();
                    setEditing(null);
                    userEditedCostRef.current = false;
                    setAutoCostHint("");
                    setItems([]);
                    setForm((current) => ({
                      ...current,
                      categoryId: "",
                      itemId: "",
                      itemName: "",
                      quantity: "",
                      unitId: "",
                      approximateCost: "",
                    }));
                    setPage(1);
                  }}
                  title="Reset category, item, quantity, unit and original price"
                  aria-label="Reset category, item, quantity, unit and original price"
                >
                  <RotateCcw size={14} /> Reset
                </button>
              </div>
            </div>
            {!hideItemDetailsFields ? (
              <>
                <label>
                  Known item
                  <select
                    value={form.itemId}
                    onChange={(event) => change("itemId", event.target.value)}
                  >
                    <option value="">Custom / type item name</option>
                    {[...items]
                      .sort((a, b) => {
                        const countDiff = itemOrderMeta(b).count - itemOrderMeta(a).count;
                        if (countDiff !== 0) return countDiff;
                        const serverDiff = Number(b.order_count || 0) - Number(a.order_count || 0);
                        if (serverDiff !== 0) return serverDiff;
                        return String(a.name || "").localeCompare(String(b.name || ""));
                      })
                      .map((item) => {
                        const meta = itemOrderMeta(item);
                        const isAlreadyAdded =
                          addedItemsForDateLocation.ids.has(String(item.id)) ||
                          addedItemsForDateLocation.names.has(
                            String(item.name || "")
                              .trim()
                              .toLowerCase(),
                          );
                        return (
                          <option key={item.id} value={item.id} disabled={isAlreadyAdded}>
                            {item.name}
                            {meta.count > 0 ? ` (${meta.count})` : ""}
                            {meta.priceLabel ? ` · ${meta.priceLabel}` : ""}
                            {isAlreadyAdded ? " (Already added)" : ""}
                          </option>
                        );
                      })}
                  </select>
                </label>
                <label>
                  <span>
                    Item name <RequiredStar />
                  </span>
                  <input
                    required
                    value={form.itemName}
                    onChange={(event) => change("itemName", event.target.value)}
                    placeholder="e.g. Potatoes"
                  />
                </label>
                <label>
                  Quantity
                  <input
                    type="number"
                    min="0"
                    step="any"
                    value={form.quantity}
                    onChange={(event) => change("quantity", event.target.value)}
                    placeholder="Quantity"
                  />
                </label>
                <label>
                  Unit
                  <select
                    value={form.unitId}
                    onChange={(event) => change("unitId", event.target.value)}
                  >
                    <option value="">Choose unit</option>
                    {units.map((unit) => (
                      <option key={unit.id} value={unit.id}>
                        {unit.name}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  Original price (₹, optional)
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    value={form.approximateCost}
                    onChange={(event) => change("approximateCost", event.target.value)}
                    placeholder="Auto-calculated if past data exists"
                  />
                  {autoCostHint && <small className="location-auto-hint">{autoCostHint}</small>}
                </label>
              </>
            ) : null}
            <div className="marketing-list-form-actions">
              {(() => {
                const missingFields = [
                  !String(form.purchaseDate || "").trim() ? "Date" : null,
                  !String(form.locationId || "").trim() ? "Location" : null,
                  !String(form.categoryId || "").trim() ? "Category" : null,
                  !String(form.itemId || "").trim() ? "Known item" : null,
                  !String(form.itemName || "").trim() ? "Item name" : null,
                ].filter(Boolean);
                const disabled = isSelectedDateLocked || missingFields.length > 0;
                const title = isSelectedDateLocked
                  ? "Marketing list items that are 1 week old or older cannot be edited"
                  : missingFields.length > 0
                    ? `Required: ${missingFields.join(", ")}`
                    : undefined;
                if (hideItemDetailsFields) return null;
                return (
                  <button className="primary" type="submit" disabled={disabled} title={title}>
                    {editing ? "Save changes" : "Add to marketing list"}
                  </button>
                );
              })()}
              <button
                type="button"
                className="secondary"
                onClick={handleResetToDefault}
                disabled={detectingGps}
                title="Reset date to today, select nearest GPS location, and clear other fields"
              >
                <RotateCcw size={15} />
                {detectingGps ? "Resetting…" : "Reset"}
              </button>
              <button
                type="button"
                className={`secondary marketing-weekly-check-btn${weeklyAudit.alerts.length > 0 ? " has-alerts" : ""}`}
                disabled={isOffline}
                onClick={() => {
                  if (isOffline) return;
                  const initEdits = {};
                  for (const alert of weeklyAudit.alerts) {
                    for (const entry of alert.entries) {
                      initEdits[String(entry.id)] = formatQuantityInputValue(entry.quantity);
                    }
                  }
                  setWeeklyQtyEdits(initEdits);
                  setWeeklyAuditOpen(true);
                }}
                title={
                  isOffline
                    ? "Unavailable offline"
                    : `Check duplicates & over-orders for ${weeklyAudit.weekStart} to ${weeklyAudit.weekEnd}`
                }
              >
                <AlertTriangle size={15} />
                Weekly Check
                {weeklyAudit.alerts.length > 0 ? ` (${weeklyAudit.alerts.length})` : ""}
              </button>
              {editing && (
                <button type="button" onClick={resetForm}>
                  Cancel
                </button>
              )}
            </div>
            {isSelectedDateLocked && (
              <div className="marketing-selection-hint" role="status" style={{ marginTop: "8px" }}>
                This date is 1 week old or older and is read-only. You cannot add, edit, remove, or
                purchase items for this date.
              </div>
            )}
          </>
        ) : null}
      </form>

      <section
        className="marketing-items-section"
        aria-labelledby="marketing-items-heading"
        style={listSwipeProps.style}
        onTouchStart={listSwipeProps.onTouchStart}
        onTouchEnd={listSwipeProps.onTouchEnd}
      >
        <div className="marketing-items-heading">
          <div>
            <h2 id="marketing-items-heading">Shopping items ({dateLocationCount})</h2>
            <p>
              {filteredRows.length} {filteredRows.length === 1 ? "item" : "items"} for{" "}
              {displayDate(form.purchaseDate)}
              {form.locationId
                ? ` · ${locations.find((location) => String(location.id) === String(form.locationId))?.name || "selected location"}`
                : ""}
              {form.categoryId
                ? ` · ${categories.find((category) => String(category.id) === String(form.categoryId))?.name || "selected category"}`
                : ""}
              {!disableSearchAndSortInLite && pagination.search ? " matching your search" : ""}
            </p>
          </div>
          <div className="marketing-heading-right">
            <div className="marketing-total-cost-banner" aria-live="polite">
              <Wallet size={16} />
              <div className="marketing-total-cost-copy">
                <span>Total cost (filtered)</span>
                <strong>₹{filteredCostSummary.totalCost.toFixed(2)}</strong>
                {filteredCostSummary.costItemCount > 0 && (
                  <small>
                    {filteredCostSummary.costItemCount} of {filteredRows.length}{" "}
                    {filteredRows.length === 1 ? "item" : "items"} with cost
                  </small>
                )}
              </div>
            </div>
            {(!form.purchaseDate || String(form.purchaseDate).slice(0, 10) <= todayKolkata()) && (
              <div
                className="marketing-total-cost-banner marketing-purchased-cost-banner"
                aria-live="polite"
              >
                <CheckCircle2 size={16} />
                <div className="marketing-total-cost-copy">
                  <span>Purchased cost (filtered)</span>
                  <strong>₹{filteredCostSummary.purchasedCost.toFixed(2)}</strong>
                  <small>
                    {filteredCostSummary.purchasedItemCount} of {filteredRows.length}{" "}
                    {filteredRows.length === 1 ? "item" : "items"} purchased
                  </small>
                </div>
              </div>
            )}
            {selectedPendingRows.length > 0 && (
              <div
                className="marketing-total-cost-banner marketing-selected-cost-banner"
                aria-live="polite"
              >
                <Wallet size={16} />
                <div className="marketing-total-cost-copy">
                  <span>Total cost (selected)</span>
                  <strong>₹{selectedCostSummary.totalCost.toFixed(2)}</strong>
                  <small>
                    {selectedCostSummary.costItemCount} of {selectedPendingRows.length} selected{" "}
                    {selectedPendingRows.length === 1 ? "item" : "items"} with cost
                  </small>
                </div>
              </div>
            )}
            {isTodaySelected && (
              <button
                type="button"
                className={`${marketMode ? "primary is-active" : "secondary"} marketing-aisle-toggle-btn`}
                aria-pressed={marketMode}
                onClick={toggleMarketMode}
                title={
                  marketMode
                    ? "Exit Market Mode back to full list view"
                    : "Switch to thumb-friendly Market Mode with large checkboxes, quick price entry, and live basket total"
                }
              >
                <ShoppingCart size={15} />
                <span>{marketMode ? "Market Mode On" : "Market Mode"}</span>
              </button>
            )}
            {!marketMode && (
            <button
              type="button"
              className={`${effectiveGroupByCategory ? "primary is-active" : "secondary"} marketing-aisle-toggle-btn`}
              disabled={!IS_LITE_APP && paginationEnabled}
              aria-pressed={effectiveGroupByCategory}
              onClick={toggleGroupByCategory}
              title={
                !IS_LITE_APP && paginationEnabled
                  ? "Turn off Pagination in Settings (Show all) to group by categories"
                  : effectiveGroupByCategory
                    ? IS_LITE_APP
                      ? "Switch back to paginated list view"
                      : "Switch back to flat list view"
                    : "Group pending items by category with collapsible subtotals"
              }
            >
              <Layers size={15} />
              <span>{effectiveGroupByCategory ? "Grouped by Categories" : "Group by Categories"}</span>
            </button>
            )}
            <button
              type="button"
              className="secondary whatsapp-share-btn"
              disabled={!filteredRows.length}
              onClick={handleShareWhatsApp}
              title={
                selectedShareRows.length
                  ? `Share ${selectedShareRows.length} selected item(s) on WhatsApp`
                  : "Share all marketing list items on WhatsApp"
              }
            >
              <WhatsAppIcon size={15} />
              <span>
                {selectedShareRows.length ? `WhatsApp (${selectedShareRows.length})` : "WhatsApp"}
              </span>
            </button>
            {String(form.purchaseDate || "").slice(0, 10) <= todayKolkata() && (
              <button
                type="button"
                className="secondary whatsapp-share-btn"
                disabled={!purchasedShareRows.length}
                onClick={handleSharePurchasedWhatsApp}
                title="Share purchased items with cost on WhatsApp"
              >
                <WhatsAppIcon size={15} />
                <span>Purchased ({purchasedShareRows.length})</span>
              </button>
            )}
            {!marketMode && (
              <div className="marketing-list-legend">
                <span>
                  <i className="status-dot pending-dot" /> Pending
                </span>
                <span>
                  <i className="status-dot purchased-dot" /> Purchased
                </span>
              </div>
            )}
          </div>
        </div>
        {!marketMode && selectionControls("top")}
        {!marketMode && !effectiveGroupByCategory && (
          <Pagination
            page={safePage}
            setPage={setPage}
            total={filteredRows.length}
            {...pagination}
            sortOptions={sortOptions}
          />
        )}

        <div ref={mktListRef}>
          {loading ? (
            <div className="marketing-list-empty">
              <span className="marketing-loading-mark" />
              Loading marketing list…
            </div>
          ) : marketMode && filteredRows.length > 0 ? (
            <>
              <MarketModeView
                rows={filteredRows}
                allRows={rows}
                units={units}
                selectedIds={selectedIds}
                canSelect={canSelectMarketingItems}
                isRowLocked={(row) => isOneWeekOldOrOlder(row.purchase_date)}
                isProtectedForEditor={isProtectedForEditor}
                getEffectiveCost={getEffectiveRowApproximateCost}
                onToggleSelect={toggleOne}
                onSaveInlinePrice={handleMarketModeSavePrice}
                onSaveInlineQuantity={handleMarketModeSaveQuantity}
                onRemoveItem={(row) => setPendingRemoval(row)}
                onCheckout={handleMarketModeCheckout}
              />
              <MarketModePurchaseModal
                open={Boolean(marketPurchaseRows?.length)}
                targetRows={marketPurchaseRows || []}
                allRows={rows}
                units={units}
                defaultLocationId={form.locationId}
                defaultPurchaseDate={form.purchaseDate}
                getEffectiveCost={getEffectiveRowApproximateCost}
                onClose={() => setMarketPurchaseRows(null)}
                onSuccess={(count, totalPaid) => {
                  setMarketPurchaseRows(null);
                  setSelectedIds([]);
                  showToast(`Logged ₹${Number(totalPaid).toFixed(2)} for ${count} purchased item${count > 1 ? "s" : ""}.`);
                  void load();
                }}
              />
            </>
          ) : (effectiveGroupByCategory ? filteredRows.length > 0 : visibleRows.length > 0) ? (
            (() => {
              const renderMarketingCard = (row) => {
                const status =
                  row.status === "pending"
                    ? "pending"
                    : row.status === "removed"
                      ? "removed"
                      : "purchased";
                const quantity =
                  status === "purchased"
                    ? (row.purchased_quantity ?? row.quantity ?? "—")
                    : (row.quantity ?? "—");
                const unit =
                  status === "purchased"
                    ? row.purchased_unit_name || row.unit_name || ""
                    : row.unit_name || "";
                const approxCost = getEffectiveRowApproximateCost(row, rows, units);
                const hasApproxCost = approxCost !== null && approxCost > 0;
                const rowLocked = isOneWeekOldOrOlder(row.purchase_date);
                const isSelected = selectedIds.includes(String(row.id));
                return (
                  <article
                    className={`marketing-item-card status-${status}${isSelected ? " is-selected" : ""}${row.isOffline ? " is-offline-item" : ""}`}
                    key={row.id}
                  >
                    <div className="marketing-item-card-top">
                      {status === "pending" &&
                        !rowLocked &&
                        canSelectMarketingItems &&
                        !isProtectedForEditor(row) && (
                          <label
                            className="marketing-item-checkbox"
                            aria-label={`Select ${row.item_name}`}
                          >
                            <input
                              type="checkbox"
                              checked={selectedIds.includes(String(row.id))}
                              onChange={() => toggleOne(row.id)}
                            />
                            <span>Select</span>
                          </label>
                        )}
                    </div>
                    <div className="marketing-item-main">
                      <div className="marketing-item-icon">
                        <ShoppingBasket size={21} />
                      </div>
                      <div className="marketing-item-name">
                        <h3 style={{ display: "flex", alignItems: "center", flexWrap: "wrap", gap: "6px" }}>
                          <span>{row.item_name || "Unnamed item"}</span>
                          {row.isOffline ? (
                            <span
                              className={`offline-data-badge status-${row.offlineStatus || "pending"}`}
                              title={
                                row.offlineStatus === "failed"
                                  ? `Sync failed: ${row.offlineError || "Unknown error"}`
                                  : row.offlineStatus === "syncing"
                                    ? "Syncing to server…"
                                    : "Added offline — will sync automatically when back online"
                              }
                            >
                              <CloudOff size={12} />
                              {row.offlineStatus === "failed"
                                ? "Offline · Failed"
                                : row.offlineStatus === "syncing"
                                  ? "Syncing…"
                                  : "Offline"}
                            </span>
                          ) : null}
                        </h3>
                        <p>
                          {row.category_name || "Uncategorized"}
                          {row.isOffline && row.offlineStatus === "failed" && row.offlineError
                            ? ` · ${row.offlineError}`
                            : ""}
                        </p>
                      </div>
                      {status === "pending" && !rowLocked && (
                        <div className="marketing-item-icon-actions">
                          <button
                            type="button"
                            className="marketing-item-edit-icon"
                            disabled={row.isOffline || isProtectedForEditor(row)}
                            onClick={() => edit(row)}
                            aria-label={`Edit ${row.item_name || "marketing item"}`}
                            title={
                              row.isOffline
                                ? "Available to edit after syncing"
                                : isProtectedForEditor(row)
                                  ? "Editors cannot modify items created by an Admin or Manager"
                                  : "Edit item"
                            }
                          >
                            <Pencil size={16} />
                          </button>
                          <button
                            type="button"
                            className="marketing-item-remove-icon"
                            disabled={isProtectedForEditor(row)}
                            onClick={() => setPendingRemoval(row)}
                            aria-label={`Remove ${row.item_name || "marketing item"}`}
                            title={
                              isProtectedForEditor(row)
                                ? "Editors cannot remove items created by an Admin or Manager"
                                : "Remove item"
                            }
                          >
                            <Trash2 size={16} />
                          </button>
                        </div>
                      )}
                      {status === "pending" && rowLocked && (
                        <span className="marketing-readonly-label" title="1 week old or older">
                          Read-only (1+ wk)
                        </span>
                      )}
                      {status === "purchased" && (
                        <div className="marketing-item-icon-actions">
                          {!rowLocked && (
                            <button
                              type="button"
                              className="marketing-item-edit-icon"
                              onClick={() => reorderPurchasedItem(row)}
                              aria-label={`Re-order ${row.item_name || "purchased item"}`}
                              title="Re-order for same day & location"
                            >
                              <RotateCcw size={16} />
                            </button>
                          )}
                          {isSameDayPurchased(row) && !rowLocked && (
                            <button
                              type="button"
                              className="marketing-item-edit-icon"
                              disabled={isProtectedForEditor(row)}
                              onClick={() => openPurchasedEdit(row)}
                              aria-label={`Edit ${row.item_name || "purchased item"}`}
                              title={
                                isProtectedForEditor(row)
                                  ? "Editors cannot modify items created by an Admin or Manager"
                                  : "Edit quantity, unit & price (same day)"
                              }
                            >
                              <Pencil size={16} />
                            </button>
                          )}
                          <button
                            type="button"
                            className="marketing-item-whatsapp-icon"
                            onClick={() => handleSharePurchasedItemWhatsApp(row)}
                            aria-label={`Share ${row.item_name || "purchased item"} with cost on WhatsApp`}
                            title="Share purchased item with cost on WhatsApp"
                          >
                            <WhatsAppIcon size={15} />
                          </button>
                          <button
                            type="button"
                            className="marketing-item-detail-icon"
                            onClick={() => openExpenseDetails(row)}
                            aria-label={`View purchase and expense details for ${row.item_name || "purchased item"}`}
                            title="View purchase & expense details"
                          >
                            <Eye size={16} />
                          </button>
                        </div>
                      )}
                    </div>
                    <div className="marketing-item-details marketing-item-quantity-status">
                      <div>
                        <span>Quantity</span>
                        <strong>
                          {quantity} {unit}
                        </strong>
                      </div>
                      {hasApproxCost && (
                        <div className="marketing-item-approx-cost">
                          <span>Original price</span>
                          <strong>₹{approxCost.toFixed(2)}</strong>
                        </div>
                      )}
                      <span className={`marketing-status-pill ${status}`}>
                        {status === "pending" ? (
                          <>
                            <Clock3 size={13} /> Pending
                          </>
                        ) : status === "removed" ? (
                          "Removed"
                        ) : (
                          <>
                            <CheckCircle2 size={13} /> Purchased
                          </>
                        )}
                      </span>
                    </div>
                    {status === "purchased" && (
                      <div className="marketing-purchase-price">
                        <Wallet size={16} />
                        <span>Expense price</span>
                        <strong>₹{Number(row.expense_price || 0).toFixed(2)}</strong>
                        <button
                          type="button"
                          className="marketing-item-detail-icon marketing-price-detail-icon"
                          onClick={() => openExpenseDetails(row)}
                          aria-label={`Expense details for ${row.item_name || "purchased item"}`}
                          title="Show purchase & expense details"
                        >
                          <FileText size={14} />
                        </button>
                      </div>
                    )}
                    {status === "removed" && (
                      <div className="marketing-removed-note">The linked expense was removed.</div>
                    )}
                    {status !== "pending" && (
                      <div className="marketing-item-actions">
                        <span className="marketing-readonly-label">
                          {status === "purchased" ? (
                            <>
                              <CheckCircle2 size={15} /> Purchased · Read-only
                            </>
                          ) : (
                            "Removed · Read-only"
                          )}
                        </span>
                      </div>
                    )}
                  </article>
                );
              };

              if (!effectiveGroupByCategory) {
                return (
                  <div className="marketing-item-grid" ref={listSwipeProps.rowsRef}>
                    {visibleRows.map(renderMarketingCard)}
                  </div>
                );
              }

              const anyExpanded =
                pendingAisleGroups.some((g) => !collapsedAisles[g.key]) ||
                (nonPendingFilteredRows.length > 0 && !collapsedAisles.__purchased__);
              const purchasedSectionSubtotal = nonPendingFilteredRows.reduce(
                (sum, r) => sum + (Number(r.expense_price) || 0),
                0,
              );

              return (
                <div className="marketing-aisle-list" ref={listSwipeProps.rowsRef}>
                  {(pendingAisleGroups.length > 1 ||
                    (pendingAisleGroups.length > 0 && nonPendingFilteredRows.length > 0)) && (
                    <div className="marketing-aisle-controls-bar">
                      <span className="marketing-aisle-summary-text">
                        {pendingAisleGroups.length}{" "}
                        {pendingAisleGroups.length === 1 ? "pending category" : "pending categories"} ·{" "}
                        {pendingFilteredRows.length}{" "}
                        {pendingFilteredRows.length === 1 ? "pending item" : "pending items"}
                      </span>
                      {collapsibleEnabled && (
                        <button
                          type="button"
                          className="secondary marketing-aisle-collapse-all-btn"
                          onClick={() => setAllAislesCollapsed(anyExpanded)}
                        >
                          {anyExpanded ? "Collapse all categories" : "Expand all categories"}
                        </button>
                      )}
                    </div>
                  )}

                  {pendingAisleGroups.map((group) => {
                    const isCollapsed = collapsibleEnabled && Boolean(collapsedAisles[group.key]);
                    const allAisleSelected =
                      group.selectableIds.length > 0 &&
                      group.selectableIds.every((id) => selectedIds.includes(id));
                    return (
                      <section
                        key={group.key}
                        className={`marketing-aisle-group${isCollapsed ? " is-collapsed" : ""}`}
                      >
                        <header className="marketing-aisle-header">
                          <button
                            type="button"
                            className="marketing-aisle-toggle"
                            aria-expanded={!isCollapsed}
                            onClick={() => toggleAisleCollapse(group.key)}
                          >
                            {collapsibleEnabled && (
                              <span className="marketing-aisle-chevron" aria-hidden="true">
                                {isCollapsed ? <ChevronRight size={17} /> : <ChevronDown size={17} />}
                              </span>
                            )}
                            <span className="marketing-aisle-title">{group.categoryName}</span>
                            <span className="marketing-aisle-count">
                              {group.items.length} {group.items.length === 1 ? "item" : "items"}
                            </span>
                            {group.selectedCount > 0 && (
                              <span className="marketing-aisle-selected-pill">
                                {group.selectedCount} selected
                              </span>
                            )}
                          </button>
                          <div className="marketing-aisle-header-right">
                            <span
                              className="marketing-aisle-subtotal"
                              title={
                                group.costItemCount > 0
                                  ? `Estimated subtotal across ${group.costItemCount} of ${group.items.length} items with cost`
                                  : "No estimated cost recorded for items in this category"
                              }
                            >
                              <Wallet size={13} />
                              <span>₹{group.subtotal.toFixed(2)}</span>
                            </span>
                            {canSelectMarketingItems && group.selectableIds.length > 0 && (
                              <button
                                type="button"
                                className={`secondary marketing-aisle-select-btn${allAisleSelected ? " is-selected" : ""}`}
                                onClick={() => toggleAisleSelection(group.selectableIds)}
                                title={
                                  allAisleSelected
                                    ? `Deselect all items in ${group.categoryName}`
                                    : `Select all items in ${group.categoryName}`
                                }
                              >
                                <Check size={13} />
                                <span>{allAisleSelected ? "Deselect categories" : "Select categories"}</span>
                              </button>
                            )}
                          </div>
                        </header>
                        {!isCollapsed && (
                          <div className="marketing-item-grid marketing-aisle-grid">
                            {group.items.map(renderMarketingCard)}
                          </div>
                        )}
                      </section>
                    );
                  })}

                  {nonPendingFilteredRows.length > 0 && (
                    <section
                      className={`marketing-aisle-group is-purchased-group${collapsibleEnabled && collapsedAisles.__purchased__ ? " is-collapsed" : ""}`}
                    >
                      <header className="marketing-aisle-header">
                        <button
                          type="button"
                          className="marketing-aisle-toggle"
                          aria-expanded={!(collapsibleEnabled && collapsedAisles.__purchased__)}
                          onClick={() => toggleAisleCollapse("__purchased__")}
                        >
                          {collapsibleEnabled && (
                            <span className="marketing-aisle-chevron" aria-hidden="true">
                              {collapsedAisles.__purchased__ ? (
                                <ChevronRight size={17} />
                              ) : (
                                <ChevronDown size={17} />
                              )}
                            </span>
                          )}
                          <span className="marketing-aisle-title">Purchased &amp; Completed</span>
                          <span className="marketing-aisle-count">
                            {nonPendingFilteredRows.length}{" "}
                            {nonPendingFilteredRows.length === 1 ? "item" : "items"}
                          </span>
                        </button>
                        <div className="marketing-aisle-header-right">
                          <span className="marketing-aisle-subtotal is-purchased">
                            <CheckCircle2 size={13} />
                            <span>₹{purchasedSectionSubtotal.toFixed(2)}</span>
                          </span>
                        </div>
                      </header>
                      {!(collapsibleEnabled && collapsedAisles.__purchased__) && (
                        <div className="marketing-item-grid marketing-aisle-grid">
                          {nonPendingFilteredRows.map(renderMarketingCard)}
                        </div>
                      )}
                    </section>
                  )}
                </div>
              );
            })()
          ) : (
            <div className="marketing-list-empty">
              <ShoppingBasket size={28} />
              <strong>
                {(!disableSearchAndSortInLite && pagination.search) || form.locationId || form.categoryId
                  ? "No matching items"
                  : `No items for ${displayDate(form.purchaseDate)}`}
              </strong>
              <span>
                {(!disableSearchAndSortInLite && pagination.search) || form.locationId || form.categoryId
                  ? "Try changing the date, shopping location, category, or search term above."
                  : "Choose another date or add a shopping item using the form above."}
              </span>
            </div>
          )}
        </div>
        {selectionControls("bottom")}
        {!(IS_LITE_APP && marketMode) && !effectiveGroupByCategory && (
          <Pagination
            page={safePage}
            setPage={setPage}
            total={filteredRows.length}
            {...pagination}
            sortOptions={sortOptions}
          />
        )}
      </section>
      {detailItemPresence.mounted && detailItemPresence.value && (
        <div
          className={`marketing-confirm-overlay${detailItemPresence.closing ? " is-closing" : ""}`}
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) closeExpenseDetails();
          }}
        >
          <div
            className={`marketing-confirm-dialog marketing-expense-detail-dialog${detailItemPresence.closing ? " is-closing" : ""}`}
            role="dialog"
            aria-modal="true"
            aria-labelledby="marketing-expense-detail-title"
          >
            <div className="marketing-expense-detail-header">
              <div className="marketing-expense-detail-title-group">
                <div className="marketing-expense-detail-icon">
                  <Wallet size={20} />
                </div>
                <div>
                  <h2 id="marketing-expense-detail-title">
                    {detailItemPresence.value.item_name || "Purchased Item"}
                  </h2>
                  <p className="marketing-expense-detail-subtitle">
                    {detailItemPresence.value?.category_name || "Uncategorized"} ·{" "}
                    {detailItemPresence.value?.location_name || "Location not set"}
                  </p>
                </div>
              </div>
              <button
                type="button"
                className="marketing-item-edit-icon"
                onClick={closeExpenseDetails}
                aria-label="Close expense details"
                title="Close"
              >
                <X size={16} />
              </button>
            </div>

            <div className="marketing-expense-detail-body">
              <div className="marketing-expense-detail-grid">
                <div className="marketing-expense-detail-cell">
                  <span>Marketing Date</span>
                  <strong>{displayDate(detailItemPresence.value?.purchase_date)}</strong>
                </div>
                <div className="marketing-expense-detail-cell">
                  <span>Expense Date</span>
                  <strong>
                    {displayDate(
                      detailExpense?.expense_date ||
                        detailItemPresence.value.expense_date ||
                        detailItemPresence.value.purchase_date,
                    )}
                  </strong>
                </div>
                <div className="marketing-expense-detail-cell">
                  <span>Planned Quantity</span>
                  <strong>
                    {detailItemPresence.value?.quantity ?? "—"}{" "}
                    {detailItemPresence.value?.unit_name || ""}
                  </strong>
                </div>
                <div className="marketing-expense-detail-cell">
                  <span>Purchased Quantity</span>
                  <strong>
                    {detailItemPresence.value.purchased_quantity ??
                      detailItemPresence.value?.quantity ??
                      "—"}{" "}
                    {detailItemPresence.value.purchased_unit_name ||
                      detailItemPresence.value?.unit_name ||
                      ""}
                  </strong>
                </div>
                {Number(detailItemPresence.value?.approximate_cost) > 0 && (
                  <div className="marketing-expense-detail-cell">
                    <span>Item Cost</span>
                    <strong>
                      ₹{Number(detailItemPresence.value?.approximate_cost).toFixed(2)}
                    </strong>
                  </div>
                )}
                <div className="marketing-expense-detail-cell">
                  <span>Total Expense Cost</span>
                  <strong className="marketing-expense-cost-highlight">
                    ₹
                    {Number(
                      detailExpense?.total_cost ??
                        detailItemPresence.value.expense_total_cost ??
                        detailItemPresence.value.expense_price ??
                        0,
                    ).toFixed(2)}
                  </strong>
                </div>
                <div className="marketing-expense-detail-cell">
                  <span>Payment Mode</span>
                  <strong className="marketing-expense-capitalize">
                    {detailExpense?.expense_type ||
                      detailItemPresence.value.expense_type ||
                      "Cash / Recorded"}
                  </strong>
                </div>
                {detailItemPresence.value?.expense_id && (
                  <div className="marketing-expense-detail-cell">
                    <span>Expense ID</span>
                    <strong>#{detailItemPresence.value?.expense_id}</strong>
                  </div>
                )}
                {(detailExpense?.category ||
                  detailItemPresence.value.expense_category_name ||
                  detailExpense?.item ||
                  detailExpense?.other_item) && (
                  <div className="marketing-expense-detail-cell">
                    <span>Expense Entry</span>
                    <strong>
                      {detailExpense?.category ||
                        detailItemPresence.value.expense_category_name ||
                        detailItemPresence.value.category_name}{" "}
                      ·{" "}
                      {detailExpense?.item ||
                        detailExpense?.other_item ||
                        detailItemPresence.value.expense_item_name ||
                        detailItemPresence.value.expense_other_item ||
                        "Total"}
                    </strong>
                  </div>
                )}
                {(detailItemPresence.value.purchased_by_name || detailExpense?.created_by_name) && (
                  <div className="marketing-expense-detail-cell">
                    <span>Recorded By</span>
                    <strong>
                      {detailItemPresence.value.purchased_by_name || detailExpense?.created_by_name}
                    </strong>
                  </div>
                )}
                {displayDateTime(
                  detailExpense?.created_at || detailItemPresence.value.updated_at,
                ) && (
                  <div className="marketing-expense-detail-cell">
                    <span>Purchased On</span>
                    <strong>
                      {displayDateTime(
                        detailExpense?.created_at || detailItemPresence.value.updated_at,
                      )}
                    </strong>
                  </div>
                )}
              </div>

              {loadingDetailExpense && (
                <div className="marketing-expense-detail-loading">
                  Loading linked expense details…
                </div>
              )}

              {siblingPurchasedItems.length > 1 && (
                <div className="marketing-expense-detail-section">
                  <h3>Items Purchased in This Expense ({siblingPurchasedItems.length})</h3>
                  <ul className="marketing-expense-detail-list">
                    {siblingPurchasedItems.map((sib) => (
                      <li key={sib.id}>
                        <span>{sib.item_name}</span>
                        <strong>
                          {sib.purchased_quantity ?? sib.quantity ?? "—"}{" "}
                          {sib.purchased_unit_name || sib.unit_name || ""}
                        </strong>
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              {(detailExpense?.comment || detailItemPresence.value.expense_comment) && (
                <div className="marketing-expense-detail-section">
                  <h3>Expense Comment / Notes</h3>
                  <div className="marketing-expense-detail-comment">
                    {detailExpense?.comment || detailItemPresence.value.expense_comment}
                  </div>
                </div>
              )}

              {Array.isArray(detailExpense?.shares) && detailExpense.shares.length > 0 && (
                <div className="marketing-expense-detail-section">
                  <h3>Survivor Shares Breakdown</h3>
                  <ul className="marketing-expense-detail-list">
                    {detailExpense.shares.map((share, idx) => (
                      <li key={share.survivorId || idx}>
                        <span>
                          {share.survivorName}{" "}
                          <small className="marketing-expense-share-type">
                            ({share.shareType})
                          </small>
                        </span>
                        <strong>₹{Number(share.amount || 0).toFixed(2)}</strong>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </div>

            <div className="marketing-confirm-actions">
              {(detailExpense?.proof_key || detailItemPresence.value.expense_proof_key) &&
                detailItemPresence.value?.expense_id && (
                  <button
                    type="button"
                    className="primary"
                    onClick={() => openExpenseProof(detailItemPresence.value?.expense_id)}
                  >
                    <Eye size={15} /> View Proof
                  </button>
                )}
              <button type="button" onClick={closeExpenseDetails}>
                Close
              </button>
            </div>
          </div>
        </div>
      )}
      {pendingRemovalPresence.mounted && (
        <div
          className={`marketing-confirm-overlay${pendingRemovalPresence.closing ? " is-closing" : ""}`}
          onMouseDown={(event) => {
            if (event.target === event.currentTarget && !removing) setPendingRemoval(null);
          }}
        >
          <div
            className={`marketing-confirm-dialog${pendingRemovalPresence.closing ? " is-closing" : ""}`}
            role="dialog"
            aria-modal="true"
            aria-labelledby="marketing-confirm-title"
            aria-describedby="marketing-confirm-description"
          >
            <div className="marketing-confirm-icon">
              <Trash2 size={22} />
            </div>
            <h2 id="marketing-confirm-title">Permanently delete item?</h2>
            <p id="marketing-confirm-description">
              Are you sure you want to permanently delete{" "}
              <strong>{pendingRemovalPresence.value?.item_name || "this item"}</strong> from the
              marketing list? This cannot be undone. Purchased items cannot be deleted.
            </p>
            <div className="marketing-confirm-actions">
              <button type="button" onClick={() => setPendingRemoval(null)} disabled={removing}>
                Cancel
              </button>
              <button
                type="button"
                className="marketing-confirm-delete"
                onClick={remove}
                disabled={removing}
              >
                {removing ? "Deleting…" : "Confirm delete"}
              </button>
            </div>
          </div>
        </div>
      )}
      {bulkRemovalPresence.mounted && (
        <div
          className={`marketing-confirm-overlay${bulkRemovalPresence.closing ? " is-closing" : ""}`}
          onMouseDown={(event) => {
            if (event.target === event.currentTarget && !removingBulk) {
              setPendingBulkRemoval(false);
            }
          }}
        >
          <div
            className={`marketing-confirm-dialog${bulkRemovalPresence.closing ? " is-closing" : ""}`}
            role="dialog"
            aria-modal="true"
            aria-labelledby="marketing-bulk-remove-title"
            aria-describedby="marketing-bulk-remove-description"
          >
            <div className="marketing-confirm-icon">
              <Trash2 size={22} />
            </div>
            <h2 id="marketing-bulk-remove-title">Remove all selected items?</h2>
            <p id="marketing-bulk-remove-description">
              Are you sure you want to permanently delete{" "}
              <strong>{selectedPendingRows.length}</strong> selected{" "}
              {selectedPendingRows.length === 1 ? "item" : "items"} from the marketing list? This
              cannot be undone.
            </p>
            {selectedPendingRows.length > 0 && (
              <div className="marketing-change-date-items-preview">
                <span className="marketing-preview-label">Selected items:</span>
                <span className="marketing-preview-list">
                  {selectedPendingRows.map((r) => r.item_name).join(", ")}
                </span>
              </div>
            )}
            <div className="marketing-confirm-actions">
              <button
                type="button"
                onClick={() => setPendingBulkRemoval(false)}
                disabled={removingBulk}
              >
                Cancel
              </button>
              <button
                type="button"
                className="marketing-confirm-delete"
                onClick={confirmBulkRemove}
                disabled={removingBulk}
              >
                {removingBulk ? "Removing…" : "Remove All"}
              </button>
            </div>
          </div>
        </div>
      )}
      {changeDatePresence.mounted && (
        <div
          className={`marketing-confirm-overlay${changeDatePresence.closing ? " is-closing" : ""}`}
          onMouseDown={(event) => {
            if (event.target === event.currentTarget && !changingDate) {
              setChangeDateModalOpen(false);
            }
          }}
        >
          <div
            className={`marketing-confirm-dialog marketing-change-date-dialog${changeDatePresence.closing ? " is-closing" : ""}`}
            role="dialog"
            aria-modal="true"
            aria-labelledby="marketing-change-date-title"
          >
            <div className="marketing-confirm-icon marketing-change-date-icon">
              <Calendar size={22} />
            </div>
            <h2 id="marketing-change-date-title">Change Purchase Date</h2>
            <p>
              Move <strong>{selectedPendingRows.length}</strong> selected{" "}
              {selectedPendingRows.length === 1 ? "item" : "items"} to another date.
            </p>
            {selectedPendingRows.length > 0 && (
              <div className="marketing-change-date-items-preview">
                <span className="marketing-preview-label">Selected items:</span>
                <span className="marketing-preview-list">
                  {selectedPendingRows.map((r) => r.item_name).join(", ")}
                </span>
              </div>
            )}
            <label className="marketing-change-date-field">
              <span>
                Select new date <RequiredStar />
              </span>
              <input
                type="date"
                required
                value={targetDate}
                onChange={(e) => setTargetDate(e.target.value)}
                disabled={changingDate}
              />
              {targetDate && isOneWeekOldOrOlder(targetDate) && (
                <small style={{ color: "var(--danger, #dc2626)" }}>
                  Cannot move items to a date that is 1 week old or older.
                </small>
              )}
            </label>
            <div className="marketing-confirm-actions">
              <button
                type="button"
                onClick={() => setChangeDateModalOpen(false)}
                disabled={changingDate}
              >
                Cancel
              </button>
              <button
                type="button"
                className="primary"
                onClick={confirmChangeDate}
                disabled={changingDate || !targetDate || isOneWeekOldOrOlder(targetDate)}
              >
                {changingDate ? "Moving items…" : "Change Date"}
              </button>
            </div>
          </div>
        </div>
      )}
      {weeklyAuditPresence.mounted && (
        <div
          className={`marketing-confirm-overlay${weeklyAuditPresence.closing ? " is-closing" : ""}`}
          onMouseDown={(event) => {
            if (event.target === event.currentTarget && !auditBusyId) {
              setWeeklyAuditOpen(false);
            }
          }}
        >
          <div
            className={`marketing-confirm-dialog marketing-weekly-audit-dialog${weeklyAuditPresence.closing ? " is-closing" : ""}`}
            role="dialog"
            aria-modal="true"
            aria-labelledby="marketing-weekly-audit-title"
          >
            <div className="marketing-weekly-audit-header">
              <div>
                <h2 id="marketing-weekly-audit-title">Weekly Duplicate & Over-Order Check</h2>
                <p className="muted" style={{ margin: "4px 0 0" }}>
                  Sunday–Saturday: <strong>{displayDate(weeklyAudit.weekStart)}</strong> to{" "}
                  <strong>{displayDate(weeklyAudit.weekEnd)}</strong>
                </p>
              </div>
              <button
                type="button"
                className="secondary"
                onClick={() => setWeeklyAuditOpen(false)}
                style={{ padding: "6px 10px" }}
              >
                Close
              </button>
            </div>

            {weeklyAudit.alerts.length === 0 ? (
              <div className="empty-card" style={{ margin: "14px 0" }}>
                No duplicate or over-ordered items found for this week.
              </div>
            ) : (
              <div className="marketing-weekly-audit-list">
                {weeklyAudit.alerts.map((alert) => (
                  <div className="marketing-weekly-audit-group" key={alert.key}>
                    <div className="marketing-weekly-audit-group-head">
                      <strong>{alert.itemName}</strong>
                      <div className="marketing-weekly-audit-badges">
                        {alert.isDuplicate && (
                          <span className="marketing-audit-badge duplicate">
                            Duplicate ({alert.entries.length}x)
                          </span>
                        )}
                        {alert.isOverOrder && (
                          <span className="marketing-audit-badge over-order">
                            Over-Order (+{alert.excessPct}% vs {alert.usualWeeklyQty}{" "}
                            {alert.unitName}/wk)
                          </span>
                        )}
                        <button
                          type="button"
                          className="secondary marketing-audit-accept-btn"
                          disabled={auditBusyId === `accept:${alert.key}`}
                          onClick={() => void handleAcceptWeeklyAlert(alert)}
                          title="Accept this duplicate/over-order so it will not be shown again for this week"
                        >
                          <Check size={13} /> Accept
                        </button>
                      </div>
                    </div>
                    <div className="marketing-weekly-audit-sub">
                      Week total:{" "}
                      <strong>
                        {alert.weekTotalQty} {alert.unitName}
                      </strong>
                      {alert.usualWeeklyQty > 0
                        ? ` · Usual weekly avg: ${alert.usualWeeklyQty} ${alert.unitName}`
                        : ""}
                    </div>
                    <div className="marketing-weekly-audit-entries">
                      {alert.entries.map((entry) => {
                        const isPending = entry.status === "pending";
                        const busy = auditBusyId === String(entry.id);
                        return (
                          <div className="marketing-weekly-audit-row" key={entry.id}>
                            <div className="marketing-weekly-audit-meta">
                              <span>{displayDate(entry.purchase_date)}</span>
                              <span className="muted">
                                {entry.location_name || "No location"} ·{" "}
                                {isPending ? "Pending" : "Purchased"}
                              </span>
                            </div>
                            {isPending ? (
                              <div className="marketing-weekly-audit-controls">
                                <input
                                  type="number"
                                  min="0"
                                  step="any"
                                  value={
                                    weeklyQtyEdits[String(entry.id)] ??
                                    formatQuantityInputValue(entry.quantity)
                                  }
                                  onChange={(e) =>
                                    setWeeklyQtyEdits((prev) => ({
                                      ...prev,
                                      [String(entry.id)]: e.target.value,
                                    }))
                                  }
                                  disabled={busy}
                                  aria-label={`Quantity for ${entry.item_name}`}
                                />
                                <span className="muted" style={{ fontSize: "12px" }}>
                                  {entry.unit_name || ""}
                                </span>
                                <button
                                  type="button"
                                  className="secondary"
                                  disabled={busy}
                                  onClick={() => void handleAuditQtySave(entry)}
                                  title="Save quantity"
                                  style={{ padding: "6px 9px" }}
                                >
                                  <Check size={14} /> Save
                                </button>
                                <button
                                  type="button"
                                  className="marketing-item-remove-icon"
                                  disabled={busy || isProtectedForEditor(entry)}
                                  onClick={() => void handleAuditRemove(entry)}
                                  title={
                                    isProtectedForEditor(entry)
                                      ? "Editors cannot remove items created by an Admin or Manager"
                                      : "Remove item"
                                  }
                                  aria-label={`Remove ${entry.item_name}`}
                                >
                                  <Trash2 size={15} />
                                </button>
                              </div>
                            ) : (
                              <div className="marketing-weekly-audit-controls">
                                <span>
                                  {entry.purchased_quantity || entry.quantity}{" "}
                                  {entry.purchased_unit_name || entry.unit_name || ""}
                                </span>
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
      <Modal
        open={Boolean(purchasedEditRow)}
        title={
          purchasedEditRow ? (
            <div className="marketing-edit-heading-wrap">
              <span>{`Edit Purchased Item — ${purchasedEditRow.item_name || ""}`}</span>
              {(purchasedEditRow.purchase_date || purchasedEditRow.location_name) && (
                <div className="marketing-edit-meta-badges">
                  {purchasedEditRow.purchase_date ? (
                    <span className="marketing-edit-meta-badge">
                      <Calendar size={12} />
                      <span>{displayDate(purchasedEditRow.purchase_date)}</span>
                    </span>
                  ) : null}
                  {purchasedEditRow.location_name ? (
                    <span className="marketing-edit-meta-badge">
                      <MapPin size={12} />
                      <span>{purchasedEditRow.location_name}</span>
                    </span>
                  ) : null}
                </div>
              )}
            </div>
          ) : (
            "Edit Purchased Item"
          )
        }
        onClose={closePurchasedEdit}
        footer={
          <>
            <button
              type="button"
              className="secondary"
              disabled={savingPurchasedEdit}
              onClick={closePurchasedEdit}
            >
              Cancel
            </button>
            <button
              type="submit"
              form="marketing-purchased-edit-form"
              className="primary"
              disabled={savingPurchasedEdit}
            >
              {savingPurchasedEdit ? "Saving…" : "Save"}
            </button>
          </>
        }
      >
        {purchasedEditRow ? (
          <form
            id="marketing-purchased-edit-form"
            onSubmit={submitPurchasedEdit}
            className="form-grid"
          >
            <p className="muted" style={{ gridColumn: "1 / -1", margin: 0, fontSize: "13px" }}>
              Category: <strong>{purchasedEditRow.category_name || "Uncategorized"}</strong>
            </p>
            <label>
              Quantity
              <input
                type="number"
                step="0.001"
                min="0"
                value={purchasedEditForm.quantity}
                onChange={(e) => setPurchasedEditForm((f) => ({ ...f, quantity: e.target.value }))}
                disabled={savingPurchasedEdit}
              />
            </label>
            <label>
              Unit
              <select
                value={purchasedEditForm.unitId}
                onChange={(e) => setPurchasedEditForm((f) => ({ ...f, unitId: e.target.value }))}
                disabled={savingPurchasedEdit}
              >
                <option value="">Select unit</option>
                {units.map((u) => (
                  <option key={u.id} value={u.id}>
                    {u.name}
                  </option>
                ))}
              </select>
            </label>
            <label style={{ gridColumn: "1 / -1" }}>
              Price (₹)
              <input
                type="number"
                step="0.01"
                min="0"
                value={purchasedEditForm.approximateCost}
                onChange={(e) =>
                  setPurchasedEditForm((f) => ({ ...f, approximateCost: e.target.value }))
                }
                disabled={savingPurchasedEdit}
              />
            </label>
          </form>
        ) : null}
      </Modal>
      <Modal
        open={purchaseValidationIssues.length > 0}
        title="Missing item details"
        onClose={() => {
          if (!savingPurchaseIssues) {
            setPurchaseValidationIssues([]);
            setPurchaseIssuesError("");
          }
        }}
        footer={
          <>
            <button
              type="button"
              className="secondary"
              disabled={savingPurchaseIssues}
              onClick={() => {
                setPurchaseValidationIssues([]);
                setPurchaseIssuesError("");
              }}
            >
              Cancel
            </button>
            <button
              type="button"
              className="primary"
              disabled={savingPurchaseIssues}
              onClick={() => void saveAndProceedPurchase()}
            >
              {savingPurchaseIssues ? "Saving…" : "Save & Purchase"}
            </button>
          </>
        }
      >
        <p style={{ marginTop: 0, fontSize: "0.88rem" }}>
          Enter missing <strong>quantity</strong>, <strong>unit</strong>, and <strong>price</strong>{" "}
          below to save and continue to purchase:
        </p>
        {purchaseIssuesError ? (
          <div
            className="notice error-notice"
            style={{ marginBottom: "10px", fontSize: "0.84rem" }}
          >
            {purchaseIssuesError}
          </div>
        ) : null}
        <div style={{ display: "grid", gap: "10px" }}>
          {purchaseValidationIssues.map((issue) => (
            <div
              key={issue.id}
              style={{
                padding: "10px",
                borderRadius: "9px",
                border: "1px solid var(--line)",
                background: "var(--soft)",
                display: "grid",
                gap: "8px",
              }}
            >
              <div
                style={{
                  display: "flex",
                  justifyContent: "space-between",
                  gap: "8px",
                  flexWrap: "wrap",
                }}
              >
                <strong>{issue.name}</strong>
                <small style={{ color: "var(--danger, #dc2626)", fontWeight: 600 }}>
                  Missing: {issue.missing.join(", ")}
                </small>
              </div>
              <div
                style={{
                  display: "grid",
                  gridTemplateColumns: "repeat(auto-fit, minmax(110px, 1fr))",
                  gap: "8px",
                }}
              >
                <label style={{ display: "grid", gap: "3px", fontSize: "0.78rem" }}>
                  <span>Quantity *</span>
                  <input
                    type="number"
                    min="0"
                    step="any"
                    value={issue.quantity}
                    placeholder="Qty"
                    disabled={savingPurchaseIssues}
                    onChange={(e) => updatePurchaseIssueField(issue.id, "quantity", e.target.value)}
                    style={
                      issue.missing.includes("quantity")
                        ? { borderColor: "var(--danger, #dc2626)" }
                        : undefined
                    }
                  />
                </label>
                <label style={{ display: "grid", gap: "3px", fontSize: "0.78rem" }}>
                  <span>Unit *</span>
                  <select
                    value={issue.unitId}
                    disabled={savingPurchaseIssues}
                    onChange={(e) => updatePurchaseIssueField(issue.id, "unitId", e.target.value)}
                    style={
                      issue.missing.includes("unit")
                        ? { borderColor: "var(--danger, #dc2626)" }
                        : undefined
                    }
                  >
                    <option value="">Select unit</option>
                    {units.map((u) => (
                      <option key={u.id} value={String(u.id)}>
                        {u.name}
                      </option>
                    ))}
                  </select>
                </label>
                <label style={{ display: "grid", gap: "3px", fontSize: "0.78rem" }}>
                  <span>Price (₹) *</span>
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    value={issue.approximateCost}
                    placeholder="₹0.00"
                    disabled={savingPurchaseIssues}
                    onChange={(e) =>
                      updatePurchaseIssueField(issue.id, "approximateCost", e.target.value)
                    }
                    style={
                      issue.missing.includes("price")
                        ? { borderColor: "var(--danger, #dc2626)" }
                        : undefined
                    }
                  />
                </label>
              </div>
            </div>
          ))}
        </div>
      </Modal>
      <ProofViewer
        expenseId={proofViewerExpenseId}
        url={proofViewerUrl}
        title={proofViewerExpenseId ? `Expense #${proofViewerExpenseId} Proof` : "Expense proof"}
        fileName={
          proofViewerExpenseId ? `expense-proof-${proofViewerExpenseId}.pdf` : "expense-proof.pdf"
        }
        onClose={() => {
          setProofViewerExpenseId(null);
          setProofViewerUrl("");
        }}
      />

      {weekdaysModalOpen && activeLocationObj ? (
        <Modal
          open={Boolean(weekdaysModalOpen && activeLocationObj)}
          title="Marketing Weekdays"
          onClose={() => !savingWeekdays && setWeekdaysModalOpen(false)}
        >
          <div className="marketing-weekdays-modal-body">
            <div className="marketing-weekdays-modal-loc">
              <strong>{activeLocationObj.name}</strong>
              <span className="marketing-weekdays-summary">
                {draftWeekdays.length
                  ? formatMarketingWeekdays(draftWeekdays)
                  : "No weekdays selected"}
              </span>
            </div>
            <div
              className="marketing-weekdays-modal-grid"
              role="group"
              aria-label="Select marketing weekdays"
            >
              {WEEKDAY_OPTIONS.map((opt) => {
                const active = draftWeekdays.includes(opt.value);
                return (
                  <button
                    key={opt.value}
                    type="button"
                    disabled={savingWeekdays}
                    aria-pressed={active}
                    className={`marketing-weekday-modal-option${active ? " is-active" : ""}`}
                    onClick={() => toggleDraftWeekday(opt.value)}
                  >
                    <span>{opt.label}</span>
                    {active ? <Check size={14} /> : null}
                  </button>
                );
              })}
            </div>
            <div className="marketing-weekdays-modal-actions">
              <button
                type="button"
                className="ghost-button"
                disabled={savingWeekdays || !draftWeekdays.length}
                onClick={() => setDraftWeekdays([])}
              >
                Clear
              </button>
              <div style={{ display: "flex", gap: "8px" }}>
                <button
                  type="button"
                  className="ghost-button"
                  disabled={savingWeekdays}
                  onClick={() => setWeekdaysModalOpen(false)}
                >
                  Cancel
                </button>
                <button
                  type="button"
                  className="primary-button"
                  disabled={savingWeekdays}
                  onClick={() => void handleSaveMarketingWeekdays()}
                >
                  {savingWeekdays ? "Saving…" : "Save Weekdays"}
                </button>
              </div>
            </div>
          </div>
        </Modal>
      ) : null}
    </div>
  );
}
