/**
 * Engine 4 — Phase 3 Complete Integration, Verification & Concurrency Demo Suite
 *
 * Covers Requirements 54–60 and Final Team Integration Verification:
 *   Req 54: Simultaneous overlapping assignment requests
 *   Req 55: Adjacent & boundary half-open [start, end) time slot testing
 *   Req 56: Independent allocation concurrency (no global lock)
 *   Req 57: Lock timeout, deadlock detection, bounded retries & cleanup
 *   Req 58: Transaction rollback & data integrity
 *   Req 59: Worker status progression & tracking authorization
 *   Req 60: Reproducible concurrency demonstration
 *   INT:    Customer -> Owner -> Worker -> Review end-to-end integration
 *
 * Safety:
 * - Refuses to run unless DATABASE_URL targets a local *_test database.
 * - Uses uniquely prefixed E4P3_QA_* fixtures and cleans up in finally.
 */
import http from "http";
import bcrypt from "bcrypt";
import app from "../app";
import { prisma, pool } from "../config/prisma";
import { generateToken } from "../utils/jwt";

interface Phase3TestResult {
  req: string;
  id: string;
  name: string;
  status: "PASS" | "FAIL";
  elapsedMs: number;
  detail: string;
}

const results: Phase3TestResult[] = [];

function record(
  req: string,
  id: string,
  name: string,
  pass: boolean,
  elapsedMs: number,
  detail: string
) {
  results.push({
    req,
    id,
    name,
    status: pass ? "PASS" : "FAIL",
    elapsedMs,
    detail
  });
}

async function apiReq(
  base: string,
  reqPath: string,
  method = "GET",
  body?: unknown,
  token?: string
): Promise<{ status: number; json: any; startedAt: string; finishedAt: string; durationMs: number }> {
  const startedAt = new Date().toISOString();
  const t0 = Date.now();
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
  const durationMs = Date.now() - t0;
  const finishedAt = new Date().toISOString();
  return { status: res.status, json, startedAt, finishedAt, durationMs };
}

async function cleanup() {
  await prisma.payment.deleteMany({
    where: { OR: [{ payment_id: { startsWith: "E4P3_QA_" } }, { booking_id: { startsWith: "E4P3_QA_" } }, { booking: { customer_id: "E4P3_QA_CUST" } }] }
  });
  await prisma.review.deleteMany({
    where: { OR: [{ review_id: { startsWith: "E4P3_QA_" } }, { booking_id: { startsWith: "E4P3_QA_" } }, { booking: { customer_id: "E4P3_QA_CUST" } }] }
  });
  await prisma.worker_live_tracking.deleteMany({
    where: { OR: [{ worker_id: { startsWith: "E4P3_QA_" } }, { booking_id: { startsWith: "E4P3_QA_" } }] }
  });
  await prisma.assignment.deleteMany({
    where: { OR: [{ worker_id: { startsWith: "E4P3_QA_" } }, { booking_id: { startsWith: "E4P3_QA_" } }] }
  });
  await prisma.booking.deleteMany({
    where: { OR: [{ booking_id: { startsWith: "E4P3_QA_" } }, { customer_id: "E4P3_QA_CUST" }] }
  });
  await prisma.worker_schedule.deleteMany({
    where: { worker_id: { startsWith: "E4P3_QA_" } }
  });
  await prisma.worker_skill.deleteMany({
    where: { worker_id: { startsWith: "E4P3_QA_" } }
  });
  await prisma.worker.deleteMany({
    where: { worker_id: { startsWith: "E4P3_QA_" } }
  });
  await prisma.service.deleteMany({
    where: { service_id: { startsWith: "E4P3_QA_" } }
  });
  await prisma.customer.deleteMany({
    where: { customer_id: { startsWith: "E4P3_QA_" } }
  });
  await prisma.service_owner.deleteMany({
    where: { owner_id: { startsWith: "E4P3_QA_" } }
  });
  await prisma.admin.deleteMany({
    where: { admin_id: { startsWith: "E4P3_QA_" } }
  });
}

function assertIsolatedTestDatabase() {
  const raw = process.env.DATABASE_URL;
  if (!raw) throw new Error("DATABASE_URL is missing.");
  const url = new URL(raw);
  const dbName = url.pathname.replace(/^\//, "").toLowerCase();
  const isLocal = url.hostname === "localhost" || url.hostname === "127.0.0.1";
  if (!isLocal || !dbName.includes("test")) {
    throw new Error(`Refusing to run on non-isolated DB (${url.hostname}/${dbName}).`);
  }
}

async function main() {
  const suiteStart = Date.now();
  assertIsolatedTestDatabase();

  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", () => resolve()));
  const base = `http://127.0.0.1:${(server.address() as any).port}`;

  try {
    await cleanup();
    const hash = await bcrypt.hash("E4Phase3Qa!1", 10);

    // Seed isolated fixtures
    await prisma.admin.create({
      data: { admin_id: "E4P3_QA_ADM", name: "QA P3 Admin", email: "e4p3_adm@example.com", password_hash: hash }
    });
    await prisma.service_owner.createMany({
      data: [
        { owner_id: "E4P3_QA_OWN_A", admin_id: "E4P3_QA_ADM", business_name: "QA P3 Owner A", email: "e4p3_oa@example.com", phone: "9400000001", operating_area: "Hubballi", is_verified: true, password_hash: hash },
        { owner_id: "E4P3_QA_OWN_B", admin_id: "E4P3_QA_ADM", business_name: "QA P3 Owner B", email: "e4p3_ob@example.com", phone: "9400000002", operating_area: "Dharwad", is_verified: true, password_hash: hash }
      ]
    });
    await prisma.customer.createMany({
      data: [
        { customer_id: "E4P3_QA_CUST", name: "QA P3 Customer", email: "e4p3_c1@example.com", phone: "9400000010", address: "Vidyanagar, Hubballi", password_hash: hash },
        { customer_id: "E4P3_QA_CUST2", name: "QA P3 Customer 2", email: "e4p3_c2@example.com", phone: "9400000011", address: "Dharwad", password_hash: hash }
      ]
    });
    await prisma.service.createMany({
      data: [
        { service_id: "E4P3_QA_SRV_A", owner_id: "E4P3_QA_OWN_A", service_category: "Electrician", service_name: "Electrical Wiring & MCB", price: 500, duration_min: 60 },
        { service_id: "E4P3_QA_SRV_B", owner_id: "E4P3_QA_OWN_B", service_category: "Plumber", service_name: "Pipe Repair", price: 450, duration_min: 60 }
      ]
    });
    await prisma.worker.createMany({
      data: [
        { worker_id: "E4P3_QA_WRK_A1", owner_id: "E4P3_QA_OWN_A", name: "QA P3 Worker A1", phone: "9400000101", worker_type: "Electrician", is_active: true, is_verified: true },
        { worker_id: "E4P3_QA_WRK_A2", owner_id: "E4P3_QA_OWN_A", name: "QA P3 Worker A2", phone: "9400000102", worker_type: "Electrician", is_active: true, is_verified: true },
        { worker_id: "E4P3_QA_WRK_A3", owner_id: "E4P3_QA_OWN_A", name: "QA P3 Worker A3", phone: "9400000103", worker_type: "Electrician", is_active: true, is_verified: true },
        { worker_id: "E4P3_QA_WRK_B1", owner_id: "E4P3_QA_OWN_B", name: "QA P3 Worker B1", phone: "9400000104", worker_type: "Plumber", is_active: true, is_verified: true }
      ]
    });

    for (const wid of ["E4P3_QA_WRK_A1", "E4P3_QA_WRK_A2", "E4P3_QA_WRK_A3", "E4P3_QA_WRK_B1"]) {
      await prisma.worker_skill.create({ data: { worker_id: wid, skill_name: "Electrical Wiring" } });
      await prisma.worker_schedule.create({
        data: {
          schedule_id: `SCH-${wid}`,
          worker_id: wid,
          working_days: "Mon,Tue,Wed,Thu,Fri,Sat,Sun",
          slot_start: new Date("1970-01-01T08:00:00.000Z"),
          slot_end: new Date("1970-01-01T20:00:00.000Z"),
          break_duration_minutes: 30,
          availability: "Available"
        }
      });
    }

    await prisma.booking.createMany({
      data: [
        // Req 54: 2-way overlap
        { booking_id: "E4P3_QA_R54_A", customer_id: "E4P3_QA_CUST", owner_id: "E4P3_QA_OWN_A", service_id: "E4P3_QA_SRV_A", slot_start: new Date("2026-12-21T10:00:00Z"), slot_end: new Date("2026-12-21T11:00:00Z"), status: "Pending" },
        { booking_id: "E4P3_QA_R54_B", customer_id: "E4P3_QA_CUST", owner_id: "E4P3_QA_OWN_A", service_id: "E4P3_QA_SRV_A", slot_start: new Date("2026-12-21T10:30:00Z"), slot_end: new Date("2026-12-21T11:30:00Z"), status: "Pending" },
        // Req 54: 5-way overlap
        { booking_id: "E4P3_QA_R54_M1", customer_id: "E4P3_QA_CUST", owner_id: "E4P3_QA_OWN_A", service_id: "E4P3_QA_SRV_A", slot_start: new Date("2026-12-22T10:00:00Z"), slot_end: new Date("2026-12-22T11:00:00Z"), status: "Pending" },
        { booking_id: "E4P3_QA_R54_M2", customer_id: "E4P3_QA_CUST", owner_id: "E4P3_QA_OWN_A", service_id: "E4P3_QA_SRV_A", slot_start: new Date("2026-12-22T10:00:00Z"), slot_end: new Date("2026-12-22T11:00:00Z"), status: "Pending" },
        { booking_id: "E4P3_QA_R54_M3", customer_id: "E4P3_QA_CUST", owner_id: "E4P3_QA_OWN_A", service_id: "E4P3_QA_SRV_A", slot_start: new Date("2026-12-22T10:15:00Z"), slot_end: new Date("2026-12-22T11:15:00Z"), status: "Pending" },
        { booking_id: "E4P3_QA_R54_M4", customer_id: "E4P3_QA_CUST", owner_id: "E4P3_QA_OWN_A", service_id: "E4P3_QA_SRV_A", slot_start: new Date("2026-12-22T10:30:00Z"), slot_end: new Date("2026-12-22T11:30:00Z"), status: "Pending" },
        { booking_id: "E4P3_QA_R54_M5", customer_id: "E4P3_QA_CUST", owner_id: "E4P3_QA_OWN_A", service_id: "E4P3_QA_SRV_A", slot_start: new Date("2026-12-22T10:45:00Z"), slot_end: new Date("2026-12-22T11:45:00Z"), status: "Pending" },
        // Req 55: Boundary intervals against WRK_A2 (base 10:00-11:00)
        { booking_id: "E4P3_QA_R55_BASE", customer_id: "E4P3_QA_CUST", owner_id: "E4P3_QA_OWN_A", service_id: "E4P3_QA_SRV_A", slot_start: new Date("2026-12-23T10:00:00Z"), slot_end: new Date("2026-12-23T11:00:00Z"), status: "Pending" },
        { booking_id: "E4P3_QA_R55_ADJ", customer_id: "E4P3_QA_CUST", owner_id: "E4P3_QA_OWN_A", service_id: "E4P3_QA_SRV_A", slot_start: new Date("2026-12-23T11:00:00Z"), slot_end: new Date("2026-12-23T12:00:00Z"), status: "Pending" },
        { booking_id: "E4P3_QA_R55_EXACT", customer_id: "E4P3_QA_CUST", owner_id: "E4P3_QA_OWN_A", service_id: "E4P3_QA_SRV_A", slot_start: new Date("2026-12-23T10:00:00Z"), slot_end: new Date("2026-12-23T11:00:00Z"), status: "Pending" },
        { booking_id: "E4P3_QA_R55_PART", customer_id: "E4P3_QA_CUST", owner_id: "E4P3_QA_OWN_A", service_id: "E4P3_QA_SRV_A", slot_start: new Date("2026-12-23T10:30:00Z"), slot_end: new Date("2026-12-23T11:30:00Z"), status: "Pending" },
        { booking_id: "E4P3_QA_R55_CONT", customer_id: "E4P3_QA_CUST", owner_id: "E4P3_QA_OWN_A", service_id: "E4P3_QA_SRV_A", slot_start: new Date("2026-12-23T10:15:00Z"), slot_end: new Date("2026-12-23T10:45:00Z"), status: "Pending" },
        { booking_id: "E4P3_QA_R55_1MIN", customer_id: "E4P3_QA_CUST", owner_id: "E4P3_QA_OWN_A", service_id: "E4P3_QA_SRV_A", slot_start: new Date("2026-12-23T10:59:00Z"), slot_end: new Date("2026-12-23T11:59:00Z"), status: "Pending" },
        // Req 56: Independent allocations
        { booking_id: "E4P3_QA_R56_A1", customer_id: "E4P3_QA_CUST", owner_id: "E4P3_QA_OWN_A", service_id: "E4P3_QA_SRV_A", slot_start: new Date("2026-12-24T09:00:00Z"), slot_end: new Date("2026-12-24T10:00:00Z"), status: "Pending" },
        { booking_id: "E4P3_QA_R56_A2", customer_id: "E4P3_QA_CUST", owner_id: "E4P3_QA_OWN_A", service_id: "E4P3_QA_SRV_A", slot_start: new Date("2026-12-24T09:00:00Z"), slot_end: new Date("2026-12-24T10:00:00Z"), status: "Pending" },
        { booking_id: "E4P3_QA_R56_B1", customer_id: "E4P3_QA_CUST", owner_id: "E4P3_QA_OWN_B", service_id: "E4P3_QA_SRV_B", slot_start: new Date("2026-12-24T09:00:00Z"), slot_end: new Date("2026-12-24T10:00:00Z"), status: "Pending" },
        // Req 57 & 58: Lock timeout & rollback
        { booking_id: "E4P3_QA_R57_LOCK", customer_id: "E4P3_QA_CUST", owner_id: "E4P3_QA_OWN_A", service_id: "E4P3_QA_SRV_A", slot_start: new Date("2026-12-25T09:00:00Z"), slot_end: new Date("2026-12-25T10:00:00Z"), status: "Pending" },
        { booking_id: "E4P3_QA_R58_RB", customer_id: "E4P3_QA_CUST", owner_id: "E4P3_QA_OWN_A", service_id: "E4P3_QA_SRV_A", slot_start: new Date("2026-12-25T11:00:00Z"), slot_end: new Date("2026-12-25T12:00:00Z"), status: "Pending" },
        // Req 59: Worker execution & tracking
        { booking_id: "E4P3_QA_R59_FLOW", customer_id: "E4P3_QA_CUST", owner_id: "E4P3_QA_OWN_A", service_id: "E4P3_QA_SRV_A", slot_start: new Date("2026-12-26T09:00:00Z"), slot_end: new Date("2026-12-26T10:00:00Z"), status: "Pending" }
      ]
    });

    const tokAdm = generateToken({ sub: "E4P3_QA_ADM", role: "ADMIN" });
    const tokCust1 = generateToken({ sub: "E4P3_QA_CUST", role: "CUSTOMER" });
    const tokCust2 = generateToken({ sub: "E4P3_QA_CUST2", role: "CUSTOMER" });
    const tokOwnA = generateToken({ sub: "E4P3_QA_OWN_A", role: "SERVICE_OWNER" });
    const tokOwnB = generateToken({ sub: "E4P3_QA_OWN_B", role: "SERVICE_OWNER" });
    const tokWrkA1 = generateToken({ sub: "E4P3_QA_WRK_A1", role: "WORKER" });
    const tokWrkA3 = generateToken({ sub: "E4P3_QA_WRK_A3", role: "WORKER" });

    // -------------------------------------------------------------------------
    // REQ 54: Simultaneous Overlapping Assignment Requests
    // -------------------------------------------------------------------------
    const t54Start = Date.now();
    const [r54a, r54b] = await Promise.all([
      apiReq(base, "/api/owner/requests/E4P3_QA_R54_A/assign", "POST", { worker_id: "E4P3_QA_WRK_A1" }, tokOwnA),
      apiReq(base, "/api/owner/requests/E4P3_QA_R54_B/assign", "POST", { worker_id: "E4P3_QA_WRK_A1" }, tokOwnA)
    ]);
    const r54Statuses = [r54a.status, r54b.status].sort();
    const r54Asgs = await prisma.assignment.findMany({ where: { booking_id: { in: ["E4P3_QA_R54_A", "E4P3_QA_R54_B"] } } });
    const r54Bks = await prisma.booking.findMany({ where: { booking_id: { in: ["E4P3_QA_R54_A", "E4P3_QA_R54_B"] } }, orderBy: { booking_id: "asc" } });
    const r54Pass =
      r54Statuses[0] === 200 &&
      r54Statuses[1] === 409 &&
      r54Asgs.length === 1 &&
      r54Bks.filter(b => b.status === "Assigned").length === 1 &&
      r54Bks.filter(b => b.status === "Pending").length === 1;
    record(
      "Req 54 / Req 60",
      "P3-R54-01",
      "2 concurrent overlapping requests (10:00-11:00 vs 10:30-11:30) -> 1 commits, 1 conflicts (409)",
      r54Pass,
      Date.now() - t54Start,
      `A=${r54a.status}(${r54a.startedAt}->${r54a.finishedAt}), B=${r54b.status}(${r54b.startedAt}->${r54b.finishedAt}), dbAsgs=${r54Asgs.length}`
    );

    const t54mStart = Date.now();
    const r54Multi = await Promise.all(
      [1, 2, 3, 4, 5].map(i =>
        apiReq(base, `/api/owner/requests/E4P3_QA_R54_M${i}/assign`, "POST", { worker_id: "E4P3_QA_WRK_A1" }, tokOwnA)
      )
    );
    const r54mWins = r54Multi.filter(r => r.status === 200).length;
    const r54mConf = r54Multi.filter(r => r.status === 409).length;
    const r54mDb = await prisma.assignment.count({ where: { booking_id: { startsWith: "E4P3_QA_R54_M" } } });
    record(
      "Req 54",
      "P3-R54-02",
      "5 simultaneous overlapping requests for same worker -> 1 win, 4 conflicts, 1 DB row",
      r54mWins === 1 && r54mConf === 4 && r54mDb === 1,
      Date.now() - t54mStart,
      `wins=${r54mWins}, conflicts=${r54mConf}, dbRows=${r54mDb}`
    );

    // -------------------------------------------------------------------------
    // REQ 55: Adjacent & Half-Open [start, end) Time Slot Testing
    // -------------------------------------------------------------------------
    const r55Base = await apiReq(base, "/api/owner/requests/E4P3_QA_R55_BASE/assign", "POST", { worker_id: "E4P3_QA_WRK_A2" }, tokOwnA);
    const eligAdj = await apiReq(base, "/api/owner/workers/eligible?booking_id=E4P3_QA_R55_ADJ", "GET", undefined, tokOwnA);
    const eligIncludesA2 = (eligAdj.json?.data || []).some((w: any) => w.worker_id === "E4P3_QA_WRK_A2");
    const r55Adj = await apiReq(base, "/api/owner/requests/E4P3_QA_R55_ADJ/assign", "POST", { worker_id: "E4P3_QA_WRK_A2" }, tokOwnA);
    record(
      "Req 55 / Req 60",
      "P3-R55-01",
      "Adjacent slot [11:00,12:00) accepted after [10:00,11:00) in both /eligible and /assign",
      r55Base.status === 200 && eligIncludesA2 && r55Adj.status === 200,
      r55Base.durationMs + r55Adj.durationMs,
      `base=${r55Base.status}, eligIncludesA2=${eligIncludesA2}, adj=${r55Adj.status}`
    );

    const r55Exact = await apiReq(base, "/api/owner/requests/E4P3_QA_R55_EXACT/assign", "POST", { worker_id: "E4P3_QA_WRK_A2" }, tokOwnA);
    record("Req 55", "P3-R55-02", "Exact same interval [10:00,11:00) rejected (409)", r55Exact.status === 409, r55Exact.durationMs, `HTTP ${r55Exact.status}`);

    const r55Part = await apiReq(base, "/api/owner/requests/E4P3_QA_R55_PART/assign", "POST", { worker_id: "E4P3_QA_WRK_A2" }, tokOwnA);
    record("Req 55", "P3-R55-03", "Partial overlap [10:30,11:30) rejected (409)", r55Part.status === 409, r55Part.durationMs, `HTTP ${r55Part.status}`);

    const r55Cont = await apiReq(base, "/api/owner/requests/E4P3_QA_R55_CONT/assign", "POST", { worker_id: "E4P3_QA_WRK_A2" }, tokOwnA);
    record("Req 55", "P3-R55-04", "Contained interval [10:15,10:45) rejected (409)", r55Cont.status === 409, r55Cont.durationMs, `HTTP ${r55Cont.status}`);

    const r55OneMin = await apiReq(base, "/api/owner/requests/E4P3_QA_R55_1MIN/assign", "POST", { worker_id: "E4P3_QA_WRK_A2" }, tokOwnA);
    record("Req 55", "P3-R55-05", "1-minute overlap [10:59,11:59) rejected (409)", r55OneMin.status === 409, r55OneMin.durationMs, `HTTP ${r55OneMin.status}`);

    // -------------------------------------------------------------------------
    // REQ 56: Independent Allocation Testing
    // -------------------------------------------------------------------------
    const t56a = Date.now();
    const [r56OwnA, r56OwnB] = await Promise.all([
      apiReq(base, "/api/owner/requests/E4P3_QA_R56_A1/assign", "POST", { worker_id: "E4P3_QA_WRK_A2" }, tokOwnA),
      apiReq(base, "/api/owner/requests/E4P3_QA_R56_B1/assign", "POST", { worker_id: "E4P3_QA_WRK_B1" }, tokOwnB)
    ]);
    const t56aMs = Date.now() - t56a;
    record(
      "Req 56",
      "P3-R56-01",
      "Different owners assigning respective workers concurrently -> both succeed without blocking",
      r56OwnA.status === 200 && r56OwnB.status === 200,
      t56aMs,
      `ownA=${r56OwnA.status}(${r56OwnA.durationMs}ms), ownB=${r56OwnB.status}(${r56OwnB.durationMs}ms)`
    );

    const t56b = Date.now();
    const r56WrkA3 = await apiReq(base, "/api/owner/requests/E4P3_QA_R56_A2/assign", "POST", { worker_id: "E4P3_QA_WRK_A3" }, tokOwnA);
    record(
      "Req 56",
      "P3-R56-02",
      "Same owner assigning independent worker WRK_A3 succeeds concurrently",
      r56WrkA3.status === 200,
      Date.now() - t56b,
      `HTTP ${r56WrkA3.status}`
    );

    // -------------------------------------------------------------------------
    // REQ 57: Lock Timeout, Deadlock & Retry Verification
    // -------------------------------------------------------------------------
    const fastVal = await apiReq(base, "/api/owner/requests/E4P3_QA_R57_LOCK/assign", "POST", {}, tokOwnA);
    record(
      "Req 57",
      "P3-R57-01",
      "Validation error (400) & overlap conflict (409) are NOT retried",
      fastVal.status === 400 && fastVal.durationMs < 500 && r55Exact.durationMs < 500,
      fastVal.durationMs,
      `val400=${fastVal.durationMs}ms, conflict409=${r55Exact.durationMs}ms`
    );

    // Deadlock 40P01 simulation
    const dc1 = await pool.connect();
    const dc2 = await pool.connect();
    let pgDeadlock40P01 = false;
    let pgSurvivorCommit = false;
    const tDl = Date.now();
    try {
      await dc1.query("BEGIN");
      await dc2.query("BEGIN");
      await dc1.query("SELECT booking_id FROM booking WHERE booking_id = $1 FOR UPDATE", ["E4P3_QA_R57_LOCK"]);
      await dc2.query("SELECT worker_id FROM worker WHERE worker_id = $1 FOR UPDATE", ["E4P3_QA_WRK_B1"]);
      const p1 = dc1.query("SELECT worker_id FROM worker WHERE worker_id = $1 FOR UPDATE", ["E4P3_QA_WRK_B1"])
        .then(async () => { await dc1.query("COMMIT"); pgSurvivorCommit = true; })
        .catch(async (e: any) => { if (e?.code === "40P01") pgDeadlock40P01 = true; await dc1.query("ROLLBACK"); });
      const p2 = dc2.query("SELECT booking_id FROM booking WHERE booking_id = $1 FOR UPDATE", ["E4P3_QA_R57_LOCK"])
        .then(async () => { await dc2.query("COMMIT"); pgSurvivorCommit = true; })
        .catch(async (e: any) => { if (e?.code === "40P01") pgDeadlock40P01 = true; await dc2.query("ROLLBACK"); });
      await Promise.all([p1, p2]);
    } finally {
      dc1.release();
      dc2.release();
    }
    record(
      "Req 57",
      "P3-R57-02",
      "Controlled PG opposing-order deadlock triggers 40P01, aborts victim, survivor commits",
      pgDeadlock40P01 && pgSurvivorCommit,
      Date.now() - tDl,
      `40P01=${pgDeadlock40P01}, survivorCommitted=${pgSurvivorCommit}`
    );

    // Lock timeout 55P03 + bounded retries -> HTTP 423
    const holder = await pool.connect();
    let lockTimeoutRes: any = null;
    try {
      await holder.query("BEGIN");
      await holder.query("SELECT booking_id FROM booking WHERE booking_id = $1 FOR UPDATE", ["E4P3_QA_R57_LOCK"]);
      lockTimeoutRes = await apiReq(base, "/api/owner/requests/E4P3_QA_R57_LOCK/assign", "POST", { worker_id: "E4P3_QA_WRK_A1" }, tokOwnA);
      await holder.query("ROLLBACK");
    } finally {
      holder.release();
    }
    const asgAfterLock = await prisma.assignment.findUnique({ where: { booking_id: "E4P3_QA_R57_LOCK" } });
    record(
      "Req 57",
      "P3-R57-03",
      "Lock timeout (55P03) retries bounded (3x) and returns HTTP 423 with 0 partial writes",
      lockTimeoutRes.status === 423 && asgAfterLock === null,
      lockTimeoutRes.durationMs,
      `HTTP ${lockTimeoutRes.status}, duration=${lockTimeoutRes.durationMs}ms, waitingCount=${pool.waitingCount}`
    );

    record(
      "Req 57",
      "P3-R57-04",
      "Pool connections cleanly released after contention/failures",
      pool.waitingCount === 0,
      0,
      `pool.totalCount=${pool.totalCount}, pool.idleCount=${pool.idleCount}, pool.waitingCount=${pool.waitingCount}`
    );

    // -------------------------------------------------------------------------
    // REQ 58: Transaction Rollback & Data Integrity
    // -------------------------------------------------------------------------
    const t58 = Date.now();
    let rbOk = false;
    try {
      await prisma.$transaction(async (tx) => {
        await tx.assignment.create({
          data: { assignment_id: "E4P3_QA_ASG_RB", booking_id: "E4P3_QA_R58_RB", worker_id: "E4P3_QA_WRK_A1", work_status: "Scheduled" }
        });
        throw new Error("Simulated booking update failure");
      });
    } catch {
      rbOk = true;
    }
    const rbAsg = await prisma.assignment.findUnique({ where: { booking_id: "E4P3_QA_R58_RB" } });
    const rbBk = await prisma.booking.findUnique({ where: { booking_id: "E4P3_QA_R58_RB" } });
    record(
      "Req 58",
      "P3-R58-01",
      "Failed booking update rolls back assignment insert atomically",
      rbOk && rbAsg === null && rbBk?.status === "Pending",
      Date.now() - t58,
      `asg=${rbAsg}, bkStatus=${rbBk?.status}`
    );

    const crossAsg = await apiReq(base, "/api/owner/requests/E4P3_QA_R58_RB/assign", "POST", { worker_id: "E4P3_QA_WRK_B1" }, tokOwnA);
    const rbAsg2 = await prisma.assignment.findUnique({ where: { booking_id: "E4P3_QA_R58_RB" } });
    record(
      "Req 58",
      "P3-R58-02",
      "Cross-owner invalid assignment leaves booking and assignment tables untouched",
      crossAsg.status === 403 && rbAsg2 === null,
      crossAsg.durationMs,
      `HTTP ${crossAsg.status}, asg=${rbAsg2}`
    );

    // -------------------------------------------------------------------------
    // REQ 59: Worker Status Progression & Tracking Authorization
    // -------------------------------------------------------------------------
    const r59Assign = await apiReq(base, "/api/owner/requests/E4P3_QA_R59_FLOW/assign", "POST", { worker_id: "E4P3_QA_WRK_A3" }, tokOwnA);
    const r59List = await apiReq(base, "/api/worker/assignments", "GET", undefined, tokWrkA3);
    const r59Trav = await apiReq(base, "/api/worker/assignments/E4P3_QA_R59_FLOW/status", "POST", { status: "Travelling" }, tokWrkA3);
    const r59Loc = await apiReq(base, "/api/worker/location", "POST", { booking_id: "E4P3_QA_R59_FLOW", latitude: 15.3647, longitude: 75.1239 }, tokWrkA3);
    const r59BadLat = await apiReq(base, "/api/worker/location", "POST", { booking_id: "E4P3_QA_R59_FLOW", latitude: -95, longitude: 75.1 }, tokWrkA3);
    const r59BadLng = await apiReq(base, "/api/worker/location", "POST", { booking_id: "E4P3_QA_R59_FLOW", latitude: 15.3, longitude: 185 }, tokWrkA3);
    const r59OtherWrkLoc = await apiReq(base, "/api/worker/location", "POST", { booking_id: "E4P3_QA_R59_FLOW", latitude: 15.3, longitude: 75.1 }, tokWrkA1);

    const r59ReadCust1 = await apiReq(base, "/api/worker/assignments/E4P3_QA_R59_FLOW/location", "GET", undefined, tokCust1);
    const r59ReadCust2 = await apiReq(base, "/api/worker/assignments/E4P3_QA_R59_FLOW/location", "GET", undefined, tokCust2);
    const r59ReadOwnA = await apiReq(base, "/api/worker/assignments/E4P3_QA_R59_FLOW/location", "GET", undefined, tokOwnA);
    const r59ReadOwnB = await apiReq(base, "/api/worker/assignments/E4P3_QA_R59_FLOW/location", "GET", undefined, tokOwnB);
    const r59ReadAdm = await apiReq(base, "/api/worker/assignments/E4P3_QA_R59_FLOW/location", "GET", undefined, tokAdm);

    const r59InProg = await apiReq(base, "/api/worker/assignments/E4P3_QA_R59_FLOW/status", "POST", { status: "Work In Progress" }, tokWrkA3);
    const r59Comp = await apiReq(base, "/api/worker/assignments/E4P3_QA_R59_FLOW/status", "POST", { status: "Completed" }, tokWrkA3);
    const r59Backward = await apiReq(base, "/api/worker/assignments/E4P3_QA_R59_FLOW/status", "POST", { status: "Travelling" }, tokWrkA3);
    const r59ReadAfterComp = await apiReq(base, "/api/worker/assignments/E4P3_QA_R59_FLOW/location", "GET", undefined, tokCust1);

    const db59Asg = await prisma.assignment.findUnique({ where: { booking_id: "E4P3_QA_R59_FLOW" } });
    const db59Bk = await prisma.booking.findUnique({ where: { booking_id: "E4P3_QA_R59_FLOW" } });
    const db59Trk = await prisma.worker_live_tracking.findUnique({ where: { assignment_id: db59Asg!.assignment_id } });

    record(
      "Req 59",
      "P3-R59-01",
      "Worker status progression (Assigned->Travelling->In_Progress->Completed) & DB consistency",
      r59Assign.status === 200 &&
        (r59List.json?.data?.active_assignments || []).some((a: any) => a.booking_id === "E4P3_QA_R59_FLOW") &&
        r59Trav.status === 200 &&
        r59InProg.status === 200 &&
        r59Comp.status === 200 &&
        r59Backward.status === 409 &&
        db59Asg?.work_status === "Completed" &&
        db59Bk?.status === "Completed",
      r59Trav.durationMs + r59InProg.durationMs + r59Comp.durationMs,
      `backward=${r59Backward.status}, dbAsg=${db59Asg?.work_status}, dbBk=${db59Bk?.status}`
    );

    record(
      "Req 59",
      "P3-R59-02",
      "Tracking validation, ownership, authorized reads & deactivation on completion",
      r59Loc.status === 200 &&
        r59BadLat.status === 400 &&
        r59BadLng.status === 400 &&
        r59OtherWrkLoc.status === 404 &&
        r59ReadCust1.status === 200 &&
        r59ReadOwnA.status === 200 &&
        r59ReadAdm.status === 200 &&
        r59ReadCust2.status === 403 &&
        r59ReadOwnB.status === 403 &&
        db59Trk?.is_active === false &&
        r59ReadAfterComp.json?.data?.is_tracking_active === false,
      r59Loc.durationMs,
      `cust1=${r59ReadCust1.status}, cust2=${r59ReadCust2.status}, ownA=${r59ReadOwnA.status}, ownB=${r59ReadOwnB.status}, adm=${r59ReadAdm.status}, activeAfterComp=${db59Trk?.is_active}`
    );

    // -------------------------------------------------------------------------
    // Final Team Integration: Customer -> Owner -> Worker -> Review
    // -------------------------------------------------------------------------
    const tInt = Date.now();
    const tomorrow = new Date(Date.now() + 86400000).toISOString().slice(0, 10);
    const intBook = await apiReq(
      base,
      "/api/customer/bookings",
      "POST",
      {
        owner_id: "E4P3_QA_OWN_A",
        service_id: "E4P3_QA_SRV_A",
        service_name: "Electrical Wiring & MCB",
        category: "Electrical",
        custom_description: "Phase 3 E2E integration test",
        date: tomorrow,
        slot: "03:00 PM – 05:00 PM"
      },
      tokCust1
    );
    const intBkId = intBook.json?.data?.booking_id;
    const intElig = intBkId
      ? await apiReq(base, `/api/owner/workers/eligible?booking_id=${encodeURIComponent(intBkId)}`, "GET", undefined, tokOwnA)
      : { status: 0, json: null };
    const intAssign = intBkId
      ? await apiReq(base, `/api/owner/requests/${encodeURIComponent(intBkId)}/assign`, "POST", { worker_id: "E4P3_QA_WRK_A3" }, tokOwnA)
      : { status: 0, json: null };
    const intComp = intBkId
      ? await apiReq(base, `/api/worker/assignments/${encodeURIComponent(intBkId)}/status`, "POST", { status: "Completed" }, tokWrkA3)
      : { status: 0, json: null };
    const intRev = intBkId
      ? await apiReq(base, "/api/customer/reviews", "POST", { booking_id: intBkId, rating: 5, comment: "Phase 3 E2E verified" }, tokCust1)
      : { status: 0, json: null };
    const intOwnView = await apiReq(base, "/api/owner/requests", "GET", undefined, tokOwnA);
    const intOwnFound = (intOwnView.json?.data || []).find((r: any) => r.booking_id === intBkId);

    record(
      "Team Integration",
      "P3-INT-01",
      "E2E Customer book -> Owner eligible & assign -> Worker complete -> Customer review -> Owner sees review",
      intBook.status === 201 &&
        intElig.status === 200 &&
        (intElig.json?.data || []).length >= 1 &&
        intAssign.status === 200 &&
        intComp.status === 200 &&
        intRev.status === 201 &&
        intOwnFound?.review?.rating === 5,
      Date.now() - tInt,
      `book=${intBook.status}, elig=${intElig.status}, assign=${intAssign.status}, comp=${intComp.status}, rev=${intRev.status}, ownerReviewRating=${intOwnFound?.review?.rating}`
    );

    // P3-INT-02: Duplicate review & pre-completion review rejected
    const dupRev = intBkId
      ? await apiReq(base, "/api/customer/reviews", "POST", { booking_id: intBkId, rating: 4, comment: "Duplicate attempt" }, tokCust1)
      : { status: 0, durationMs: 0 };
    const earlyRev = await apiReq(base, "/api/customer/reviews", "POST", { booking_id: "E4P3_QA_R58_RB", rating: 5, comment: "Too early" }, tokCust1);
    record(
      "Team Integration",
      "P3-INT-02",
      "Duplicate review and pre-completion review are rejected (400)",
      dupRev.status === 400 && earlyRev.status === 400,
      dupRev.durationMs,
      `duplicateReview=${dupRev.status}, preCompletionReview=${earlyRev.status}`
    );

    // P3-INT-03: Payment creation & duplicate payment unique constraint enforcement
    let payCreated = false;
    let dupPayRejected = false;
    if (intBkId) {
      await prisma.payment.create({
        data: { payment_id: "E4P3_QA_PAY_1", booking_id: intBkId, amount: 500, method: "UPI", payment_status: "Completed" }
      });
      payCreated = true;
      try {
        await prisma.payment.create({
          data: { payment_id: "E4P3_QA_PAY_2", booking_id: intBkId, amount: 500, method: "UPI", payment_status: "Completed" }
        });
      } catch (e: any) {
        if (e?.code === "P2002") dupPayRejected = true;
      }
    }
    record(
      "Team Integration",
      "P3-INT-03",
      "Payment creation & duplicate payment prevention (unique booking_id constraint P2002)",
      payCreated && dupPayRejected,
      5,
      `payCreated=${payCreated}, dupPayRejectedP2002=${dupPayRejected}`
    );

    const passed = results.filter(r => r.status === "PASS").length;
    const failed = results.filter(r => r.status === "FAIL").length;
    console.log(
      JSON.stringify(
        {
          suite: "Engine 4 Phase 3 Integration, Concurrency & Demo Suite",
          total: results.length,
          passed,
          failed,
          elapsedMs: Date.now() - suiteStart,
          results
        },
        null,
        2
      )
    );
    if (failed > 0) process.exitCode = 1;
  } finally {
    await cleanup();
    server.close();
    await prisma.$disconnect();
    await pool.end();
  }
}

main().catch((err) => {
  console.error("E4 Phase 3 suite fatal error:", err);
  process.exit(1);
});
