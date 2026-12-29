/**
 * @file backend/src/services/auditPackService.js
 * @description Backend business-logic service for Audit Pack Service.
 * @exports getAuditPackPreview, generateAuditPackPdf, generateAuditPackHtml
 */

import { buildAuditPackHtml } from "./auditPackHtmlService.js";
import PDFDocument from "pdfkit";
import { q } from "../db/index.js";
import { ensureExpenseLocationSchema } from "../models/expenseModel.js";
import { isStorageConfigured, signedObjectUrl } from "./storageService.js";
import { getSurvivorMonthlyReport } from "./survivorMonthlyReportService.js";
import { todayIso } from "../utils/dates.js";

const PROOF_LINK_TTL_SECONDS = 604800; // 7 days (SigV4 max)

function normalizeMonth(value) {
  const clean = String(value || "").trim();
  if (/^\d{4}-\d{2}$/.test(clean)) return clean;
  return todayIso().slice(0, 7);
}

function round2(val) {
  const n = Number(val || 0);
  return Number.isFinite(n) ? Math.round(n * 100) / 100 : 0;
}

function formatMonthLabel(ym) {
  const [y, m] = ym.split("-").map(Number);
  return new Intl.DateTimeFormat("en-IN", {
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  }).format(new Date(Date.UTC(y, m - 1, 15, 12)));
}

function formatInr(amount) {
  return `Rs. ${Number(amount || 0).toLocaleString("en-IN", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

function cleanLocationSlug(name) {
  const s = String(name || "")
    .toLowerCase()
    .trim();
  if (!s || s === "all locations") return "";
  return s
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 24);
}

async function fetchAuditData({ month = "", locationId = "" } = {}) {
  await ensureExpenseLocationSchema();
  const ym = normalizeMonth(month);
  const monthStart = `${ym}-01`;
  const cleanLoc = /^\d+$/.test(String(locationId || "").trim()) ? String(locationId).trim() : "";

  const boundsRes = await q(
    `SELECT (DATE_TRUNC('month', $1::date) + INTERVAL '1 month - 1 day')::date::text AS month_end`,
    [monthStart],
  );
  const monthEnd = boundsRes.rows?.[0]?.month_end || monthStart;

  const [expRes, locRes, dietRes, stockOutRes, survivorReport] = await Promise.all([
    q(
      `SELECT e.id,
              e.expense_date::text AS "expenseDate",
              c.name AS category,
              COALESCE(i.name, e.other_item, 'Total') AS item,
              e.quantity::float8 AS quantity,
              COALESCE(u.name, '') AS unit,
              e.total_cost::float8 AS "totalCost",
              e.expense_type AS "expenseType",
              COALESCE(ml.name, 'No Location') AS "locationName",
              COALESCE(e.comment, '') AS comment,
              COALESCE(e.proof_key, '') AS "proofKey",
              COALESCE(usr.full_name, usr.email, '') AS "createdBy"
         FROM (SELECT * FROM public.expenses WHERE COALESCE(is_deleted, FALSE) = FALSE) e
         JOIN public.categories c ON c.id = e.category_id
         LEFT JOIN public.items i ON i.id = e.item_id
         LEFT JOIN public.units u ON u.id = e.unit_id
         LEFT JOIN public.marketing_locations ml ON ml.id = e.location_id
         LEFT JOIN public.users usr ON usr.id = e.created_by
        WHERE e.expense_date BETWEEN $1::date AND $2::date
          AND ($3 = '' OR e.location_id = NULLIF($3, '')::bigint)
        ORDER BY e.expense_date ASC, e.id ASC`,
      [monthStart, monthEnd, cleanLoc],
    ),
    cleanLoc
      ? q(`SELECT name FROM public.marketing_locations WHERE id = $1`, [cleanLoc])
      : Promise.resolve({ rows: [] }),
    q(
      `SELECT chart_date::text AS "chartDate",
              meal,
              COALESCE(recipe_snapshot->>'name', 'Recipe') AS "recipeName",
              servings::float8 AS servings
         FROM (SELECT * FROM public.food_chart_entries WHERE COALESCE(is_deleted, FALSE) = FALSE) food_chart_entries
        WHERE chart_date BETWEEN $1::date AND $2::date
          AND ($3 = '' OR location_id = NULLIF($3, '')::bigint OR location_id IS NULL)
        ORDER BY chart_date ASC, meal ASC, sort_order ASC, id ASC`,
      [monthStart, monthEnd, cleanLoc],
    ),
    q(
      `SELECT i.name AS item,
              COALESCE(u.name, '') AS unit,
              COUNT(*)::int AS "txnCount",
              COALESCE(SUM(t.quantity), 0)::float8 AS "totalQty"
         FROM (SELECT * FROM public.inventory_transactions WHERE COALESCE(is_deleted, FALSE) = FALSE) t
         JOIN public.items i ON i.id = t.item_id
         LEFT JOIN public.units u ON u.id = t.unit_id
        WHERE t.txn_type = 'stock_out'
          AND t.txn_date BETWEEN $1::date AND $2::date
          AND ($3 = '' OR t.location_id = NULLIF($3, '')::bigint OR t.location_id IS NULL)
        GROUP BY i.name, COALESCE(u.name, '')
        ORDER BY "totalQty" DESC, i.name ASC`,
      [monthStart, monthEnd, cleanLoc],
    ),
    getSurvivorMonthlyReport({ month: ym, locationId: cleanLoc }).catch(() => ({
      survivors: [],
      categoryTotals: [],
    })),
  ]);

  const rawExpenses = (expRes.rows || []).map((r) => ({
    ...r,
    totalCost: round2(r.totalCost),
  }));

  const sharesByExpenseId = new Map();
  const expenseIds = rawExpenses
    .map((e) => String(e.id || "").trim())
    .filter((id) => /^\d+$/.test(id));
  if (expenseIds.length) {
    const sharesRes = await q(
      `SELECT es.expense_id::text AS "expenseId",
              s.full_name AS "survivorName",
              es.share_type AS "shareType",
              es.amount::float8 AS amount
         FROM public.expense_shares es
         JOIN public.survivors s ON s.id = es.survivor_id
        WHERE es.expense_id = ANY($1::bigint[])
        ORDER BY s.full_name ASC, es.id ASC`,
      [expenseIds],
    );
    for (const sh of sharesRes.rows || []) {
      const key = String(sh.expenseId);
      if (!sharesByExpenseId.has(key)) sharesByExpenseId.set(key, []);
      sharesByExpenseId.get(key).push({
        survivorName: sh.survivorName,
        shareType: sh.shareType || "",
        amount: round2(sh.amount),
      });
    }
  }

  const expenses = rawExpenses.map((r) => ({
    ...r,
    survivorShares: sharesByExpenseId.get(String(r.id)) || [],
  }));

  const locationName = cleanLoc ? locRes.rows?.[0]?.name || "Selected Location" : "All Locations";

  let totalSpend = 0;
  let cashSpend = 0;
  let onlineSpend = 0;
  let proofsAttached = 0;
  const categoryMap = new Map();

  for (const e of expenses) {
    totalSpend += e.totalCost;
    if (String(e.expenseType || "").toLowerCase() === "online") onlineSpend += e.totalCost;
    else cashSpend += e.totalCost;
    if (e.proofKey) proofsAttached += 1;
    const cat = categoryMap.get(e.category) || { category: e.category, count: 0, total: 0 };
    cat.count += 1;
    cat.total = round2(cat.total + e.totalCost);
    categoryMap.set(e.category, cat);
  }

  const categoryBreakdown = Array.from(categoryMap.values()).sort((a, b) => b.total - a.total);
  const survivorBreakdown = Array.isArray(survivorReport?.survivors)
    ? survivorReport.survivors.map((s) => ({
        survivorId: s.survivorId ?? s.id,
        survivorName: s.survivorName ?? s.fullName ?? s.name ?? "Survivor",
        expenseCount: Number(s.expenseCount || 0),
        totalAmount: round2(s.totalAmount ?? s.total ?? 0),
      }))
    : [];

  const dietEntries = dietRes.rows || [];
  const stockOutSummary = (stockOutRes.rows || []).map((r) => ({
    ...r,
    totalQty: Math.round(Number(r.totalQty || 0) * 1000) / 1000,
  }));

  const mealCounts = {};
  for (const d of dietEntries) {
    mealCounts[d.meal] = (mealCounts[d.meal] || 0) + 1;
  }

  return {
    month: ym,
    monthLabel: formatMonthLabel(ym),
    monthStart,
    monthEnd,
    locationId: cleanLoc,
    locationName,
    storageConfigured: isStorageConfigured(),
    summary: {
      totalSpend: round2(totalSpend),
      cashSpend: round2(cashSpend),
      onlineSpend: round2(onlineSpend),
      expenseCount: expenses.length,
      survivorCount: survivorBreakdown.length,
      proofsAttached,
      proofsMissing: Math.max(0, expenses.length - proofsAttached),
      dietMealCount: dietEntries.length,
      stockOutItemsCount: stockOutSummary.length,
      mealCounts,
    },
    expenses,
    categoryBreakdown,
    survivorBreakdown,
    dietEntries,
    stockOutSummary,
  };
}

async function resolveProofLinks(expenses, storageConfigured) {
  const urlCache = new Map();
  const uniqueKeys = [...new Set(expenses.map((e) => e.proofKey).filter(Boolean))];

  if (storageConfigured && uniqueKeys.length) {
    const batchSize = 8;
    for (let i = 0; i < uniqueKeys.length; i += batchSize) {
      const slice = uniqueKeys.slice(i, i + batchSize);
      const pairs = await Promise.all(
        slice.map(async (key) => [
          key,
          await signedObjectUrl(key, { expiresIn: PROOF_LINK_TTL_SECONDS }),
        ]),
      );
      for (const [key, url] of pairs) {
        urlCache.set(key, url || null);
      }
    }
  }

  let linkedProofs = 0;
  let linkErrors = 0;

  const proofIndex = expenses.map((exp) => {
    if (!exp.proofKey) {
      return {
        expenseId: exp.id,
        expenseDate: exp.expenseDate,
        totalCost: exp.totalCost,
        category: exp.category,
        item: exp.item,
        proofKey: "",
        proofUrl: null,
        status: "no_proof",
      };
    }
    if (!storageConfigured) {
      return {
        expenseId: exp.id,
        expenseDate: exp.expenseDate,
        totalCost: exp.totalCost,
        category: exp.category,
        item: exp.item,
        proofKey: exp.proofKey,
        proofUrl: null,
        status: "storage_not_configured",
      };
    }
    const url = urlCache.get(exp.proofKey) || null;
    if (url) linkedProofs += 1;
    else linkErrors += 1;
    return {
      expenseId: exp.id,
      expenseDate: exp.expenseDate,
      totalCost: exp.totalCost,
      category: exp.category,
      item: exp.item,
      proofKey: exp.proofKey,
      proofUrl: url,
      status: url ? "linked" : "link_failed",
    };
  });

  const proofUrlByExpenseId = new Map(proofIndex.map((p) => [String(p.expenseId), p.proofUrl]));
  return { proofIndex, proofUrlByExpenseId, linkedProofs, linkErrors };
}

function renderAuditPackPdf(data, proofIndex, proofUrlByExpenseId) {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({
      size: "A4",
      layout: "portrait",
      margin: 36,
      bufferPages: true,
      info: {
        Title: `Monthly Closing Audit Pack - ${data.monthLabel}`,
        Subject: `${data.locationName} (${data.monthStart} to ${data.monthEnd})`,
      },
    });
    const chunks = [];
    doc.on("data", (c) => chunks.push(c));
    doc.on("end", () => resolve(Buffer.concat(chunks)));
    doc.on("error", reject);

    const contentWidth = () => doc.page.width - doc.page.margins.left - doc.page.margins.right;
    const bottomLimit = () => doc.page.height - doc.page.margins.bottom - 20;

    const currentPageIndex = () => {
      const range = doc.bufferedPageRange();
      return range.start + range.count - 1;
    };

    const tocEntries = [];

    const registerSection = (id, title, subtitle = "", options = {}) => {
      const { newPage = true, layout = "portrait" } = options;
      if (newPage) {
        doc.addPage({ size: "A4", layout, margin: 36 });
      }
      const destName = `sec_${id}`;
      if (typeof doc.addNamedDestination === "function") {
        doc.addNamedDestination(destName, "Fit");
      }
      const pageIdx = currentPageIndex();
      tocEntries.push({ id, destName, title, subtitle, pageNumber: pageIdx + 1 });

      try {
        if (doc.outline) {
          doc.outline.addItem(title);
        }
      } catch {
        // ignore outline errors in older pdfkit builds
      }

      doc
        .font("Helvetica-Bold")
        .fontSize(13)
        .fillColor("#1769aa")
        .text(title, doc.page.margins.left, doc.y);
      if (subtitle) {
        doc.font("Helvetica").fontSize(8.2).fillColor("#64748b").text(subtitle);
      }
      doc
        .moveTo(doc.page.margins.left, doc.y + 3)
        .lineTo(doc.page.width - doc.page.margins.right, doc.y + 3)
        .strokeColor("#cbd5e1")
        .lineWidth(0.8)
        .stroke();
      doc.y += 10;
      doc.font("Helvetica").fontSize(8.5).fillColor("#1e293b");
    };

    const drawTable = (columns, rows, opts = {}) => {
      const fontSize = opts.fontSize ?? 7.6;
      const headerFontSize = opts.headerFontSize ?? 7.8;
      const padX = opts.padX ?? 4;
      const padY = opts.padY ?? 4;
      const minRowHeight = opts.minRowHeight ?? 17;
      const startX = doc.page.margins.left;
      const availW = contentWidth();
      const totalWeight = columns.reduce((sum, c) => sum + (c.width || 1), 0);
      const colWidths = columns.map((c) => ((c.width || 1) / totalWeight) * availW);

      const drawHeader = () => {
        const y = doc.y;
        const headerH = 20;
        doc.save();
        doc.rect(startX, y, availW, headerH).fill("#1e3a5f");
        doc.restore();
        let x = startX;
        columns.forEach((col, i) => {
          doc
            .font("Helvetica-Bold")
            .fontSize(headerFontSize)
            .fillColor("#ffffff")
            .text(col.label, x + padX, y + 6, {
              width: Math.max(colWidths[i] - padX * 2, 10),
              align: col.align || "left",
              lineBreak: false,
              ellipsis: true,
            });
          x += colWidths[i];
        });
        doc.y = y + headerH;
      };

      if (!rows.length) {
        doc
          .font("Helvetica")
          .fontSize(8.8)
          .fillColor("#64748b")
          .text(opts.emptyText || "No records for this period.");
        return;
      }

      if (doc.y + 42 > bottomLimit()) {
        doc.addPage({ size: "A4", layout: opts.layout || "portrait", margin: 36 });
      }
      drawHeader();

      rows.forEach((row, rowIdx) => {
        // Measure required height
        let rowH = minRowHeight;
        columns.forEach((col, i) => {
          const cell = row[col.key];
          const text =
            cell && typeof cell === "object" && cell.label !== undefined
              ? String(cell.label)
              : String(cell ?? "—");
          doc
            .font(cell && typeof cell === "object" && cell.bold ? "Helvetica-Bold" : "Helvetica")
            .fontSize(fontSize);
          const h = doc.heightOfString(text, {
            width: Math.max(colWidths[i] - padX * 2, 10),
          });
          if (h + padY * 2 > rowH) rowH = Math.ceil(h + padY * 2);
        });
        rowH = Math.min(rowH, bottomLimit() - doc.page.margins.top - 30);

        if (doc.y + rowH > bottomLimit()) {
          doc.addPage({ size: "A4", layout: opts.layout || "portrait", margin: 36 });
          drawHeader();
        }

        const y = doc.y;
        doc.save();
        doc.rect(startX, y, availW, rowH).fill(rowIdx % 2 === 1 ? "#f8fafc" : "#ffffff");
        doc
          .moveTo(startX, y + rowH)
          .lineTo(startX + availW, y + rowH)
          .strokeColor("#e2e8f0")
          .lineWidth(0.5)
          .stroke();
        doc.restore();

        let x = startX;
        columns.forEach((col, i) => {
          const cell = row[col.key];
          const isObj = cell && typeof cell === "object" && !Array.isArray(cell);
          const text = isObj ? String(cell.label ?? "—") : String(cell ?? "—");
          const linkUrl = isObj && cell.link ? String(cell.link) : null;
          const color = linkUrl ? "#1769aa" : isObj && cell.color ? cell.color : "#1e293b";
          const font = (isObj && cell.bold) || linkUrl ? "Helvetica-Bold" : "Helvetica";
          const cellWidth = Math.max(colWidths[i] - padX * 2, 10);

          doc.font(font).fontSize(fontSize).fillColor(color);
          const textOpts = {
            width: cellWidth,
            height: rowH - padY,
            align: col.align || "left",
            ellipsis: true,
          };
          if (linkUrl) {
            textOpts.link = linkUrl;
            textOpts.underline = true;
          }
          doc.text(text, x + padX, y + padY, textOpts);
          x += colWidths[i];
        });

        doc.y = y + rowH;
      });
    };

    // --- PAGE 1: Cover, KPI Summary & Reserved TOC ---
    const tocPageIndex = 0;
    doc
      .font("Helvetica-Bold")
      .fontSize(20)
      .fillColor("#0f172a")
      .text("Monthly Closing / Audit Pack");
    doc
      .font("Helvetica")
      .fontSize(10)
      .fillColor("#475569")
      .text(
        `Period: ${data.monthLabel} (${data.monthStart} to ${data.monthEnd})  |  Location: ${data.locationName}`,
      );
    doc
      .fontSize(8.8)
      .fillColor("#64748b")
      .text(
        `Generated: ${new Date().toISOString().slice(0, 19).replace("T", " ")} UTC  |  Single unified PDF with Table of Contents & clickable proof links (valid for 7 days)`,
      );
    doc.moveDown(0.7);

    // Executive Summary named destination
    if (typeof doc.addNamedDestination === "function") {
      doc.addNamedDestination("sec_summary", "Fit");
    }
    tocEntries.push({
      id: "summary",
      destName: "sec_summary",
      title: "1. Executive Summary & KPIs",
      subtitle: `${data.monthLabel} · ${data.locationName}`,
      pageNumber: 1,
    });

    const s = data.summary;
    const kpis = [
      ["Total Spend", formatInr(s.totalSpend)],
      ["Cash / Online", `${formatInr(s.cashSpend)} / ${formatInr(s.onlineSpend)}`],
      ["Expenses Recorded", String(s.expenseCount)],
      ["Survivors Allocated", String(s.survivorCount)],
      [
        "Proof Links Available",
        `${proofIndex.filter((p) => p.status === "linked").length} / ${s.expenseCount}`,
      ],
      ["Diet Entries / Stock-Out", `${s.dietMealCount} meals / ${s.stockOutItemsCount} items`],
    ];
    const boxY = doc.y;
    const colW = contentWidth() / 3;
    kpis.forEach(([label, val], idx) => {
      const col = idx % 3;
      const row = Math.floor(idx / 3);
      const x = doc.page.margins.left + col * colW;
      const y = boxY + row * 46;
      doc.roundedRect(x + 2, y, colW - 6, 39, 5).fillAndStroke("#f1f5f9", "#cbd5e1");
      doc
        .font("Helvetica")
        .fontSize(7.6)
        .fillColor("#64748b")
        .text(label, x + 9, y + 6, { width: colW - 20 });
      doc
        .font("Helvetica-Bold")
        .fontSize(9.8)
        .fillColor("#0f172a")
        .text(val, x + 9, y + 19, { width: colW - 20 });
    });
    doc.y = boxY + 104;

    // Reserve Table of Contents box on Page 1 (filled with exact page numbers & links at end)
    const tocHeadingY = doc.y;
    doc
      .font("Helvetica-Bold")
      .fontSize(13)
      .fillColor("#1769aa")
      .text("Table of Contents", doc.page.margins.left, tocHeadingY);
    doc
      .moveTo(doc.page.margins.left, doc.y + 3)
      .lineTo(doc.page.width - doc.page.margins.right, doc.y + 3)
      .strokeColor("#cbd5e1")
      .lineWidth(0.8)
      .stroke();
    const tocStartY = doc.y + 12;
    const tocRowH = 26;
    const tocBoxH = 7 * tocRowH + 14;
    doc.y = tocStartY + tocBoxH;

    // Brief guide card below TOC on page 1
    doc.moveDown(0.5);
    const guideY = doc.y;
    const guideW = contentWidth();
    const mealParts = Object.entries(s.mealCounts || {}).map(([m, cnt]) => `${m}: ${cnt}`);
    const guideLines = [
      `This unified Audit Pack replaces the previous separate PDF + multi-sheet Excel ZIP bundle.`,
      `• All expense rows, survivor allocations, diet chart entries, stock-out consumption, and proof links are included below.`,
      `• Click any section title in the Table of Contents above to jump directly to that section.`,
      `• Click "Open Proof" in the Expense Ledger or Proof Index to view/download the original bill PDF (links expire after 7 days).`,
    ];
    if (mealParts.length) guideLines.push(`• Diet meal mix: ${mealParts.join("  |  ")}`);
    if (!data.storageConfigured && s.proofsAttached > 0) {
      guideLines.push(
        `• Note: Object storage is not configured in this environment, so signed proof URLs could not be generated.`,
      );
    }

    doc
      .roundedRect(doc.page.margins.left, guideY, guideW, guideLines.length * 14 + 20, 5)
      .fillAndStroke("#f8fafc", "#e2e8f0");
    doc
      .font("Helvetica-Bold")
      .fontSize(8.8)
      .fillColor("#334155")
      .text("About This Report", doc.page.margins.left + 12, guideY + 9);
    let gy = guideY + 23;
    doc.font("Helvetica").fontSize(8.1).fillColor("#475569");
    for (const line of guideLines) {
      doc.text(line, doc.page.margins.left + 12, gy, { width: guideW - 24 });
      gy += 14;
    }

    // --- SECTION 2: Category Spend Breakdown ---
    registerSection(
      "categories",
      "2. Category Spend Breakdown",
      `${data.categoryBreakdown.length} categories · Total ${formatInr(s.totalSpend)}`,
      { newPage: true, layout: "portrait" },
    );
    drawTable(
      [
        { key: "category", label: "Category", width: 4 },
        { key: "count", label: "Items", width: 1.2, align: "right" },
        { key: "total", label: "Total Spend", width: 2, align: "right" },
        { key: "share", label: "% Share", width: 1.3, align: "right" },
      ],
      data.categoryBreakdown.map((c) => ({
        category: c.category,
        count: String(c.count),
        total: { label: formatInr(c.total), bold: true },
        share: s.totalSpend > 0 ? `${((c.total / s.totalSpend) * 100).toFixed(1)}%` : "0.0%",
      })),
      { emptyText: "No expenses recorded for this period." },
    );

    // --- SECTION 3: Survivor-Wise Breakdown ---
    registerSection(
      "survivors",
      "3. Survivor-Wise Breakdown",
      `${data.survivorBreakdown.length} survivors allocated`,
      { newPage: true, layout: "portrait" },
    );
    drawTable(
      [
        { key: "survivorId", label: "ID", width: 1 },
        { key: "survivorName", label: "Survivor Name", width: 4.5 },
        { key: "expenseCount", label: "Expenses", width: 1.4, align: "right" },
        { key: "totalAmount", label: "Total Allocated", width: 2.1, align: "right" },
      ],
      data.survivorBreakdown.map((sv) => ({
        survivorId: String(sv.survivorId || "—"),
        survivorName: sv.survivorName,
        expenseCount: String(sv.expenseCount || 0),
        totalAmount: { label: formatInr(sv.totalAmount), bold: true },
      })),
      { emptyText: "No survivor allocations recorded for this period." },
    );

    // --- SECTION 4: Full Expense Ledger (Landscape for readability) ---
    registerSection(
      "ledger",
      "4. Full Expense Ledger",
      `${data.expenses.length} expenses · ${proofIndex.filter((p) => p.status === "linked").length} clickable proof links`,
      { newPage: true, layout: "landscape" },
    );
    drawTable(
      [
        { key: "date", label: "Date", width: 1.2 },
        { key: "id", label: "ID", width: 0.65 },
        { key: "category", label: "Category", width: 1.4 },
        { key: "item", label: "Item", width: 1.7 },
        { key: "qty", label: "Qty / Unit", width: 1.0, align: "right" },
        { key: "amount", label: "Amount", width: 1.25, align: "right" },
        { key: "shares", label: "Survivor Shares", width: 2.9 },
        { key: "type", label: "Type", width: 0.75 },
        { key: "location", label: "Location", width: 1.25 },
        { key: "comment", label: "Comment", width: 1.25 },
        { key: "createdBy", label: "Created By", width: 1.15 },
        { key: "proof", label: "Proof", width: 1.05, align: "center" },
      ],
      data.expenses.map((e) => {
        const url = proofUrlByExpenseId.get(String(e.id)) || null;
        let proofCell = "—";
        if (url) proofCell = { label: "Open Proof", link: url };
        else if (e.proofKey && !data.storageConfigured)
          proofCell = { label: "Storage N/A", color: "#b45309" };
        else if (e.proofKey) proofCell = { label: "Link Failed", color: "#b91c1c" };

        const qtyStr =
          e.quantity !== null && e.quantity !== undefined && e.quantity !== ""
            ? `${e.quantity} ${e.unit || ""}`.trim()
            : "—";

        const sharesList = Array.isArray(e.survivorShares) ? e.survivorShares : [];
        const sharesText = sharesList.length
          ? sharesList
              .map((sh) => {
                const pct =
                  e.totalCost > 0
                    ? ` (${((Number(sh.amount || 0) / e.totalCost) * 100).toFixed(1)}%)`
                    : "";
                return `${sh.survivorName}: ${formatInr(sh.amount)}${pct}`;
              })
              .join("\n")
          : "—";

        return {
          date: e.expenseDate,
          id: `#${e.id}`,
          category: e.category,
          item: e.item,
          qty: qtyStr,
          amount: { label: formatInr(e.totalCost), bold: true },
          shares: sharesText,
          type: e.expenseType || "—",
          location: e.locationName || "—",
          comment: e.comment || "—",
          createdBy: e.createdBy || "—",
          proof: proofCell,
        };
      }),
      {
        layout: "landscape",
        fontSize: 6.4,
        headerFontSize: 6.9,
        padX: 2.5,
        padY: 3.5,
        minRowHeight: 16,
        emptyText: "No expenses recorded for this period.",
      },
    );

    // --- SECTION 5: Diet Plan Entries ---
    registerSection(
      "diet",
      "5. Diet Plan Entries",
      `${data.dietEntries.length} planned meal entries`,
      { newPage: true, layout: "portrait" },
    );
    drawTable(
      [
        { key: "chartDate", label: "Date", width: 1.5 },
        { key: "meal", label: "Meal", width: 1.8 },
        { key: "recipeName", label: "Recipe", width: 4.5 },
        { key: "servings", label: "Servings", width: 1.2, align: "right" },
      ],
      data.dietEntries.map((d) => ({
        chartDate: d.chartDate,
        meal: d.meal,
        recipeName: d.recipeName,
        servings: String(d.servings ?? 0),
      })),
      { fontSize: 7.5, emptyText: "No diet entries planned for this period." },
    );

    // --- SECTION 6: Stock-Out Consumption Summary ---
    registerSection(
      "stockout",
      "6. Stock-Out Consumption Summary",
      `${data.stockOutSummary.length} items tracked`,
      { newPage: true, layout: "portrait" },
    );
    drawTable(
      [
        { key: "item", label: "Item", width: 4.2 },
        { key: "unit", label: "Unit", width: 1.4 },
        { key: "totalQty", label: "Total Qty", width: 1.8, align: "right" },
        { key: "txnCount", label: "Txns", width: 1.2, align: "right" },
      ],
      data.stockOutSummary.map((st) => ({
        item: st.item,
        unit: st.unit || "—",
        totalQty: { label: `${st.totalQty} ${st.unit || ""}`.trim(), bold: true },
        txnCount: String(st.txnCount || 0),
      })),
      { emptyText: "No stock-out transactions recorded for this period." },
    );

    // --- SECTION 7: Proof Index ---
    const withProof = proofIndex.filter((p) => p.status !== "no_proof");
    registerSection(
      "proofs",
      "7. Proof Index",
      `${withProof.length} attached proofs (${proofIndex.filter((p) => p.status === "linked").length} active links)`,
      { newPage: true, layout: "portrait" },
    );
    drawTable(
      [
        { key: "id", label: "ID", width: 0.9 },
        { key: "date", label: "Date", width: 1.4 },
        { key: "category", label: "Category", width: 1.9 },
        { key: "item", label: "Item", width: 2.2 },
        { key: "amount", label: "Amount", width: 1.5, align: "right" },
        { key: "status", label: "Status", width: 1.3 },
        { key: "link", label: "Link", width: 1.4, align: "center" },
      ],
      withProof.map((p) => ({
        id: `#${p.expenseId}`,
        date: p.expenseDate,
        category: p.category,
        item: p.item,
        amount: { label: formatInr(p.totalCost), bold: true },
        status:
          p.status === "linked"
            ? { label: "Ready", color: "#15803d" }
            : p.status === "storage_not_configured"
              ? { label: "Storage N/A", color: "#b45309" }
              : { label: "Failed", color: "#b91c1c" },
        link: p.proofUrl ? { label: "Open Proof", link: p.proofUrl } : "—",
      })),
      { emptyText: "No proof documents attached for this period." },
    );

    // --- Back-fill Table of Contents on Page 1 with exact page numbers & internal links ---
    const range = doc.bufferedPageRange();
    const totalPages = range.count;

    doc.switchToPage(tocPageIndex);
    const left = doc.page.margins.left;
    const width = contentWidth();
    doc.roundedRect(left, tocStartY - 6, width, tocBoxH, 5).fillAndStroke("#ffffff", "#cbd5e1");

    tocEntries.forEach((entry, idx) => {
      const y = tocStartY + 4 + idx * tocRowH;
      const pageLabel = `Page ${entry.pageNumber}`;

      if (idx > 0) {
        doc
          .moveTo(left + 12, y - 5)
          .lineTo(left + width - 12, y - 5)
          .strokeColor("#f1f5f9")
          .lineWidth(0.6)
          .stroke();
      }

      doc
        .font("Helvetica-Bold")
        .fontSize(9.5)
        .fillColor("#1769aa")
        .text(entry.title, left + 14, y, { width: width - 110, lineBreak: false });

      if (entry.subtitle) {
        doc
          .font("Helvetica")
          .fontSize(7.4)
          .fillColor("#64748b")
          .text(entry.subtitle, left + 14, y + 11, { width: width - 110, lineBreak: false });
      }

      doc
        .font("Helvetica-Bold")
        .fontSize(9)
        .fillColor("#0f172a")
        .text(pageLabel, left + width - 86, y + 4, { width: 72, align: "right", lineBreak: false });

      if (typeof doc.goTo === "function") {
        doc.goTo(left + 8, y - 2, width - 16, tocRowH - 2, entry.destName);
      }
    });

    // --- Add consistent footer page numbers to every page ---
    for (let i = 0; i < totalPages; i += 1) {
      doc.switchToPage(range.start + i);
      const savedBottom = doc.page.margins.bottom;
      doc.page.margins.bottom = 0;
      const footerY = doc.page.height - 24;
      doc
        .font("Helvetica")
        .fontSize(7.5)
        .fillColor("#94a3b8")
        .text(
          `Audit Pack · ${data.monthLabel} · ${data.locationName}`,
          doc.page.margins.left,
          footerY,
          { lineBreak: false },
        );
      doc
        .font("Helvetica")
        .fontSize(7.5)
        .fillColor("#64748b")
        .text(`Page ${i + 1} of ${totalPages}`, doc.page.margins.left, footerY, {
          width: doc.page.width - doc.page.margins.left - doc.page.margins.right,
          align: "right",
          lineBreak: false,
        });
      doc.page.margins.bottom = savedBottom;
    }

    doc.end();
  });
}

export async function getAuditPackPreview({ month = "", locationId = "" } = {}) {
  const data = await fetchAuditData({ month, locationId });
  return {
    month: data.month,
    monthLabel: data.monthLabel,
    monthStart: data.monthStart,
    monthEnd: data.monthEnd,
    locationId: data.locationId,
    locationName: data.locationName,
    storageConfigured: data.storageConfigured,
    summary: data.summary,
    categoryBreakdown: data.categoryBreakdown,
    survivorBreakdown: data.survivorBreakdown,
    stockOutSummary: data.stockOutSummary.slice(0, 20),
  };
}

export async function generateAuditPackPdf({ month = "", locationId = "" } = {}) {
  const data = await fetchAuditData({ month, locationId });
  const { proofIndex, proofUrlByExpenseId, linkedProofs, linkErrors } = await resolveProofLinks(
    data.expenses,
    data.storageConfigured,
  );

  const buffer = await renderAuditPackPdf(data, proofIndex, proofUrlByExpenseId);
  const safeLoc = cleanLocationSlug(data.locationName);
  const filename = `audit-pack-${data.month}${safeLoc ? `-${safeLoc}` : ""}.pdf`;

  return {
    filename,
    buffer,
    stats: {
      ...data.summary,
      linkedProofs,
      linkErrors,
    },
  };
}

export async function generateAuditPackHtml({ month = "", locationId = "" } = {}) {
  const data = await fetchAuditData({ month, locationId });
  const { proofIndex, proofUrlByExpenseId, linkedProofs, linkErrors } = await resolveProofLinks(
    data.expenses,
    data.storageConfigured,
  );
  const html = buildAuditPackHtml(data, proofIndex, proofUrlByExpenseId);
  const safeLoc = cleanLocationSlug(data.locationName);
  const filename = `audit-pack-${data.month}${safeLoc ? `-${safeLoc}` : ""}.html`;
  return {
    filename,
    html,
    stats: {
      ...data.summary,
      linkedProofs,
      linkErrors,
    },
  };
}
