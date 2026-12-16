export interface MappedDatabaseError {
  statusCode: number;
  clientMessage: string;
  isRetryable: boolean;
  pgCode?: string;
}

/**
 * Maps known PostgreSQL error codes into predictable, safe client responses
 * without exposing internal database schemas, tables, passwords, or SQL text.
 */
export function mapDatabaseError(err: any): MappedDatabaseError {
  const code = err?.code || "";

  switch (code) {
    case "23503":
      return {
        statusCode: 400,
        clientMessage: "Referenced entity does not exist or has invalid relationships.",
        isRetryable: false,
        pgCode: code
      };

    case "23505":
      return {
        statusCode: 409,
        clientMessage: "Resource already exists or duplicate constraint violation detected.",
        isRetryable: false,
        pgCode: code
      };

    case "23514":
      return {
        statusCode: 400,
        clientMessage: "Data integrity violation: input values failed database constraint checks.",
        isRetryable: false,
        pgCode: code
      };

    case "40001":
      return {
        statusCode: 503,
        clientMessage: "Concurrent transaction conflict occurred. Please retry your request.",
        isRetryable: true,
        pgCode: code
      };

    case "40P01":
      return {
        statusCode: 503,
        clientMessage: "Database deadlock detected during concurrent execution. Please retry.",
        isRetryable: true,
        pgCode: code
      };

    case "55P03":
      return {
        statusCode: 408,
        clientMessage: "Database lock acquisition timed out due to high concurrency. Please try again.",
        isRetryable: true,
        pgCode: code
      };

    case "57014":
      return {
        statusCode: 504,
        clientMessage: "Database operation timed out. Please try again shortly.",
        isRetryable: true,
        pgCode: code
      };

    default:
      return {
        statusCode: 500,
        clientMessage: "An unexpected database error occurred. Your transaction was rolled back safely.",
        isRetryable: false,
        pgCode: code || undefined
      };
  }
}

export interface RetryOptions {
  maxRetries?: number;
  initialDelayMs?: number;
  maxDelayMs?: number;
  jitter?: boolean;
}

/**
 * Executes an operation with bounded retry logic exclusively for retryable database errors (e.g. 40001, 40P01).
 * Never retries validation errors or permanent business constraint violations.
 */
export async function withTransactionRetry<T>(
  operation: (attempt: number) => Promise<T>,
  options: RetryOptions = {}
): Promise<T> {
  const maxRetries = options.maxRetries ?? 3;
  const initialDelay = options.initialDelayMs ?? 50;
  const maxDelay = options.maxDelayMs ?? 500;
  const useJitter = options.jitter ?? true;

  let lastError: any;

  for (let attempt = 1; attempt <= maxRetries; attempt++) {
    try {
      return await operation(attempt);
    } catch (err: any) {
      lastError = err;
      const mapped = mapDatabaseError(err);

      // Do NOT retry non-retryable errors (e.g. 23505, 23503, 23514)
      if (!mapped.isRetryable || attempt >= maxRetries) {
        throw err;
      }

      // Calculate exponential backoff delay with jitter
      let delay = Math.min(initialDelay * Math.pow(2, attempt - 1), maxDelay);
      if (useJitter) {
        delay = Math.floor(delay * (0.5 + Math.random() * 0.5));
      }

      console.warn(`[TRANSACTION_RETRY] Retryable error (${mapped.pgCode}) on attempt ${attempt}/${maxRetries}. Retrying in ${delay}ms...`);
      await new Promise((resolve) => setTimeout(resolve, delay));
    }
  }

  throw lastError;
}

/**
 * Extracts a PostgreSQL SQLSTATE code from Prisma driver-adapter errors or error messages.
 */
export function extractPgErrorCode(error: any): string {
  const candidates = [
    error?.meta?.driverAdapterError?.cause?.code,
    error?.meta?.driverAdapterError?.code,
    error?.meta?.code,
    error?.cause?.code,
    error?.code
  ];
  for (const c of candidates) {
    if (typeof c === "string" && /^[0-9A-Z]{5}$/.test(c) && !c.startsWith("P")) {
      return c;
    }
  }
  const msg = String(error?.message || "").toLowerCase();
  if (msg.includes("lock timeout") || msg.includes("lock_not_available") || msg.includes("could not obtain lock")) {
    return "55P03";
  }
  if (msg.includes("deadlock detected")) return "40P01";
  if (msg.includes("could not serialize access")) return "40001";
  return "";
}

