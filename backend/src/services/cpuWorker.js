/**
 * @file backend/src/services/cpuWorker.js
 * @description Backend business-logic service for Cpu Worker.
 */

import { parentPort, workerData } from "node:worker_threads";
import { parseCsv } from "../utils/csv.js";
import { computePdfContentSignature } from "./proofDedupeService.js";

const { type, payload } = workerData;

try {
  let result;
  switch (type) {
    case "pdf-signature":
      result = computePdfContentSignature(Buffer.from(payload.buffer));
      break;
    case "csv-parse":
      result = await parseCsv(Buffer.from(payload.buffer));
      break;
    default:
      throw new Error(`Unknown CPU worker task: ${type}`);
  }
  parentPort.postMessage({ ok: true, result });
} catch (error) {
  parentPort.postMessage({
    ok: false,
    error: error?.message || String(error),
  });
}
