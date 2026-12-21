/**
 * @file backend/scripts/send-monthly-email-report.js
 * @description Backend automation/CLI script for Send monthly email report.
 */

import { loadEnv } from "../src/config/env.js";
import { sendMonthlyEmailReportToManagers } from "../src/services/periodEmailReportService.js";

loadEnv();

try {
  const result = await sendMonthlyEmailReportToManagers();
  console.log(
    `3-month email report sent to ${result.recipients} manager(s), ${result.rows} dump row(s)`,
  );
} catch (error) {
  console.error("3-month email report failed", error);
  process.exitCode = 1;
}
