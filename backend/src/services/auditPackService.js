import PDFDocument from "pdfkit";
import { q } from "../db/index.js";
import { ensureExpenseLocationSchema } from "../models/expenseModel.js";
import { getObjectBuffer, isStorageConfigured } from "./storageService.js";
import { getSurvivorMonthlyReport } from "./survivorMonthlyReportService.js";
import { buildZipBuffer } from "../utils/zipBuilder.js";
import { buildXlsxBuffer } from "../utils/xlsxBuilder.js";
import { todayIso } from "../utils/dates.js";

function normalizeMonth(value) {
  const clean = String(value || "").trim();
  if (/^\d{4}-\d{2}$/.test(clean)) return clean;
  return todayIso().slice(0, 7);
}

function round2(val) {
  const n = Number(val || 0);
  return Number.isFinite(n) ? Math.round(n * 100) / 100 : 0;
}

function csvCell(val) {
  const s = String(val ?? "");
  if (/[",\n\r]/.test(s)) return `"${s.replace(/"/g, '""')}"`;
  return s;
}

function toCsv(headers, rows) {
  const lines = [headers.map(csvCell).join(",")];
  for (const row of rows) {
    lines.push(row.map(csvCell).join(","));
  }
  return "\uFEFF" + lines.join("\r\n") + "\r\n";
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

async function fetchAuditData({ month = "", locationId = "" } = {}) {
  await ensureExpenseLocationSchema();
  const ym = normalizeMonth(month);
  const monthStart = `${ym}-01`;
  const cleanLoc = /^\d+$/.test(String(locationId || "").trim())
    ? String(locationId).trim()
    : "";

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
         FROM public.expenses e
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
         FROM public.food_chart_entries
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
         FROM public.inventory_transactions t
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

  const expenses = (expRes.rows || []).map((r) => ({
    ...r,
    totalCost: round2(r.totalCost),
    proofFileName: r.proofKey ? `proofs/${r.expenseDate}_expense-${r.id}.pdf` : "",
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

function renderAuditSummaryPdf(data, proofStatuses) {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ size: "A4", margin: 36, bufferPages: true });
    const chunks = [];
    doc.on("data", (c) => chunks.push(c));
    doc.on("end", () => resolve(Buffer.concat(chunks)));
    doc.on("error", reject);

    const drawHeading = (text) => {
      if (doc.y > 720) doc.addPage();
      doc.moveDown(0.7);
      doc.font("Helvetica-Bold").fontSize(12).fillColor("#1769aa").text(text);
      doc
        .moveTo(doc.page.margins.left, doc.y + 2)
        .lineTo(doc.page.width - doc.page.margins.right, doc.y + 2)
        .strokeColor("#cbd5e1")
        .lineWidth(0.7)
        .stroke();
      doc.moveDown(0.35);
      doc.font("Helvetica").fontSize(9).fillColor("#1e293b");
    };

    // Title
    doc.font("Helvetica-Bold").fontSize(18).fillColor("#0f172a").text("Monthly Closing / Audit Pack");
    doc
      .font("Helvetica")
      .fontSize(10)
      .fillColor("#475569")
      .text(
        `Period: ${data.monthLabel} (${data.monthStart} to ${data.monthEnd})  |  Location: ${data.locationName}`,
      );
    doc.text(`Generated: ${new Date().toISOString().slice(0, 19).replace("T", " ")} UTC`);
    doc.moveDown(0.6);

    // KPI Grid
    const s = data.summary;
    const kpis = [
      ["Total Spend", formatInr(s.totalSpend)],
      ["Cash / Online", `${formatInr(s.cashSpend)} / ${formatInr(s.onlineSpend)}`],
      ["Expenses", String(s.expenseCount)],
      ["Survivors", String(s.survivorCount)],
      ["Proofs Attached", `${s.proofsAttached} / ${s.expenseCount}`],
      ["Diet Entries", String(s.dietMealCount)],
    ];
    const boxY = doc.y;
    const colW = (doc.page.width - doc.page.margins.left - doc.page.margins.right) / 3;
    kpis.forEach(([label, val], idx) => {
      const col = idx % 3;
      const row = Math.floor(idx / 3);
      const x = doc.page.margins.left + col * colW;
      const y = boxY + row * 38;
      doc.roundedRect(x + 2, y, colW - 6, 32, 4).fillAndStroke("#f1f5f9", "#cbd5e1");
      doc.font("Helvetica").fontSize(7.5).fillColor("#64748b").text(label, x + 8, y + 5, { width: colW - 18 });
      doc.font("Helvetica-Bold").fontSize(9.5).fillColor("#0f172a").text(val, x + 8, y + 16, { width: colW - 18 });
    });
    doc.y = boxY + 84;

    // Category Breakdown
    drawHeading("Category Spend Breakdown");
    if (!data.categoryBreakdown.length) {
      doc.text("No expenses recorded for this period.");
    } else {
      for (const c of data.categoryBreakdown) {
        if (doc.y > 760) doc.addPage();
        doc
          .font("Helvetica")
          .fontSize(9)
          .fillColor("#1e293b")
          .text(`${c.category} (${c.count} items)`, doc.page.margins.left, doc.y, { continued: true, width: 340 })
          .text(formatInr(c.total), { align: "right" });
      }
    }

    // Survivor Breakdown
    drawHeading("Survivor-Wise Breakdown");
    if (!data.survivorBreakdown.length) {
      doc.text("No survivor allocations recorded for this period.");
    } else {
      for (const sv of data.survivorBreakdown) {
        if (doc.y > 760) doc.addPage();
        doc
          .font("Helvetica")
          .fontSize(9)
          .fillColor("#1e293b")
          .text(`${sv.survivorName} (${sv.expenseCount} expenses)`, doc.page.margins.left, doc.y, {
            continued: true,
            width: 340,
          })
          .text(formatInr(sv.totalAmount), { align: "right" });
      }
    }

    // Diet Summary
    drawHeading("Diet & Stock-Out Summary");
    doc.text(
      `Total planned diet entries: ${data.dietEntries.length}  |  Stock-out items tracked: ${data.stockOutSummary.length}`,
    );
    const mealParts = Object.entries(s.mealCounts || {}).map(([m, cnt]) => `${m}: ${cnt}`);
    if (mealParts.length) doc.text(`Meals: ${mealParts.join("  |  ")}`);
    doc.moveDown(0.3);
    for (const st of data.stockOutSummary.slice(0, 35)) {
      if (doc.y > 760) doc.addPage();
      doc
        .font("Helvetica")
        .fontSize(8.5)
        .fillColor("#334155")
        .text(`${st.item} (${st.txnCount} txns)`, doc.page.margins.left, doc.y, {
          continued: true,
          width: 340,
        })
        .text(`${st.totalQty} ${st.unit}`.trim(), { align: "right" });
    }
    if (data.stockOutSummary.length > 35) {
      doc.text(`... and ${data.stockOutSummary.length - 35} more items (see 02_monthly_audit_workbook.xlsx (Diet & Stock-Out sheet)).`);
    }

    // Indexed Proofs
    drawHeading("Indexed Proof PDFs");
    const withProof = proofStatuses.filter((p) => p.status !== "no_proof");
    if (!withProof.length) {
      doc.text("No proof PDFs attached for this period.");
    } else {
      for (const p of withProof.slice(0, 60)) {
        if (doc.y > 760) doc.addPage();
        doc
          .font("Helvetica")
          .fontSize(8)
          .fillColor("#334155")
          .text(
            `#${p.expenseId} | ${p.expenseDate} | ${formatInr(p.totalCost)} | ${p.proofFileName} | ${p.status}`,
          );
      }
      if (withProof.length > 60) {
        doc.text(`... and ${withProof.length - 60} more entries (see 02_monthly_audit_workbook.xlsx (Proof Index sheet)).`);
      }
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

export async function generateAuditPackZip({ month = "", locationId = "" } = {}) {
  const data = await fetchAuditData({ month, locationId });
  const zipEntries = [];
  const proofStatuses = [];

  // Download attached proof PDFs (in controlled batches of 5 to avoid overwhelming storage)
  const batchSize = 5;
  let downloadedProofs = 0;
  let missingProofErrors = 0;

  for (let i = 0; i < data.expenses.length; i += batchSize) {
    const slice = data.expenses.slice(i, i + batchSize);
    const results = await Promise.all(
      slice.map(async (exp) => {
        if (!exp.proofKey) {
          return {
            expenseId: exp.id,
            expenseDate: exp.expenseDate,
            totalCost: exp.totalCost,
            category: exp.category,
            item: exp.item,
            proofFileName: "",
            status: "no_proof",
            buffer: null,
          };
        }
        if (!data.storageConfigured) {
          return {
            expenseId: exp.id,
            expenseDate: exp.expenseDate,
            totalCost: exp.totalCost,
            category: exp.category,
            item: exp.item,
            proofFileName: exp.proofFileName,
            status: "storage_not_configured",
            buffer: null,
          };
        }
        try {
          const buffer = await getObjectBuffer(exp.proofKey);
          return {
            expenseId: exp.id,
            expenseDate: exp.expenseDate,
            totalCost: exp.totalCost,
            category: exp.category,
            item: exp.item,
            proofFileName: exp.proofFileName,
            status: "included",
            buffer,
          };
        } catch {
          return {
            expenseId: exp.id,
            expenseDate: exp.expenseDate,
            totalCost: exp.totalCost,
            category: exp.category,
            item: exp.item,
            proofFileName: exp.proofFileName,
            status: "fetch_failed",
            buffer: null,
          };
        }
      }),
    );

    for (const r of results) {
      proofStatuses.push({
        expenseId: r.expenseId,
        expenseDate: r.expenseDate,
        totalCost: r.totalCost,
        category: r.category,
        item: r.item,
        proofFileName: r.proofFileName,
        status: r.status,
      });
      if (r.buffer && r.proofFileName) {
        zipEntries.push({ name: r.proofFileName, data: r.buffer });
        downloadedProofs += 1;
      } else if (r.status === "fetch_failed") {
        missingProofErrors += 1;
      }
    }
  }

  const summaryPdfBuffer = await renderAuditSummaryPdf(data, proofStatuses);

  const workbookBuffer = buildXlsxBuffer([
    {
      name: "Expense Ledger",
      headers: [
        "Date",
        "Expense ID",
        "Category",
        "Item",
        "Quantity",
        "Unit",
        "Amount (INR)",
        "Payment Type",
        "Location",
        "Comment",
        "Proof File",
        "Created By",
      ],
      rows: data.expenses.map((e) => [
        e.expenseDate,
        Number(e.id),
        e.category,
        e.item,
        e.quantity !== null && e.quantity !== undefined ? Number(e.quantity) : "",
        e.unit,
        Number(e.totalCost.toFixed(2)),
        e.expenseType,
        e.locationName,
        e.comment,
        e.proofFileName,
        e.createdBy,
      ]),
    },
    {
      name: "Survivor Breakdown",
      headers: ["Survivor ID", "Survivor Name", "Expense Count", "Total Allocated (INR)"],
      rows: data.survivorBreakdown.map((s) => [
        Number(s.survivorId || 0) || s.survivorId,
        s.survivorName,
        Number(s.expenseCount || 0),
        Number(s.totalAmount.toFixed(2)),
      ]),
    },
    {
      name: "Diet & Stock-Out",
      headers: ["Type", "Date / Item", "Meal / Unit", "Quantity / Servings", "Txn Count"],
      rows: [
        ...data.stockOutSummary.map((st) => [
          "Stock-Out Consumption",
          st.item,
          st.unit,
          Number(st.totalQty || 0),
          Number(st.txnCount || 0),
        ]),
        ...data.dietEntries.map((d) => [
          "Planned Diet Meal",
          `${d.chartDate} - ${d.recipeName}`,
          d.meal,
          Number(d.servings || 0),
          1,
        ]),
      ],
    },
    {
      name: "Proof Index",
      headers: ["Expense ID", "Date", "Amount (INR)", "Category", "Item", "Proof Path", "Status"],
      rows: proofStatuses.map((p) => [
        Number(p.expenseId),
        p.expenseDate,
        Number(Number(p.totalCost || 0).toFixed(2)),
        p.category,
        p.item,
        p.proofFileName,
        p.status,
      ]),
    },
  ]);

  const allEntries = [
    { name: "01_audit_summary.pdf", data: summaryPdfBuffer },
    { name: "02_monthly_audit_workbook.xlsx", data: workbookBuffer },
    ...zipEntries,
  ];

  const buffer = buildZipBuffer(allEntries);
  const safeLoc = cleanLocationSlug(data.locationName);
  const filename = `audit-pack-${data.month}${safeLoc ? `-${safeLoc}` : ""}.zip`;

  return {
    filename,
    buffer,
    stats: {
      ...data.summary,
      downloadedProofs,
      missingProofErrors,
      totalFilesInZip: allEntries.length,
    },
  };
}

function cleanLocationSlug(name) {
  const s = String(name || "")
    .toLowerCase()
    .trim();
  if (!s || s === "all locations") return "";
  return s.replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 24);
}
