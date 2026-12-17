import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { loadEnvFile } from "node:process";
import { fileURLToPath } from "node:url";
import { Pool } from "pg";

const serverDirectory = fileURLToPath(new URL("../", import.meta.url));
const requiredVariables = ["DB_HOST", "DB_NAME", "DB_USER", "DB_PASSWORD"] as const;
let pool: Pool | undefined;

class DatabaseConfigError extends Error {}

function errorCode(error: unknown): unknown {
  return typeof error === "object" && error !== null && "code" in error
    ? error.code
    : undefined;
}

export function describeDatabaseError(error: unknown): string {
  if (error instanceof DatabaseConfigError) return error.message;

  switch (errorCode(error)) {
    case "28P01":
    case "28000":
      return "Database authentication failed. Check DB_USER and DB_PASSWORD.";
    case "3D000":
      return "Database not found. Check DB_NAME.";
    case "42P01":
    case "42703":
      return "Database schema does not match the application. Check the applied migrations.";
    case "42501":
      return "Database permission denied. Check the privileges of DB_USER.";
    case "ENOTFOUND":
    case "EAI_AGAIN":
    case "ECONNREFUSED":
    case "ENETUNREACH":
    case "ETIMEDOUT":
    case "EHOSTUNREACH":
      return "Database is unreachable. Check DB_HOST, DB_PORT and network access.";
    case "ERR_TLS_CERT_ALTNAME_INVALID":
    case "CERT_HAS_EXPIRED":
    case "SELF_SIGNED_CERT_IN_CHAIN":
    case "DEPTH_ZERO_SELF_SIGNED_CERT":
    case "UNABLE_TO_GET_ISSUER_CERT_LOCALLY":
    case "UNABLE_TO_VERIFY_LEAF_SIGNATURE":
      return "Database TLS verification failed. Check the hostname and trusted CA certificate.";
    default:
      return "Database operation failed or timed out. Check the connection settings and network.";
  }
}

export function getDatabasePool(): Pool {
  if (pool) return pool;

  try {
    loadEnvFile(join(serverDirectory, ".env"));
  } catch (error) {
    if (errorCode(error) !== "ENOENT") {
      throw new DatabaseConfigError("Could not load server/.env. Check its format and permissions.");
    }
  }

  const missing = requiredVariables.filter((name) => !process.env[name]?.trim());
  if (missing.length) {
    throw new DatabaseConfigError(
      `Missing database settings: ${missing.join(", ")}. Copy server/.env.example to server/.env and fill in the connection fields.`,
    );
  }

  const portSetting = process.env.DB_PORT?.trim() || "5432";
  const port = Number(portSetting);
  if (!/^\d+$/.test(portSetting) || port < 1 || port > 65535) {
    throw new DatabaseConfigError("DB_PORT must be an integer from 1 to 65535.");
  }

  const caFile = process.env.DB_SSL_CA_FILE?.trim();
  let ca: string | undefined;
  if (caFile) {
    try {
      ca = readFileSync(resolve(serverDirectory, caFile), "utf8");
    } catch {
      throw new DatabaseConfigError("Could not read the PEM certificate at DB_SSL_CA_FILE.");
    }
    if (!ca.includes("-----BEGIN CERTIFICATE-----")) {
      throw new DatabaseConfigError("DB_SSL_CA_FILE must contain a PEM CA certificate.");
    }
  }

  pool = new Pool({
    host: process.env.DB_HOST?.trim(),
    port,
    database: process.env.DB_NAME?.trim(),
    user: process.env.DB_USER?.trim(),
    password: process.env.DB_PASSWORD,
    ssl: { rejectUnauthorized: true, ca },
    max: 3,
    connectionTimeoutMillis: 5_000,
    idleTimeoutMillis: 30_000,
    query_timeout: 10_000,
  });
  pool.on("error", (error) => {
    console.error(`Idle PostgreSQL connection error. ${describeDatabaseError(error)}`);
  });

  return pool;
}
