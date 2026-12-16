import http from "node:http";
import type { Express } from "express";
import { prisma } from "../../config/prisma";

export interface HttpTestResponse {
  status: number;
  json: any;
  body: any;
  rawText: string;
  startedAt: string;
  finishedAt: string;
  durationMs: number;
}

/**
 * Ensures destructive fixture suites execute exclusively against a local database whose name contains `test`.
 */
export function assertIsolatedTestDatabase(suiteLabel = "Test suite"): void {
  const raw = process.env.DATABASE_URL;
  if (!raw) {
    throw new Error(`DATABASE_URL is missing; aborting ${suiteLabel}.`);
  }
  const url = new URL(raw);
  const dbName = url.pathname.replace(/^\//, "").toLowerCase();
  const isLocal = url.hostname === "localhost" || url.hostname === "127.0.0.1";
  const isTestDb = dbName.includes("test");

  if (!isLocal || !isTestDb) {
    throw new Error(
      `Refusing to run on non-isolated database (${url.hostname}/${dbName}). Only local *_test databases are permitted.`
    );
  }
}

export async function startTestHttpServer(app: Express): Promise<{
  server: http.Server;
  baseUrl: string;
  closeServer: () => Promise<void>;
}> {
  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", () => resolve()));
  const port = (server.address() as any).port;
  return {
    server,
    baseUrl: `http://127.0.0.1:${port}`,
    closeServer: () => new Promise<void>((resolve) => server.close(() => resolve()))
  };
}

export async function apiRequest(
  baseUrl: string,
  reqPath: string,
  method = "GET",
  body?: unknown,
  token?: string
): Promise<HttpTestResponse> {
  const startedAt = new Date().toISOString();
  const t0 = Date.now();
  const res = await fetch(`${baseUrl}${reqPath}`, {
    method,
    headers: {
      "Content-Type": "application/json",
      ...(token ? { Authorization: `Bearer ${token}` } : {})
    },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {})
  });
  let json: any = null;
  try {
    json = await res.json();
  } catch {
    json = null;
  }
  const durationMs = Date.now() - t0;
  const finishedAt = new Date().toISOString();
  return {
    status: res.status,
    json,
    body: json,
    rawText: JSON.stringify(json || {}),
    startedAt,
    finishedAt,
    durationMs
  };
}

export interface FixtureCleanupOptions {
  customerIds?: string[];
  includePaymentsAndReviews?: boolean;
  includeSchedulesAndSkills?: boolean;
  includeRequestsAndDocs?: boolean;
}

/**
 * Deletes isolated test records sharing a unique prefix in foreign-key-safe child-to-parent order.
 */
export async function cleanupPrefixedFixtures(
  prefix: string,
  options: FixtureCleanupOptions = {}
): Promise<void> {
  const customerIds = options.customerIds || [];

  if (options.includePaymentsAndReviews) {
    await prisma.payment.deleteMany({
      where: {
        OR: [
          { payment_id: { startsWith: prefix } },
          { booking_id: { startsWith: prefix } },
          ...(customerIds.length > 0 ? [{ booking: { customer_id: { in: customerIds } } }] : [])
        ]
      }
    });
    await prisma.review.deleteMany({
      where: {
        OR: [
          { review_id: { startsWith: prefix } },
          { booking_id: { startsWith: prefix } },
          ...(customerIds.length > 0 ? [{ booking: { customer_id: { in: customerIds } } }] : [])
        ]
      }
    });
  }

  await prisma.worker_live_tracking.deleteMany({
    where: {
      OR: [{ worker_id: { startsWith: prefix } }, { booking_id: { startsWith: prefix } }]
    }
  });
  await prisma.assignment.deleteMany({
    where: {
      OR: [{ worker_id: { startsWith: prefix } }, { booking_id: { startsWith: prefix } }]
    }
  });
  await prisma.booking.deleteMany({
    where: {
      OR: [
        { booking_id: { startsWith: prefix } },
        ...(customerIds.length > 0 ? [{ customer_id: { in: customerIds } }] : [])
      ]
    }
  });

  if (options.includeRequestsAndDocs) {
    await prisma.worker_document.deleteMany({ where: { request_id: { startsWith: prefix } } });
    await prisma.worker_registration_request.deleteMany({ where: { request_id: { startsWith: prefix } } });
  }

  if (options.includeSchedulesAndSkills) {
    await prisma.worker_schedule.deleteMany({ where: { worker_id: { startsWith: prefix } } });
    await prisma.worker_skill.deleteMany({ where: { worker_id: { startsWith: prefix } } });
  }

  await prisma.auth_credential.deleteMany({ where: { user_id: { startsWith: prefix } } }).catch(() => {});
  await prisma.worker.deleteMany({ where: { worker_id: { startsWith: prefix } } });
  await prisma.service.deleteMany({ where: { service_id: { startsWith: prefix } } });
  await prisma.customer.deleteMany({ where: { customer_id: { startsWith: prefix } } });
  await prisma.service_owner.deleteMany({ where: { owner_id: { startsWith: prefix } } });
  await prisma.admin.deleteMany({ where: { admin_id: { startsWith: prefix } } });
}
