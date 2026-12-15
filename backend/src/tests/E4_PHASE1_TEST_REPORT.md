# Engine 4 — Phase 1 Automated Test Report

**Project:** `D:\Mini Project\E4-clean`  
**Test Suite:** `backend/src/tests/e4-phase1.test.ts`  
**Target Environment:** Local PostgreSQL (`localhost:5432/e4_transaction_test`, isolated `E4P1_QA_*` fixtures)  
**Execution Date:** 2026-12-02  

---

## A. Phase 1 Requirements Mapped to Test IDs (Tasks 13–18)

| Implementation Plan Task | Description | Mapped Test IDs |
|---|---|---|
| **Task 13** | Owner booking-request and worker assignment workflow | `E4-P1-01` – `E4-P1-14` |
| **Task 14** | Worker assignment dashboard and status updates | `E4-P1-26` – `E4-P1-32` |
| **Task 15** | Identify the allocation critical section | `E4-P1-15` – `E4-P1-16` |
| **Task 16** | Initial PostgreSQL transaction-scoped locking | `E4-P1-17` – `E4-P1-20` |
| **Task 17** | Assignment revalidation and ownership | `E4-P1-21` – `E4-P1-25` |
| **Task 18** | Authorized worker tracking | `E4-P1-33` – `E4-P1-38` |

---

## B, C & D. Test Cases, Expected vs Actual Results, and Status

| Test ID | Description | Mode | Expected | Actual | Status |
|---|---|---|---|---|---|
| `E4-P1-01` | Authenticated owner retrieves own booking requests | `RUNTIME_API_DB` | `200`, only Owner A bookings | `HTTP 200`, `ownerAReqCount=4` (Owner B excluded) | **PASS** |
| `E4-P1-02` | Owner cannot retrieve another owner's booking requests | `RUNTIME_API_DB` | `404` / excluded | `GET /workers/eligible` on Owner B booking `HTTP 404` | **PASS** |
| `E4-P1-03` | Missing JWT is rejected | `RUNTIME_API_DB` | `401` | `HTTP 401` | **PASS** |
| `E4-P1-04` | Invalid JWT is rejected | `RUNTIME_API_DB` | `401` | `HTTP 401` | **PASS** |
| `E4-P1-05` | Incorrect role cannot access owner assignment | `RUNTIME_API_DB` | `403` | `CUSTOMER=403`, `WORKER=403`, `ADMIN=403` | **PASS** |
| `E4-P1-06` | Owner assigns eligible worker to own assignable booking | `RUNTIME_API_DB` | `200`, row created | `HTTP 200`, `assignment_id=ASG-8d971e6c1b8f` | **PASS** |
| `E4-P1-07` | Owner cannot assign another owner's worker | `RUNTIME_API_DB` | `403`, DB unchanged | `HTTP 403`, `dbUnchanged=true` | **PASS** |
| `E4-P1-08` | Owner cannot assign worker to another owner's booking | `RUNTIME_API_DB` | `403`, DB unchanged | `HTTP 403`, `dbUnchanged=true` | **PASS** |
| `E4-P1-09` | Non-existent booking rejected | `RUNTIME_API_DB` | `404` | `HTTP 404` | **PASS** |
| `E4-P1-10` | Non-existent worker rejected | `RUNTIME_API_DB` | `404`, DB unchanged | `HTTP 404`, `dbUnchanged=true` | **PASS** |
| `E4-P1-11` | Booking in Completed/Cancelled status cannot be assigned | `RUNTIME_API_DB` | `409` | `Completed=409`, `Cancelled=409` | **PASS** |
| `E4-P1-12` | Assignment linked to correct booking & worker | `RUNTIME_API_DB` | `booking_id=A1, worker_id=A, work_status=Scheduled` | `booking_id=E4P1_QA_BK_A1, worker_id=E4P1_QA_WRK_A, work_status=Scheduled` | **PASS** |
| `E4-P1-13` | Successful assignment updates booking status | `RUNTIME_API_DB` | `booking.status=Assigned` | `booking.status=Assigned` | **PASS** |
| `E4-P1-14` | Repeated assignment does not create duplicate rows | `RUNTIME_API_DB` | `assignmentCount=1` | `HTTP 200`, `assignmentCount=1` | **PASS** |
| `E4-P1-15` | Assignment uses identified critical section | `SOURCE_INSPECTION` | `prisma.$transaction` wraps upsert + booking update | Verified in `executeAssignmentTransaction` (`owner.routes.ts`) | **PASS** |
| `E4-P1-16` | Final booking/worker validation inside protected transaction | `SOURCE_INSPECTION` | Re-read + overlap check after `FOR UPDATE` | Verified in `owner.routes.ts` | **PASS** |
| `E4-P1-17` | PostgreSQL lock acquired inside transaction | `RUNTIME_PG_LOCK` | `55P03` on competing tx & `/assign` blocked (`423`) | `PG 55P03 observed=true`, `/assign` `HTTP 423` | **PASS** |
| `E4-P1-18` | Selected worker/allocation key is locked resource | `RUNTIME_PG_LOCK` | Locking `worker_id` blocks `/assign` on unrelated booking | Verified: locking `E4P1_QA_WRK_A` blocked `E4P1_QA_BK_A2` | **PASS** |
| `E4-P1-19` | Lock released automatically on commit or rollback | `RUNTIME_PG_LOCK` | Next tx acquires lock immediately after commit/rollback | `lockReleasedOnRollback=true`, `lockReleasedOnCommit=true` | **PASS** |
| `E4-P1-20` | Implementation does not rely solely on in-memory mutex | `SOURCE_INSPECTION` | DB-level `FOR UPDATE`, no JS mutex | No in-process JS mutex; PG `FOR UPDATE` enforced | **PASS** |
| `E4-P1-21` | Owner identity derived from authenticated JWT | `RUNTIME_API_DB` | `tokOwnA` allowed on A, `403` on B | Verified (`200` on A, `403` on B) | **PASS** |
| `E4-P1-22` | Client-supplied `owner_id` cannot override JWT | `RUNTIME_API_DB` | `403` | `HTTP 403` despite body `owner_id=E4P1_QA_OWN_B` | **PASS** |
| `E4-P1-23` | Booking ownership revalidated before assignment | `RUNTIME_API_DB` | `403`, Owner B booking untouched | `HTTP 403`, Owner B booking unchanged | **PASS** |
| `E4-P1-24` | Worker ownership revalidated before assignment | `RUNTIME_API_DB` | `403`, Owner A booking untouched | `HTTP 403`, Owner A booking unchanged | **PASS** |
| `E4-P1-25` | Invalid assignments do not modify unrelated owner records | `RUNTIME_API_DB` | Owner B booking `Pending`, `0` assignments | `status=Pending`, `assignments=0` | **PASS** |
| `E4-P1-26` | Authenticated worker retrieves own assignments | `RUNTIME_API_DB` | `200`, includes `E4P1_QA_BK_A1` | `HTTP 200`, `active=E4P1_QA_BK_A1` | **PASS** |
| `E4-P1-27` | Worker cannot retrieve another worker's assignments | `RUNTIME_API_DB` | `200`, excludes Worker A job | `HTTP 200`, `wrkBHasWrkAJob=false` | **PASS** |
| `E4-P1-28` | Worker performs allowed status transitions | `RUNTIME_API_DB` | `Travelling=200`, `Work In Progress=200` | `Travelling=200`, `Work In Progress=200` | **PASS** |
| `E4-P1-29` | Worker cannot perform invalid status transition | `RUNTIME_API_DB` | `409` | `HTTP 409` (`Cannot transition from 'Work In Progress' to 'Travelling'.`) | **PASS** |
| `E4-P1-30` | Worker cannot update another worker's assignment status | `RUNTIME_API_DB` | `404` | `HTTP 404` | **PASS** |
| `E4-P1-31` | Assignment & booking statuses remain consistent | `RUNTIME_API_DB` | `In_Progress/In_Progress`, `Completed/Completed` | `InProg=(In_Progress/In_Progress)`, `Comp=(Completed/Completed)` | **PASS** |
| `E4-P1-32` | Failed status updates do not alter DB | `RUNTIME_API_DB` | `409`, DB remains `Completed/Completed` | `HTTP 409`, `asg=Completed`, `bk=Completed` | **PASS** |
| `E4-P1-33` | Worker submits location for own active assignment | `RUNTIME_API_DB` | `200`, tracking row active | `HTTP 200`, `tracking_id=TRK-mx6ggvak-vowrpf` | **PASS** |
| `E4-P1-34` | Worker cannot submit location for another worker's job | `RUNTIME_API_DB` | `404` | `HTTP 404` | **PASS** |
| `E4-P1-35` | Worker cannot update tracking for inactive/unauthorized job | `RUNTIME_API_DB` | `404` unauthorized, `409` completed | `unauthorized=404`, `completedInactive=409` | **PASS** |
| `E4-P1-36` | Invalid latitude/longitude rejected | `RUNTIME_API_DB` | `400` | `badLat=400`, `badLng=400` | **PASS** |
| `E4-P1-37` | Tracking data linked to correct worker & assignment | `RUNTIME_API_DB` | `worker_id=A, assignment_id=ASG-...` | `worker_id=E4P1_QA_WRK_A, assignment_id=ASG-8d971e6c1b8f` | **PASS** |
| `E4-P1-38` | Unauthorized tracking requests do not modify DB | `RUNTIME_API_DB` | `lat=15.3647, lng=75.1239` preserved | `lat=15.3647, lng=75.1239` | **PASS** |

---

## E & F. Exact Test Commands & Output Summaries

1. **TypeScript Compilation:**
   - Command: `npx tsc --noEmit`
   - Output: `TSC_EXIT=0` (0 errors)
2. **Engine 4 Phase 1 Automated Suite:**
   - Command: `npx tsx src/tests/e4-phase1.test.ts`
   - Output: `total: 38, passed: 38, failed: 0, elapsedMs: 14670`
3. **Engine 4 Phase 2 Regression Suite (unmodified):**
   - Command: `npx tsx src/tests/e4-phase2.test.ts`
   - Output: `total: 17, passed: 17, failed: 0, elapsedMs: 14960`
4. **Fixture Cleanup Verification:**
   - Output: `{ leftoverBookings: 0, leftoverAssignments: 0, leftoverWorkers: 0, leftoverOwners: 0 }`

---

## G. Database Verification Evidence
- Every mutating API test (`E4-P1-06`, `07`, `08`, `10`, `12`, `13`, `14`, `23`, `24`, `25`, `31`, `32`, `33`, `37`, `38`) queried `prisma.assignment`, `prisma.booking`, and `prisma.worker_live_tracking` directly in `localhost:5432/e4_transaction_test` to confirm persistence, consistency, and zero side-effects on rejected requests.
- `E4-P1-17`, `E4-P1-18`, and `E4-P1-19` executed live PostgreSQL `BEGIN` / `SELECT ... FOR UPDATE` / `ROLLBACK` / `COMMIT` transactions via `pg.Pool` and verified PostgreSQL SQLSTATE `55P03` and HTTP `423` contention blocking.

---

## H & I. Issues Discovered & Fixes Made
- No defects were found in the Phase 1 backend routes (`owner.routes.ts`, `worker.routes.ts`, `auth.middleware.ts`).
- No existing backend or Phase 2 test files were modified.
- **Files created:**
  - `backend/src/tests/e4-phase1.test.ts`
  - `backend/src/tests/E4_PHASE1_TEST_REPORT.md`

---

## J. Remaining Limitations
- `E4-P1-15`, `E4-P1-16`, and `E4-P1-20` verify code structure and absence of in-memory JS mutexes via `SOURCE_INSPECTION` (combined with runtime lock proofs in `E4-P1-17`–`19`).
- Browser UI interactions are outside this backend API/DB suite.

---

## K. Confirmation of Phase 1 Tasks 13–18
- **Task 13** (Owner booking-request & assignment workflow): **VERIFIED** (`E4-P1-01`–`14`)
- **Task 14** (Worker assignment dashboard & status updates): **VERIFIED** (`E4-P1-26`–`32`)
- **Task 15** (Allocation critical section): **VERIFIED** (`E4-P1-15`–`16`)
- **Task 16** (Initial PostgreSQL transaction-scoped locking): **VERIFIED** (`E4-P1-17`–`20`)
- **Task 17** (Assignment revalidation & ownership): **VERIFIED** (`E4-P1-21`–`25`)
- **Task 18** (Authorized worker tracking): **VERIFIED** (`E4-P1-33`–`38`)

---

## L. Phase 2 / 3 Requirements Intentionally Excluded
- Concurrent overlapping assignment races, half-open interval boundary suites, exponential backoff + jitter, bounded retries, 10-request stress testing, and opposing-order deadlock (`40P01`) simulations are covered separately in `backend/src/tests/e4-phase2.test.ts` and excluded from Phase 1 acceptance.
