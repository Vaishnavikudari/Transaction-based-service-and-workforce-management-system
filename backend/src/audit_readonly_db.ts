import dotenv from "dotenv";
import path from "path";
dotenv.config({ path: path.resolve(__dirname, "../.env") });

import { pool } from "./config/prisma";

async function runReadOnlyAudit() {
  console.log("===============================================================");
  console.log("DATABASE INTEGRITY AUDIT — READ-ONLY DATASET VERIFICATION");
  console.log("===============================================================\n");

  const client = await pool.connect();

  try {
    await client.query("BEGIN;");
    await client.query("SET TRANSACTION READ ONLY;");

    const b1 = await client.query(`SELECT COUNT(*)::int as count FROM "booking" WHERE "slot_start" >= "slot_end";`);
    const c1 = b1.rows[0].count;
    console.log(`[1] Invalid booking intervals (slot_start >= slot_end): ${c1} violations`);

    const b2 = await client.query(`SELECT COUNT(*)::int as count FROM "service" WHERE "price" < 0;`);
    const c2 = b2.rows[0].count;
    console.log(`[2] Negative service prices (price < 0): ${c2} violations`);

    const b3 = await client.query(`SELECT COUNT(*)::int as count FROM "service" WHERE "duration_min" <= 0;`);
    const c3 = b3.rows[0].count;
    console.log(`[3] Invalid service durations (duration_min <= 0): ${c3} violations`);

    const b4 = await client.query(`SELECT COUNT(*)::int as count FROM "worker_schedule" WHERE "slot_start" >= "slot_end";`);
    const c4 = b4.rows[0].count;
    console.log(`[4] Invalid worker schedules (slot_start >= slot_end): ${c4} violations`);

    const b5 = await client.query(`SELECT COUNT(*)::int as count FROM "worker_schedule" WHERE "break_duration_minutes" < 0;`);
    const c5 = b5.rows[0].count;
    console.log(`[5] Negative break durations (break_duration_minutes < 0): ${c5} violations`);

    const b6 = await client.query(`SELECT COUNT(*)::int as count FROM "payment" WHERE "amount" < 0;`);
    const c6 = b6.rows[0].count;
    console.log(`[6] Negative payment amounts (amount < 0): ${c6} violations`);

    const b7 = await client.query(`
      SELECT COUNT(*)::int as count
      FROM "booking" b
      JOIN "service" s ON b."service_id" = s."service_id"
      WHERE b."owner_id" != s."owner_id";
    `);
    const c7 = b7.rows[0].count;
    console.log(`[7] Booking/Service-Owner mismatches (booking.owner_id != service.owner_id): ${c7} violations`);

    const b8 = await client.query(`SELECT COUNT(*)::int as count FROM "review" WHERE "rating" < 1.0 OR "rating" > 5.0;`);
    const c8 = b8.rows[0].count;
    console.log(`[8] Review rating violations (rating < 1.0 OR rating > 5.0): ${c8} violations`);

    const catalogRes = await client.query(`
      SELECT conname, relname, pg_get_constraintdef(c.oid) as def
      FROM pg_constraint c
      JOIN pg_class r ON c.conrelid = r.oid
      WHERE contype = 'c'
      ORDER BY relname, conname;
    `);

    console.log("\n--- Active Database CHECK Constraints (pg_constraint catalog) ---");
    if (catalogRes.rows.length === 0) {
      console.log("No active CHECK constraints found in current database schema.");
    } else {
      catalogRes.rows.forEach(r => {
        console.log(`Table: "${r.relname}" | Constraint: "${r.conname}" | Definition: ${r.def}`);
      });
    }

    const migRes = await client.query(`
      SELECT id, migration_name, finished_at, rolled_back_at
      FROM _prisma_migrations
      ORDER BY started_at ASC;
    `);

    console.log("\n--- Applied Prisma Migrations (_prisma_migrations table) ---");
    migRes.rows.forEach(m => {
      console.log(`Migration: ${m.migration_name} | Finished: ${m.finished_at ? m.finished_at.toISOString() : 'NULL'} | Rolled Back: ${m.rolled_back_at || 'NO'}`);
    });

    await client.query("ROLLBACK;");
    console.log("\n===============================================================");
    console.log("READ-ONLY AUDIT COMPLETE — ZERO WRITES EXECUTED");
    console.log("===============================================================");
  } finally {
    client.release();
    await pool.end();
  }
}

runReadOnlyAudit().catch(err => {
  console.error("Read-only audit failed:", err);
  process.exit(1);
});
