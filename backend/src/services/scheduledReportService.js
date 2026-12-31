/**
 * @file backend/src/services/scheduledReportService.js
 * @description Scheduled report execution, email rendering, and barrel re-exports for CRUD.
 */

import { q } from "../db/index.js";
import { getDashboardDefinition, runDashboardReport } from "./dashboardReportService.js";
import { sendReportEmail } from "./mailService.js";
import { buildScheduledReportHtml } from "./emailReportHtmlService.js";
import { signedObjectUrl } from "./storageService.js";
import { nowIso, toIsoDateString } from "../utils/dates.js";
import {
  formatScheduledFilterSummary,
  normalizeScheduledFilters,
  reportFrequency,
  resolveScheduledReportFilters,
} from "./scheduledReport/scheduledReportHelpers.js";
export {
  formatScheduledFilterSummary,
  normalizePayload,
  normalizeScheduledFilters,
  reportFrequency,
} from "./scheduledReport/scheduledReportHelpers.js";
export {
  createScheduledReportJob,
  deleteScheduledReportJob,
  getScheduledReportForExecution,
  listScheduledReportJobs,
  listScheduledReportRecipients,
  updateScheduledReportJob,
} from "./scheduledReport/scheduledReportCrud.js";

function rawDumpSql(extraClauses = []) {
  const filterSql = extraClauses.length ? `\n       AND ${extraClauses.join("\n       AND ")}` : "";
  return `
    SELECT e.id AS expense_id,
           e.expense_date,
           c.name AS category,
           COALESCE(i.name, e.other_item, 'Total') AS item,
           e.total_cost,
           e.comment,
           e.proof_key,
           s.full_name AS survivor,
           es.amount AS share_price
      FROM (SELECT * FROM public.expenses WHERE COALESCE(is_deleted, FALSE) = FALSE) e
      JOIN public.categories c
        ON c.id = e.category_id
      LEFT JOIN public.items i
        ON i.id = e.item_id
      LEFT JOIN public.expense_shares es
        ON es.expense_id = e.id
      LEFT JOIN public.survivors s
        ON s.id = es.survivor_id
     WHERE e.expense_date >= $1
       AND e.expense_date <= $2${filterSql}
     ORDER BY e.expense_date,
              e.id,
              s.full_name
     LIMIT 5000`;
}

function enumeratePeriodBuckets(unit, count, dateFrom) {
  if (!dateFrom) return [];
  const [y, m, d] = String(dateFrom).slice(0, 10).split("-").map(Number);
  if (!y || !m || !d) return [];

  if (unit === "day") {
    return Array.from({ length: count }, (_, idx) => {
      const dt = new Date(Date.UTC(y, m - 1, d + idx));
      return dt.toISOString().slice(0, 10);
    });
  }

  if (unit === "week") {
    return Array.from({ length: count }, (_, idx) => {
      const dt = new Date(Date.UTC(y, m - 1, d + idx * 7));
      return dt.toISOString().slice(0, 10);
    });
  }

  if (unit === "month") {
    return Array.from({ length: count }, (_, idx) => {
      const dt = new Date(Date.UTC(y, m - 1 + idx, 1));
      return dt.toISOString().slice(0, 10);
    });
  }

  if (unit === "year") {
    return Array.from({ length: count }, (_, idx) => y + idx);
  }

  return [];
}

export async function buildScheduledReport(reportKey, rawFilters = {}) {
  const resolvedFilters = await resolveScheduledReportFilters(rawFilters);
  const filterSummaryText = formatScheduledFilterSummary(resolvedFilters);
  const definition = getDashboardDefinition(reportKey);
  const summary = await runDashboardReport(reportKey, "summary", resolvedFilters);
  summary.filters = resolvedFilters;
  summary.filterSummaryText = filterSummaryText;

  const match = String(summary.rangeLabel || "").match(
    /^(\d{4}-\d{2}-\d{2}) to (\d{4}-\d{2}-\d{2})$/,
  );

  if (definition && match) {
    const periodColumn = definition.groupBy?.[0];
    const periods = enumeratePeriodBuckets(definition.unit, definition.count, match[1]);
    summary.periods = periods;
    summary.periodColumn = periodColumn;

    if (
      Array.isArray(definition.groupBy) &&
      definition.groupBy.length === 1 &&
      periodColumn &&
      periods.length
    ) {
      const byPeriod = new Map();
      for (const row of summary.rows || []) {
        const key =
          periodColumn === "year"
            ? String(Number(row[periodColumn]))
            : toIsoDateString(row[periodColumn]);
        byPeriod.set(key, Number(byPeriod.get(key) || 0) + Number(row.total || 0));
      }
      summary.rows = periods.map((periodValue) => {
        const key = String(periodValue);
        return {
          [periodColumn]: periodValue,
          total: Number(byPeriod.get(key) || 0),
        };
      });
    }
  }

  let dumpRows = [];

  if (match) {
    const params = [match[1], match[2]];
    const extraClauses = [];
    const categoryIds = (resolvedFilters.categories || []).filter((id) => /^\d+$/.test(id));
    if (categoryIds.length) {
      params.push(categoryIds);
      extraClauses.push(`e.category_id = ANY($${params.length}::bigint[])`);
    }
    const survivorIds = (resolvedFilters.survivors || []).filter((id) => /^\d+$/.test(id));
    if (survivorIds.length) {
      params.push(survivorIds);
      extraClauses.push(`es.survivor_id = ANY($${params.length}::bigint[])`);
    }

    const dumpResult = await q(rawDumpSql(extraClauses), params);
    const proofCache = new Map();

    const getCachedProofUrl = async (key) => {
      if (!key) return null;
      if (!proofCache.has(key)) {
        proofCache.set(key, signedObjectUrl(key));
      }
      return proofCache.get(key);
    };

    dumpRows = await Promise.all(
      dumpResult.rows.map(async (row) => ({
        ...row,
        expense_date: toIsoDateString(row.expense_date),
        total_cost: Number(row.total_cost || 0),
        share_price: row.share_price == null ? null : Number(row.share_price),
        proof_url: await getCachedProofUrl(row.proof_key),
      })),
    );
  } else {
    const rawResult = await runDashboardReport(reportKey, "drilldown", resolvedFilters);
    dumpRows = rawResult.rows || [];
  }

  return {
    summary,
    raw: dumpRows,
    generatedAt: nowIso(),
  };
}

function escapeHtmlText(value) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function formatScheduledEmailSubject(job, summary) {
  const definition = getDashboardDefinition(job.report_key);

  const reportLabel = definition?.label || "Expense Report";

  const rangeLabel = summary?.rangeLabel || "Selected reporting period";

  return "Scheduled Expense Report (Interactive HTML) — " + reportLabel + " — " + rangeLabel;
}

function formatScheduledEmailBody(job, summary, raw) {
  const definition = getDashboardDefinition(job.report_key);

  const reportLabel = definition?.label || "Expense Report";

  const rangeLabel = summary?.rangeLabel || "the selected reporting period";

  const rowCount = Array.isArray(raw) ? raw.length : 0;

  const filterText = summary?.filterSummaryText || "All categories and survivors";

  return `
    <p>
      Attached is the scheduled <strong>${escapeHtmlText(reportLabel)}</strong>
      interactive HTML report for <strong>${escapeHtmlText(rangeLabel)}</strong>.
    </p>
    <p>
      <strong>Filters applied:</strong> ${escapeHtmlText(filterText)}
    </p>
    <p>
      The interactive HTML attachment works offline and contains interactive charts, summary analysis,
      together with the underlying expense details and share
      information${rowCount ? ` (${rowCount} detail rows)` : ""}.
      Where available, expense proof links are included in the report.
    </p>
  `;
}

export async function sendScheduledReportJob(job) {
  if (job?.owner_disabled || job?.is_disabled) {
    return {
      recipients: 0,
      rows: 0,
      skipped: true,
      reportKey: job.report_key,
    };
  }
  const { summary, raw, generatedAt } = await buildScheduledReport(job.report_key, job.filters);

  const html = buildScheduledReportHtml({
    summary,
    raw,
    generatedAt,
  });

  const subject = formatScheduledEmailSubject(job, summary);

  const htmlBody = formatScheduledEmailBody(job, summary, raw);

  await sendReportEmail(job.owner_email, html, {
    subject,
    htmlBody,
  });

  return {
    recipients: 1,
    rows: raw.length,
    reportKey: job.report_key,
    reportTitle: getDashboardDefinition(job.report_key)?.label || job.report_key,
  };
}

