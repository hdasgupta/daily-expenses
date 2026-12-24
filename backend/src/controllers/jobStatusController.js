/**
 * @file backend/src/controllers/jobStatusController.js
 * @description Express request controller for Job Status Controller.
 * @exports status, tick, getSchedulerState, updateSchedulerState, updateJobState
 */

import { getJobStatus, runSchedulerTick } from "../services/jobStatusService.js";
import {
  isSchedulerActive,
  setSchedulerActive,
  setJobActive,
} from "../services/schedulerControlService.js";

export async function status(req, res) {
  const page = Number(req.query.page || 1);
  const pageSize = Number(req.query.pageSize || 10);
  const search = String(req.query.search || "");
  const jobName = String(req.query.jobName || "").trim();
  const isAdmin = String(req.user?.role || "").toLowerCase() === "admin";
  res.json(await getJobStatus({ page, pageSize, search, jobName, userId: req.user.id, isAdmin }));
}

export async function tick(req, res) {
  const outcome = await runSchedulerTick({ maxJobs: 1, budgetMs: 7000 });
  res.json(outcome);
}

export async function getSchedulerState(req, res) {
  res.json({ active: await isSchedulerActive() });
}

export async function updateSchedulerState(req, res) {
  const raw = req.body?.active;
  if (typeof raw !== "boolean") {
    return res.status(400).json({ error: "Boolean 'active' field is required" });
  }
  const result = await setSchedulerActive(raw, req.user?.id || null);
  res.json(result);
}

export async function updateJobState(req, res) {
  const jobName = String(req.params?.jobName || "").trim();
  const raw = req.body?.active;
  if (!jobName) {
    return res.status(400).json({ error: "jobName is required" });
  }
  if (typeof raw !== "boolean") {
    return res.status(400).json({ error: "Boolean 'active' field is required" });
  }
  const result = await setJobActive(jobName, raw, req.user?.id || null);
  res.json(result);
}
