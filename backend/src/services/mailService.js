/**
 * @file backend/src/services/mailService.js
 * @description High-level transactional and scheduled report email senders.
 */

import { env, DEFAULT_EMAIL_API_KEY } from "../config/env.js";
import { isSchedulerActive } from "./schedulerControlService.js";
import {
  EMAIL_API_MAX_RETRIES,
  EMAIL_API_RETRY_DELAYS_MS,
  formatNetworkError,
  getCandidateEmailUrls,
  isRetryableStatus,
  logEmailEvent,
  sendEmailHttpRequest,
  sleep,
  stripHtmlTags,
} from "./mail/mailTransport.js";
import {
  buildPasswordOtpHtml,
  escapeHtml,
  filterAllowedRecipients,
  normalizeAttachments,
} from "./mail/mailTemplates.js";

export async function postEmail(payload) {
  if (!(await isSchedulerActive())) {
    logEmailEvent("email_blocked_scheduler_inactive", {
      recipient: String(payload?.to || "").trim(),
      subject: String(payload?.subject || "").trim(),
    });
    return { skipped: true, reason: "Scheduler is inactive" };
  }
  const rawRecipient = String(payload.to || "").trim();
  const recipient = filterAllowedRecipients(rawRecipient);
  const filteredCc = payload.cc ? filterAllowedRecipients(payload.cc) : undefined;
  const filteredBcc = payload.bcc ? filterAllowedRecipients(payload.bcc) : undefined;
  const subject = String(payload.subject || "").trim();

  if (rawRecipient && !recipient) {
    logEmailEvent("email_api_recipient_blocked", {
      blockedRecipient: rawRecipient,
      subject,
    });
    return;
  }
  const normalizedAttachments = normalizeAttachments(payload.attachments);
  const attachmentCount = Array.isArray(normalizedAttachments) ? normalizedAttachments.length : 0;
  const candidateUrls = getCandidateEmailUrls();

  if (!recipient) {
    throw new Error("Email recipient (to) is required");
  }

  if (!candidateUrls.length) {
    logEmailEvent("email_api_not_configured", {
      recipient,
      subject,
      attachmentCount,
    });

    if (env.nodeEnv !== "production") {
      console.log("[EMAIL API PREVIEW]", JSON.stringify(payload));
    }

    return;
  }

  const textBody =
    payload.textBody || stripHtmlTags(payload.htmlBody) || subject || "Attached expense report.";
  const htmlBody = payload.htmlBody || `<p>${escapeHtml(textBody)}</p>`;
  const apiKey = env.emailApiKey || DEFAULT_EMAIL_API_KEY;

  const bodyString = JSON.stringify({
    ...payload,
    to: recipient,
    ...(payload.cc !== undefined ? { cc: filteredCc || "" } : {}),
    ...(payload.bcc !== undefined ? { bcc: filteredBcc || "" } : {}),
    subject,
    htmlBody,
    textBody,
    body: textBody,
    ...(normalizedAttachments ? { attachments: normalizedAttachments } : {}),
    apiKey,
  });

  let lastError = null;

  for (let urlIndex = 0; urlIndex < candidateUrls.length; urlIndex += 1) {
    const targetUrl = candidateUrls[urlIndex];

    for (let attempt = 1; attempt <= EMAIL_API_MAX_RETRIES + 1; attempt += 1) {
      const startedAt = Date.now();

      logEmailEvent("email_api_request_started", {
        recipient,
        subject,
        attachmentCount,
        url: targetUrl,
        attempt,
        maxAttempts: EMAIL_API_MAX_RETRIES + 1,
      });

      try {
        const response = await sendEmailHttpRequest(targetUrl, bodyString);

        if (response.ok) {
          logEmailEvent("email_api_request_succeeded", {
            recipient,
            subject,
            status: response.status,
            responseBody: String(response.text || "").slice(0, 500),
            durationMs: Date.now() - startedAt,
            attempt,
          });
          return;
        }

        const retryable = isRetryableStatus(response.status);
        const hasRetriesRemaining = attempt <= EMAIL_API_MAX_RETRIES;

        logEmailEvent("email_api_request_failed", {
          recipient,
          subject,
          status: response.status,
          statusText: response.statusText,
          errorReason: response.errorReason,
          responseBody: String(response.text || "").slice(0, 1000),
          durationMs: Date.now() - startedAt,
          attempt,
          retryable,
          retriesRemaining: Math.max(EMAIL_API_MAX_RETRIES - attempt + 1, 0),
        });

        lastError = new Error(
          response.errorReason ||
            "Email API returned HTTP " +
              response.status +
              (response.text ? ": " + String(response.text).slice(0, 500) : ""),
        );

        if (!retryable || !hasRetriesRemaining) {
          break;
        }

        const delayMs =
          EMAIL_API_RETRY_DELAYS_MS[Math.min(attempt - 1, EMAIL_API_RETRY_DELAYS_MS.length - 1)];
        await sleep(delayMs);
      } catch (error) {
        const formattedMsg = formatNetworkError(error);
        lastError = new Error(formattedMsg);
        const hasRetriesRemaining = attempt <= EMAIL_API_MAX_RETRIES;

        logEmailEvent("email_api_request_exception", {
          recipient,
          subject,
          durationMs: Date.now() - startedAt,
          error: formattedMsg,
          attempt,
          retryable: hasRetriesRemaining,
          retriesRemaining: Math.max(EMAIL_API_MAX_RETRIES - attempt + 1, 0),
        });

        if (hasRetriesRemaining) {
          const delayMs =
            EMAIL_API_RETRY_DELAYS_MS[Math.min(attempt - 1, EMAIL_API_RETRY_DELAYS_MS.length - 1)];
          await sleep(delayMs);
          continue;
        }
      }
    }
  }

  throw lastError || new Error("Email API request failed");
}

export async function sendPasswordOtp(email, otp, ttlMinutes) {
  const organizationName = env.organizationName || "Rehabilitation Center";

  const text =
    `Your ${organizationName} password reset OTP is ` +
    otp +
    `. It expires in ` +
    ttlMinutes +
    ` minutes.`;

  await postEmail({
    to: email,
    subject: organizationName + " — Password Reset OTP",
    htmlBody: buildPasswordOtpHtml(otp, ttlMinutes),
    textBody: text,
  });
}

function buildReportAttachment(content, baseName, options = {}) {
  const buf =
    typeof content === "string" ? Buffer.from(content, "utf8") : Buffer.from(content || "");
  const looksLikePdf = buf.length >= 4 && buf.subarray(0, 4).toString("ascii") === "%PDF";
  const isHtml = options.isHtml === true || typeof content === "string" || !looksLikePdf;
  return {
    filename: baseName + (isHtml ? ".html" : ".pdf"),
    mimeType: isHtml ? "text/html" : "application/pdf",
    content: buf.toString("base64"),
  };
}

export async function sendDashboardEmail(email, reportContent, reportDate) {
  const attachment = buildReportAttachment(reportContent, "expense-dashboard-" + reportDate);
  const text =
    "Attached is the interactive HTML expense dashboard for " +
    reportDate +
    ". Open the attachment in any browser for interactive charts, searchable breakdowns, and light/dark mode (works offline).";

  await postEmail({
    to: email,
    subject: "Expense Dashboard (Interactive HTML) — " + reportDate,
    htmlBody: "<p>" + text + "</p>",
    textBody: text,
    attachments: [attachment],
  });
}

export async function sendDailyEmailReport(email, reportContent, reportDate) {
  const attachment = buildReportAttachment(reportContent, "expense-7-day-report-" + reportDate);
  const text =
    "Attached is the interactive HTML 7-day expense report containing interactive charts, daily & survivor summaries, and searchable expense details with clickable proof links.";

  await postEmail({
    to: email,
    subject:
      "Expense Report (Interactive HTML) — Daily Expenses & Survivor Details — Last 7 Days — " +
      reportDate,
    htmlBody: "<p>" + text + "</p>",
    textBody: text,
    attachments: [attachment],
  });
}

export async function sendWeeklyEmailReport(email, reportContent, reportDate) {
  const attachment = buildReportAttachment(reportContent, "expense-4-week-report-" + reportDate);
  const text =
    "Attached is the interactive HTML 4-week expense report containing interactive charts, weekly & survivor summaries, and searchable expense details with clickable proof links.";

  await postEmail({
    to: email,
    subject:
      "Expense Report (Interactive HTML) — Weekly Expenses & Survivor Details — Last 4 Weeks — " +
      reportDate,
    htmlBody: "<p>" + text + "</p>",
    textBody: text,
    attachments: [attachment],
  });
}

export async function sendYearlyEmailReport(email, reportContent, reportDate) {
  const attachment = buildReportAttachment(reportContent, "expense-2-year-report-" + reportDate);
  const text =
    "Attached is the interactive HTML 2-year expense report containing interactive charts, yearly & survivor summaries, and searchable expense details with clickable proof links.";

  await postEmail({
    to: email,
    subject:
      "Expense Report (Interactive HTML) — Yearly Expenses & Survivor Details — Last 2 Years — " +
      reportDate,
    htmlBody: "<p>" + text + "</p>",
    textBody: text,
    attachments: [attachment],
  });
}

export async function sendMonthlyEmailReport(email, reportContent, reportDate) {
  const attachment = buildReportAttachment(reportContent, "expense-3-month-report-" + reportDate);
  const text =
    "Attached is the interactive HTML 3-month expense report containing interactive charts, monthly & survivor summaries, and searchable expense details with clickable proof links.";

  await postEmail({
    to: email,
    subject:
      "Expense Report (Interactive HTML) — Monthly Expenses & Survivor Details — Last 3 Months — " +
      reportDate,
    htmlBody: "<p>" + text + "</p>",
    textBody: text,
    attachments: [attachment],
  });
}

export async function sendReportEmail(email, reportContent, options = {}) {
  const reportDate = new Intl.DateTimeFormat("en-CA", {
    timeZone: env.appTimezone,
  }).format(new Date());

  const attachment = buildReportAttachment(reportContent, "expense-report-" + reportDate, options);

  const subject =
    options.subject ||
    "Expense Report (Interactive HTML) — Expense Summary & Details — " + reportDate;

  const htmlBody =
    options.htmlBody ||
    "<p>Attached is your self-contained interactive HTML expense report containing charts, summary, and searchable expense details with proof links.</p>";

  const textBody =
    options.textBody ||
    stripHtmlTags(htmlBody) ||
    "Attached is your self-contained interactive HTML expense report containing charts, summary, and searchable expense details with proof links.";

  await postEmail({
    to: email,
    subject,
    htmlBody,
    textBody,
    attachments: [attachment],
  });
}

export async function sendDailyPlannedRecipeEmail(email, planDate, sections) {
  const safe = (value) => escapeHtml(value ?? "—");
  const sectionHtml = sections
    .map((section, index) => {
      const content = section.recipes.length
        ? `<ul style="margin:12px 0 0;padding-left:22px">${section.recipes.map((recipe) => `<li style="padding:5px 0;color:#26364b"><strong>${safe(recipe.name)}</strong>${recipe.category ? ` <span style="color:#64748b">(${safe(recipe.category)})</span>` : ""}<div style="font-size:12px;color:#64748b;margin-top:3px">${safe(recipe.location)} · Serves ${safe(recipe.servings)}</div></li>`).join("")}</ul>`
        : `<div style="margin-top:12px;padding:12px 14px;border-radius:8px;background:#f8fafc;color:#64748b;font-style:italic">No planned recipe under this section.</div>`;
      return `<tr><td style="padding:0 0 14px"><div style="border:1px solid #e2e8f0;border-radius:12px;overflow:hidden"><div style="background:${index % 2 === 0 ? "#eef4ff" : "#f0fdfa"};padding:13px 16px;color:#17345f;font-size:16px;font-weight:bold">${safe(section.meal)}</div><div style="padding:14px 16px">${content}</div></div></td></tr>`;
    })
    .join("");
  const htmlBody = `<!doctype html><html><body style="margin:0;padding:0;background:#f1f5f9;font-family:Arial,Helvetica,sans-serif;color:#172033"><div style="padding:24px 10px"><div style="max-width:720px;margin:0 auto;background:#fff;border:1px solid #e2e8f0;border-radius:18px;overflow:hidden"><div style="padding:28px 30px;background:linear-gradient(135deg,#163b70,#287a78);color:#fff"><div style="font-size:11px;letter-spacing:2px;text-transform:uppercase;opacity:.9">${safe(env.organizationName || "Daily Expenses")}</div><h1 style="margin:10px 0 5px;font-size:26px;line-height:1.25">Daily Planned Recipes</h1><div style="font-size:15px;opacity:.95">${safe(planDate)}</div></div><div style="padding:24px 22px"><p style="margin:0 0 20px;line-height:1.6;color:#475569">Here is the diet chart planned for today, from breakfast through dinner.</p><table role="presentation" width="100%" cellspacing="0" cellpadding="0">${sectionHtml}</table><div style="margin-top:8px;padding-top:16px;border-top:1px solid #e2e8f0;color:#94a3b8;font-size:11px;line-height:1.5">Automatically generated at 6:00 AM India Standard Time. If no recipes are planned for the day, no email is sent.</div></div></div></div></body></html>`;
  const textBody = [
    `Daily Planned Recipes — ${planDate}`,
    ...sections.map(
      (section) =>
        `${section.meal}:\n${section.recipes.length ? section.recipes.map((recipe) => `- ${recipe.name} (${recipe.location}; serves ${recipe.servings})`).join("\n") : "No planned recipe under this section."}`,
    ),
  ].join("\n\n");
  await postEmail({
    to: email,
    subject: `Daily Planned Recipes — ${planDate}`,
    htmlBody,
    textBody,
  });
}

export async function sendMarketingListEmail(email, purchaseDate, items) {
  const safe = (value) =>
    String(value ?? "—")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");

  const grouped = new Map();
  for (const item of Array.isArray(items) ? items : []) {
    const cat = String(item?.category_name || "Uncategorized").trim() || "Uncategorized";
    if (!grouped.has(cat)) grouped.set(cat, []);
    grouped.get(cat).push(item);
  }
  const sortedCategories = Array.from(grouped.entries()).sort((a, b) => a[0].localeCompare(b[0]));

  const categorySectionsHtml = sortedCategories
    .map(([categoryName, catItems]) => {
      const rows = catItems
        .map(
          (item) =>
            `<tr><td style="padding:10px 12px;border-bottom:1px solid #e5e7eb"><b>${safe(item.item_name)}</b></td><td style="padding:10px 12px;border-bottom:1px solid #e5e7eb">${safe(item.quantity ?? "—")} ${safe(item.unit_name || "")}</td><td style="padding:10px 12px;border-bottom:1px solid #e5e7eb">${safe(item.location_name || "—")}</td></tr>`,
        )
        .join("");
      return `<div style="margin-bottom:18px;border:1px solid #e2e8f0;border-radius:10px;overflow:hidden"><div style="background:#eef3fb;padding:10px 14px;font-weight:bold;color:#17345f;font-size:15px">${safe(categoryName)} <span style="font-weight:normal;color:#64748b;font-size:13px">(${catItems.length})</span></div><table style="width:100%;border-collapse:collapse;font-size:14px"><thead><tr style="background:#f8fafc;text-align:left"><th style="padding:9px 12px;border-bottom:1px solid #e5e7eb">Item</th><th style="padding:9px 12px;border-bottom:1px solid #e5e7eb">Quantity</th><th style="padding:9px 12px;border-bottom:1px solid #e5e7eb">Location</th></tr></thead><tbody>${rows}</tbody></table></div>`;
    })
    .join("");

  const textBody = [
    `Marketing List for ${purchaseDate}`,
    ...sortedCategories.map(
      ([categoryName, catItems]) =>
        `${categoryName}:
` +
        catItems
          .map(
            (item) =>
              `- ${item.item_name}: ${item.quantity ?? "—"} ${item.unit_name || ""} (${item.location_name || "—"})`,
          )
          .join("\n"),
    ),
  ].join("\n\n");

  const htmlBody = `<div style="font-family:Arial,sans-serif;background:#f3f6fb;padding:24px;color:#172033"><div style="max-width:760px;margin:auto;background:#fff;border-radius:14px;overflow:hidden;border:1px solid #dfe6f0"><div style="background:#1f4b99;color:white;padding:24px 28px"><div style="font-size:12px;letter-spacing:2px;text-transform:uppercase;opacity:.85">${safe(env.organizationName || "Daily Expenses")}</div><h1 style="margin:10px 0 4px;font-size:26px">Today's Marketing List</h1><div>${safe(purchaseDate)}</div></div><div style="padding:24px"><p style="color:#475569;margin-top:0">Items scheduled for purchase today are grouped by category below.</p>${categorySectionsHtml}<p style="margin-top:22px;color:#64748b;font-size:12px">Automatically generated daily reminder. Please refer to the Marketing List in the application for updates.</p></div></div></div>`;

  await postEmail({
    to: email,
    subject: `Marketing List for ${purchaseDate}`,
    htmlBody,
    textBody,
  });
}
