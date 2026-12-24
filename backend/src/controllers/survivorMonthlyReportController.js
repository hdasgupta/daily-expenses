/**
 * @file backend/src/controllers/survivorMonthlyReportController.js
 * @description Express request controller for Survivor Monthly Report Controller.
 * @exports getMonthlyReport, exportMonthlyReportPdf, exportMonthlyReportHtml
 */

import { getSurvivorMonthlyReport } from "../services/survivorMonthlyReportService.js";
import { buildSurvivorMonthlyReportPdf } from "../services/survivorMonthlyReportPdfService.js";
import { buildInteractiveHtmlReport } from "../services/interactiveTableHtmlService.js";

export async function getMonthlyReport(req, res) {
  res.set("Cache-Control", "private, no-cache");
  res.json(
    await getSurvivorMonthlyReport({
      month: req.query.month,
      locationId: req.query.locationId,
    }),
  );
}

export async function exportMonthlyReportPdf(req, res) {
  const month = req.body?.month || req.query?.month || "";
  const locationId = req.body?.locationId ?? req.query?.locationId ?? "";
  const report = await getSurvivorMonthlyReport({ month, locationId });
  const pdfBuffer = await buildSurvivorMonthlyReportPdf(report);
  res.setHeader("Content-Type", "application/pdf");
  res.setHeader(
    "Content-Disposition",
    `attachment; filename="survivor-monthly-report-${report.month}.pdf"`,
  );
  res.send(pdfBuffer);
}

export async function exportMonthlyReportHtml(req, res) {
  const month = req.body?.month || req.query?.month || "";
  const locationId = req.body?.locationId ?? req.query?.locationId ?? "";
  const report = await getSurvivorMonthlyReport({ month, locationId });
  const inr = (v) =>
    `₹${Number(v || 0).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  const survivors = Array.isArray(report.survivors) ? report.survivors : [];
  const matrixCats = Array.isArray(report.matrix?.categories) ? report.matrix.categories : [];
  const topRecipes = Array.isArray(report.meals?.topRecipes) ? report.meals.topRecipes : [];

  const survivorCols = [
    { key: "survivorName", label: "Survivor" },
    { key: "expenseCount", label: "Expenses", align: "right" },
    { key: "totalAmountFmt", label: "Total Spend", align: "right" },
    ...matrixCats.slice(0, 12).map((cat) => ({ key: `cat_${cat}`, label: cat, align: "right" })),
  ];
  const survivorRows = survivors.map((sv) => {
    const byCat = sv.categoryTotals || sv.byCategory || {};
    const row = {
      survivorName: sv.survivorName || sv.name || "—",
      expenseCount: Number(sv.expenseCount || 0),
      totalAmount: Number(sv.totalAmount || sv.total || 0),
      totalAmountFmt: inr(sv.totalAmount || sv.total || 0),
    };
    const details = [
      { label: "Survivor", value: row.survivorName },
      { label: "Expenses", value: row.expenseCount },
      { label: "Total Spend", value: row.totalAmountFmt },
    ];
    matrixCats.forEach((cat) => {
      const val = Number(byCat[cat] || 0);
      row[`cat_${cat}`] = val ? inr(val) : "—";
      if (val) details.push({ label: cat, value: inr(val) });
    });
    row._details = details;
    return row;
  });

  const catTotals = report.matrix?.columnTotals || {};
  const catRows = matrixCats.map((cat) => ({
    category: cat,
    total: Number(catTotals[cat] || 0),
    totalFmt: inr(catTotals[cat] || 0),
    share:
      report.totalSpend > 0
        ? `${((Number(catTotals[cat] || 0) / Number(report.totalSpend)) * 100).toFixed(1)}%`
        : "0.0%",
  }));

  const recipeRows = topRecipes.map((r) => ({
    name: r.recipeName || r.name || "Recipe",
    count: Number(r.count || r.times || 0),
    servings: Number(r.totalServings || r.servings || 0),
  }));

  const html = buildInteractiveHtmlReport({
    title: `Survivor Monthly Report – ${report.monthLabel || report.month}`,
    subtitle: report.locationName || "All Locations",
    storageKey: "survivor-monthly-theme",
    kpis: [
      { label: "Total Spend", value: inr(report.totalSpend) },
      { label: "Survivors", value: String(report.survivorCount || survivors.length) },
      { label: "Categories", value: String(matrixCats.length) },
      { label: "Planned Days", value: String(report.meals?.plannedDays || 0) },
      { label: "Meal Entries", value: String(report.meals?.totalEntries || 0) },
    ],
    bars: [
      ...(survivors.length
        ? [
            {
              title: "Top Survivors by Spend",
              items: survivors.slice(0, 8).map((sv) => ({
                label: sv.survivorName || sv.name || "—",
                value: Number(sv.totalAmount || sv.total || 0),
                display: inr(sv.totalAmount || sv.total || 0),
              })),
            },
          ]
        : []),
      ...(catRows.length
        ? [
            {
              title: "Category Totals",
              items: catRows.slice(0, 8).map((c) => ({
                label: c.category,
                value: c.total,
                display: `${c.totalFmt} (${c.share})`,
              })),
            },
          ]
        : []),
    ],
    sections: [
      {
        id: "survivors",
        label: "Survivor Matrix",
        columns: survivorCols,
        rows: survivorRows,
        sumKey: "totalAmount",
        emptyText: "No survivor spend recorded for this month.",
      },
      {
        id: "categories",
        label: "Categories",
        columns: [
          { key: "category", label: "Category" },
          { key: "totalFmt", label: "Total Spend", align: "right" },
          { key: "share", label: "% Share", align: "right" },
        ],
        rows: catRows,
        sumKey: "total",
        emptyText: "No category totals recorded.",
      },
      {
        id: "meals",
        label: "Top Recipes",
        columns: [
          { key: "name", label: "Recipe" },
          { key: "count", label: "Times Planned", align: "right" },
          { key: "servings", label: "Servings", align: "right" },
        ],
        rows: recipeRows,
        emptyText: "No planned recipes for this month.",
      },
    ],
  });

  res.setHeader("Content-Type", "text/html; charset=utf-8");
  res.setHeader(
    "Content-Disposition",
    `attachment; filename="survivor-monthly-report-${report.month}.html"`,
  );
  res.setHeader("Cache-Control", "no-store");
  res.send(html);
}
