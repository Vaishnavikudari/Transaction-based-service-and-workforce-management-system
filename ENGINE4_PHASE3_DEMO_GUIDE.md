# Engine 4 — Phase 3 Live Demonstration Guide

## 1. Starting Backend & Frontend
Open two PowerShell terminals:

**Terminal 1 (Backend — `http://localhost:5000`):**
```powershell
cd "D:\Mini Project\E4-clean\backend"
npm run dev
```

**Terminal 2 (Frontend — `http://localhost:5173`):**
```powershell
cd "D:\Mini Project\E4-clean\frontend"
npm run dev
```

---

## 2. Running the Automated Concurrency & Deadlock Demonstration
Execute the isolated Phase 3 suite (creates `E4P3_QA_*` records in `localhost:5432/e4_transaction_test` and cleans them up automatically):
```powershell
cd "D:\Mini Project\E4-clean\backend"
npx tsx src/tests/e4-phase3.test.ts
```
- **What to show the reviewer in the output:**
  - `P3-R54-01` & `P3-R54-02`: Simultaneous overlapping requests via `Promise.all` (`1` wins `200`, `4` get `409 Conflict`, only `1` `assignment` row created).
  - `P3-R55-01` & `P3-R55-02..05`: Adjacent half-open slot `[11:00, 12:00)` succeeds after `[10:00, 11:00)`, while 1-minute overlap (`[10:59, 11:59)`), contained (`[10:15, 10:45)`), and exact match return `409`.
  - `P3-R56-01`: Owner A and Owner B assign concurrently in `~10ms` each without global locking.
  - `P3-R57-02` & `P3-R57-03`: Controlled PostgreSQL deadlock (`40P01`) victim rollback + lock timeout (`55P03`) bounded 3x retry with backoff + jitter returning `HTTP 423`.

---

## 3. Code Files & Functions to Show Reviewer
- **Critical Section, Sorted Locking, Overlap Check & Retry/423 Handling:**
  - `backend/src/routes/owner.routes.ts` → `executeAssignmentTransaction`, `extractPgErrorCode`, and `POST /requests/:booking_id/assign`
- **Worker Status Locking & Live Tracking Authorization:**
  - `backend/src/routes/worker.routes.ts` → `POST /assignments/:booking_id/status`, `POST /location`, `GET /assignments/:booking_id/location`
- **Phase 1, 2 & 3 Suites:**
  - `backend/src/tests/e4-phase1.test.ts`, `backend/src/tests/e4-phase2.test.ts`, `backend/src/tests/e4-phase3.test.ts`

---

## 4. Interactive Portal Walkthrough (Demo Accounts)
- **Customer Portal (`http://localhost:5173/customer/`):** `ananya.deshpande@hubballi.in` / `CustomerDemo@2026` → book a service.
- **Service Owner Portal (`http://localhost:5173/service_owner/`):** Select `Apex Electrical & Engineering Solutions (SO-101)` / `OwnerDemo@2026` → **Customer Requests** → **Assign Worker**.
- **Worker Portal (`http://localhost:5173/workers/`):** Select `Santosh Kumar (WK-201)` (`+91 94480 67890`) → **Location & Work Status** → `Travelling` → `Work In Progress` → `MARK WORK AS COMPLETED`.

---

## 5. Database Tables to Inspect
- `booking` (`booking_id`, `owner_id`, `slot_start`, `slot_end`, `status`)
- `assignment` (`assignment_id`, `booking_id`, `worker_id`, `work_status`)
- `worker_live_tracking` (`tracking_id`, `assignment_id`, `worker_id`, `latitude`, `longitude`, `is_active`)

---

## 6. OS Concurrency Concepts Demonstrated
- **Mutual Exclusion:** PostgreSQL `SELECT ... FOR UPDATE` row-level locks on `booking` and `worker`.
- **Critical Section:** `executeAssignmentTransaction` wraps lock acquisition, re-reads, `[start, end)` overlap check, `assignment.upsert`, and `booking.update` in one `prisma.$transaction`.
- **Synchronization:** Atomic commit/rollback guarantees `assignment` and `booking` never diverge.
- **Race Condition Prevention:** Availability is revalidated inside the locked transaction, never trusted from stale pre-lock eligibility queries.
- **Deadlock Prevention & Recovery:** Lexicographically sorted lock ordering (`booking_id` vs `worker_id`) reduces circular waits; `SET LOCAL lock_timeout` + `40P01`/`55P03` bounded retries recover cleanly.
