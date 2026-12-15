# Engine 4 — Phase 3 Test Report

**Project:** Transaction-Based Service and Workforce Management System (`D:\Mini Project\E4-clean`)  
**Engine:** Engine 4 — Concurrency, Synchronization & Worker Assignment  
**Phase:** Phase 3 — Integration, Verification and Demonstration  
**Database Target:** `localhost:5432/e4_transaction_test` (isolated `E4P3_QA_*` fixtures)  
**Test Suite:** `backend/src/tests/e4-phase3.test.ts`  

---

## 1. Phase 3 Scope
Verified Requirements **54–60** of the implementation roadmap plus **Final Team Integration** across Customer → Service Owner → Worker → Review workflows, along with Phase 1 (`e4-phase1.test.ts`) and Phase 2 (`e4-phase2.test.ts`) regression suites.

---

## 2. Requirement-to-Test-Case Mapping & Results

| Req | Test ID | Scenario | Input | Expected Result | Actual Result | Status | Related Files / Functions |
|---|---|---|---|---|---|---|---|
| **Req 54 / 60** | `P3-R54-01` | 2 simultaneous overlapping requests | `WRK_A1` + `BK_R54_A` (`10:00-11:00`) & `BK_R54_B` (`10:30-11:30`) via `Promise.all` | 1 commits (`200`), 1 conflicts (`409`), 1 `assignment` row, rejected booking `Pending` | `A=200 (2026-12-10T05:26:27.877Z->05:26:28.183Z)`, `B=409 (05:26:27.900Z->05:26:28.218Z)`, `dbAsgs=1` (`351ms`) | **PASS** | `owner.routes.ts` (`executeAssignmentTransaction`) |
| **Req 54** | `P3-R54-02` | 5 simultaneous overlapping requests | 5 bookings overlapping `10:00-11:45` for `WRK_A1` | Exactly 1 win (`200`), 4 conflicts (`409`), 1 DB row | `wins=1, conflicts=4, dbRows=1` (`120ms`) | **PASS** | `owner.routes.ts` (`executeAssignmentTransaction`) |
| **Req 55 / 60** | `P3-R55-01` | Adjacent half-open slots `[10:00,11:00)` + `[11:00,12:00)` | Assign `WRK_A2` to `R55_BASE` then check `/eligible` & assign `R55_ADJ` | Both succeed (`200`), `/eligible` includes `WRK_A2` | `base=200, eligIncludesA2=true, adj=200` (`18ms`) | **PASS** | `owner.routes.ts` (`GET /workers/eligible`, `POST /requests/:booking_id/assign`) |
| **Req 55** | `P3-R55-02` | Exact same interval | `[10:00,11:00)` vs `[10:00,11:00)` | Rejected (`409`) | `HTTP 409` (`6ms`) | **PASS** | `owner.routes.ts` |
| **Req 55** | `P3-R55-03` | Partial overlap | `[10:30,11:30)` vs `[10:00,11:00)` | Rejected (`409`) | `HTTP 409` (`6ms`) | **PASS** | `owner.routes.ts` |
| **Req 55** | `P3-R55-04` | Contained interval | `[10:15,10:45)` inside `[10:00,11:00)` | Rejected (`409`) | `HTTP 409` (`5ms`) | **PASS** | `owner.routes.ts` |
| **Req 55** | `P3-R55-05` | 1-minute overlap | `[10:59,11:59)` vs `[10:00,11:00)` | Rejected (`409`) | `HTTP 409` (`4ms`) | **PASS** | `owner.routes.ts` |
| **Req 56** | `P3-R56-01` | 2 different owners concurrently | Owner A + `WRK_A2` & Owner B + `WRK_B1` via `Promise.all` | Both succeed without blocking | `ownA=200 (10ms), ownB=200 (10ms)` (`11ms` total) | **PASS** | `owner.routes.ts` |
| **Req 56** | `P3-R56-02` | Independent workers under same owner | Owner A assigns `WRK_A3` | Succeeds (`200`) | `HTTP 200` (`6ms`) | **PASS** | `owner.routes.ts` |
| **Req 57** | `P3-R57-01` | Non-retryable errors (`400`, `409`) not retried | Missing `worker_id` (`400`), overlap (`409`) | Fast failure `< 500ms` | `val400=1ms, conflict409=6ms` | **PASS** | `owner.routes.ts` |
| **Req 57** | `P3-R57-02` | Controlled opposing-order deadlock (`40P01`) | 2 `pg` clients lock `(BK, WRK)` in opposite order | PG detects `40P01`, victim rolls back, survivor commits | `40P01=true, survivorCommitted=true` (`1024ms`) | **PASS** | `pg.Pool` + PostgreSQL deadlock detector |
| **Req 57** | `P3-R57-03` | Lock timeout (`55P03`) bounded retries -> `423` | Hold `FOR UPDATE` on booking while `/assign` runs | Retries 3x with backoff+jitter, returns `423`, 0 partial writes | `HTTP 423`, 3 retries (`119ms, 213ms, 409ms`), `12898ms` total, `waitingCount=0` | **PASS** | `owner.routes.ts` (`extractPgErrorCode`) |
| **Req 57** | `P3-R57-04` | Pool connection cleanup | Inspect `pg.Pool` after failures | `waitingCount === 0` | `totalCount=2, idleCount=2, waitingCount=0` | **PASS** | `config/prisma.ts` |
| **Req 58** | `P3-R58-01` | Rollback on mid-transaction failure | Insert assignment then throw error inside `prisma.$transaction` | Assignment rolled back, booking stays `Pending` | `asg=null, bkStatus=Pending` (`8ms`) | **PASS** | `prisma.$transaction` |
| **Req 58** | `P3-R58-02` | Cross-owner invalid assignment (`403`) | Owner A assigns Owner B's worker | `403`, DB untouched | `HTTP 403, asg=null` (`99ms`) | **PASS** | `owner.routes.ts` |
| **Req 59** | `P3-R59-01` | Worker status lifecycle & backward rejection | `Assigned -> Travelling -> In_Progress -> Completed`, then `Travelling` | Transitions succeed (`200`), backward `409`, DB `Completed/Completed` | `backward=409, dbAsg=Completed, dbBk=Completed` (`26ms`) | **PASS** | `worker.routes.ts` (`POST /assignments/:booking_id/status`) |
| **Req 59** | `P3-R59-02` | Tracking validation, authz & deactivation | Valid coords (`200`), out-of-range (`400`), cross-worker (`404`), authz reads (`200`/`403`), completed deactivation | Validated & deactivated on completion | `cust1=200, cust2=403, ownA=200, ownB=403, adm=200, activeAfterComp=false` (`10ms`) | **PASS** | `worker.routes.ts` (`POST /location`, `GET /assignments/:booking_id/location`) |
| **Team INT** | `P3-INT-01` | E2E Customer book -> Owner assign -> Worker complete -> Review | Full API flow across 3 roles | `201` book, `200` eligible/assign/complete, `201` review visible to owner | `book=201, elig=200, assign=200, comp=200, rev=201, ownerReviewRating=5` (`94ms`) | **PASS** | `customer.routes.ts`, `owner.routes.ts`, `worker.routes.ts` |
| **Team INT** | `P3-INT-02` | Duplicate review & pre-completion review rejection | Repeat `POST /reviews` on completed booking; `POST /reviews` on `Pending` booking | Both rejected (`400`) | `duplicateReview=400, preCompletionReview=400` (`4ms`) | **PASS** | `customer.routes.ts` (`POST /reviews`) |
| **Team INT** | `P3-INT-03` | Payment creation & duplicate payment constraint | Insert 1st `payment` for booking, then insert 2nd `payment` for same `booking_id` | 1st succeeds; 2nd fails with `P2002` unique constraint | `payCreated=true, dupPayRejectedP2002=true` (`5ms`) | **PASS** | `prisma/schema.prisma` (`payment.booking_id @unique`) |

---

## 3. Command Execution & Regression Summary (All Re-Executed)

| Command | Status | Executed Output Summary |
|---|---|---|
| `npx tsc --noEmit` | **PASS** | `TSC_EXIT=0` |
| `npx prisma validate` | **PASS** | `PRISMA_EXIT=0` (`schema.prisma is valid`) |
| `node --check` on `service_owner`, `workers`, `admin`, `customer` JS files | **PASS** | `ALL_FRONTEND_JS_OK` |
| `npx tsx src/tests/e4-phase1.test.ts` | **PASS** | `38/38` passed (`0` failed, `14252ms`) |
| `npx tsx src/tests/e4-phase2.test.ts` | **PASS** | `17/17` passed (`0` failed, `15023ms`) |
| `npx tsx src/tests/e4-phase3.test.ts` | **PASS** | `20/20` passed (`0` failed) |

---

## 4. Verification Classification & Remaining Limitations
- **Executed & Verified:** All backend API, Prisma/PostgreSQL concurrency, `40P01` deadlock detection, `55P03` bounded retries (`423`), rollback atomicity, role-based access, and team integration (`payment`/`review` constraints) tests passed (`75/75` total across Phases 1–3).
- **Previously Inspected / Manual Browser Verification Required:** Playwright/Puppeteer is not installed in the workspace, so automated browser click-through was **not executed** (`BLOCKED` for automated browser E2E); frontend JS syntax (`node --check`) and API contracts were verified, and manual browser walkthrough steps are in `ENGINE4_PHASE3_DEMO_GUIDE.md`.
- **Deadlock Retry Note:** `P3-R57-02` verifies PostgreSQL `40P01` circular-wait deadlock detection and victim rollback at the `pg.Pool` level, while `P3-R57-03` exercises `owner.routes.ts`'s live retry loop (3 retries with exponential backoff + jitter) against `55P03` lock timeout; `40P01` shares the same `RETRYABLE_PG_CODES` + `extractPgErrorCode` branch in `owner.routes.ts`.
