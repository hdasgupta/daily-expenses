/**
 * @file backend/src/services/auditPack/auditPackPdfSections.js
 * @description Renders sections 2 through 7 (categories, survivors, ledger, diet plan, stock-out, proof index) for Audit Pack PDFs.
 */

import { formatInr } from "./auditPackData.js";

export function renderAuditPackDetailSections({ registerSection, drawTable, data, proofIndex, proofUrlByExpenseId }) {
  const s = data.summary;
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
}
