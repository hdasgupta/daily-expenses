/**
 * @file backend/src/services/cpuWorkerPool.js
 * @description Backend business-logic service for Cpu Worker Pool.
 * @exports runCpuInWorker
 */

import { Worker } from "node:worker_threads";
import { availableParallelism } from "node:os";
import { parseCsv } from "../utils/csv.js";
import { computePdfContentSignature } from "./proofDedupeService.js";

const maxWorkers = Math.max(2, Math.min(6, availableParallelism() - 1 || 2));
const WORKER_TIMEOUT_MS = 30_000;
const queue = [];
let activeWorkers = 0;

async function runCpuInProcessFallback(type, payload) {
  switch (type) {
    case "pdf-signature":
      return computePdfContentSignature(Buffer.from(payload.buffer));
    case "csv-parse":
      return parseCsv(Buffer.from(payload.buffer));
    default:
      throw new Error(`Unknown CPU worker task: ${type}`);
  }
}

/**
 * Offloads CPU-heavy tasks (binary PDF stream hashing, large CSV parsing)
 * to a bounded worker_threads pool with automatic Vercel/in-process fallback.
 */
export function runCpuInWorker(type, payload) {
  if (process.env.VERCEL === "1") {
    return runCpuInProcessFallback(type, payload);
  }

  return new Promise((resolve, reject) => {
    queue.push({ type, payload, resolve, reject });
    processQueue();
  });
}

function processQueue() {
  while (activeWorkers < maxWorkers && queue.length) {
    const job = queue.shift();
    activeWorkers += 1;
    runJob(job);
  }
}

function runJob(job) {
  let settled = false;
  let worker;
  let timer;

  const fallbackOrFinish = (error, result) => {
    if (settled) return;
    settled = true;
    if (timer) clearTimeout(timer);
    activeWorkers -= 1;

    const cleanupPromise = worker ? worker.terminate().catch(() => {}) : Promise.resolve();
    cleanupPromise.finally(processQueue);

    if (!error && result !== undefined) {
      job.resolve(result);
      return;
    }

    runCpuInProcessFallback(job.type, job.payload)
      .then((res) => job.resolve(res))
      .catch(() => job.reject(error || new Error("CPU worker task failed")));
  };

  try {
    worker = new Worker(new URL("./cpuWorker.js", import.meta.url), {
      workerData: { type: job.type, payload: job.payload },
    });
  } catch (error) {
    fallbackOrFinish(error, undefined);
    return;
  }

  timer = setTimeout(() => {
    fallbackOrFinish(new Error(`CPU worker timed out after ${WORKER_TIMEOUT_MS}ms`), undefined);
  }, WORKER_TIMEOUT_MS);

  worker.once("message", (message) => {
    if (!message?.ok) {
      if (settled) return;
      settled = true;
      if (timer) clearTimeout(timer);
      activeWorkers -= 1;
      void worker
        .terminate()
        .catch(() => {})
        .finally(processQueue);
      job.reject(new Error(message?.error || "CPU worker task failed"));
      return;
    }
    fallbackOrFinish(null, message.result);
  });
  worker.once("error", (error) => fallbackOrFinish(error, undefined));
  worker.once("exit", (code) => {
    if (!settled) {
      fallbackOrFinish(new Error(`CPU worker exited unexpectedly with code ${code}`), undefined);
    }
  });
}
