/**
 * @file backend/src/db/mongo.js
 * @description Serverless-friendly MongoDB connection helper using MONGODB_USERNAME,
 *              MONGODB_PASSWORD, and MONGODB_URI environment variables.
 * @exports resolveMongoConnection, getMongoDb, closeMongoClient
 */

import { MongoClient } from "mongodb";
import { env } from "../config/env.js";

let mongoClient = null;
let mongoConnectPromise = null;
let resolvedMeta = null;

function replaceCredentialPlaceholders(authority, username, password) {
  let next = authority;
  if (username) {
    next = next.replace(/<(?:db_)?username>|<(?:db_)?user>/gi, () => encodeURIComponent(username));
  }
  if (password) {
    next = next.replace(/<(?:db_)?password>/gi, () => encodeURIComponent(password));
  }
  return next;
}

export function resolveMongoConnection(config = env) {
  const rawUri = String(config?.mongodbUri || "").trim();
  if (!rawUri) return null;

  const username = String(config?.mongodbUsername || "").trim();
  const password = String(config?.mongodbPassword || "").trim();
  const explicitDbName = String(config?.mongodbDbName || "").trim();

  const match = rawUri.match(/^(mongodb(?:\+srv)?:\/\/)([^/?#]*)(.*)$/i);
  if (!match) {
    throw new Error("MONGODB_URI must start with mongodb:// or mongodb+srv://");
  }

  const [, scheme, rawAuthority, rest] = match;
  const authority = replaceCredentialPlaceholders(rawAuthority, username, password);
  const uri = `${scheme}${authority}${rest}`;

  const hasEmbeddedCredentials = authority.includes("@");
  const clientOptions = {
    maxPoolSize: Number(process.env.MONGODB_POOL_MAX || (process.env.VERCEL === "1" ? 2 : 5)),
    serverSelectionTimeoutMS: Number(process.env.MONGODB_TIMEOUT_MS || 10000),
    connectTimeoutMS: Number(process.env.MONGODB_TIMEOUT_MS || 10000),
  };

  if (!hasEmbeddedCredentials && username) {
    clientOptions.auth = {
      username,
      password,
    };
  }

  const pathPart = rest.split("?")[0].split("#")[0].replace(/^\/+|\/+$/g, "");
  let uriDbName = "";
  if (pathPart) {
    const firstSegment = pathPart.split("/")[0];
    try {
      uriDbName = decodeURIComponent(firstSegment);
    } catch {
      uriDbName = firstSegment;
    }
  }

  const dbName = explicitDbName || uriDbName || "daily_expenses";
  const host = hasEmbeddedCredentials
    ? authority.slice(authority.lastIndexOf("@") + 1)
    : authority;

  return { uri, clientOptions, dbName, host };
}

export async function getMongoDb() {
  const connection = resolveMongoConnection(env);
  if (!connection) return null;

  if (mongoClient && resolvedMeta) {
    return mongoClient.db(resolvedMeta.dbName);
  }

  if (!mongoConnectPromise) {
    const client = new MongoClient(connection.uri, connection.clientOptions);
    mongoConnectPromise = client
      .connect()
      .then((connectedClient) => {
        mongoClient = connectedClient;
        resolvedMeta = { dbName: connection.dbName, host: connection.host };
        return connectedClient;
      })
      .catch(async (error) => {
        mongoClient = null;
        resolvedMeta = null;
        mongoConnectPromise = null;
        await client.close().catch(() => {});
        throw error;
      });
  }

  const connectedClient = await mongoConnectPromise;
  return connectedClient.db(resolvedMeta.dbName);
}

export async function closeMongoClient() {
  const client = mongoClient;
  mongoClient = null;
  resolvedMeta = null;
  mongoConnectPromise = null;
  if (client) {
    await client.close().catch(() => {});
  }
}
