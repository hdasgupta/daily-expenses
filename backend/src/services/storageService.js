/**
 * @file backend/src/services/storageService.js
 * @description Backend business-logic service for Storage Service.
 * @exports isStorageConfigured, uploadObject, signedObjectUrl, headObjectMeta, getObjectBuffer, deleteObject, +1 more
 */

import {
  DeleteObjectCommand,
  GetObjectCommand,
  HeadObjectCommand,
  ListObjectsV2Command,
  PutObjectCommand,
  S3Client,
} from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import { env } from "../config/env.js";

function isValidHttpUrl(value) {
  if (!value) return false;
  try {
    const parsed = new URL(value);
    return parsed.protocol === "http:" || parsed.protocol === "https:";
  } catch {
    return false;
  }
}

const validEndpoint = isValidHttpUrl(env.s3Endpoint) ? env.s3Endpoint : undefined;
const enabled = Boolean(env.s3Bucket && env.s3AccessKeyId && env.s3SecretAccessKey);

let client = null;
if (enabled) {
  try {
    client = new S3Client({
      region: env.s3Region || "us-east-2",
      endpoint: validEndpoint,
      forcePathStyle: Boolean(validEndpoint),
      credentials: {
        accessKeyId: env.s3AccessKeyId,
        secretAccessKey: env.s3SecretAccessKey,
      },
    });
  } catch (error) {
    console.error("Failed to initialize S3 client", error);
    client = null;
  }
}

export function isStorageConfigured() {
  return Boolean(client);
}

export async function uploadObject(key, buffer, contentType) {
  if (!client) throw new Error("S3-compatible storage is not configured");
  await client.send(
    new PutObjectCommand({
      Bucket: env.s3Bucket,
      Key: key,
      Body: buffer,
      ContentType: contentType,
    }),
  );
  return key;
}

export async function signedObjectUrl(key, { expiresIn = 900 } = {}) {
  if (!client || !key) return null;
  const ttl = Math.min(Math.max(Number(expiresIn) || 900, 60), 604800);
  try {
    return await getSignedUrl(client, new GetObjectCommand({ Bucket: env.s3Bucket, Key: key }), {
      expiresIn: ttl,
    });
  } catch (error) {
    console.error("Failed to generate signed proof URL", {
      key,
      error: error?.message || String(error),
    });
    return null;
  }
}

export async function headObjectMeta(key) {
  if (!client || !key) return null;
  try {
    const res = await client.send(new HeadObjectCommand({ Bucket: env.s3Bucket, Key: key }));
    return {
      contentType: res.ContentType || "",
      contentLength: Number(res.ContentLength || 0),
      eTag: res.ETag || "",
    };
  } catch {
    return null;
  }
}

export async function getObjectBuffer(key) {
  if (!client) throw new Error("S3-compatible storage is not configured");
  const res = await client.send(new GetObjectCommand({ Bucket: env.s3Bucket, Key: key }));
  if (!res?.Body) return Buffer.alloc(0);
  if (typeof res.Body.transformToByteArray === "function") {
    const bytes = await res.Body.transformToByteArray();
    return Buffer.from(bytes);
  }
  const chunks = [];
  for await (const chunk of res.Body) {
    chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
  }
  return Buffer.concat(chunks);
}

export async function deleteObject(key) {
  if (!client || !key) return;
  await client.send(
    new DeleteObjectCommand({
      Bucket: env.s3Bucket,
      Key: key,
    }),
  );
}

export async function listAllObjects(prefix = "") {
  if (!client) throw new Error("S3-compatible storage is not configured");
  const objects = [];
  let continuationToken;
  do {
    const res = await client.send(
      new ListObjectsV2Command({
        Bucket: env.s3Bucket,
        Prefix: prefix || undefined,
        ContinuationToken: continuationToken,
        MaxKeys: 1000,
      }),
    );
    for (const item of res?.Contents || []) {
      if (!item?.Key) continue;
      objects.push({
        key: item.Key,
        size: Number(item.Size || 0),
        lastModified: item.LastModified ? new Date(item.LastModified).toISOString() : null,
        eTag: item.ETag || "",
      });
    }
    continuationToken = res?.IsTruncated ? res.NextContinuationToken : undefined;
  } while (continuationToken);
  return objects;
}
