/**
 * @file frontend/src/lib/gpayPdfMatcher.js
 * @description Proof PDF batch-matching helpers (unlinked S3 proof remapping and Dedup Proofs
 * printed-amount scanning) built on top of the generalized proofScanner engine.
 * @exports extractPaymentDateFromText, scanUnlinkedGpayPdfs, scanProofPdfAmounts
 */

import { fetchApiArrayBuffer } from "./api";
import { extractPaymentDateFromText, scanProofBatch } from "./proofScanner";

export { extractPaymentDateFromText };

export async function scanUnlinkedGpayPdfs({
  files = [],
  missingExpenses = [],
  mappedExpenses = [],
  concurrency = 5,
  onProgress,
  onFileScanned,
  isCancelled,
}) {
  const usedExpenseIds = new Set();
  for (const f of files) {
    if (!f.canRemap) continue;
    const list =
      Array.isArray(f.remapExpenses) && f.remapExpenses.length
        ? f.remapExpenses
        : f.remapExpense?.id
          ? [f.remapExpense]
          : [];
    for (const exp of list) {
      if (exp?.id) usedExpenseIds.add(Number(exp.id));
    }
  }
  const updatedFiles = [...files];

  const toScanEntries = [];
  for (let i = 0; i < updatedFiles.length; i += 1) {
    if (!updatedFiles[i].canRemap) {
      toScanEntries.push({ index: i, file: updatedFiles[i] });
    }
  }

  if (!toScanEntries.length) {
    const remappableCount = updatedFiles.filter(
      (f) => f.canRemap && (f.remapExpenses?.length || f.remapExpense?.id),
    ).length;
    return { files: updatedFiles, remappableCount };
  }

  await scanProofBatch({
    items: toScanEntries,
    fetchBuffer: (entry) =>
      fetchApiArrayBuffer(
        `/expenses/proofs/unlinked-pdf-file?key=${encodeURIComponent(entry.file.key)}`,
      ),
    extractAmount: true,
    extractDate: true,
    concurrency,
    isCancelled,
    onProgress: ({ current, total, threads, item }) => {
      onProgress?.({ current, total, threads, key: item?.file?.key || "" });
    },
    onItemScanned: ({ item: entry, result }) => {
      const { index: idx, file } = entry;
      if (result.error) {
        updatedFiles[idx] = {
          ...file,
          statusNote: `OCR scan failed: ${result.error}`,
        };
      } else {
        const ocrDate = result.date || "";
        const ocrAmount = result.amount;

        // Synchronous check+claim on usedExpenseIds avoids races across concurrent workers
        if (ocrDate && ocrAmount != null) {
          const unmappedMatches = missingExpenses.filter(
            (exp) =>
              !usedExpenseIds.has(Number(exp.id)) &&
              String(exp.expenseDate || "").slice(0, 10) === ocrDate &&
              Math.abs(Number(exp.amount || 0) - Number(ocrAmount)) < 0.01,
          );
          const mappedMatches = mappedExpenses.filter(
            (exp) =>
              String(exp.expenseDate || "").slice(0, 10) === ocrDate &&
              Math.abs(Number(exp.amount || 0) - Number(ocrAmount)) < 0.01,
          );
          if (unmappedMatches.length === 1) {
            const match = unmappedMatches[0];
            const mappedObj = {
              id: Number(match.id),
              expenseDate: match.expenseDate,
              amount: Number(match.amount || 0),
              itemName: match.itemName || "Expense",
            };
            usedExpenseIds.add(mappedObj.id);
            updatedFiles[idx] = {
              ...file,
              canRemap: true,
              ocrDate,
              ocrAmount,
              statusNote: `Matched by GPay (${ocrDate} · ₹${Number(ocrAmount).toFixed(2)})`,
              remapExpense: mappedObj,
              remapExpenses: [mappedObj],
            };
          } else if (unmappedMatches.length > 1) {
            updatedFiles[idx] = {
              ...file,
              ocrDate,
              ocrAmount,
              statusNote: `GPay OCR: ${ocrDate} · ₹${Number(ocrAmount).toFixed(2)} (${unmappedMatches.length} similar unmapped expenses found)`,
            };
          } else if (mappedMatches.length > 0) {
            updatedFiles[idx] = {
              ...file,
              ocrDate,
              ocrAmount,
              statusNote: `GPay OCR: ${ocrDate} · ₹${Number(ocrAmount).toFixed(2)} (similar expense already mapped)`,
            };
          } else {
            updatedFiles[idx] = {
              ...file,
              ocrDate,
              ocrAmount,
              statusNote: `GPay OCR: ${ocrDate} · ₹${Number(ocrAmount).toFixed(2)} (no expenses to map)`,
            };
          }
        } else {
          updatedFiles[idx] = {
            ...file,
            ocrDate,
            ocrAmount,
            statusNote: `GPay OCR: ${ocrDate || "no date"} · ${
              ocrAmount != null ? `₹${Number(ocrAmount).toFixed(2)}` : "no amount"
            }`,
          };
        }
      }

      const currentRemappable = updatedFiles.filter(
        (f) => f.canRemap && (f.remapExpenses?.length || f.remapExpense?.id),
      ).length;
      onFileScanned?.({
        index: idx,
        file: updatedFiles[idx],
        remappableCount: currentRemappable,
      });
    },
  });

  const remappableCount = updatedFiles.filter(
    (f) => f.canRemap && (f.remapExpenses?.length || f.remapExpense?.id),
  ).length;
  return { files: updatedFiles, remappableCount };
}

export async function scanProofPdfAmounts({
  items = [],
  concurrency = 3,
  onItemScanned,
  isCancelled,
}) {
  if (!Array.isArray(items) || !items.length) return {};

  const results = {};
  await scanProofBatch({
    items,
    fetchBuffer: (item) =>
      fetchApiArrayBuffer(`/expenses/${encodeURIComponent(item.expenseId)}/proof-file`),
    extractAmount: true,
    extractDate: false,
    concurrency,
    isCancelled,
    onItemScanned: ({ item, result }) => {
      const amount = result?.amount ?? null;
      results[item.id] = amount;
      onItemScanned?.({ id: item.id, amount });
    },
  });
  return results;
}
