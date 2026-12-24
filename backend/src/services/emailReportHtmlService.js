/**
 * @file backend/src/services/emailReportHtmlService.js
 * @description Builds self-contained, offline interactive HTML attachments for all scheduled and on-demand email reports using buildInteractiveHtmlReport.
 * @exports buildDashboardEmailHtml, buildPeriodEmailHtml, buildScheduledReportHtml, buildExpenseReportHtml
 */

import { buildInteractiveHtmlReport } from "./interactiveTableHtmlService.js";

function inr(v) {
  const n = Number(v || 0);
  return `₹${n.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

function humanizeKey(key) {
  return String(key || "")
    .replace(/_/g, " ")
    .replace(/([a-z])([A-Z])/g, "$1 $2")
    .replace(/\b\w/g, (m) => m.toUpperCase());
}

function isNumericKey(text) {
  return /amount|total|cost|qty|quantity|count|price|share|percent|value|spend/i.test(
    String(text || ""),
  );
}

function deriveBarsFromRows(rows, labelKey, valueKey, title, limit = 10) {
  if (!Array.isArray(rows) || !rows.length || !labelKey || !valueKey) return null;
  const map = new Map();
  for (const r of rows) {
    const lbl = String(r?.[labelKey] ?? "").trim() || "Other";
    const val = Number(String(r?.[valueKey] ?? "").replace(/[₹,\s]/g, "")) || 0;
    if (val > 0) map.set(lbl, (map.get(lbl) || 0) + val);
  }
  const items = [...map.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, limit)
    .map(([lbl, val]) => ({ label: lbl, value: val, display: inr(val) }));
  return items.length ? { title, items } : null;
}

export function buildDashboardEmailHtml(dashboard = {}) {
  const periods = dashboard?.periods || {};
  const breakdowns = dashboard?.breakdowns || {};
  const generatedDate = String(dashboard?.generatedAt || "").slice(0, 10);

  const periodMeta = [
    { key: "daily", label: "Daily (Last 7 Days)", bdKey: "dailyCategory" },
    { key: "weekly", label: "Weekly (Last 4 Weeks)", bdKey: "weeklyCategory" },
    { key: "monthly", label: "Monthly (Last 3 Months)", bdKey: "monthlyCategory" },
    { key: "yearly", label: "Yearly (Last 2 Years)", bdKey: "yearlyCategory" },
  ];

  const kpis = periodMeta.map((p) => {
    const arr = Array.isArray(periods[p.key]) ? periods[p.key] : [];
    const total = arr.reduce((acc, r) => acc + Number(r?.total || 0), 0);
    return { label: p.label, value: inr(total) };
  });

  const bars = [];
  for (const p of periodMeta.slice(0, 2)) {
    const arr = Array.isArray(periods[p.key]) ? periods[p.key] : [];
    if (arr.length) {
      bars.push({
        title: p.label,
        items: arr.map((r) => ({
          label: String(r.label || ""),
          value: Number(r.total || 0),
          display: inr(r.total || 0),
        })),
      });
    }
  }

  const sections = periodMeta.map((p) => {
    const rows = (Array.isArray(breakdowns[p.bdKey]) ? breakdowns[p.bdKey] : []).map((r) => ({
      period: String(r.label || ""),
      category: String(r.name || "Unknown"),
      total: Number(r.total || 0),
    }));
    return {
      id: p.key,
      label: p.label,
      columns: [
        { key: "period", label: "Period", align: "left" },
        { key: "category", label: "Category", align: "left" },
        { key: "total", label: "Total", align: "right" },
      ],
      rows,
      filterKey: "category",
      filterLabel: "Categories",
      sumKey: "total",
      emptyText: "No data for this period.",
    };
  });

  return buildInteractiveHtmlReport({
    title: `Expense Dashboard Overview`,
    subtitle: generatedDate ? `As of ${generatedDate}` : "",
    storageKey: "email-dashboard-theme",
    kpis,
    bars,
    sections,
  });
}

export function buildPeriodEmailHtml(period, report = {}) {
  const labels = {
    daily: {
      title: "7-Day Expense Report",
      summaryKey: "dailySummary",
      summaryLabel: "Daily Summary",
    },
    weekly: {
      title: "4-Week Expense Report",
      summaryKey: "weeklySummary",
      summaryLabel: "Weekly Summary",
    },
    monthly: {
      title: "3-Month Expense Report",
      summaryKey: "monthlySummary",
      summaryLabel: "Monthly Summary",
    },
    yearly: {
      title: "2-Year Expense Report",
      summaryKey: "yearlySummary",
      summaryLabel: "Yearly Summary",
    },
  };
  const meta = labels[period] || labels.daily;
  const summaryRows = Array.isArray(report[meta.summaryKey]) ? report[meta.summaryKey] : [];
  const survivorRows = Array.isArray(report.survivorSummary) ? report.survivorSummary : [];
  const dumpRows = Array.isArray(report.dump) ? report.dump : [];

  const totalSpend = dumpRows.reduce((acc, r) => acc + Number(r?.price || r?.totalCost || 0), 0);
  const linkedProofs = dumpRows.filter((r) => Boolean(r?.proofUrl)).length;

  const summaryCols = summaryRows.length
    ? Object.keys(summaryRows[0]).map((k) => ({
        key: k,
        label: humanizeKey(k),
        align: isNumericKey(k) ? "right" : "left",
      }))
    : [{ key: "label", label: "Period", align: "left" }];

  const survivorCols = survivorRows.length
    ? Object.keys(survivorRows[0]).map((k) => ({
        key: k,
        label: humanizeKey(k),
        align: isNumericKey(k) ? "right" : "left",
      }))
    : [{ key: "survivor", label: "Survivor", align: "left" }];

  const detailRows = dumpRows.map((r) => ({
    date: r.date || "",
    expenseId: r.expenseId ?? "",
    category: r.category || "—",
    item: r.item || "—",
    survivor: r.survivor || "—",
    price: Number(r.price || 0),
    totalCost: Number(r.totalCost || 0),
    comment: r.comment || "—",
    proof_url: r.proofUrl || "",
  }));

  const bars = [];
  const catBar = deriveBarsFromRows(detailRows, "category", "price", "Spend by Category", 10);
  if (catBar) bars.push(catBar);
  const survBar = deriveBarsFromRows(detailRows, "survivor", "price", "Spend by Survivor", 10);
  if (survBar) bars.push(survBar);

  return buildInteractiveHtmlReport({
    title: meta.title,
    subtitle: String(report.generatedAt || "").slice(0, 10),
    storageKey: `email-${period}-theme`,
    kpis: [
      { label: "Total Spend", value: inr(totalSpend) },
      { label: "Detail Rows", value: String(detailRows.length) },
      { label: "Periods", value: String(summaryRows.length) },
      { label: "Survivors", value: String(survivorRows.length) },
      { label: "Linked Proofs", value: String(linkedProofs) },
    ],
    bars,
    sections: [
      {
        id: "summary",
        label: meta.summaryLabel,
        columns: summaryCols,
        rows: summaryRows,
        emptyText: "No summary rows.",
      },
      {
        id: "survivors",
        label: "Survivor Summary",
        columns: survivorCols,
        rows: survivorRows,
        filterKey: survivorCols.find((c) => /survivor/i.test(c.key))?.key || "",
        filterLabel: "Survivors",
        emptyText: "No survivor rows.",
      },
      {
        id: "details",
        label: "Expense Details",
        columns: [
          { key: "date", label: "Date", align: "left" },
          { key: "expenseId", label: "ID", align: "right" },
          { key: "category", label: "Category", align: "left" },
          { key: "item", label: "Item", align: "left" },
          { key: "survivor", label: "Survivor", align: "left" },
          { key: "price", label: "Share Price", align: "right" },
          { key: "totalCost", label: "Total Cost", align: "right" },
          { key: "comment", label: "Comment", align: "left" },
          { key: "proof_url", label: "Proof", align: "left" },
        ],
        rows: detailRows,
        filterKey: "category",
        filterLabel: "Categories",
        sumKey: "price",
        emptyText: "No expense details.",
      },
    ],
  });
}

export function buildScheduledReportHtml({ summary = {}, raw = [], generatedAt = "" } = {}) {
  const sumRows = Array.isArray(summary?.rows) ? summary.rows : [];
  const rawRows = Array.isArray(raw) ? raw : [];
  const sumCols = (
    Array.isArray(summary?.columns) && summary.columns.length
      ? summary.columns
      : sumRows.length
        ? Object.keys(sumRows[0])
        : []
  ).map((c) => {
    const key = typeof c === "string" ? c : String(c?.key ?? c?.field ?? c?.label ?? "");
    const label = typeof c === "string" ? humanizeKey(c) : String(c?.label ?? humanizeKey(key));
    return { key, label, align: isNumericKey(`${key} ${label}`) ? "right" : "left" };
  });

  const rawCols = (rawRows.length ? Object.keys(rawRows[0]) : [])
    .filter((k) => k !== "proof_key" && k !== "proofKey" && k !== "has_proof")
    .map((k) => ({
      key: k,
      label: k === "proof_url" ? "Proof" : humanizeKey(k),
      align: isNumericKey(k) ? "right" : "left",
    }));

  const cleanedRaw = rawRows.map((r) => {
    const copy = { ...r };
    if (copy.proof_url == null && copy.proofUrl) copy.proof_url = copy.proofUrl;
    return copy;
  });

  const rawSumKey =
    rawCols.find((c) => /share_price|total_cost|price|amount|total|cost/i.test(c.key))?.key || "";
  const rawCatKey = rawCols.find((c) => /category/i.test(c.key))?.key || "";
  const rawSurvKey = rawCols.find((c) => /survivor/i.test(c.key))?.key || "";
  const totalSpend = rawSumKey
    ? cleanedRaw.reduce(
        (acc, r) => acc + (Number(String(r?.[rawSumKey] ?? "").replace(/[₹,\s]/g, "")) || 0),
        0,
      )
    : 0;
  const linkedProofs = cleanedRaw.filter((r) =>
    /^https?:\/\//i.test(String(r?.proof_url || "").trim()),
  ).length;

  const bars = [];
  const catBar = deriveBarsFromRows(cleanedRaw, rawCatKey, rawSumKey, "Spend by Category", 10);
  if (catBar) bars.push(catBar);
  const survBar = deriveBarsFromRows(cleanedRaw, rawSurvKey, rawSumKey, "Spend by Survivor", 10);
  if (survBar) bars.push(survBar);

  const sections = [];
  if (sumRows.length && sumCols.length) {
    sections.push({
      id: "summary",
      label: "Summary",
      columns: sumCols,
      rows: sumRows,
      sumKey: sumCols.find((c) => /total|cost|amount|spend/i.test(c.key))?.key || "",
      emptyText: "No summary rows.",
    });
  }
  sections.push({
    id: "raw",
    label: "Raw Expenses",
    columns: rawCols.length ? rawCols : [{ key: "item", label: "Item", align: "left" }],
    rows: cleanedRaw,
    filterKey: rawCatKey || rawSurvKey,
    filterLabel: rawCatKey ? "Categories" : "Survivors",
    sumKey: rawSumKey,
    emptyText: "No detailed rows.",
  });

  return buildInteractiveHtmlReport({
    title: String(summary?.title || "Scheduled Expense Report"),
    subtitle: [
      summary?.rangeLabel,
      summary?.filterSummaryText,
      String(generatedAt || "").slice(0, 10),
    ]
      .filter(Boolean)
      .join(" · "),
    storageKey: "scheduled-report-theme",
    kpis: [
      { label: "Total Spend", value: inr(totalSpend) },
      { label: "Raw Expenses", value: String(cleanedRaw.length) },
      ...(sumRows.length ? [{ label: "Summary Rows", value: String(sumRows.length) }] : []),
      { label: "Linked Proofs", value: String(linkedProofs) },
    ],
    bars,
    sections,
  });
}

export function buildExpenseReportHtml(report = {}, config = {}) {
  const cols = (Array.isArray(report.columns) ? report.columns : []).map((c) => ({
    key: String(c.key ?? c),
    label: String(c.label ?? c.key ?? c),
    align: isNumericKey(String(c.key ?? c.label ?? "")) ? "right" : "left",
  }));
  const rawCols = (Array.isArray(report.rawColumns) ? report.rawColumns : []).map((c) => ({
    key: String(c.key ?? c),
    label: String(c.label ?? c.key ?? c),
    align: isNumericKey(String(c.key ?? c.label ?? "")) ? "right" : "left",
  }));
  const rows = Array.isArray(report.rows) ? report.rows : [];
  const rawRows = Array.isArray(report.rawRows) ? report.rawRows : [];
  const sumKey = cols.find((c) => /total|cost|amount/i.test(c.key))?.key || "";
  const rawSumKey = rawCols.find((c) => /total|cost|amount/i.test(c.key))?.key || "";
  const totalVal =
    report.total != null
      ? Number(report.total)
      : sumKey
        ? rows.reduce(
            (acc, r) => acc + (Number(String(r[sumKey] ?? "").replace(/[₹,\s]/g, "")) || 0),
            0,
          )
        : null;

  const bars = [];
  const labelCol =
    cols.find(
      (c) =>
        !/total|cost|amount|qty|quantity|count|price|share|percent|proof/i.test(c.key) &&
        !/id$/i.test(c.key),
    ) || cols[0];
  if (rows.length && sumKey && labelCol && labelCol.key !== sumKey) {
    const b = deriveBarsFromRows(rows, labelCol.key, sumKey, `Spend by ${labelCol.label}`, 12);
    if (b) bars.push(b);
  }
  const rawCatCol = rawCols.find((c) => /category/i.test(c.key));
  if (rawRows.length && rawSumKey && rawCatCol && rawRows !== rows) {
    const b = deriveBarsFromRows(rawRows, rawCatCol.key, rawSumKey, "Category Breakdown", 10);
    if (b && (!bars.length || bars[0].title !== `Spend by ${rawCatCol.label}`)) bars.push(b);
  }

  const sections = [];
  if (rows.length && cols.length) {
    sections.push({
      id: "summary",
      label: rawRows.length && rawRows !== rows ? "Grouped Summary" : "Report Data",
      columns: cols,
      rows,
      sumKey,
      emptyText: "No report rows found.",
    });
  }
  if (rawRows.length && rawCols.length && rawRows !== rows) {
    sections.push({
      id: "details",
      label: "Expense Details",
      columns: rawCols,
      rows: rawRows,
      filterKey: rawCols.find((c) => /category/i.test(c.key))?.key || "",
      filterLabel: "Categories",
      sumKey: rawSumKey,
      emptyText: "No detailed rows found.",
    });
  }
  if (!sections.length) {
    sections.push({
      id: "summary",
      label: "Report Data",
      columns: cols,
      rows,
      emptyText: "No data matched your filters.",
    });
  }

  return buildInteractiveHtmlReport({
    title: String(config.title || "Expense Report"),
    subtitle: String(report.periodLabel || ""),
    storageKey: "expense-report-theme",
    kpis: [
      { label: "Total Rows", value: String(rawRows.length || rows.length) },
      ...(totalVal != null && Number.isFinite(totalVal)
        ? [{ label: "Total Amount", value: inr(totalVal) }]
        : []),
      ...(report.periodLabel ? [{ label: "Period", value: String(report.periodLabel) }] : []),
    ],
    bars,
    sections,
  });
}
