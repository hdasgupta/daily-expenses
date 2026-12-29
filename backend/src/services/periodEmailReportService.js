/**
 * @file backend/src/services/periodEmailReportService.js
 * @description Unified parameterized email report service for daily, weekly, monthly, and yearly expense reports in Asia/Kolkata timezone.
 * @exports buildPeriodEmailReport, sendPeriodEmailReportToManagers, buildDailyEmailReport, sendDailyEmailReportToManagers, buildWeeklyEmailReport, sendWeeklyEmailReportToManagers, +4 more
 */

import { q } from "../db/index.js";
import { userSql } from "../../scripts/sql/userSql.js";
import {
  sendDailyEmailReport,
  sendWeeklyEmailReport,
  sendMonthlyEmailReport,
  sendYearlyEmailReport,
} from "./mailService.js";
import { buildDailyEmailReportPdf } from "./dailyEmailReportPdfService.js";
import { buildPeriodEmailHtml } from "./emailReportHtmlService.js";
import { buildWeeklyEmailReportPdf } from "./weeklyEmailReportPdfService.js";
import { buildMonthlyEmailReportPdf } from "./monthlyEmailReportPdfService.js";
import { buildYearlyEmailReportPdf } from "./yearlyEmailReportPdfService.js";
import { dateMinusDays, nowIso, toIsoDateString } from "../utils/dates.js";
import { signedObjectUrl } from "./storageService.js";

function buildDumpSql(startExpr) {
  return `SELECT e.id AS expense_id, e.total_cost, e.expense_date AS date,
      c.name AS category,
      COALESCE(i.name, e.other_item, 'Total') AS item,
      s.full_name AS survivor,
      es.amount AS price,
      e.comment,
      e.proof_key
    FROM (SELECT * FROM public.expenses WHERE COALESCE(is_deleted, FALSE) = FALSE) e
    JOIN public.categories c ON c.id = e.category_id
    LEFT JOIN public.items i ON i.id = e.item_id
    LEFT JOIN public.expense_shares es ON es.expense_id = e.id
    LEFT JOIN public.survivors s ON s.id = es.survivor_id
    WHERE e.expense_date >= ${startExpr}
      AND e.expense_date <= ((now() AT TIME ZONE 'Asia/Kolkata')::date - INTERVAL '1 day')::date
    ORDER BY e.expense_date, e.id, s.full_name`;
}

function buildRangeSeriesSql(
  cteName,
  startCol,
  endCol,
  startExpr,
  endExpr,
  intervalExpr,
  leastToday,
) {
  const endField = leastToday
    ? `LEAST(${endExpr}, ((now() AT TIME ZONE 'Asia/Kolkata')::date - INTERVAL '1 day')::date)`
    : endExpr;
  return `WITH ${cteName} AS (
      SELECT gs::date AS ${startCol},
             ${endField} AS ${endCol}
      FROM generate_series(
        ${startExpr},
        ${leastToday ? `date_trunc('${intervalExpr}', ((now() AT TIME ZONE 'Asia/Kolkata')::date - INTERVAL '1 day')::date)::date` : `((now() AT TIME ZONE 'Asia/Kolkata')::date - INTERVAL '7 days')::date`},
        INTERVAL '1 ${intervalExpr === "week" ? "week" : intervalExpr}'
      ) AS gs
    )`;
}

const DAILY_REPORT_SQL = {
  dailySummary: `WITH days AS (
      SELECT gs::date AS day
      FROM generate_series(
        ((now() AT TIME ZONE 'Asia/Kolkata')::date - INTERVAL '7 days')::date,
        ((now() AT TIME ZONE 'Asia/Kolkata')::date - INTERVAL '1 day')::date,
        INTERVAL '1 day'
      ) AS gs
    )
    SELECT d.day,
      COALESCE(SUM(e.total_cost), 0) AS total,
      COUNT(e.id)::int AS expense_count
    FROM days d
    LEFT JOIN (SELECT * FROM public.expenses WHERE COALESCE(is_deleted, FALSE) = FALSE) e ON e.expense_date = d.day
    GROUP BY d.day
    ORDER BY d.day`,
  survivorSummary: `WITH days AS (
      SELECT gs::date AS day
      FROM generate_series(
        ((now() AT TIME ZONE 'Asia/Kolkata')::date - INTERVAL '7 days')::date,
        ((now() AT TIME ZONE 'Asia/Kolkata')::date - INTERVAL '1 day')::date,
        INTERVAL '1 day'
      ) AS gs
    )
    SELECT d.day, s.full_name AS survivor,
      COALESCE(SUM(es.amount), 0) AS total
    FROM days d
    JOIN (SELECT * FROM public.expenses WHERE COALESCE(is_deleted, FALSE) = FALSE) e ON e.expense_date = d.day
    JOIN public.expense_shares es ON es.expense_id = e.id
    JOIN public.survivors s ON s.id = es.survivor_id
    GROUP BY d.day, s.id, s.full_name
    ORDER BY d.day, s.full_name`,
  dump: buildDumpSql("((now() AT TIME ZONE 'Asia/Kolkata')::date - INTERVAL '7 days')::date"),
};

const WEEKLY_CTE = `WITH weeks AS (
      SELECT gs::date AS week_start,
             (gs::date + 6) AS week_end
      FROM generate_series(
        ((now() AT TIME ZONE 'Asia/Kolkata')::date - INTERVAL '28 days')::date,
        ((now() AT TIME ZONE 'Asia/Kolkata')::date - INTERVAL '7 days')::date,
        INTERVAL '7 days'
      ) AS gs
    )`;

const WEEKLY_REPORT_SQL = {
  weeklySummary: `${WEEKLY_CTE}
    SELECT w.week_start, w.week_end,
      COALESCE(SUM(e.total_cost), 0) AS total,
      COUNT(e.id)::int AS expense_count
    FROM weeks w
    LEFT JOIN (SELECT * FROM public.expenses WHERE COALESCE(is_deleted, FALSE) = FALSE) e
      ON e.expense_date >= w.week_start
     AND e.expense_date <= w.week_end
    GROUP BY w.week_start, w.week_end
    ORDER BY w.week_start`,
  survivorSummary: `${WEEKLY_CTE}
    SELECT w.week_start, w.week_end,
      s.full_name AS survivor,
      COALESCE(SUM(es.amount), 0) AS total
    FROM weeks w
    JOIN (SELECT * FROM public.expenses WHERE COALESCE(is_deleted, FALSE) = FALSE) e
      ON e.expense_date >= w.week_start
     AND e.expense_date <= w.week_end
    JOIN public.expense_shares es ON es.expense_id = e.id
    JOIN public.survivors s ON s.id = es.survivor_id
    GROUP BY w.week_start, w.week_end, s.id, s.full_name
    ORDER BY w.week_start, s.full_name`,
  dump: buildDumpSql("((now() AT TIME ZONE 'Asia/Kolkata')::date - INTERVAL '28 days')::date"),
};

const MONTHLY_START =
  "(date_trunc('month', ((now() AT TIME ZONE 'Asia/Kolkata')::date - INTERVAL '1 day')::date) - INTERVAL '2 months')::date";
const MONTHLY_CTE = buildRangeSeriesSql(
  "months",
  "month_start",
  "month_end",
  MONTHLY_START,
  "(gs::date + INTERVAL '1 month - 1 day')::date",
  "month",
  true,
);

const MONTHLY_REPORT_SQL = {
  monthlySummary: `${MONTHLY_CTE}
    SELECT m.month_start, m.month_end,
      COALESCE(SUM(e.total_cost), 0) AS total,
      COUNT(e.id)::int AS expense_count
    FROM months m
    LEFT JOIN (SELECT * FROM public.expenses WHERE COALESCE(is_deleted, FALSE) = FALSE) e
      ON e.expense_date >= m.month_start
     AND e.expense_date <= m.month_end
    GROUP BY m.month_start, m.month_end
    ORDER BY m.month_start`,
  survivorSummary: `${MONTHLY_CTE}
    SELECT m.month_start, m.month_end,
      s.full_name AS survivor,
      COALESCE(SUM(es.amount), 0) AS total
    FROM months m
    JOIN (SELECT * FROM public.expenses WHERE COALESCE(is_deleted, FALSE) = FALSE) e
      ON e.expense_date >= m.month_start
     AND e.expense_date <= m.month_end
    JOIN public.expense_shares es ON es.expense_id = e.id
    JOIN public.survivors s ON s.id = es.survivor_id
    GROUP BY m.month_start, m.month_end, s.id, s.full_name
    ORDER BY m.month_start, s.full_name`,
  dump: buildDumpSql(MONTHLY_START),
};

const YEARLY_START =
  "(date_trunc('year', ((now() AT TIME ZONE 'Asia/Kolkata')::date - INTERVAL '1 day')::date) - INTERVAL '1 year')::date";
const YEARLY_CTE = buildRangeSeriesSql(
  "years",
  "year_start",
  "year_end",
  YEARLY_START,
  "(gs::date + INTERVAL '1 year - 1 day')::date",
  "year",
  true,
);

const YEARLY_REPORT_SQL = {
  yearlySummary: `${YEARLY_CTE}
    SELECT y.year_start, y.year_end,
      COALESCE(SUM(e.total_cost), 0) AS total,
      COUNT(e.id)::int AS expense_count
    FROM years y
    LEFT JOIN (SELECT * FROM public.expenses WHERE COALESCE(is_deleted, FALSE) = FALSE) e
      ON e.expense_date >= y.year_start
     AND e.expense_date <= y.year_end
    GROUP BY y.year_start, y.year_end
    ORDER BY y.year_start`,
  survivorSummary: `${YEARLY_CTE}
    SELECT y.year_start, y.year_end,
      s.full_name AS survivor,
      COALESCE(SUM(es.amount), 0) AS total
    FROM years y
    JOIN (SELECT * FROM public.expenses WHERE COALESCE(is_deleted, FALSE) = FALSE) e
      ON e.expense_date >= y.year_start
     AND e.expense_date <= y.year_end
    JOIN public.expense_shares es ON es.expense_id = e.id
    JOIN public.survivors s ON s.id = es.survivor_id
    GROUP BY y.year_start, y.year_end, s.id, s.full_name
    ORDER BY y.year_start, s.full_name`,
  dump: buildDumpSql(YEARLY_START),
};

function createPeriodMapper(prefix) {
  if (prefix === "day") {
    return {
      summary: (row) => ({
        date: toIsoDateString(row.day),
        total: Number(row.total || 0),
        expenseCount: Number(row.expense_count || 0),
      }),
      survivor: (row) => ({
        date: toIsoDateString(row.day),
        survivor: row.survivor || "Unknown",
        total: Number(row.total || 0),
      }),
      endField: "date",
    };
  }
  const startKey = `${prefix}Start`;
  const endKey = `${prefix}End`;
  const startCol = `${prefix}_start`;
  const endCol = `${prefix}_end`;
  return {
    summary: (row) => ({
      [startKey]: toIsoDateString(row[startCol]),
      [endKey]: toIsoDateString(row[endCol]),
      total: Number(row.total || 0),
      expenseCount: Number(row.expense_count || 0),
    }),
    survivor: (row) => ({
      [startKey]: toIsoDateString(row[startCol]),
      [endKey]: toIsoDateString(row[endCol]),
      survivor: row.survivor || "Unknown",
      total: Number(row.total || 0),
    }),
    endField: endKey,
  };
}

const PERIOD_REPORT_CONFIG = {
  daily: {
    summarySql: DAILY_REPORT_SQL.dailySummary,
    survivorSql: DAILY_REPORT_SQL.survivorSummary,
    dumpSql: DAILY_REPORT_SQL.dump,
    summaryKey: "dailySummary",
    mapper: createPeriodMapper("day"),
    buildPdf: buildDailyEmailReportPdf,
    sendEmail: sendDailyEmailReport,
  },
  weekly: {
    summarySql: WEEKLY_REPORT_SQL.weeklySummary,
    survivorSql: WEEKLY_REPORT_SQL.survivorSummary,
    dumpSql: WEEKLY_REPORT_SQL.dump,
    summaryKey: "weeklySummary",
    mapper: createPeriodMapper("week"),
    buildPdf: buildWeeklyEmailReportPdf,
    sendEmail: sendWeeklyEmailReport,
  },
  monthly: {
    summarySql: MONTHLY_REPORT_SQL.monthlySummary,
    survivorSql: MONTHLY_REPORT_SQL.survivorSummary,
    dumpSql: MONTHLY_REPORT_SQL.dump,
    summaryKey: "monthlySummary",
    mapper: createPeriodMapper("month"),
    buildPdf: buildMonthlyEmailReportPdf,
    sendEmail: sendMonthlyEmailReport,
  },
  yearly: {
    summarySql: YEARLY_REPORT_SQL.yearlySummary,
    survivorSql: YEARLY_REPORT_SQL.survivorSummary,
    dumpSql: YEARLY_REPORT_SQL.dump,
    summaryKey: "yearlySummary",
    mapper: createPeriodMapper("year"),
    buildPdf: buildYearlyEmailReportPdf,
    sendEmail: sendYearlyEmailReport,
  },
};

async function mapDumpRows(rows) {
  const proofCache = new Map();
  const getCachedProofUrl = async (key) => {
    if (!key) return null;
    if (!proofCache.has(key)) {
      proofCache.set(key, signedObjectUrl(key));
    }
    return proofCache.get(key);
  };
  return Promise.all(
    rows.map(async (row) => ({
      date: toIsoDateString(row.date),
      category: row.category || "—",
      item: row.item || "—",
      survivor: row.survivor || "—",
      price: Number(row.price || 0),
      expenseId: row.expense_id,
      totalCost: Number(row.total_cost || 0),
      comment: row.comment || "—",
      proofUrl: await getCachedProofUrl(row.proof_key),
    })),
  );
}

export async function buildPeriodEmailReport(period) {
  const cfg = PERIOD_REPORT_CONFIG[period];
  if (!cfg) throw new Error(`Unsupported email report period: ${period}`);
  const [summary, survivors, dump] = await Promise.all([
    q(cfg.summarySql),
    q(cfg.survivorSql),
    q(cfg.dumpSql),
  ]);
  return {
    generatedAt: nowIso(),
    [cfg.summaryKey]: summary.rows.map(cfg.mapper.summary),
    survivorSummary: survivors.rows.map(cfg.mapper.survivor),
    dump: await mapDumpRows(dump.rows),
  };
}

export async function sendPeriodEmailReportToManagers(period) {
  const cfg = PERIOD_REPORT_CONFIG[period];
  if (!cfg) throw new Error(`Unsupported email report period: ${period}`);
  const report = await buildPeriodEmailReport(period);
  const html = buildPeriodEmailHtml(period, report);
  const result = await q(userSql.managers);
  const summaryRows = report[cfg.summaryKey] || [];
  const reportDate = summaryRows[summaryRows.length - 1]?.[cfg.mapper.endField] || dateMinusDays(1);
  for (const row of result.rows) {
    await cfg.sendEmail(row.email, html, reportDate);
  }
  return { recipients: result.rows.length, rows: report.dump.length };
}

export const buildDailyEmailReport = () => buildPeriodEmailReport("daily");
export const sendDailyEmailReportToManagers = () => sendPeriodEmailReportToManagers("daily");
export const buildWeeklyEmailReport = () => buildPeriodEmailReport("weekly");
export const sendWeeklyEmailReportToManagers = () => sendPeriodEmailReportToManagers("weekly");
export const buildMonthlyEmailReport = () => buildPeriodEmailReport("monthly");
export const sendMonthlyEmailReportToManagers = () => sendPeriodEmailReportToManagers("monthly");
export const buildYearlyEmailReport = () => buildPeriodEmailReport("yearly");
export const sendYearlyEmailReportToManagers = () => sendPeriodEmailReportToManagers("yearly");

export { DAILY_REPORT_SQL, WEEKLY_REPORT_SQL, MONTHLY_REPORT_SQL, YEARLY_REPORT_SQL };
