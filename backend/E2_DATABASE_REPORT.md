# Engine 2 — Database & Transaction Management Report

**Owner:** Vaishnavi (Engine 2: Database & Transaction Management + E1 Identity/Onboarding)  
**Database Engine:** PostgreSQL (Neon Serverless Cloud + Local PostgreSQL 18 isolated test harness)  
**ORM / Driver:** Prisma v7 (`@prisma/adapter-pg`) + `pg.Pool`

---

## 1. Isolation Level & Concurrency Design

PostgreSQL defaults to **`READ COMMITTED`**. Instead of elevating every transaction to `SERIALIZABLE` (which increases serialization aborts across unrelated tenants), Engine 2 combines **`READ COMMITTED`** with **targeted transaction-scoped advisory locks (`pg_advisory_xact_lock`)**, **bounded lock timeouts (`SET LOCAL lock_timeout = '5s'`)**, **database constraints**, and **bounded exponential-backoff retries**:

| Operation | Mechanism | Why This Level / Design |
| :--- | :--- | :--- |
| **Customer Booking Creation** (`POST /api/customer/bookings`) | `READ COMMITTED` + hierarchical `pg_advisory_xact_lock` (`OWNER_<id>` → `CUST_<id>`) + `SET LOCAL lock_timeout = '5s'` + `withTransactionRetry` | Prevents phantom-read double-bookings and capacity overruns on the same owner/customer without blocking unrelated owners; strict lock ordering prevents deadlocks. |
| **Idempotent Payment Settlement** (`POST /api/customer/bookings/:id/payment`, `/payments`) | `READ COMMITTED` + `pg_advisory_xact_lock('PAYMENT_<booking_id>')` + `UNIQUE(booking_id)` | Serializes concurrent payment requests for the same booking and guarantees at-most-once payment persistence (`409 Conflict` on duplicate). |
| **Worker Assignment** (`POST /api/owner/requests/:id/assign`) | `prisma.$transaction` + `withTransactionRetry` + `UNIQUE(booking_id)` | Atomically creates/updates `assignment` and transitions `booking.status` to `Assigned`. |
| **Service Completion** (`POST /api/worker/assignments/:id/status`) | `prisma.$transaction` + `withTransactionRetry` | Atomically updates `assignment` (`Completed`), `booking` (`Completed`), deactivates `worker_live_tracking`, and transitions any `Held_in_Escrow` payment to `Completed`. |
| **Worker Onboarding Approval/Rejection** (`POST /api/admin/requests/:id/accept`, `reject`) | `prisma.$transaction` + Optimistic CAS (`updateMany` where `status = 'Pending' AND worker_id IS NULL`) + 6-worker cap check + KYC doc check | Ensures worker creation, request linkage, and document verification happen atomically and prevents duplicate approvals (`409 Conflict`). |
| **Read-Only Integrity & Plan Audits** (`audit_readonly_db.ts`, `explain_analyze_e2.ts`) | `BEGIN; SET TRANSACTION READ ONLY; ... ROLLBACK;` | Engine-enforced zero-write inspection of constraints, data integrity, and query plans. |

---

## 2. Database Constraints & Non-Schema Rules (Section 5 Decisions)

### Applied Prisma Migrations (`_prisma_migrations`)
1. `0_init` — Baseline 15 relational tables, 9 PostgreSQL enums, FKs (`CASCADE` / `SET NULL`), unique indexes, and `review_rating_check`.
2. `20261123060000_add_auth_credential` — `auth_credential` table with `UNIQUE(role, user_id)`.
3. `20261125070000_add_integrity_constraints` — 6 `CHECK` constraints (`booking_slot_valid_check`, `service_price_nonnegative_check`, `service_duration_positive_check`, `worker_schedule_valid_check`, `worker_break_nonnegative_check`, `payment_amount_nonnegative_check`).
4. `20261125230000_add_performance_indexes` — 5 composite B-tree indexes.

### Constraints Enforced in Transactions (Beyond Simple FKs)
* **`booking.owner_id == service.owner_id`**: Validated inside `POST /api/customer/bookings` before inserting `booking` (rejects mismatches with `400`, zero partial writes).
* **Maximum 6 Active Workers per Service Owner**: Enforced inside `POST /api/admin/requests/:id/accept` (`prisma.$transaction` counts active workers for `owner_id` and rejects with `409 Conflict` at `>= 6`).
* **KYC Document Verification Gate**: Blocks worker verification/approval if any submitted `worker_document` is `Rejected`; atomically marks `Pending` documents `Verified` upon approval.
* **Single-Row Latest Tracking Semantics (`worker_live_tracking.assignment_id UNIQUE`)**: Stores the active live location per assignment and clears `is_active = FALSE, latitude = NULL, longitude = NULL` upon completion.
* **Completed-Only Single Review (`review.booking_id UNIQUE` + `review_rating_check`)**: Route enforces `booking.customer_id === customerId` and `booking.status === 'Completed'`.

---

## 3. `EXPLAIN ANALYZE` Before vs. After Indexing Evidence

Captured via `npx tsx src/explain_analyze_e2.ts` against Neon PostgreSQL (`neondb`) before and after applying `20261125230000_add_performance_indexes`:

| Query | Before Migration (`0` custom indexes) | After Migration (`5` custom indexes) | Index Verified Usable (`enable_seqscan=off`) |
| :--- | :--- | :--- | :--- |
| **1. Owner Booking Slot Overlap** | `Seq Scan on booking` (`0.039 ms`, 19 rows filtered) | `idx_booking_owner_slots_status` (`0.035 ms` natural / `Index Scan` `0.117 ms`) | **YES** (`Index Scan using idx_booking_owner_slots_status`) |
| **2. Customer Booking Overlap** | `Seq Scan on booking` (`0.026 ms`, 19 rows filtered) | `idx_booking_customer_slots_status` (`0.032 ms` natural / `Index Scan` `0.074 ms`) | **YES** (`Index Scan using idx_booking_customer_slots_status`) |
| **3. Worker Assignment Lookup** | `Seq Scan on assignment` (`0.590 ms`, 11 rows filtered) | `idx_assignment_worker_status` (`0.030 ms` natural / `Index Scan` `0.071 ms`) | **YES** (`Index Scan using idx_assignment_worker_status`) |
| **4. Service Owner Catalog** | `Seq Scan on service` (`0.033 ms`, 24 rows filtered) | `idx_service_owner_category` (`0.040 ms` natural / `Index Scan` `0.067 ms`) | **YES** (`Index Scan using idx_service_owner_category`) |
| **5. Active & Verified Fleet** | `Seq Scan on worker` (`0.714 ms`, 24 rows filtered) | `idx_worker_owner_status` (`0.031 ms` natural / `Index Scan` `0.062 ms`) | **YES** (`Index Scan using idx_worker_owner_status`) |

> **Planner Note:** On small single-page tables (~11–28 rows), PostgreSQL's cost-based optimizer naturally prefers a 1-page `Seq Scan` (`~0.03 ms`) because it costs fewer I/O page reads than traversing a B-tree index (`cost=0.14..8.25`). Testing with `SET LOCAL enable_seqscan = off` confirms all 5 composite indexes match the exact `WHERE` predicates (`Index Cond`) and switch cleanly to `Index Scan` as data volume scales.

---

## 4. Error Mapping & Retry Policy (`db_errors.ts` + `transaction.service.ts`)

| PostgreSQL Code | Meaning | Mapped HTTP | Retryable? |
| :--- | :--- | :---: | :---: |
| `23503` | Foreign key violation | `400` | No |
| `23505` | Unique constraint violation | `409` | No |
| `23514` | Check constraint violation | `400` | No |
| `40001` | Serialization failure | `503` | Yes (exponential backoff + jitter, max 3) |
| `40P01` | Deadlock detected | `503` | Yes (exponential backoff + jitter, max 3) |
| `55P03` | Lock timeout (`lock_not_available`) | `408` | Yes (exponential backoff + jitter, max 3) |
| `57014` | Query/statement timeout | `504` | Yes (exponential backoff + jitter, max 3) |
