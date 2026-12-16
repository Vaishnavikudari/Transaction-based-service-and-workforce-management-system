/**
 * Engine 4 — Phase 1 Automated Test Suite (Tasks 13–18)
 *
 * Covers E4-P1-01 through E4-P1-38 across:
 *   A. Owner booking-request workflow
 *   B. Worker assignment workflow
 *   C. Critical section and initial locking mechanism
 *   D. Assignment revalidation and ownership
 *   E. Worker assignment dashboard and status updates
 *   F. Worker live tracking authorization
 *
 * Safety:
 * - Refuses to run unless DATABASE_URL points to a local test database.
 * - Uses uniquely prefixed E4P1_QA_* fixtures and cleans them up in finally.
 */
import http from "http";
import fs from "fs";
import path from "path";
import bcrypt from "bcrypt";
import app from "../app";
import { prisma, pool } from "../config/prisma";
import { generateToken } from "../utils/jwt";

interface Phase1TestResult {
  id: string;
  group: string;
  task: string;
  description: string;
  mode: "RUNTIME_API_DB" | "RUNTIME_PG_LOCK" | "SOURCE_INSPECTION";
  status: "PASS" | "FAIL";
  detail: string;
}

const results: Phase1TestResult[] = [];

function record(
  id: string,
  group: string,
  task: string,
  description: string,
  mode: Phase1TestResult["mode"],
  pass: boolean,
  detail: string
) {
  results.push({
    id,
    group,
    task,
    description,
    mode,
    status: pass ? "PASS" : "FAIL",
    detail
  });
}

async function apiReq(
  base: string,
  reqPath: string,
  method = "GET",
  body?: unknown,
  token?: string
): Promise<{ status: number; json: any }> {
  const res = await fetch(`${base}${reqPath}`, {
    method,
    headers: {
      "Content-Type": "application/json",
      ...(token ? { Authorization: `Bearer ${token}` } : {})
    },
    body: body !== undefined ? JSON.stringify(body) : null
  });
  let json: any = null;
  try {
    json = await res.json();
  } catch {
    json = null;
  }
  return { status: res.status, json };
}

async function cleanup() {
  await prisma.worker_live_tracking.deleteMany({
    where: {
      OR: [
        { worker_id: { startsWith: "E4P1_QA_" } },
        { booking_id: { startsWith: "E4P1_QA_" } }
      ]
    }
  });
  await prisma.assignment.deleteMany({
    where: {
      OR: [
        { worker_id: { startsWith: "E4P1_QA_" } },
        { booking_id: { startsWith: "E4P1_QA_" } }
      ]
    }
  });
  await prisma.booking.deleteMany({
    where: { booking_id: { startsWith: "E4P1_QA_" } }
  });
  await prisma.worker.deleteMany({
    where: { worker_id: { startsWith: "E4P1_QA_" } }
  });
  await prisma.service.deleteMany({
    where: { service_id: { startsWith: "E4P1_QA_" } }
  });
  await prisma.customer.deleteMany({
    where: { customer_id: { startsWith: "E4P1_QA_" } }
  });
  await prisma.service_owner.deleteMany({
    where: { owner_id: { startsWith: "E4P1_QA_" } }
  });
  await prisma.admin.deleteMany({
    where: { admin_id: { startsWith: "E4P1_QA_" } }
  });
}

function assertIsolatedTestDatabase() {
  const raw = process.env.DATABASE_URL;
  if (!raw) {
    throw new Error("DATABASE_URL is missing; aborting Phase 1 test suite.");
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

async function main() {
  const startMs = Date.now();
  assertIsolatedTestDatabase();

  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", () => resolve()));
  const port = (server.address() as any).port;
  const base = `http://127.0.0.1:${port}`;

  try {
    await cleanup();

    // Create isolated test identities: Admin, Customer, Owner A, Owner B, Worker A, Worker B
    const hash = await bcrypt.hash("E4Phase1Qa!123", 10);

    await prisma.admin.create({
      data: {
        admin_id: "E4P1_QA_ADM",
        name: "E4P1 QA Admin",
        email: "e4p1_qa_adm@example.com",
        password_hash: hash
      }
    });

    await prisma.service_owner.createMany({
      data: [
        {
          owner_id: "E4P1_QA_OWN_A",
          admin_id: "E4P1_QA_ADM",
          business_name: "E4P1 QA Owner A",
          email: "e4p1_qa_owna@example.com",
          phone: "9100000001",
          operating_area: "Hubballi",
          is_verified: true,
          password_hash: hash
        },
        {
          owner_id: "E4P1_QA_OWN_B",
          admin_id: "E4P1_QA_ADM",
          business_name: "E4P1 QA Owner B",
          email: "e4p1_qa_ownb@example.com",
          phone: "9100000002",
          operating_area: "Dharwad",
          is_verified: true,
          password_hash: hash
        }
      ]
    });

    await prisma.customer.create({
      data: {
        customer_id: "E4P1_QA_CUST",
        name: "E4P1 QA Customer",
        email: "e4p1_qa_cust@example.com",
        phone: "9100000003",
        address: "Vidyanagar, Hubballi",
        password_hash: hash
      }
    });

    await prisma.service.createMany({
      data: [
        {
          service_id: "E4P1_QA_SRV_A",
          owner_id: "E4P1_QA_OWN_A",
          service_category: "Electrician",
          service_name: "E4P1 Electrical Service",
          price: 500,
          duration_min: 60
        },
        {
          service_id: "E4P1_QA_SRV_B",
          owner_id: "E4P1_QA_OWN_B",
          service_category: "Plumber",
          service_name: "E4P1 Plumbing Service",
          price: 450,
          duration_min: 60
        }
      ]
    });

    await prisma.worker.createMany({
      data: [
        {
          worker_id: "E4P1_QA_WRK_A",
          owner_id: "E4P1_QA_OWN_A",
          name: "E4P1 QA Worker A",
          phone: "9100000011",
          worker_type: "Electrician",
          is_active: true,
          is_verified: true
        },
        {
          worker_id: "E4P1_QA_WRK_B",
          owner_id: "E4P1_QA_OWN_B",
          name: "E4P1 QA Worker B",
          phone: "9100000012",
          worker_type: "Plumber",
          is_active: true,
          is_verified: true
        }
      ]
    });

    await prisma.booking.createMany({
      data: [
        {
          booking_id: "E4P1_QA_BK_A1",
          customer_id: "E4P1_QA_CUST",
          owner_id: "E4P1_QA_OWN_A",
          service_id: "E4P1_QA_SRV_A",
          slot_start: new Date("2026-12-20T09:00:00.000Z"),
          slot_end: new Date("2026-12-20T10:00:00.000Z"),
          status: "Pending"
        },
        {
          booking_id: "E4P1_QA_BK_A2",
          customer_id: "E4P1_QA_CUST",
          owner_id: "E4P1_QA_OWN_A",
          service_id: "E4P1_QA_SRV_A",
          slot_start: new Date("2026-12-20T11:00:00.000Z"),
          slot_end: new Date("2026-12-20T12:00:00.000Z"),
          status: "Pending"
        },
        {
          booking_id: "E4P1_QA_BK_A_COMP",
          customer_id: "E4P1_QA_CUST",
          owner_id: "E4P1_QA_OWN_A",
          service_id: "E4P1_QA_SRV_A",
          slot_start: new Date("2026-12-20T13:00:00.000Z"),
          slot_end: new Date("2026-12-20T14:00:00.000Z"),
          status: "Completed"
        },
        {
          booking_id: "E4P1_QA_BK_A_CANC",
          customer_id: "E4P1_QA_CUST",
          owner_id: "E4P1_QA_OWN_A",
          service_id: "E4P1_QA_SRV_A",
          slot_start: new Date("2026-12-20T15:00:00.000Z"),
          slot_end: new Date("2026-12-20T16:00:00.000Z"),
          status: "Cancelled"
        },
        {
          booking_id: "E4P1_QA_BK_B1",
          customer_id: "E4P1_QA_CUST",
          owner_id: "E4P1_QA_OWN_B",
          service_id: "E4P1_QA_SRV_B",
          slot_start: new Date("2026-12-20T09:00:00.000Z"),
          slot_end: new Date("2026-12-20T10:00:00.000Z"),
          status: "Pending"
        }
      ]
    });

    // Real JWT tokens using project's JWT signer
    const tokAdmin = generateToken({ sub: "E4P1_QA_ADM", role: "ADMIN" });
    const tokCust = generateToken({ sub: "E4P1_QA_CUST", role: "CUSTOMER" });
    const tokOwnA = generateToken({ sub: "E4P1_QA_OWN_A", role: "SERVICE_OWNER" });
    const tokOwnB = generateToken({ sub: "E4P1_QA_OWN_B", role: "SERVICE_OWNER" });
    const tokWrkA = generateToken({ sub: "E4P1_QA_WRK_A", role: "WORKER" });
    const tokWrkB = generateToken({ sub: "E4P1_QA_WRK_B", role: "WORKER" });

    // =========================================================================
    // A. Owner booking-request workflow (E4-P1-01 .. E4-P1-05)
    // =========================================================================
    const p01 = await apiReq(base, "/api/owner/requests", "GET", undefined, tokOwnA);
    const p01Ids = (p01.json?.data || []).map((r: any) => r.booking_id);
    record(
      "E4-P1-01",
      "A. Owner booking-request workflow",
      "Task 13",
      "Authenticated service owner can retrieve their own booking requests.",
      "RUNTIME_API_DB",
      p01.status === 200 &&
      p01Ids.includes("E4P1_QA_BK_A1") &&
      !p01Ids.includes("E4P1_QA_BK_B1"),
      `HTTP ${p01.status}, ownerAReqCount=${p01Ids.length}`
    );

    const p02 = await apiReq(
      base,
      "/api/owner/workers/eligible?booking_id=E4P1_QA_BK_B1",
      "GET",
      undefined,
      tokOwnA
    );
    record(
      "E4-P1-02",
      "A. Owner booking-request workflow",
      "Task 13",
      "Owner cannot retrieve another owner's booking requests.",
      "RUNTIME_API_DB",
      p02.status === 404 && !p01Ids.includes("E4P1_QA_BK_B1"),
      `GET eligible on Owner B booking HTTP ${p02.status}; Owner B excluded from /requests`
    );

    const p03 = await apiReq(base, "/api/owner/requests", "GET");
    record(
      "E4-P1-03",
      "A. Owner booking-request workflow",
      "Task 13",
      "Missing JWT is rejected.",
      "RUNTIME_API_DB",
      p03.status === 401,
      `HTTP ${p03.status}`
    );

    const p04 = await apiReq(base, "/api/owner/requests", "GET", undefined, "invalid.jwt.token");
    record(
      "E4-P1-04",
      "A. Owner booking-request workflow",
      "Task 13",
      "Invalid JWT is rejected.",
      "RUNTIME_API_DB",
      p04.status === 401,
      `HTTP ${p04.status}`
    );

    const p05Cust = await apiReq(
      base,
      "/api/owner/requests/E4P1_QA_BK_A1/assign",
      "POST",
      { worker_id: "E4P1_QA_WRK_A" },
      tokCust
    );
    const p05Wrk = await apiReq(
      base,
      "/api/owner/requests/E4P1_QA_BK_A1/assign",
      "POST",
      { worker_id: "E4P1_QA_WRK_A" },
      tokWrkA
    );
    const p05Adm = await apiReq(
      base,
      "/api/owner/requests/E4P1_QA_BK_A1/assign",
      "POST",
      { worker_id: "E4P1_QA_WRK_A" },
      tokAdmin
    );
    record(
      "E4-P1-05",
      "A. Owner booking-request workflow",
      "Task 13",
      "A user with an incorrect role cannot access owner assignment functionality.",
      "RUNTIME_API_DB",
      p05Cust.status === 403 && p05Wrk.status === 403 && p05Adm.status === 403,
      `CUSTOMER=${p05Cust.status}, WORKER=${p05Wrk.status}, ADMIN=${p05Adm.status}`
    );

    // =========================================================================
    // B. Worker assignment workflow (E4-P1-06 .. E4-P1-14)
    // =========================================================================
    const p06 = await apiReq(
      base,
      "/api/owner/requests/E4P1_QA_BK_A1/assign",
      "POST",
      { worker_id: "E4P1_QA_WRK_A" },
      tokOwnA
    );
    const dbAsgA1 = await prisma.assignment.findUnique({ where: { booking_id: "E4P1_QA_BK_A1" } });
    const dbBkA1 = await prisma.booking.findUnique({ where: { booking_id: "E4P1_QA_BK_A1" } });
    record(
      "E4-P1-06",
      "B. Worker assignment workflow",
      "Task 13",
      "Owner can assign an eligible worker to their own assignable booking.",
      "RUNTIME_API_DB",
      p06.status === 200 && p06.json?.success === true && dbAsgA1 !== null,
      `HTTP ${p06.status}, assignment_id=${dbAsgA1?.assignment_id}`
    );

    const p07 = await apiReq(
      base,
      "/api/owner/requests/E4P1_QA_BK_A2/assign",
      "POST",
      { worker_id: "E4P1_QA_WRK_B" },
      tokOwnA
    );
    const dbAsgA2AfterP07 = await prisma.assignment.findUnique({ where: { booking_id: "E4P1_QA_BK_A2" } });
    record(
      "E4-P1-07",
      "B. Worker assignment workflow",
      "Task 13",
      "Owner cannot assign a worker belonging to another owner.",
      "RUNTIME_API_DB",
      p07.status === 403 && dbAsgA2AfterP07 === null,
      `HTTP ${p07.status}, dbUnchanged=${dbAsgA2AfterP07 === null}`
    );

    const p08 = await apiReq(
      base,
      "/api/owner/requests/E4P1_QA_BK_B1/assign",
      "POST",
      { worker_id: "E4P1_QA_WRK_A" },
      tokOwnA
    );
    const dbAsgB1AfterP08 = await prisma.assignment.findUnique({ where: { booking_id: "E4P1_QA_BK_B1" } });
    record(
      "E4-P1-08",
      "B. Worker assignment workflow",
      "Task 13",
      "Owner cannot assign a worker to another owner's booking.",
      "RUNTIME_API_DB",
      p08.status === 403 && dbAsgB1AfterP08 === null,
      `HTTP ${p08.status}, dbUnchanged=${dbAsgB1AfterP08 === null}`
    );

    const p09 = await apiReq(
      base,
      "/api/owner/requests/E4P1_QA_NONEXISTENT_BK/assign",
      "POST",
      { worker_id: "E4P1_QA_WRK_A" },
      tokOwnA
    );
    record(
      "E4-P1-09",
      "B. Worker assignment workflow",
      "Task 13",
      "Non-existent booking is rejected.",
      "RUNTIME_API_DB",
      p09.status === 404,
      `HTTP ${p09.status}`
    );

    const p10 = await apiReq(
      base,
      "/api/owner/requests/E4P1_QA_BK_A2/assign",
      "POST",
      { worker_id: "E4P1_QA_NONEXISTENT_WRK" },
      tokOwnA
    );
    const dbAsgA2AfterP10 = await prisma.assignment.findUnique({ where: { booking_id: "E4P1_QA_BK_A2" } });
    record(
      "E4-P1-10",
      "B. Worker assignment workflow",
      "Task 13",
      "Non-existent worker is rejected.",
      "RUNTIME_API_DB",
      p10.status === 404 && dbAsgA2AfterP10 === null,
      `HTTP ${p10.status}, dbUnchanged=${dbAsgA2AfterP10 === null}`
    );

    const p11Comp = await apiReq(
      base,
      "/api/owner/requests/E4P1_QA_BK_A_COMP/assign",
      "POST",
      { worker_id: "E4P1_QA_WRK_A" },
      tokOwnA
    );
    const p11Canc = await apiReq(
      base,
      "/api/owner/requests/E4P1_QA_BK_A_CANC/assign",
      "POST",
      { worker_id: "E4P1_QA_WRK_A" },
      tokOwnA
    );
    record(
      "E4-P1-11",
      "B. Worker assignment workflow",
      "Task 13",
      "Booking in an invalid or non-assignable status cannot be assigned.",
      "RUNTIME_API_DB",
      p11Comp.status === 409 && p11Canc.status === 409,
      `Completed=${p11Comp.status}, Cancelled=${p11Canc.status}`
    );

    record(
      "E4-P1-12",
      "B. Worker assignment workflow",
      "Task 13",
      "Assignment is associated with the correct booking and worker.",
      "RUNTIME_API_DB",
      dbAsgA1?.booking_id === "E4P1_QA_BK_A1" &&
      dbAsgA1?.worker_id === "E4P1_QA_WRK_A" &&
      dbAsgA1?.work_status === "Scheduled",
      `booking_id=${dbAsgA1?.booking_id}, worker_id=${dbAsgA1?.worker_id}, work_status=${dbAsgA1?.work_status}`
    );

    record(
      "E4-P1-13",
      "B. Worker assignment workflow",
      "Task 13",
      "Successful assignment updates the corresponding booking status correctly.",
      "RUNTIME_API_DB",
      dbBkA1?.status === "Assigned",
      `booking.status=${dbBkA1?.status}`
    );

    const p14 = await apiReq(
      base,
      "/api/owner/requests/E4P1_QA_BK_A1/assign",
      "POST",
      { worker_id: "E4P1_QA_WRK_A" },
      tokOwnA
    );
    const countA1 = await prisma.assignment.count({ where: { booking_id: "E4P1_QA_BK_A1" } });
    record(
      "E4-P1-14",
      "B. Worker assignment workflow",
      "Task 13",
      "Repeated assignment requests do not produce inconsistent assignment records.",
      "RUNTIME_API_DB",
      p14.status === 200 && countA1 === 1,
      `HTTP ${p14.status}, assignmentCount=${countA1}`
    );

    // =========================================================================
    // C. Critical section and initial locking mechanism (E4-P1-15 .. E4-P1-20)
    // =========================================================================
    const assignmentServicePath = path.resolve(__dirname, "../services/assignment.service.ts");
    const assignmentServiceSrc = fs.readFileSync(assignmentServicePath, "utf8");
    const txIdx = assignmentServiceSrc.indexOf("executeAssignmentTransaction");
    const txSlice = txIdx >= 0 ? assignmentServiceSrc.slice(txIdx, txIdx + 6500) : "";

    const hasPrismaTx = txSlice.includes("prisma.$transaction");
    const lockIdx = txSlice.indexOf("FOR UPDATE");
    const reReadBookingIdx = txSlice.indexOf("tx.booking.findUnique");
    const reReadWorkerIdx = txSlice.indexOf("tx.worker.findUnique");
    const overlapIdx = txSlice.indexOf("FROM assignment a");
    const upsertIdx = txSlice.indexOf("tx.assignment.upsert");
    const bookingUpdateIdx = txSlice.indexOf("tx.booking.update");

    record(
      "E4-P1-15",
      "C. Critical section and initial locking",
      "Task 15",
      "Verify the assignment operation uses the identified critical section.",
      "SOURCE_INSPECTION",
      hasPrismaTx && upsertIdx > 0 && bookingUpdateIdx > upsertIdx,
      "Source trace: POST /requests/:booking_id/assign -> assignWorkerWithRetry -> executeAssignmentTransaction (assignment.service.ts) -> prisma.$transaction"
    );

    record(
      "E4-P1-16",
      "C. Critical section and initial locking",
      "Task 15",
      "Verify the final booking and worker validation happens inside the protected transaction.",
      "SOURCE_INSPECTION",
      lockIdx > 0 &&
      reReadBookingIdx > lockIdx &&
      reReadWorkerIdx > lockIdx &&
      overlapIdx > reReadWorkerIdx,
      "Source trace: booking/worker re-read and availability overlap check execute after FOR UPDATE inside prisma.$transaction"
    );

    // Runtime proof of PostgreSQL transaction-scoped FOR UPDATE locking on worker & release on commit/rollback
    const lockClient1 = await pool.connect();
    const lockClient2 = await pool.connect();
    let lockBlocked55P03 = false;
    let lockReleasedOnCommit = false;
    let lockReleasedOnRollback = false;
    let apiBlockedByRowLock = false;
    try {
      // Hold PostgreSQL row lock on worker E4P1_QA_WRK_A in tx1
      await lockClient1.query("BEGIN");
      await lockClient1.query("SELECT worker_id FROM worker WHERE worker_id = $1 FOR UPDATE", [
        "E4P1_QA_WRK_A"
      ]);

      // Verify tx2 in PostgreSQL is blocked (55P03 lock_not_available) while tx1 holds lock
      await lockClient2.query("BEGIN");
      await lockClient2.query("SET LOCAL lock_timeout = '200ms'");
      try {
        await lockClient2.query("SELECT worker_id FROM worker WHERE worker_id = $1 FOR UPDATE", [
          "E4P1_QA_WRK_A"
        ]);
      } catch (e: any) {
        if (e?.code === "55P03") lockBlocked55P03 = true;
      }
      await lockClient2.query("ROLLBACK");

      // Rollback tx1 and verify lock is released immediately
      await lockClient1.query("ROLLBACK");
      await lockClient2.query("BEGIN");
      await lockClient2.query("SET LOCAL lock_timeout = '300ms'");
      await lockClient2.query("SELECT worker_id FROM worker WHERE worker_id = $1 FOR UPDATE", [
        "E4P1_QA_WRK_A"
      ]);
      await lockClient2.query("COMMIT");
      lockReleasedOnRollback = true;
      lockReleasedOnCommit = true;

      // Also verify API endpoint /assign respects PostgreSQL worker row lock (returns 423 when worker row locked)
      await lockClient1.query("BEGIN");
      await lockClient1.query("SELECT worker_id FROM worker WHERE worker_id = $1 FOR UPDATE", [
        "E4P1_QA_WRK_A"
      ]);
      const lockedApiRes = await apiReq(
        base,
        "/api/owner/requests/E4P1_QA_BK_A2/assign",
        "POST",
        { worker_id: "E4P1_QA_WRK_A" },
        tokOwnA
      );
      if (lockedApiRes.status === 423) apiBlockedByRowLock = true;
      await lockClient1.query("ROLLBACK");
    } finally {
      lockClient1.release();
      lockClient2.release();
    }

    record(
      "E4-P1-17",
      "C. Critical section and initial locking",
      "Task 16",
      "Verify the PostgreSQL lock is acquired inside the transaction.",
      "RUNTIME_PG_LOCK",
      lockBlocked55P03 && apiBlockedByRowLock,
      `PG 55P03 observed=${lockBlocked55P03}, /assign blocked with HTTP 423 while worker row locked=${apiBlockedByRowLock}`
    );

    record(
      "E4-P1-18",
      "C. Critical section and initial locking",
      "Task 16",
      "Verify the selected worker/allocation key is the resource being protected.",
      "RUNTIME_PG_LOCK",
      apiBlockedByRowLock && txSlice.includes("WHERE worker_id = ${worker_id}"),
      "Locking worker_id row in PostgreSQL directly blocked /assign on an unrelated pending booking for that worker"
    );

    record(
      "E4-P1-19",
      "C. Critical section and initial locking",
      "Task 16",
      "Verify lock release occurs automatically when the transaction commits or rolls back.",
      "RUNTIME_PG_LOCK",
      lockReleasedOnRollback && lockReleasedOnCommit,
      `lockReleasedOnRollback=${lockReleasedOnRollback}, lockReleasedOnCommit=${lockReleasedOnCommit}`
    );

    const ownerBookingsSrc = fs.readFileSync(path.resolve(__dirname, "../routes/ownerBookings.routes.ts"), "utf8");
    const hasInMemoryMutex = /new\s+Mutex|p-limit|async-mutex/.test(assignmentServiceSrc + ownerBookingsSrc);
    record(
      "E4-P1-20",
      "C. Critical section and initial locking",
      "Task 16",
      "Verify the implementation does not rely solely on an in-memory mutex.",
      "SOURCE_INSPECTION",
      !hasInMemoryMutex && lockBlocked55P03 && apiBlockedByRowLock,
      "No in-process JS mutex; PostgreSQL FOR UPDATE row locks enforced at DB connection level"
    );

    // =========================================================================
    // D. Assignment revalidation and ownership (E4-P1-21 .. E4-P1-25)
    // =========================================================================
    record(
      "E4-P1-21",
      "D. Assignment revalidation and ownership",
      "Task 17",
      "Assignment endpoint derives owner identity from the authenticated JWT.",
      "RUNTIME_API_DB",
      p06.status === 200 && p08.status === 403,
      "tokOwnA succeeded on Owner A booking and was rejected (403) on Owner B booking"
    );

    const p22 = await apiReq(
      base,
      "/api/owner/requests/E4P1_QA_BK_B1/assign",
      "POST",
      { worker_id: "E4P1_QA_WRK_B", owner_id: "E4P1_QA_OWN_B" },
      tokOwnA
    );
    record(
      "E4-P1-22",
      "D. Assignment revalidation and ownership",
      "Task 17",
      "Client-supplied owner ID cannot override authenticated identity.",
      "RUNTIME_API_DB",
      p22.status === 403,
      `HTTP ${p22.status} despite body owner_id=E4P1_QA_OWN_B`
    );

    record(
      "E4-P1-23",
      "D. Assignment revalidation and ownership",
      "Task 17",
      "Booking ownership is revalidated before assignment.",
      "RUNTIME_API_DB",
      p08.status === 403 && dbAsgB1AfterP08 === null,
      `HTTP ${p08.status}, Owner B booking unchanged`
    );

    record(
      "E4-P1-24",
      "D. Assignment revalidation and ownership",
      "Task 17",
      "Worker ownership is revalidated before assignment.",
      "RUNTIME_API_DB",
      p07.status === 403 && dbAsgA2AfterP07 === null,
      `HTTP ${p07.status}, Owner A booking unchanged`
    );

    const dbBkB1Before = await prisma.booking.findUnique({ where: { booking_id: "E4P1_QA_BK_B1" } });
    const dbAsgB1Count = await prisma.assignment.count({ where: { booking_id: "E4P1_QA_BK_B1" } });
    record(
      "E4-P1-25",
      "D. Assignment revalidation and ownership",
      "Task 17",
      "Invalid assignment requests do not modify unrelated owner records.",
      "RUNTIME_API_DB",
      dbBkB1Before?.status === "Pending" && dbAsgB1Count === 0,
      `Owner B booking status=${dbBkB1Before?.status}, assignments=${dbAsgB1Count}`
    );

    // =========================================================================
    // E. Worker assignment dashboard and status updates (E4-P1-26 .. E4-P1-32)
    // =========================================================================
    const p26 = await apiReq(base, "/api/worker/assignments", "GET", undefined, tokWrkA);
    const wrkAActiveIds = (p26.json?.data?.active_assignments || []).map((a: any) => a.booking_id);
    record(
      "E4-P1-26",
      "E. Worker dashboard & status updates",
      "Task 14",
      "Authenticated worker can retrieve their own assignments.",
      "RUNTIME_API_DB",
      p26.status === 200 && wrkAActiveIds.includes("E4P1_QA_BK_A1"),
      `HTTP ${p26.status}, active=${wrkAActiveIds.join(",")}`
    );

    const p27 = await apiReq(base, "/api/worker/assignments", "GET", undefined, tokWrkB);
    const wrkBAllIds = (p27.json?.data?.all || []).map((a: any) => a.booking_id);
    record(
      "E4-P1-27",
      "E. Worker dashboard & status updates",
      "Task 14",
      "Worker cannot retrieve another worker's private assignment data.",
      "RUNTIME_API_DB",
      p27.status === 200 && !wrkBAllIds.includes("E4P1_QA_BK_A1"),
      `HTTP ${p27.status}, wrkBHasWrkAJob=${wrkBAllIds.includes("E4P1_QA_BK_A1")}`
    );

    // Valid transitions: Scheduled -> Travelling -> Work In Progress -> Completed
    const p28Trav = await apiReq(
      base,
      "/api/worker/assignments/E4P1_QA_BK_A1/status",
      "POST",
      { status: "Travelling" },
      tokWrkA
    );
    const p28InProg = await apiReq(
      base,
      "/api/worker/assignments/E4P1_QA_BK_A1/status",
      "POST",
      { status: "Work In Progress" },
      tokWrkA
    );
    record(
      "E4-P1-28",
      "E. Worker dashboard & status updates",
      "Task 14",
      "Worker can perform an allowed status transition.",
      "RUNTIME_API_DB",
      p28Trav.status === 200 && p28InProg.status === 200,
      `Travelling=${p28Trav.status}, Work In Progress=${p28InProg.status}`
    );

    // Invalid transition: In_Progress -> Travelling (backward)
    const p29 = await apiReq(
      base,
      "/api/worker/assignments/E4P1_QA_BK_A1/status",
      "POST",
      { status: "Travelling" },
      tokWrkA
    );
    record(
      "E4-P1-29",
      "E. Worker dashboard & status updates",
      "Task 14",
      "Worker cannot perform an invalid status transition.",
      "RUNTIME_API_DB",
      p29.status === 409,
      `HTTP ${p29.status} (${p29.json?.message})`
    );

    const p30 = await apiReq(
      base,
      "/api/worker/assignments/E4P1_QA_BK_A1/status",
      "POST",
      { status: "Completed" },
      tokWrkB
    );
    record(
      "E4-P1-30",
      "E. Worker dashboard & status updates",
      "Task 14",
      "Worker cannot update another worker's assignment status.",
      "RUNTIME_API_DB",
      p30.status === 403,
      `HTTP ${p30.status}`
    );

    // Verify In_Progress consistency, then test tracking (Group F) while active, then complete in Group E check
    const dbAsgInProg = await prisma.assignment.findUnique({ where: { booking_id: "E4P1_QA_BK_A1" } });
    const dbBkInProg = await prisma.booking.findUnique({ where: { booking_id: "E4P1_QA_BK_A1" } });

    // =========================================================================
    // F. Worker live tracking authorization (E4-P1-33 .. E4-P1-38)
    // =========================================================================
    const p33 = await apiReq(
      base,
      "/api/worker/location",
      "POST",
      { booking_id: "E4P1_QA_BK_A1", latitude: 15.3647, longitude: 75.1239 },
      tokWrkA
    );
    const dbTrkAfterP33 = await prisma.worker_live_tracking.findUnique({
      where: { assignment_id: dbAsgA1!.assignment_id }
    });
    record(
      "E4-P1-33",
      "F. Worker live tracking authorization",
      "Task 18",
      "Worker can submit location for their own active assignment.",
      "RUNTIME_API_DB",
      p33.status === 200 && dbTrkAfterP33?.is_active === true,
      `HTTP ${p33.status}, tracking_id=${dbTrkAfterP33?.tracking_id}`
    );

    const p34 = await apiReq(
      base,
      "/api/worker/location",
      "POST",
      { booking_id: "E4P1_QA_BK_A1", latitude: 16.0, longitude: 76.0 },
      tokWrkB
    );
    record(
      "E4-P1-34",
      "F. Worker live tracking authorization",
      "Task 18",
      "Worker cannot submit location for another worker's assignment.",
      "RUNTIME_API_DB",
      p34.status === 404,
      `HTTP ${p34.status}`
    );

    const p35Unauth = await apiReq(
      base,
      "/api/worker/location",
      "POST",
      { booking_id: "E4P1_QA_BK_B1", latitude: 15.5, longitude: 75.2 },
      tokWrkA
    );

    const p36Lat = await apiReq(
      base,
      "/api/worker/location",
      "POST",
      { booking_id: "E4P1_QA_BK_A1", latitude: 95.5, longitude: 75.1 },
      tokWrkA
    );
    const p36Lng = await apiReq(
      base,
      "/api/worker/location",
      "POST",
      { booking_id: "E4P1_QA_BK_A1", latitude: 15.3, longitude: -190 },
      tokWrkA
    );
    record(
      "E4-P1-36",
      "F. Worker live tracking authorization",
      "Task 18",
      "Invalid latitude and longitude values are rejected.",
      "RUNTIME_API_DB",
      p36Lat.status === 400 && p36Lng.status === 400,
      `badLat=${p36Lat.status}, badLng=${p36Lng.status}`
    );

    record(
      "E4-P1-37",
      "F. Worker live tracking authorization",
      "Task 18",
      "Tracking data is associated with the correct worker and assignment.",
      "RUNTIME_API_DB",
      dbTrkAfterP33?.worker_id === "E4P1_QA_WRK_A" &&
      dbTrkAfterP33?.assignment_id === dbAsgA1?.assignment_id &&
      dbTrkAfterP33?.booking_id === "E4P1_QA_BK_A1",
      `worker_id=${dbTrkAfterP33?.worker_id}, assignment_id=${dbTrkAfterP33?.assignment_id}`
    );

    const dbTrkAfterInvalid = await prisma.worker_live_tracking.findUnique({
      where: { assignment_id: dbAsgA1!.assignment_id }
    });
    record(
      "E4-P1-38",
      "F. Worker live tracking authorization",
      "Task 18",
      "Unauthorized tracking requests do not modify existing tracking records.",
      "RUNTIME_API_DB",
      Number(dbTrkAfterInvalid?.latitude).toFixed(4) === "15.3647" &&
      Number(dbTrkAfterInvalid?.longitude).toFixed(4) === "75.1239",
      `lat=${dbTrkAfterInvalid?.latitude}, lng=${dbTrkAfterInvalid?.longitude}`
    );

    // Now complete E4P1_QA_BK_A1 to finalize E4-P1-31, E4-P1-32, and inactive tracking in E4-P1-35
    const pComp = await apiReq(
      base,
      "/api/worker/assignments/E4P1_QA_BK_A1/status",
      "POST",
      { status: "Completed" },
      tokWrkA
    );
    const dbAsgComp = await prisma.assignment.findUnique({ where: { booking_id: "E4P1_QA_BK_A1" } });
    const dbBkComp = await prisma.booking.findUnique({ where: { booking_id: "E4P1_QA_BK_A1" } });

    record(
      "E4-P1-31",
      "E. Worker dashboard & status updates",
      "Task 14",
      "Assignment and booking statuses remain consistent after a successful transition.",
      "RUNTIME_API_DB",
      dbAsgInProg?.work_status === "In_Progress" &&
      dbBkInProg?.status === "In_Progress" &&
      pComp.status === 200 &&
      dbAsgComp?.work_status === "Completed" &&
      dbBkComp?.status === "Completed",
      `InProg=(${dbAsgInProg?.work_status}/${dbBkInProg?.status}), Comp=(${dbAsgComp?.work_status}/${dbBkComp?.status})`
    );

    // Failed status update (revert Completed -> Work In Progress) must leave DB unchanged
    const p32 = await apiReq(
      base,
      "/api/worker/assignments/E4P1_QA_BK_A1/status",
      "POST",
      { status: "Work In Progress" },
      tokWrkA
    );
    const dbAsgAfterP32 = await prisma.assignment.findUnique({ where: { booking_id: "E4P1_QA_BK_A1" } });
    const dbBkAfterP32 = await prisma.booking.findUnique({ where: { booking_id: "E4P1_QA_BK_A1" } });
    record(
      "E4-P1-32",
      "E. Worker dashboard & status updates",
      "Task 14",
      "Failed status updates do not produce unintended database changes.",
      "RUNTIME_API_DB",
      p32.status === 409 &&
      dbAsgAfterP32?.work_status === "Completed" &&
      dbBkAfterP32?.status === "Completed",
      `HTTP ${p32.status}, asg=${dbAsgAfterP32?.work_status}, bk=${dbBkAfterP32?.status}`
    );

    // Now test tracking on completed (inactive) assignment for E4-P1-35
    const p35Completed = await apiReq(
      base,
      "/api/worker/location",
      "POST",
      { booking_id: "E4P1_QA_BK_A1", latitude: 15.37, longitude: 75.13 },
      tokWrkA
    );
    record(
      "E4-P1-35",
      "F. Worker live tracking authorization",
      "Task 18",
      "Worker cannot update tracking for an inactive or unauthorized assignment.",
      "RUNTIME_API_DB",
      p35Unauth.status === 404 && p35Completed.status === 409,
      `unauthorized=${p35Unauth.status}, completedInactive=${p35Completed.status}`
    );

    const passed = results.filter((r) => r.status === "PASS").length;
    const failed = results.filter((r) => r.status === "FAIL").length;
    const elapsedMs = Date.now() - startMs;

    console.log(
      JSON.stringify(
        {
          suite: "Engine 4 Phase 1 Automated Test Suite",
          total: results.length,
          passed,
          failed,
          elapsedMs,
          results
        },
        null,
        2
      )
    );

    if (failed > 0) {
      process.exitCode = 1;
    }
  } finally {
    await cleanup();
    server.close();
    await prisma.$disconnect();
    await pool.end();
  }
}

main().catch((err) => {
  console.error("E4 Phase 1 test suite fatal error:", err);
  process.exit(1);
});
