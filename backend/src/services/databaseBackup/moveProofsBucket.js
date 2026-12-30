/**
 * @file backend/src/services/databaseBackup/moveProofsBucket.js
 * @description Copies/moves S3 proof objects to a target S3-compatible bucket with optional source cleanup.
 */

import { HeadBucketCommand, PutObjectCommand, S3Client } from "@aws-sdk/client-s3";
import { env } from "../../config/env.js";
import {
  deleteObject,
  getObjectBuffer,
  headObjectMeta,
  isStorageConfigured,
  listAllObjects,
} from "../storageService.js";
import { createHttpError } from "./dbMetadataHelpers.js";

function isValidHttpEndpoint(value) {
  if (!value) return false;
  try {
    const parsed = new URL(value);
    return parsed.protocol === "http:" || parsed.protocol === "https:";
  } catch {
    return false;
  }
}

export async function moveProofsToNewBucket({
  targetBucket,
  targetEndpoint,
  targetRegion,
  targetAccessKeyId,
  targetSecretAccessKey,
  deleteFromSource = true,
  prefix = "",
}) {
  if (!isStorageConfigured()) {
    throw createHttpError(400, "Current source S3-compatible storage is not configured.");
  }

  const cleanBucket = String(targetBucket || "").trim();
  if (!cleanBucket) {
    throw createHttpError(400, "Target bucket name is required.");
  }
  if (
    cleanBucket.includes("/") ||
    /\s/.test(cleanBucket) ||
    /^https?:/i.test(cleanBucket)
  ) {
    throw createHttpError(
      400,
      "Target bucket name must be a plain bucket name without http(s)://, slashes, or spaces.",
    );
  }

  const rawEndpoint = String(targetEndpoint || "").trim();
  const resolvedEndpoint = rawEndpoint || env.s3Endpoint || "";
  if (resolvedEndpoint && !isValidHttpEndpoint(resolvedEndpoint)) {
    throw createHttpError(400, "Target S3 endpoint must be a valid http:// or https:// URL.");
  }

  const resolvedRegion = String(targetRegion || "").trim() || env.s3Region || "us-east-2";
  const resolvedAccessKeyId = String(targetAccessKeyId || "").trim() || env.s3AccessKeyId || "";
  const resolvedSecretAccessKey =
    targetSecretAccessKey !== undefined &&
    targetSecretAccessKey !== null &&
    String(targetSecretAccessKey).trim() !== ""
      ? String(targetSecretAccessKey).trim()
      : env.s3SecretAccessKey || "";

  if (!resolvedAccessKeyId || !resolvedSecretAccessKey) {
    throw createHttpError(400, "Target S3 access key ID and secret access key are required.");
  }

  const sameEndpoint =
    String(resolvedEndpoint || "").replace(/\/+$/, "").toLowerCase() ===
    String(env.s3Endpoint || "").replace(/\/+$/, "").toLowerCase();
  if (sameEndpoint && cleanBucket === String(env.s3Bucket || "").trim()) {
    throw createHttpError(
      400,
      "Target bucket matches the current source bucket. Please provide a different bucket.",
    );
  }

  const targetClient = new S3Client({
    region: resolvedRegion,
    endpoint: resolvedEndpoint || undefined,
    forcePathStyle: Boolean(resolvedEndpoint),
    credentials: {
      accessKeyId: resolvedAccessKeyId,
      secretAccessKey: resolvedSecretAccessKey,
    },
  });

  try {
    await targetClient.send(new HeadBucketCommand({ Bucket: cleanBucket }));
  } catch (err) {
    throw createHttpError(
      400,
      `Could not access target bucket "${cleanBucket}": ${err?.message || "Bucket not found or access denied"}`,
    );
  }

  const startedAt = Date.now();
  const cleanPrefix = String(prefix || "").trim();
  const shouldDelete = deleteFromSource !== false;
  const sourceObjects = await listAllObjects(cleanPrefix);

  const objectReports = [];
  let succeededCount = 0;
  let failedCount = 0;
  let deletedCount = 0;
  let totalBytes = 0;

  for (const obj of sourceObjects) {
    const itemStart = Date.now();
    const key = obj.key;
    const size = Number(obj.size || 0);
    try {
      const [meta, buffer] = await Promise.all([headObjectMeta(key), getObjectBuffer(key)]);
      const contentType =
        meta?.contentType ||
        (key.toLowerCase().endsWith(".pdf") ? "application/pdf" : "application/octet-stream");

      await targetClient.send(
        new PutObjectCommand({
          Bucket: cleanBucket,
          Key: key,
          Body: buffer,
          ContentType: contentType,
        }),
      );

      let deletedFromSource = false;
      let deleteWarning = null;
      if (shouldDelete) {
        try {
          await deleteObject(key);
          deletedFromSource = true;
          deletedCount += 1;
        } catch (delErr) {
          deleteWarning = `Copied to target, but failed to delete from source: ${delErr?.message || "delete failed"}`;
        }
      }

      totalBytes += buffer.length || size;
      succeededCount += 1;
      objectReports.push({
        key,
        size: buffer.length || size,
        status: shouldDelete ? (deletedFromSource ? "moved" : "copied_warn") : "copied",
        deletedFromSource,
        durationMs: Date.now() - itemStart,
        error: deleteWarning,
      });
    } catch (err) {
      failedCount += 1;
      objectReports.push({
        key,
        size,
        status: "failed",
        deletedFromSource: false,
        durationMs: Date.now() - itemStart,
        error: err?.message || "Transfer failed",
      });
    }
  }

  return {
    source: {
      bucket: env.s3Bucket || "",
      endpoint: env.s3Endpoint || "",
      region: env.s3Region || "us-east-2",
    },
    target: {
      bucket: cleanBucket,
      endpoint: resolvedEndpoint || "",
      region: resolvedRegion,
    },
    deleteFromSource: shouldDelete,
    prefix: cleanPrefix,
    totalObjects: sourceObjects.length,
    succeededCount,
    failedCount,
    deletedCount,
    totalBytes,
    durationMs: Date.now() - startedAt,
    objects: objectReports,
  };
}
