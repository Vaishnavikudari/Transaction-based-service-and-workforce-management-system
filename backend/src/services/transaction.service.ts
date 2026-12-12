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

/**
 * Formats an error into a safe HTTP status and client message.
 * Known PostgreSQL SQLSTATE codes are mapped cleanly without exposing SQL/schema internals.
 */
export function formatDatabaseErrorResponse(
  err: any,
  fallbackMessage: string
): FormattedDbError {
  if (err?.code && KNOWN_PG_ERROR_CODES.has(String(err.code))) {
    const mapped = mapDatabaseError(err);
    return {
      statusCode: mapped.statusCode,
      message: mapped.clientMessage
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

/**
 * Sends a safe JSON database error response.
 */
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
