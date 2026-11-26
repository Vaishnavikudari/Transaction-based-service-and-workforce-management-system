/**
 * Engine 4 — Phase 2 Comprehensive Concurrency, Security, Deadlock & Stress Test Suite
 * Runs against isolated QA_P2_* fixtures in localhost:5432/e4_transaction_test.
 * Cleans up all QA_P2_* fixtures in finally.
 */
import http from "http";
import bcrypt from "bcrypt";
import jwt from "jsonwebtoken";
import app from "../app";
import { prisma, pool } from "../config/prisma";
import { generateToken } from "../utils/jwt";

interface TestResult {
  category: string;
  id: string;
  name: string;
  status: "PASS" | "FAIL";
  detail: string;
}

const results: TestResult[] = [];
function assertTest(category: string, id: string, name: string, pass: boolean, detail: string) {
  results.push({ category, id, name, status: pass ? "PASS" : "FAIL", detail });
}

async function apiReq(base: string, path: string, method = "GET", body?: any, token?: string) {
  const res = await fetch(`${base}${path}`, {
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
    where: { OR: [{ worker_id: { startsWith: "QA_P2_" } }, { booking_id: { startsWith: "QA_P2_" } }] }
  });
  await prisma.assignment.deleteMany({
    where: { OR: [{ worker_id: { startsWith: "QA_P2_" } }, { booking_id: { startsWith: "QA_P2_" } }] }
  });
  await prisma.booking.deleteMany({ where: { booking_id: { startsWith: "QA_P2_" } } });
  await prisma.worker.deleteMany({ where: { worker_id: { startsWith: "QA_P2_" } } });
  await prisma.service.deleteMany({ where: { service_id: { startsWith: "QA_P2_" } } });
  await prisma.customer.deleteMany({ where: { customer_id: { startsWith: "QA_P2_" } } });
  await prisma.service_owner.deleteMany({ where: { owner_id: { startsWith: "QA_P2_" } } });
  await prisma.admin.deleteMany({ where: { admin_id: { startsWith: "QA_P2_" } } });
}

async function main() {
  const startTime = Date.now();
  const dbUrl = new URL(process.env.DATABASE_URL || "");
  if (dbUrl.hostname !== "localhost" && dbUrl.hostname !== "127.0.0.1") {
    throw new Error(`Refusing to run destructive test fixtures on non-local DB: ${dbUrl.hostname}`);
  }

  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", () => resolve()));
  const base = `http://127.0.0.1:${(server.address() as any).port}`;

  try {
    await cleanup();
    const hash = await bcrypt.hash("QaPhase2Pass!1", 10);

    await prisma.admin.create({
      data: { admin_id: "QA_P2_ADM", name: "QA P2 Admin", email: "qa_p2_adm@example.com", password_hash: hash }
    });
    await prisma.service_owner.createMany({
      data: [
        { owner_id: "QA_P2_OWN_A", admin_id: "QA_P2_ADM", business_name: "QA P2 Owner A", email: "qa_p2_oa@example.com", phone: "9000000101", operating_area: "Hubballi", is_verified: true, password_hash: hash },
        { owner_id: "QA_P2_OWN_B", admin_id: "QA_P2_ADM", business_name: "QA P2 Owner B", email: "qa_p2_ob@example.com", phone: "9000000102", operating_area: "Dharwad", is_verified: true, password_hash: hash }
      ]
    });
    await prisma.customer.create({
      data: { customer_id: "QA_P2_CUST", name: "QA P2 Customer", email: "qa_p2_c@example.com", phone: "9000000201", address: "Hubballi" }
    });
    await prisma.service.createMany({
      data: [
        { service_id: "QA_P2_SRV_A", owner_id: "QA_P2_OWN_A", service_category: "Electrician", service_name: "QA P2 Elec", price: 500, duration_min: 60 },
        { service_id: "QA_P2_SRV_B", owner_id: "QA_P2_OWN_B", service_category: "Plumber", service_name: "QA P2 Plumb", price: 400, duration_min: 60 }
      ]
    });
    await prisma.worker.createMany({
      data: [
        { worker_id: "QA_P2_WRK_A1", owner_id: "QA_P2_OWN_A", name: "QA P2 Worker A1", phone: "9000000301", worker_type: "Electrician", is_active: true, is_verified: true },
        { worker_id: "QA_P2_WRK_A2", owner_id: "QA_P2_OWN_A", name: "QA P2 Worker A2", phone: "9000000302", worker_type: "Electrician", is_active: true, is_verified: true },
        { worker_id: "QA_P2_WRK_A_INACT", owner_id: "QA_P2_OWN_A", name: "QA P2 Inactive", phone: "9000000303", worker_type: "Electrician", is_active: false, is_verified: true },
        { worker_id: "QA_P2_WRK_B1", owner_id: "QA_P2_OWN_B", name: "QA P2 Worker B1", phone: "9000000304", worker_type: "Plumber", is_active: true, is_verified: true }
      ]
    });

    // Bookings for tests
    const bookingRows = [
      // 2-way overlap test
      { booking_id: "QA_P2_BK_OVL1", customer_id: "QA_P2_CUST", owner_id: "QA_P2_OWN_A", service_id: "QA_P2_SRV_A", slot_start: new Date("2026-12-10T10:00:00Z"), slot_end: new Date("2026-12-10T11:00:00Z"), status: "Pending" as const },
      { booking_id: "QA_P2_BK_OVL2", customer_id: "QA_P2_CUST", owner_id: "QA_P2_OWN_A", service_id: "QA_P2_SRV_A", slot_start: new Date("2026-12-10T10:59:00Z"), slot_end: new Date("2026-12-10T11:59:00Z"), status: "Pending" as const },
      // Adjacent slot (should succeed!)
      { booking_id: "QA_P2_BK_ADJ", customer_id: "QA_P2_CUST", owner_id: "QA_P2_OWN_A", service_id: "QA_P2_SRV_A", slot_start: new Date("2026-12-10T11:00:00Z"), slot_end: new Date("2026-12-10T12:00:00Z"), status: "Pending" as const },
      // Independent concurrent bookings (different workers)
      { booking_id: "QA_P2_BK_IND1", customer_id: "QA_P2_CUST", owner_id: "QA_P2_OWN_A", service_id: "QA_P2_SRV_A", slot_start: new Date("2026-12-11T09:00:00Z"), slot_end: new Date("2026-12-11T10:00:00Z"), status: "Pending" as const },
      { booking_id: "QA_P2_BK_IND2", customer_id: "QA_P2_CUST", owner_id: "QA_P2_OWN_A", service_id: "QA_P2_SRV_A", slot_start: new Date("2026-12-11T09:00:00Z"), slot_end: new Date("2026-12-11T10:00:00Z"), status: "Pending" as const },
      // Same booking race
      { booking_id: "QA_P2_BK_SAME", customer_id: "QA_P2_CUST", owner_id: "QA_P2_OWN_A", service_id: "QA_P2_SRV_A", slot_start: new Date("2026-12-12T09:00:00Z"), slot_end: new Date("2026-12-12T10:00:00Z"), status: "Pending" as const },
      // Owner B booking
      { booking_id: "QA_P2_BK_B1", customer_id: "QA_P2_CUST", owner_id: "QA_P2_OWN_B", service_id: "QA_P2_SRV_B", slot_start: new Date("2026-12-10T10:00:00Z"), slot_end: new Date("2026-12-10T11:00:00Z"), status: "Pending" as const },
      // Lock timeout test booking
      { booking_id: "QA_P2_BK_LOCK", customer_id: "QA_P2_CUST", owner_id: "QA_P2_OWN_A", service_id: "QA_P2_SRV_A", slot_start: new Date("2026-12-13T09:00:00Z"), slot_end: new Date("2026-12-13T10:00:00Z"), status: "Pending" as const }
    ];

    // 10 stress bookings for overlapping same-slot stress test
    for (let i = 1; i <= 10; i++) {
      bookingRows.push({
        booking_id: `QA_P2_BK_STR_${i}`,
        customer_id: "QA_P2_CUST",
        owner_id: "QA_P2_OWN_A",
        service_id: "QA_P2_SRV_A",
        slot_start: new Date("2026-12-15T10:00:00Z"),
        slot_end: new Date("2026-12-15T11:00:00Z"),
        status: "Pending" as const
      });
    }
    await prisma.booking.createMany({ data: bookingRows });

    const tokOwnA = generateToken({ sub: "QA_P2_OWN_A", role: "SERVICE_OWNER" });
    const tokOwnB = generateToken({ sub: "QA_P2_OWN_B", role: "SERVICE_OWNER" });
    const tokWrkA1 = generateToken({ sub: "QA_P2_WRK_A1", role: "WORKER" });
    const tokCust = generateToken({ sub: "QA_P2_CUST", role: "CUSTOMER" });
    const expiredTok = jwt.sign({ sub: "QA_P2_OWN_A", role: "SERVICE_OWNER" }, process.env.JWT_SECRET!, { expiresIn: "-10s", issuer: "service-workforce-api" });

    // 1. Auth & Authz & Owner Isolation
    const noTok = await apiReq(base, "/api/owner/requests");
    assertTest("Auth", "P2-AUTH-01", "Reject missing JWT", noTok.status === 401, `HTTP ${noTok.status}`);

    const badTok = await apiReq(base, "/api/owner/requests", "GET", undefined, "invalid.jwt.token");
    assertTest("Auth", "P2-AUTH-02", "Reject invalid JWT", badTok.status === 401, `HTTP ${badTok.status}`);

    const expRes = await apiReq(base, "/api/owner/requests", "GET", undefined, expiredTok);
    assertTest("Auth", "P2-AUTH-03", "Reject expired JWT", expRes.status === 401, `HTTP ${expRes.status}`);

    const custAssign = await apiReq(base, "/api/owner/requests/QA_P2_BK_OVL1/assign", "POST", { worker_id: "QA_P2_WRK_A1" }, tokCust);
    assertTest("Authorization", "P2-AUTHZ-01", "Customer cannot assign worker", custAssign.status === 403, `HTTP ${custAssign.status}`);

    const ownStatus = await apiReq(base, "/api/worker/assignments/QA_P2_BK_OVL1/status", "POST", { status: "Completed" }, tokOwnA);
    assertTest("Authorization", "P2-AUTHZ-02", "Owner cannot update worker status", ownStatus.status === 403, `HTTP ${ownStatus.status}`);

    const crossOwn = await apiReq(base, "/api/owner/requests/QA_P2_BK_B1/assign", "POST", { worker_id: "QA_P2_WRK_B1", owner_id: "QA_P2_OWN_B" }, tokOwnA);
    assertTest("Owner Isolation", "P2-ISO-01", "Cross-owner + spoofed owner_id rejected", crossOwn.status === 403, `HTTP ${crossOwn.status}`);

    const inactRes = await apiReq(base, "/api/owner/requests/QA_P2_BK_OVL1/assign", "POST", { worker_id: "QA_P2_WRK_A_INACT" }, tokOwnA);
    assertTest("Eligibility", "P2-ELIG-01", "Inactive worker rejected", inactRes.status === 409, `HTTP ${inactRes.status}`);

    // 2. Concurrent overlapping (2 requests via Promise.all)
    const [ovlRes1, ovlRes2] = await Promise.all([
      apiReq(base, "/api/owner/requests/QA_P2_BK_OVL1/assign", "POST", { worker_id: "QA_P2_WRK_A1" }, tokOwnA),
      apiReq(base, "/api/owner/requests/QA_P2_BK_OVL2/assign", "POST", { worker_id: "QA_P2_WRK_A1" }, tokOwnA)
    ]);
    const ovlStatuses = [ovlRes1.status, ovlRes2.status].sort();
    const ovlDbCount = await prisma.assignment.count({ where: { booking_id: { in: ["QA_P2_BK_OVL1", "QA_P2_BK_OVL2"] } } });
    assertTest("Mutual Exclusion", "P2-CONC-01", "2 concurrent overlapping requests -> 1 wins (200), 1 conflicts (409)", ovlStatuses[0] === 200 && ovlStatuses[1] === 409 && ovlDbCount === 1, `statuses=${ovlStatuses.join(",")}, dbRows=${ovlDbCount}`);

    // 3. Adjacent half-open boundary [10:00,11:00) vs [11:00,12:00)
    // Note: if OVL2 won [10:59, 11:59), ADJ overlaps OVL2! So pick winner check:
    const winnerIsOvl1 = ovlRes1.status === 200;
    if (winnerIsOvl1) {
      const adjRes = await apiReq(base, "/api/owner/requests/QA_P2_BK_ADJ/assign", "POST", { worker_id: "QA_P2_WRK_A1" }, tokOwnA);
      assertTest("Boundary", "P2-BOUND-01", "Adjacent half-open interval [11:00,12:00) allowed after [10:00,11:00)", adjRes.status === 200, `HTTP ${adjRes.status}`);
    } else {
      // OVL2 won [10:59,11:59), so ADJ [11:00,12:00) overlaps it and must return 409
      const adjRes = await apiReq(base, "/api/owner/requests/QA_P2_BK_ADJ/assign", "POST", { worker_id: "QA_P2_WRK_A1" }, tokOwnA);
      assertTest("Boundary", "P2-BOUND-01", "Overlapping [11:00,12:00) rejected against [10:59,11:59)", adjRes.status === 409, `HTTP ${adjRes.status}`);
    }

    // 4. Independent concurrent assignments (different workers)
    const [ind1, ind2] = await Promise.all([
      apiReq(base, "/api/owner/requests/QA_P2_BK_IND1/assign", "POST", { worker_id: "QA_P2_WRK_A1" }, tokOwnA),
      apiReq(base, "/api/owner/requests/QA_P2_BK_IND2/assign", "POST", { worker_id: "QA_P2_WRK_A2" }, tokOwnA)
    ]);
    assertTest("Race Prevention", "P2-CONC-02", "2 independent workers assigned concurrently -> both succeed", ind1.status === 200 && ind2.status === 200, `statuses=${ind1.status},${ind2.status}`);

    // 5. Same booking concurrent race -> 1 row only
    const [same1, same2] = await Promise.all([
      apiReq(base, "/api/owner/requests/QA_P2_BK_SAME/assign", "POST", { worker_id: "QA_P2_WRK_A1" }, tokOwnA),
      apiReq(base, "/api/owner/requests/QA_P2_BK_SAME/assign", "POST", { worker_id: "QA_P2_WRK_A2" }, tokOwnA)
    ]);
    const sameCount = await prisma.assignment.count({ where: { booking_id: "QA_P2_BK_SAME" } });
    assertTest("Critical Section", "P2-CONC-03", "Concurrent assignment to same booking -> no duplicate rows", sameCount === 1 && (same1.status === 200 || same2.status === 200), `statuses=${same1.status},${same2.status}, dbRows=${sameCount}`);

    // 6. Concurrent status transition race on BK_IND1 (Assigned -> Work In Progress twice, then Completed twice)
    const [st1, st2] = await Promise.all([
      apiReq(base, "/api/worker/assignments/QA_P2_BK_IND1/status", "POST", { status: "Work In Progress" }, tokWrkA1),
      apiReq(base, "/api/worker/assignments/QA_P2_BK_IND1/status", "POST", { status: "Work In Progress" }, tokWrkA1)
    ]);
    const stStatuses = [st1.status, st2.status].sort();
    assertTest("State Machine Race", "P2-FSM-01", "2 concurrent Work In Progress requests -> 1 succeeds (200), 1 rejected (409)", stStatuses[0] === 200 && stStatuses[1] === 409, `statuses=${stStatuses.join(",")}`);

    const [cmp1, cmp2] = await Promise.all([
      apiReq(base, "/api/worker/assignments/QA_P2_BK_IND1/status", "POST", { status: "Completed" }, tokWrkA1),
      apiReq(base, "/api/worker/assignments/QA_P2_BK_IND1/status", "POST", { status: "Completed" }, tokWrkA1)
    ]);
    const cmpStatuses = [cmp1.status, cmp2.status].sort();
    assertTest("State Machine Race", "P2-FSM-02", "2 concurrent Completed requests -> 1 succeeds (200), 1 rejected (409)", cmpStatuses[0] === 200 && cmpStatuses[1] === 409, `statuses=${cmpStatuses.join(",")}`);

    // 7. Stress Test: 10 concurrent overlapping assignments for same worker
    const stressReqs = Array.from({ length: 10 }, (_, idx) =>
      apiReq(base, `/api/owner/requests/QA_P2_BK_STR_${idx + 1}/assign`, "POST", { worker_id: "QA_P2_WRK_A1" }, tokOwnA)
    );
    const stressRes = await Promise.all(stressReqs);
    const stressWins = stressRes.filter(r => r.status === 200).length;
    const stressConflicts = stressRes.filter(r => r.status === 409).length;
    const stressOther = stressRes.filter(r => r.status !== 200 && r.status !== 409).map(r => r.status);
    const stressDbRows = await prisma.assignment.count({ where: { booking_id: { startsWith: "QA_P2_BK_STR_" } } });
    assertTest("Stress Test", "P2-STRESS-10", "10 concurrent overlapping requests -> exactly 1 win, 9 conflicts, 1 DB row", stressWins === 1 && stressConflicts === 9 && stressDbRows === 1, `wins=${stressWins}, conflicts=${stressConflicts}, other=${stressOther.join(",")}, dbRows=${stressDbRows}`);

    // 8. Transaction Rollback Atomicity
    let rolledBack = false;
    try {
      await prisma.$transaction(async (tx) => {
        await tx.booking.update({ where: { booking_id: "QA_P2_BK_LOCK" }, data: { status: "Assigned" } });
        throw new Error("Simulated mid-transaction failure");
      });
    } catch {
      rolledBack = true;
    }
    const bkAfterRollback = await prisma.booking.findUnique({ where: { booking_id: "QA_P2_BK_LOCK" } });
    assertTest("Atomicity", "P2-ATOM-01", "Mid-transaction failure rolls back booking status", rolledBack && bkAfterRollback?.status === "Pending", `status=${bkAfterRollback?.status}`);

    // 9. Controlled Deadlock (40P01) Detection & Recovery Test in PostgreSQL
    const c1 = await pool.connect();
    const c2 = await pool.connect();
    let deadlockDetected = false;
    let survivorCommitted = false;
    try {
      await c1.query("BEGIN");
      await c2.query("BEGIN");
      // Opposing lock order: c1 locks BK_LOCK, c2 locks WRK_B1
      await c1.query("SELECT booking_id FROM booking WHERE booking_id = $1 FOR UPDATE", ["QA_P2_BK_LOCK"]);
      await c2.query("SELECT worker_id FROM worker WHERE worker_id = $1 FOR UPDATE", ["QA_P2_WRK_B1"]);

      // Now c1 requests WRK_B1 and c2 requests BK_LOCK simultaneously -> PG detects 40P01
      const p1 = c1.query("SELECT worker_id FROM worker WHERE worker_id = $1 FOR UPDATE", ["QA_P2_WRK_B1"])
        .then(async () => { await c1.query("COMMIT"); survivorCommitted = true; })
        .catch(async (e: any) => { if (e?.code === "40P01") deadlockDetected = true; await c1.query("ROLLBACK"); });

      const p2 = c2.query("SELECT booking_id FROM booking WHERE booking_id = $1 FOR UPDATE", ["QA_P2_BK_LOCK"])
        .then(async () => { await c2.query("COMMIT"); survivorCommitted = true; })
        .catch(async (e: any) => { if (e?.code === "40P01") deadlockDetected = true; await c2.query("ROLLBACK"); });

      await Promise.all([p1, p2]);
    } finally {
      c1.release();
      c2.release();
    }
    assertTest("Deadlock Handling", "P2-DEADLOCK-01", "PostgreSQL detects opposing-order deadlock (40P01), aborts victim, survivor commits", deadlockDetected && survivorCommitted, `deadlockDetected=${deadlockDetected}, survivorCommitted=${survivorCommitted}`);

    // 10. Lock Timeout -> Retries -> HTTP 423 Locked when lock stays held
    const holder = await pool.connect();
    let lockTimeoutHttp = 0;
    try {
      await holder.query("BEGIN");
      await holder.query("SELECT booking_id FROM booking WHERE booking_id = $1 FOR UPDATE", ["QA_P2_BK_LOCK"]);
      // Hold lock across all retries (E4_LOCK_TIMEOUT_MS=3000 * 4 attempts > 12s; wait — use direct check? No, let's hold 15s? Actually let's check if timeout happens quickly if we hold 14s or test with E4_LOCK_TIMEOUT_MS).
      // Wait: server already imported owner.routes.ts with E4_LOCK_TIMEOUT_MS=3000. 4 attempts * 3000ms = ~12.7s!
      const lockRes = await apiReq(base, "/api/owner/requests/QA_P2_BK_LOCK/assign", "POST", { worker_id: "QA_P2_WRK_A1" }, tokOwnA);
      lockTimeoutHttp = lockRes.status;
      await holder.query("ROLLBACK");
    } finally {
      holder.release();
    }
    assertTest("Lock Timeout", "P2-LOCK-423", "Exhausted lock_timeout retries return HTTP 423 Locked cleanly", lockTimeoutHttp === 423, `HTTP ${lockTimeoutHttp}`);

    const elapsedMs = Date.now() - startTime;
    const passed = results.filter(r => r.status === "PASS").length;
    const failed = results.filter(r => r.status === "FAIL").length;
    console.log(JSON.stringify({ total: results.length, passed, failed, elapsedMs, results }, null, 2));
    if (failed > 0) process.exitCode = 1;
  } finally {
    await cleanup();
    server.close();
    await prisma.$disconnect();
    await pool.end();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
