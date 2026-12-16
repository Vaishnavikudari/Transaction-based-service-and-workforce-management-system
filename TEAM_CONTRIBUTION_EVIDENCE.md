# Team Contribution Evidence — Four-Engine Integrated Project

**Repository:** `https://github.com/Vaishnavikudari/Transaction-based-service-and-workforce-management-system.git`

---

## 1. GitHub Attribution vs. Actual Engineering Contributions

A raw `git shortlog -sn --all` count shows `Vaishnavikudari (21)`, `navyapandey11 (3)`, and `Anusha-Maloji (1)`. Those raw commit counts **do not** reflect a single developer building all four engines:

1. The repository baseline (`985008e`, `1c73ddb`, `1ed206a` on Nov 19–20, 2026) initialized the 4-portal project scaffold, Prisma schema, and synced routes under `Vaishnavikudari`'s GitHub account during shared project setup.
2. Integration merges (`f395b62` merging `origin/Engine_3`, `0f65a37` merging `origin/engine-4`), final integration sign-off (`7a43b1b`), and repository code-review remediation (`81def57`–`248a04b`) were also committed on the integration/feature branches under `Vaishnavikudari`.
3. Engine-specific feature commits on separate team branches (`origin/Engine_3` by `Anusha-Maloji`, `origin/engine-4` by `navyapandey11`, `origin/engine-2` by `Vaishnavikudari`) plus documented Engine 1 ownership by Ruchir Khasnis preserve the actual four-engine division of work.

*(Per project rules, Git commit history and author identities were never rewritten or fabricated.)*

---

## 2. Factual Four-Member Contribution Matrix

| Team Member | Engine Ownership | Git / Branch Evidence | Key Source Files & Functions | Tests & Documentation Evidence |
| :--- | :--- | :--- | :--- | :--- |
| **Ruchir Khasnis** | **Engine 1** – Service Workflow & Interaction (Primary) | Core workflow architecture bundled in baseline `985008e` / `1ed206a` (`origin/main`, `origin/engine-1`) | Express app & portal routers (`backend/src/app.ts`, base `/api/customer`, `/api/owner`, `/api/worker`, `/api/admin` workflows), base 4-portal frontend shells & API clients | End-to-end service discovery, booking request workflow UI & portal navigation (`README.md`, `TEAM_INTEGRATION_REPORT.md`) |
| **Vaishnavi P. Kudari** | **Engine 2** – Database & Transaction Management (Primary) + **Engine 1** (Assigned 1/3: Auth, Onboarding, Credential Lifecycle, Admin Approvals) | `origin/engine-2` (`247fc41`, `6ab2c84`), integration merges (`f395b62`, `0f65a37`, `7a43b1b`), remediation (`feature/frontend-auth-redesign`) | `backend/prisma/schema.prisma`, `backend/prisma/migrations/*`, `backend/src/services/transaction.service.ts` (`runPrismaTransaction`, `runPoolTransaction`, `formatDatabaseErrorResponse`), `backend/src/utils/db_errors.ts` (`withTransactionRetry`, `mapDatabaseError`), `backend/src/middleware/auth.middleware.ts`, `backend/src/utils/password.ts`, `customer.routes.ts` (atomic bookings, payments, escrow), `admin.routes.ts`, `ownerPublic.routes.ts`, unified UI & credential flow | `test_phase1.ts`, `test_onboarding_auth_e2.ts`, `test_booking_e2.ts`, `test_phase2_e2.ts`, `test_completion_e2.ts`, `test_real_integration_e2.ts`, `credential_lifecycle.test.ts`, `audit_readonly_db.ts`, `explain_analyze_e2.ts`, `E2_DATABASE_REPORT.md`, `CREDENTIAL_MANAGEMENT_REPORT.md`, `FINAL_INTEGRATION_SIGNOFF.md` |
| **Anusha Maloji** | **Engine 3** – Workforce Search, Filtering & Allocation (Primary) | `origin/Engine_3`: `f396a65` (*"Implement Engine 3 candidate search and ranking"*, `+1,298/-27` lines across 8 files), finalized/merged in `2b4b059` / `f395b62` | `backend/src/services/candidate.service.ts` (Linear Search, Eligibility Filter, IST Schedule Linear Scan, Workload Aggregation, Median-of-Three Quick Sort), `backend/src/controllers/owner.controller.ts` (`searchCandidatesController`, `getBookingCandidatesController`), `frontend/service_owner/js/views/candidateSearchView.js`, `candidate-search.css`, `requestsView.js` integration | `backend/src/services/__tests__/candidate-*.test.ts` (7 Vitest files, 44 tests), `Engine_3_Complete_Audit_Report.md`, `Engine_3_Test_Report.md`, `Engine_3_Playwright_Manual_Test_Report.md`, `Engine_3_Playwright_Evidence/*` |
| **Navya Pandey** | **Engine 4** – Concurrency, Synchronization & Live GPS Tracking (Primary) | `origin/engine-4`: `9cc76b5`, `e38545a`, `47d2b83` (`+7,800` combined insertions across backend, Socket.IO & 4-portal frontend); merged in `0f65a37` | `backend/src/services/assignment.service.ts` (`executeAssignmentTransaction` deterministic `FOR UPDATE` locking, lock timeout `423`, retries), `backend/src/config/socket.ts` (JWT Socket.IO `tracking:join` rooms & coordinate privacy), `backend/src/routes/worker.routes.ts` (finite-state transitions & GPS updates), `backend/src/routes/ownerWorkers.routes.ts`, `frontend/workers/js/tracker.js`, `locationView.js`, Customer/Owner live Leaflet maps | `backend/src/tests/e4-phase1.test.ts` (`38` checks), `backend/src/tests/e4-phase2.test.ts` (`17` concurrency/deadlock/`423` checks), `backend/src/tests/e4-phase3.test.ts` (`20` E2E/tracking checks), `ENGINE4_PHASE1_QA_REPORT.md`, `ENGINE4_PHASE3_TEST_REPORT.md`, `ENGINE4_FINAL_VERIFICATION_REPORT.md` |

---

## 3. Collaborative Integration Summary

- Original team feature/engine branches (`origin/main`, `origin/engine-1`, `origin/engine-2`, `origin/Engine_3`, `origin/engine-4`) remain untouched and preserved as evidence of independent engine development before unified integration (`f395b62`, `0f65a37`, `7a43b1b`).
- Remediation and cross-engine testing on `feature/frontend-auth-redesign` preserved every team member's API contract, UI workflow, and test suite without removing or weakening assertions.
