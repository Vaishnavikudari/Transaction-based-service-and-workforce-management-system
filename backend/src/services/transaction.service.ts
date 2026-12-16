import { Response } from "express";
import { PoolClient } from "pg";
import { pool, prisma } from "../config/prisma";
import { mapDatabaseError, withTransactionRetry, RetryOptions } from "../utils/db_errors";

const KNOWN_PG_ERROR_CODES = new Set([
  "23503",
  "23505",
  "23514",
  "40001",
  "40P01",
  "55P03",
  "57014"
]);

export interface FormattedDbError {
  statusCode: number;
  message: string;
}

function isRawDatabaseOrPrismaError(err: any): boolean {
  if (!err) return false;
  if (typeof err?.name === "string" && err.name.startsWith("Prisma")) return true;
  if (typeof err?.code === "string" && (/^P\d{4}$/.test(err.code) || /^[0-9A-Z]{5}$/.test(err.code))) return true;
  if (err?.severity || err?.routine || err?.detail || err?.schema || err?.table || err?.constraint) return true;
  const msg = String(err?.message || "");
  return (
    /\b(SELECT\s+.+\s+FROM|INSERT\s+INTO|UPDATE\s+\w+\s+SET|DELETE\s+FROM|CREATE\s+TABLE|ALTER\s+TABLE|DROP\s+TABLE)\b/i.test(msg) ||
    /prisma\.[a-z_]+\./i.test(msg) ||
    /syntax error at or near|relation "[^"]+" does not exist|column "[^"]+" does not exist|ECONNREFUSED|ENOTFOUND|password authentication/i.test(msg)
  );
}

/**
 * Formats an error into a safe HTTP status and client message.
 * Known PostgreSQL SQLSTATE codes and Prisma request codes are mapped cleanly without exposing SQL/schema internals.
 */
export function formatDatabaseErrorResponse(
  err: any,
  fallbackMessage: string
): FormattedDbError {
  const rawCode = String(err?.code || "");
  const normalizedPgCode =
    rawCode === "P2002" ? "23505" :
      rawCode === "P2003" ? "23503" :
        rawCode;

  if (rawCode === "P2025") {
    return {
      statusCode: 404,
      message: "Requested record was not found."
    };
  }

  if (normalizedPgCode && KNOWN_PG_ERROR_CODES.has(normalizedPgCode)) {
    const mapped = mapDatabaseError({ ...err, code: normalizedPgCode });
    return {
      statusCode: mapped.statusCode,
      message: mapped.clientMessage
    };
  }

  if (isRawDatabaseOrPrismaError(err)) {
    return {
      statusCode: 500,
      message: fallbackMessage
    };
  }

  const statusCode =
    typeof err?.statusCode === "number" && err.statusCode >= 400 && err.statusCode < 600
      ? err.statusCode
      : 500;

  return {
    statusCode,
    message: err?.message || fallbackMessage
  };
}

export function sendDatabaseError(
  res: Response,
  err: any,
  fallbackMessage: string
): Response {
  const formatted = formatDatabaseErrorResponse(err, fallbackMessage);
  return res.status(formatted.statusCode).json({
    success: false,
    message: formatted.message
  });
}

/**
 * Executes a Prisma interactive transaction with bounded retry on transient PG errors (40001, 40P01, 55P03, 57014).
 */
export async function runPrismaTransaction<T>(
  operation: (tx: any) => Promise<T>,
  retryOptions?: RetryOptions
): Promise<T> {
  return withTransactionRetry(
    () => prisma.$transaction(operation),
    retryOptions
  );
}

/**
 * Executes a raw pg.Pool transaction with `SET LOCAL lock_timeout = '5s'`,
 * guaranteed ROLLBACK on failure, client release in finally, and bounded retry on transient errors.
 */
export async function runPoolTransaction<T>(
  operation: (client: PoolClient) => Promise<T>,
  retryOptions?: RetryOptions
): Promise<T> {
  return withTransactionRetry(async () => {
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      await client.query("SET LOCAL lock_timeout = '5s';");
      const result = await operation(client);
      await client.query("COMMIT");
      return result;
    } catch (err) {
      await client.query("ROLLBACK").catch(() => {});
      throw err;
    } finally {
      client.release();
    }
  }, retryOptions);
}
