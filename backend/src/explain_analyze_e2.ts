import dotenv from "dotenv";
import path from "path";
dotenv.config({ path: path.resolve(__dirname, "../.env") });

import { pool } from "./config/prisma";

interface AuditQuery {
  name: string;
  targetIndex: string;
  sql: string;
  params: any[];
}

const AUDIT_QUERIES: AuditQuery[] = [
  {
    name: "1. Owner Booking Slot Overlap Check",
    targetIndex: "idx_booking_owner_slots_status",
    sql: `SELECT booking_id FROM "booking"
          WHERE "owner_id" = $1
            AND "status" NOT IN ('Cancelled', 'Completed')
            AND "slot_start" < $2 AND "slot_end" > $3`,
    params: ["SO-101", "2026-12-15T12:00:00Z", "2026-12-15T10:00:00Z"]
  },
  {
    name: "2. Customer Booking Overlap & History Check",
    targetIndex: "idx_booking_customer_slots_status",
    sql: `SELECT booking_id FROM "booking"
          WHERE "customer_id" = $1
            AND "status" != 'Cancelled'
            AND "slot_start" < $2 AND "slot_end" > $3`,
    params: ["CUST-501", "2026-12-15T12:00:00Z", "2026-12-15T10:00:00Z"]
  },
  {
    name: "3. Worker Assignment & Workload Lookup",
    targetIndex: "idx_assignment_worker_status",
    sql: `SELECT assignment_id, booking_id, work_status FROM "assignment"
          WHERE "worker_id" = $1 AND "work_status" != 'Completed'`,
    params: ["WK-201"]
  },
  {
    name: "4. Service Owner Catalog by Category",
    targetIndex: "idx_service_owner_category",
    sql: `SELECT service_id, service_name, price FROM "service"
          WHERE "owner_id" = $1 AND "service_category" = 'Electrician'`,
    params: ["SO-101"]
  },
  {
    name: "5. Active & Verified Fleet Lookup",
    targetIndex: "idx_worker_owner_status",
    sql: `SELECT worker_id, name FROM "worker"
          WHERE "owner_id" = $1 AND "is_active" = true AND "is_verified" = true`,
    params: ["SO-101"]
  }
];

async function runExplainAnalyze() {
  console.log("===============================================================");
  console.log("E2 EXPLAIN ANALYZE QUERY PLAN & INDEX VERIFICATION (READ-ONLY)");
  console.log("===============================================================\n");

  const client = await pool.connect();

  try {
    await client.query("BEGIN;");
    await client.query("SET TRANSACTION READ ONLY;");

    const idxRes = await client.query(`
      SELECT tablename, indexname, indexdef
      FROM pg_indexes
      WHERE schemaname = 'public'
        AND indexname LIKE 'idx_%'
      ORDER BY tablename, indexname;
    `);

    console.log(`--- Active Custom Performance Indexes (${idxRes.rows.length} found) ---`);
    if (idxRes.rows.length === 0) {
      console.log("None found (pre-index baseline).");
    } else {
      for (const row of idxRes.rows) {
        console.log(`- ${row.indexname} on "${row.tablename}": ${row.indexdef}`);
      }
    }
    console.log("");

    for (const q of AUDIT_QUERIES) {
      console.log(`=== ${q.name} (Target: ${q.targetIndex}) ===`);

      const naturalRes = await client.query(`EXPLAIN (ANALYZE, BUFFERS, FORMAT TEXT) ${q.sql}`, q.params);
      const naturalLines = naturalRes.rows.map((r: any) => r["QUERY PLAN"] as string);
      console.log("[Natural Planner Plan]");
      naturalLines.forEach((l) => console.log("  " + l));

      const hasIndex = idxRes.rows.some((r: any) => r.indexname === q.targetIndex);
      if (hasIndex) {
        await client.query("SET LOCAL enable_seqscan = off;");
        const idxPlanRes = await client.query(`EXPLAIN (ANALYZE, BUFFERS, FORMAT TEXT) ${q.sql}`, q.params);
        await client.query("SET LOCAL enable_seqscan = on;");
        const idxLines = idxPlanRes.rows.map((r: any) => r["QUERY PLAN"] as string);
        const usedTarget = idxLines.some((l) => l.includes(q.targetIndex));
        console.log(`[Index Verification] ${q.targetIndex} usable by planner: ${usedTarget ? "YES" : "NO"}`);
        idxLines.slice(0, 3).forEach((l) => console.log("  " + l));
      }
      console.log("");
    }

    await client.query("ROLLBACK;");
    console.log("===============================================================");
    console.log("EXPLAIN ANALYZE AUDIT COMPLETE — ZERO WRITES EXECUTED");
    console.log("===============================================================");
  } finally {
    client.release();
    await pool.end();
  }
}

runExplainAnalyze().catch((err) => {
  console.error("EXPLAIN ANALYZE failed:", err);
  process.exit(1);
});
