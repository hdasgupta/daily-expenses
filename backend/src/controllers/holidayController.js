/**
 * @file backend/src/controllers/holidayController.js
 * @description Express request controller for Holiday Controller.
 * @exports metaList, list, create, update, remove
 */

import {
  createHoliday,
  deleteHoliday,
  listHolidays,
  updateHoliday,
} from "../models/holidayModel.js";

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function validatePayload(body = {}) {
  const holidayDate = String(body.holidayDate || body.date || "").trim();
  const name = String(body.name || "").trim();
  const notes = String(body.notes || "").trim();
  if (!ISO_DATE_RE.test(holidayDate)) {
    const err = new Error("Valid holiday date (YYYY-MM-DD) is required.");
    err.status = 400;
    throw err;
  }
  if (!name) {
    const err = new Error("Holiday name is required.");
    err.status = 400;
    throw err;
  }
  return { holidayDate, name: name.slice(0, 120), notes: notes.slice(0, 400) };
}

export async function metaList(req, res, next) {
  try {
    const rows = await listHolidays({ year: req.query.year });
    res.json(rows);
  } catch (err) {
    next(err);
  }
}

export async function list(req, res, next) {
  try {
    const rows = await listHolidays({ year: req.query.year });
    res.json(rows);
  } catch (err) {
    next(err);
  }
}

export async function create(req, res, next) {
  try {
    const payload = validatePayload(req.body);
    const saved = await createHoliday({ ...payload, userId: req.user?.id || null });
    res.status(201).json(saved);
  } catch (err) {
    next(err);
  }
}

export async function update(req, res, next) {
  try {
    const id = String(req.params.id || "").trim();
    if (!/^\d+$/.test(id)) {
      return res.status(400).json({ error: "Invalid holiday ID." });
    }
    const payload = validatePayload(req.body);
    const saved = await updateHoliday(id, payload);
    if (!saved) {
      return res.status(404).json({ error: "Holiday not found." });
    }
    res.json(saved);
  } catch (err) {
    next(err);
  }
}

export async function remove(req, res, next) {
  try {
    const id = String(req.params.id || "").trim();
    if (!/^\d+$/.test(id)) {
      return res.status(400).json({ error: "Invalid holiday ID." });
    }
    const ok = await deleteHoliday(id);
    if (!ok) {
      return res.status(404).json({ error: "Holiday not found." });
    }
    res.json({ ok: true, id });
  } catch (err) {
    next(err);
  }
}
