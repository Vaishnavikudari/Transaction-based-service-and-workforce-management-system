# Integration Issues Report

This report documents every cross-engine inconsistency, security defect, schema mismatch, and test divergence uncovered during the merge of Engines 1–4, along with its root cause and applied resolution.

---

## 1. Critical & High-Severity Issues Found and Fixed

### Issue 1: Engine 3 Candidate Endpoints Unauthenticated in `owner.routes.ts`
- **Root Cause:** Engine 3 registered `POST /candidates/search` and `GET /requests/:booking_id/candidates` in `owner.routes.ts` above `router.use(authenticateToken)`. Any unauthenticated request could enumerate owner worker profiles and candidate availability, and an owner could pass another `owner_id` in query/body.
- **Resolution:** Moved both Engine 3 routes below `router.use(authenticateToken)` + `router.use(authorizeRoles("SERVICE_OWNER"))`, and updated `owner.controller.ts` (`searchCandidatesController` & `getBookingCandidatesController`) to derive `owner_id` directly from `req.user.sub` when `req.user.role === "SERVICE_OWNER"`.

### Issue 2: `ADMIN` Role Returned HTTP 400 Instead of 403 on `/api/owner/requests/:id/assign`
- **Root Cause:** Merged `owner.routes.ts` initially allowed `authorizeRoles("SERVICE_OWNER", "ADMIN")`, causing `resolveOwnerId(req)` to throw HTTP `400` ("Service Owner ID must be specified for admin operations") when tested with an Admin JWT (`E4-P1-05`).
- **Resolution:** Restricted `owner.routes.ts` protected routes to `authorizeRoles("SERVICE_OWNER")` matching Engine 4 RBAC (`E4-P1-05` now passes with `403` across `CUSTOMER`, `WORKER`, and `ADMIN`).

### Issue 3: Customer & Service Owner Live Tracking Read Endpoint Blocked by Role Check
- **Root Cause:** During earlier merge/worker hardening, worker routes blocked non-`WORKER` roles from `GET /api/worker/assignments/:booking_id/location`. Engine 4 live map views in Customer and Service Owner portals poll/fetch this endpoint as fallback/initial snapshot alongside Socket.IO.
- **Resolution:** Applied per-route `authorizeRoles` in `backend/src/routes/worker.routes.ts`, allowing `WORKER`, `CUSTOMER`, `SERVICE_OWNER`, and `ADMIN` on `GET /assignments/:booking_id/location` with strict booking-ownership scoping (`booking.customer_id === req.user.sub`, `booking.owner_id === req.user.sub`, or `assignment.worker_id === req.user.sub`).

### Issue 4: Unsafe Wildcard CORS (`origin: "*"` with `credentials: true`) & Missing Localhost/127.0.0.1 Alignment
- **Root Cause:** Combined Express/Socket.IO config risked inconsistent origin checks or invalid wildcard+credentials browser blocks.
- **Resolution:** Configured explicit `allowedOrigins` (`http://localhost:5173`, `http://127.0.0.1:5173`, plus optional `process.env.FRONTEND_URL`) identically in both `backend/src/app.ts` and `backend/src/config/socket.ts`.

### Issue 5: `prisma.config.ts` Crashing `npm install` When `.env` Absent
- **Root Cause:** Engine 4 deleted committed `backend/.env` from history, while `prisma.config.ts` called strict `env("DIRECT_URL")`, causing `prisma generate` during `npm install` postinstall to fail when `.env` was not yet created on a developer workstation.
- **Resolution:** Replaced strict `env("DIRECT_URL")` with `process.env.DIRECT_URL || process.env.DATABASE_URL || "postgresql://localhost:5432/postgres"` (safe placeholder without credentials so `prisma generate` succeeds anywhere without `.env`).

### Issue 6: Worker Portal Login & Tracking Divergences (`workers/js/views/loginView.js`, `api.js`, `tracker.js`)
- **Root Cause:** Engine 4's branch introduced a legacy fallback simulation timer (`startFallbackSimulation`) and hardcoded default PIN/fallback auth in worker portal files, while Engine 2 removed hardcoded credentials and Engine 4 requirements prohibit fake GPS coordinates.
- **Resolution:** Removed simulated GPS fallback (`tracker.js` strictly enforces real `navigator.geolocation` and reports explicit permission/unavailable errors), removed default hardcoded credential prefills (`loginView.js`, `api.js`), and preserved E1/E2 explicit credential authentication.

### Issue 7: Service Owner Portal Missing Variables, Invalid HTML Tag & Overwritten Engine 3 Candidate Modal (`service_owner/`)
- **Root Cause:** 3-way merge conflict across Engine 3 (`candidateSearchView.js`, `requestsView.js` candidate search modal, `index.html`) and Engine 4 (Socket.IO map tracking, multipart doc upload, login enhancements). Additionally, `service_owner/js/views/loginView.js` referenced an undeclared `emailInput` variable on login submit and `requestsView.js` had an extra closing `</td>`.
- **Resolution:** Semantically combined Engine 3's Worker Search tab, `Find Candidate` trigger, and manual candidate radio-button assignment modal with Engine 4's live worker tracking map, multipart doc viewer, and `email` + `password` login. Fixed the `emailInput` reference and duplicate `</td>` tag.

---

## 2. Semantic Cross-Engine API Unifications (HTTP Status & Contract Harmonization)

1. **Cross-Worker Status Update Unauthorized Status (`403` vs `404`):**
   - Engine 2 (`test_onboarding_auth_e2.ts` Test 6.1, `test_completion_e2.ts` Scenario E) explicitly asserts `403 Forbidden` when Worker B attempts to update Worker A's assignment status (`POST /api/worker/assignments/:booking_id/status`), whereas Engine 4 (`e4-phase1.test.ts` E4-P1-30) originally asserted `404` because it filtered its query by `worker_id`.
   - **Resolution:** Preserved `403 Forbidden` with `"Unauthorized. You are not assigned to this service request."` in `worker.routes.ts` (strictly clearer security boundary) and updated `E4-P1-30` assertion to expect `403`.
2. **State/Eligibility Assignment & Status Conflict Codes (`409` vs `400`):**
   - Engine 4 runtime concurrency & PG18 tests (`E4-P1-11`, `P2-ELIG-01`, `P2-FSM-01`, `P2-FSM-02`, `E4-P1-29`, `E4-P1-32`, `P3-R59-01`) standardize on HTTP `409 Conflict` when assigning unverified/inactive workers, assigning Cancelled/Completed bookings, or attempting invalid/already-completed worker status transitions. Earlier Engine 2 mocked tests (`test_phase2_e2.ts` Tests 4.1–4.7) had tested `400 Bad Request` and mocked only top-level `prisma.booking`/`worker` instead of `prisma.$transaction`.
   - **Resolution:** Retained `409 Conflict` in `executeAssignmentTransaction` (with explicit `'Cancelled'` / `'Completed'` status details in the message and split booking/worker `403` ownership messages) and updated `test_onboarding_auth_e2.ts` Section 5 + `test_phase2_e2.ts` Section 4 to mock the `prisma.$transaction` boundary and assert `409` cleanly.
3. **Database Schema Sync Across E2 & E4 (`service_owner.password_hash`):**
   - E2 tests write to `auth_credential`; E4 queries/writes `service_owner.password_hash`.
   - **Resolution:** Included migration `20261125162500_add_service_owner_password_hash`, updated `owner.routes.ts` `/login` to verify against `auth_credential` OR `service_owner.password_hash` via `verifyPasswordWithLegacySupport`, and updated `admin.routes.ts` `POST /owners/:ownerId/set-password` to sync both tables.

---

## 3. Known Remaining Items / Operational Notes

1. **Local `.env` Must Be Created Before Starting App Against Neon / Local DB:** Because `backend/.env` was removed from Git tracking in `engine-4` and `.env*` is gitignored, developers must copy `backend/.env.example` to `backend/.env` and supply valid `DATABASE_URL`, `DIRECT_URL`, `JWT_SECRET` (32+ chars), and `PORT`.
2. **Root `frontend/` Browser Favicon:** Requesting `http://localhost:5173/` in Chrome/Edge issues a default browser lookup for `/favicon.ico` (returning HTTP `404` cleanly as no icon asset exists yet); no portal scripts or styles fail.
3. **Legacy Scratch Artifacts From Engine 3:** Four untracked-style committed sample files from Engine 3 (`backend/src/services/candidate-*.test-temp.ts`) remain in the repository untouched to preserve Engine 3 team history; they are excluded from runtime execution and do not break `tsc --noEmit`.
