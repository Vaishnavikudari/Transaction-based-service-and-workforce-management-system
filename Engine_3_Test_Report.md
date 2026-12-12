# Engine 3 Test Report — Workforce Search, Filtering & Allocation

**System:** Transaction-Based Service and Workforce Management System  
**Engine:** Engine 3 (Workforce Search, Filtering & Allocation)  
**Test Execution Date:** 2026-12-12  
**Test Framework:** Vitest (`v5.1.2`) + TypeScript (`tsc --noEmit`) + Live PostgreSQL/Prisma Integration Probes  
**Command Executed:** `npm test` (`vitest run`)  
**Summary:** **7 test files passed (7/7), 44 unit/controller tests passed (44/44), 0 failed.**

---

## 1. Test Cases & Execution Results

### A. DSA 1: Linear Search (`candidate-search.test.ts`)

| Test Case ID | Test Description | Algorithm Tested | Input Data | Expected Result | Actual Result | Status |
|---|---|---|---|---|---|---|
| **E3-LS-01** | Matching service category | Linear Search | `workers` (Electrician, Plumber, Technician), `service_category: "Electrician"` | Returns `["WK-201", "WK-203"]` | Returned `["WK-201", "WK-203"]` | **PASS** |
| **E3-LS-02** | Wrong / different service category | Linear Search | `workers`, `service_category: "Plumber"` | Returns `["WK-202"]` | Returned `["WK-202"]` | **PASS** |
| **E3-LS-03** | Case-insensitive matching | Linear Search | `workers`, `service_category: "eLeCtRiCiAn"` | Returns `["WK-201", "WK-203"]` | Returned `["WK-201", "WK-203"]` | **PASS** |
| **E3-LS-04** | Whitespace normalization | Linear Search | `worker_type: "  Electrician  "`, query `"   electrician   "` | Returns `["WK-301"]` | Returned `["WK-301"]` | **PASS** |
| **E3-LS-05** | No matching workers | Linear Search | `workers`, `service_category: "Carpenter"` | Returns `[]` | Returned `[]` | **PASS** |
| **E3-LS-06** | Empty / whitespace category | Linear Search | `""`, `"   "` | Returns `[]` | Returned `[]` | **PASS** |
| **E3-LS-07** | Avoid false partial-string category match | Linear Search | `"Electrician"` vs `"Electrician Helper"`, query `"Electrician"` | Returns `["WK-401"]` only | Returned `["WK-401"]` | **PASS** |

---

### B. DSA 2: Linear Filtering — Eligibility, Skills & Attendance (`candidate-eligibility.test.ts`)

| Test Case ID | Test Description | Algorithm Tested | Input Data | Expected Result | Actual Result | Status |
|---|---|---|---|---|---|---|
| **E3-LF-01** | Verified & active worker with matching owner/category/skills | Linear Filtering | `WK-201..WK-206`, `owner_id: "SO-101"`, `required_skills: ["Wiring", "Installation"]` | `["WK-201"]` retained | `["WK-201"]` retained | **PASS** |
| **E3-LF-02** | Unverified worker excluded | Linear Filtering | `WK-202` (`is_verified: false`) | Excluded with reason `"unverified"` | Excluded with reason `"unverified"` | **PASS** |
| **E3-LF-03** | Inactive worker excluded | Linear Filtering | `WK-203` (`is_active: false`) | Excluded with reason `"inactive"` | Excluded with reason `"inactive"` | **PASS** |
| **E3-LF-04** | Wrong service owner excluded | Linear Filtering | `WK-204` (`owner_id: "SO-102"`) queried for `"SO-101"` | Excluded from eligible list | Excluded | **PASS** |
| **E3-LF-05** | Missing required skill excluded | Linear Filtering | `WK-205` (only `"Wiring"`), requires `["Wiring", "Installation"]` | Excluded with reason `"skill_mismatch"` | Excluded with reason `"skill_mismatch"` | **PASS** |
| **E3-LF-06** | Normalized skill matching (`&`, comma, whole-word) | Linear Filtering | `"Wiring & Earthing"` vs `"Rewiring"`, query `["wiring, earthing"]` | `["W-1"]` matched; `matched_skills: ["Wiring & Earthing"]` | `["W-1"]` matched; `matched_skills: ["Wiring & Earthing"]` | **PASS** |
| **E3-LF-07** | Attendance exclusion (`Absent`, `On_Leave`, `Inactive`) & missing attendance retention | Linear Filtering | `W-PRESENT`, `W-ABSENT`, `W-LEAVE`, `W-INACTIVE`, `W-MISSING` | `["W-PRESENT", "W-MISSING"]` retained; others marked `"absent"` | `["W-PRESENT", "W-MISSING"]` retained; others `"absent"` | **PASS** |

---

### C. DSA 3: Linear Scan — Schedule, Break Duration & Cross-Midnight (`candidate-schedule.test.ts`)

| Test Case ID | Test Description | Algorithm Tested | Input Data | Expected Result | Actual Result | Status |
|---|---|---|---|---|---|---|
| **E3-SC-01** | IST & schedule clock-minute conversions | Time Conversion | `2026-01-12T03:30:00Z` (09:00 IST), `1970-01-01T09:00:00Z` | `540`, `540` | `540`, `540` | **PASS** |
| **E3-SC-02** | Correct working day & shift hours | Linear Scan | Mon 10:00–11:00 IST, shift Mon–Fri 09:00–18:00 | `["W1"]` retained; `["W2"]` (12:00 start) excluded | `["W1"]` retained | **PASS** |
| **E3-SC-03** | Wrong working day (Saturday) | Linear Scan | Sat 10:00–11:00 IST, shift Mon–Fri | `[]` | `[]` | **PASS** |
| **E3-SC-04** | Outside shift hours & exact start/end boundaries | Linear Scan | 08:00–09:00 (out), 09:00–10:00 (start), 17:00–18:00 (end) | `[]`, `["W1"]`, `["W1"]` | `[]`, `["W1"]`, `["W1"]` | **PASS** |
| **E3-SC-05** | Unavailable schedule status | Linear Scan | `availability: "Unavailable"` | `[]` | `[]` | **PASS** |
| **E3-SC-06** | `break_duration_minutes` net capacity & explicit break-window conflict | Linear Scan | 120m shift w/ 30m break for 120m booking; explicit break 13:00–14:00 vs 13:15–13:45 & 14:00–15:00 | Capacity exceeded `[]`; break overlap `[]`; adjacent post-break `["W-BREAK-WINDOW"]` | Matched expected | **PASS** |
| **E3-SC-07** | Cross-midnight schedule & date-boundary validation | Linear Scan | Mon 23:00 IST to Tue 01:00 IST (`22:00–06:00` overnight vs `09:00–23:30` daytime) | `["W-NIGHT"]` only | `["W-NIGHT"]` | **PASS** |

---

### D. Booking Conflict Detection `[start, end)` (`candidate-conflict.test.ts`)

| Test Case ID | Test Description | Algorithm Tested | Input Data | Expected Result | Actual Result | Status |
|---|---|---|---|---|---|---|
| **E3-CF-01** | Half-open `[start, end)` overlap helper | Interval Logic | Exact, partial, contained, and adjacent `[10:00, 11:00)` vs `[11:00, 12:00)` & `[09:00, 10:00)` | `true`, `true`, `true`, `false`, `false` | `true`, `true`, `true`, `false`, `false` | **PASS** |
| **E3-CF-02** | Active conflicts vs adjacent, completed, cancelled, and different-date bookings | Conflict Filter (Mocked Prisma) | 8 workers across exact/partial/contained/adjacent/completed/cancelled/diff-date/free | `["WK-ADJACENT", "WK-COMPLETED", "WK-CANCELLED", "WK-DIFF-DATE", "WK-FREE"]` | Matched expected | **PASS** |
| **E3-CF-03** | Empty worker list short-circuit | Conflict Filter | `[]` | `[]` (0 DB calls) | `[]` (0 DB calls) | **PASS** |

---

### E. DSA 4: Aggregation (`candidate-aggregation.test.ts`)

| Test Case ID | Test Description | Algorithm Tested | Input Data | Expected Result | Actual Result | Status |
|---|---|---|---|---|---|---|
| **E3-AG-01** | Zero, one, and multiple active jobs per worker | Aggregation (`groupBy`) | `WK-201` (1), `WK-202` (3), `WK-203` (0) | `WK-203: 0`, `WK-201: 1`, `WK-202: 3` | Matched expected | **PASS** |
| **E3-AG-02** | Completed & Cancelled bookings excluded; zero-job workers retained | Aggregation (`groupBy`) | `Completed` + `Cancelled` + `In_Progress` records | Only `In_Progress` counted; `WK-201: 0, WK-203: 0, WK-202: 1` | Matched expected | **PASS** |
| **E3-AG-03** | Empty worker array handling | Aggregation | `[]` | `[]` (0 DB calls) | `[]` (0 DB calls) | **PASS** |

---

### F. DSA 5: Quick Sort & Ranking (`candidate-ranking.test.ts`)

| Test Case ID | Test Description | Algorithm Tested | Input Data | Expected Result | Actual Result | Status |
|---|---|---|---|---|---|---|
| **E3-QS-01** | Ascending workload + deterministic `worker_id` tie-breaker | Quick Sort | `WK-203 (4)`, `WK-202 (2)`, `WK-201 (2)` | `["WK-201", "WK-202", "WK-203"]` (input unmutated) | `["WK-201", "WK-202", "WK-203"]` | **PASS** |
| **E3-QS-02** | Descending workload + deterministic `worker_id` tie-breaker | Quick Sort | `WK-201 (2)`, `WK-203 (4)`, `WK-202 (2)` | `["WK-203", "WK-201", "WK-202"]` | `["WK-203", "WK-201", "WK-202"]` | **PASS** |
| **E3-QS-03** | Empty and single-element arrays | Quick Sort | `[]`, `[WK-201]` | `[]`, `[WK-201]` | `[]`, `[WK-201]` | **PASS** |
| **E3-QS-04** | Equal & duplicate workloads | Quick Sort | 5 workers with workloads `3, 3, 1, 3, 1` | `["WK-203", "WK-204", "WK-201", "WK-202", "WK-205"]` | Matched expected | **PASS** |
| **E3-QS-05** | Already-sorted & reverse-sorted arrays | Quick Sort | 4 workers ascending and reversed | Both return ascending sorted array | Matched expected | **PASS** |
| **E3-QS-06** | Large array (1,000 items) | Quick Sort | 1,000 workers in reverse order | Length 1,000, non-decreasing comparator order | Matched expected | **PASS** |

---

### G. Full Pipeline & Controller API (`candidate-api.test.ts`)

| Test Case ID | Test Description | Algorithm Tested | Input Data | Expected Result | Actual Result | Status |
|---|---|---|---|---|---|---|
| **E3-API-01** | Input validation rules (missing owner, invalid dates, `slot_start >= slot_end`) | Validation | 6 validation cases | Throws specific validation messages | All 6 matched | **PASS** |
| **E3-API-02** | `POST /api/owner/candidates/search` multiple ranked candidates & exclusion summary | Full E3 Pipeline | 5 workers (`Present`, `Absent`, `Unverified`, `Plumber`, unmarked) | HTTP 200, `["WK-202", "WK-201"]`, `excluded_count: 3`, no `phone` in `excluded` | Matched expected | **PASS** |
| **E3-API-03** | Zero eligible candidates & single candidate outcomes | Full E3 Pipeline | Plumber search on Electrician owner; 1-worker search | `[]` with `category_mismatch: 1`; `[WK-201]` with `workload_jobs: 0` | Matched expected | **PASS** |
| **E3-API-04** | `service_id` DB category lookup & 400 validation error | Category Resolution + Controller | Missing `owner_id` -> 400; `service_id: "SRV-301"` -> 200 | 400 error; 200 with `resolved_category: "Electrician"` | Matched expected | **PASS** |
| **E3-API-05** | `GET /api/owner/requests/:booking_id/candidates` ranking & tie-break | Booking Candidate Controller | `BK-806` with `WK-201: 2`, `WK-202: 2` | HTTP 200, `["WK-201", "WK-202"]` | Matched expected | **PASS** |
| **E3-API-06** | Database failure handling | Controller Error Handling | `worker.findMany` rejects | HTTP 500 `{ success: false, message: "Failed to search candidates" }` | Matched expected | **PASS** |

---

## 2. Live PostgreSQL Integration Verification

In addition to the 39 isolated Vitest unit/controller tests, the following live database checks were executed against Neon PostgreSQL (read-only, without mutating production data):

1. `node ./node_modules/tsx/dist/cli.mjs src/services/candidate-pipeline.test-temp.ts` — **PASS** (`Candidate workers: [ 'WK-201' ]`)
2. `node ./node_modules/tsx/dist/cli.mjs src/services/candidate-conflict.test-temp.ts` — **PASS** (`WK-206 retained`, `WK-212 retained`)
3. `node ./node_modules/tsx/dist/cli.mjs src/services/candidate.test-temp.ts` — **PASS** (10/10 checks matched expected output)
4. `node ./node_modules/tsx/dist/cli.mjs src/services/candidate-validation.test-temp.ts` — **PASS** (6/6 validation checks matched expected output)
5. Live Express HTTP probe:
   - `POST /api/owner/candidates/search` (`SO-101`, `Electrician`, `["Wiring & Earthing"]`, `2026-11-25T04:30:00Z`–`05:30:00Z`) → **HTTP 200**, returned `WK-201` (`Santosh Kumar`, `rank: 1`, `workload_jobs: 0`, `schedule_fit.matched: true`) and `exclusion_summary` (`total_evaluated: 6, eligible_count: 1, excluded_count: 5`: `inactive: 1`, `category_mismatch: 2`, `skill_mismatch: 2`).
   - `GET /api/owner/requests/BK-3029/candidates?owner_id=SO-101` → **HTTP 200**, returned `1` eligible candidate and `exclusion_summary` (`total_evaluated: 6, eligible_count: 1, excluded_count: 5`: `inactive: 1`, `category_mismatch: 2`, `outside_schedule: 2`).

---

## 3. Known Limitations

1. **Break Start/End Timing in Database:** `worker_schedule` in `schema.prisma` stores `break_duration_minutes` (integer) without `break_start` or `break_end` columns. In accordance with schema constraints, Engine 3 enforces net shift capacity (`shiftLength - break_duration_minutes >= bookingDuration`) without fabricating a break timestamp; explicit break-window overlap checking is supported when `break_start`/`break_end` are supplied in schedule objects/fixtures.
2. **Legacy `GET /api/owner/workers/eligible` Endpoint Preserved:** Preserved unmodified for backward compatibility with `workersView.js` and as an automatic fallback in `requestsView.js` if Engine 3 lookup fails.
3. **Final Assignment Locking (Engine 4 / Engine 2):** Engine 3 recommends and ranks candidates only; final assignment atomicity and concurrency locking remain owned by `POST /api/owner/requests/:booking_id/assign` (E4/E2).
4. **Vitest Unit Tests Mock Prisma:** Unit and controller tests in `src/services/__tests__/` mock Prisma so they never modify or depend on production database records.
