# Viva Technical Explanations

This document explains three core architectural topics using exact verified file paths, line numbers, functions, and test evidence on `feature/frontend-auth-redesign`.

---

## Question 1 – Owner Registration Transaction & Rollback Behaviour

### Exact Code Paths
- **Public Registration:** `POST /api/owner/register` in `backend/src/routes/ownerPublic.routes.ts:30-147`
- **Shared Transaction Helper:** `runPrismaTransaction` in `backend/src/services/transaction.service.ts:96-104` wrapping `prisma.$transaction(...)` inside `withTransactionRetry(...)` (`backend/src/utils/db_errors.ts`)
- **Admin Verification & Credential Provisioning:** `POST /api/admin/requests/REQ-O-:ownerId/accept` in `backend/src/routes/admin.routes.ts:721-806`

### Execution Flow (Inside vs. Outside Transaction)
1. **Outside the transaction (`ownerPublic.routes.ts:32-57`):**
   - Request payload normalization (`cleanBusinessName`, `cleanEmail`, `cleanPhone`, `cleanArea`) and synchronous format/length validation (`400 Bad Request` on invalid name, email, 10–15 digit phone, or operating area).
   - Generates `ownerId` (`OWN-<12 uppercase hex chars from randomUUID()>`), `normalizedNameKey`, and deterministic lexicographically sorted advisory-lock keys (`OWNER_REG_EMAIL_...`, `OWNER_REG_NAME_...`).
2. **Inside `runPrismaTransaction` (`ownerPublic.routes.ts:59-135`):**
   - Sets `SET LOCAL lock_timeout = '5s'` and acquires transaction-scoped PostgreSQL advisory locks (`pg_advisory_xact_lock(hashtext(key)::bigint)` in `ownerPublic.routes.ts:64`) so two concurrent registration transactions targeting the same normalized email or business name serialize cleanly even under PostgreSQL `READ COMMITTED` isolation.
   - Re-checks `tx.service_owner.findFirst` for case-insensitive duplicate `email` (`409`) and duplicate `business_name` (`409`).
   - Verifies an active `admin` row exists (`tx.admin.findFirst`).
   - Inserts `tx.service_owner.create` with `is_verified: false` and `password_hash: null`. Note: `auth_credential` is **not** created at registration time.
   - Inserts `tx.audit_log.create` (`action: "OWNER_REGISTRATION_SUBMITTED"`).
3. **Rollback Behaviour:**
   - Because `service_owner.create` and `audit_log.create` execute inside the same interactive `prisma.$transaction`, any thrown runtime or PostgreSQL error automatically rolls back both inserts in PostgreSQL and automatically releases the transaction-scoped advisory locks (`pg_advisory_xact_lock`).
   - Transient errors (`40001`, `40P01`, `55P03`, `57014`) are retried up to 3 times by `withTransactionRetry`, while permanent constraint errors such as `23505`/`P2002` map to `409 Conflict` via `formatDatabaseErrorResponse`.
4. **Deferred Credential Activation (Admin Approval in `admin.routes.ts:741-788`):**
   - Inside its own `runPrismaTransaction`, Admin approval updates `service_owner.is_verified = true` + bcrypt `password_hash`, upserts `auth_credential` (`role: "SERVICE_OWNER"`, `must_change_password: true`, `token_version: 1`), and logs `PROVISION_SERVICE_OWNER` in `audit_log`.

### Verified Tests
- `credential_lifecycle.test.ts` (`SO-1`..`SO-3`: unverified registration -> `403` blocked login -> atomic Admin provisioning).
- `test_fix3_owner_concurrency.ts` (concurrent duplicate `business_name` -> `[201, 409]`, concurrent duplicate normalized `email` -> `[201, 409]`, simulated `audit_log` failure rolls back `service_owner.create` completely).

---

## Question 2 – Engine 1 and Engine 2 Communication (S3.3 Flow)

Engine 1 and Engine 2 do **not** communicate across a separate microservice or RPC bus; they communicate in-process through Express middleware ordering (`req.user`), shared modules (`jwt.ts`, `db_errors.ts`, `transaction.service.ts`), and PostgreSQL (`prisma`/`pool`).

### Step-by-Step Booking & Payment Flow
1. **Authentication (`backend/src/middleware/auth.middleware.ts:22-116`, Engine 1):**
   - `authenticateToken` extracts the `Bearer <jwt>` header, validates its HMAC signature and expiry via `verifyToken` (`backend/src/utils/jwt.ts`), attaches `req.user = payload` (`{ sub, role, tv, pwd_change_only }`), blocks dashboard routes if `pwd_change_only` is active (`403 PASSWORD_CHANGE_REQUIRED`), and verifies `auth_credential.token_version === payload.tv` against PostgreSQL when `payload.tv` is present (`401` if a password reset invalidated the session).
2. **Role Authorization (`auth.middleware.ts:118+`, Engine 1):**
   - Route registration `router.post("/bookings", authenticateToken, authorizeRoles("CUSTOMER", "ADMIN"), ...)` (`backend/src/routes/customer.routes.ts:444`) enforces role membership (`403` otherwise).
3. **Identity Binding & Request Validation (`customer.routes.ts:446-475`, Engine 1):**
   - For `CUSTOMER` tokens, `customerId` is bound strictly from `req.user.sub` (`customer.routes.ts:446`), ignoring spoofed body `customer_id`.
   - `parseSlotTimes(date, slot)` validates ISO timestamps and checks `start < end` (`400` before opening a DB connection).
   - Generates a collision-safe UUID booking ID (`BK-...`).
4. **Database Transaction & Constraint Enforcement (`customer.routes.ts:476-639`, Engine 2):**
   - Calls `withTransactionRetry` -> `pool.connect()` -> `BEGIN` -> `SET LOCAL lock_timeout = '5s'`.
   - Acquires deterministic advisory locks on `OWNER_<owner_id>` and `CUST_<customerId>`.
   - Validates foreign-key entities & rules inside the transaction: `customer` exists (`404`), `service_owner` exists (`404`) and `is_verified === true` (`403`), selected `service_id` belongs to `owner_id` (`400`), half-open slot interval (`slot_start < $end AND slot_end > $start`) has no active customer self-overlap (`400`) and does not exceed active worker capacity (`409`).
   - Inserts into `booking` (`status: 'Pending'`), runs `COMMIT` (or explicit `ROLLBACK` on validation/error + `client.release()` in `finally`).
5. **Payment Follow-Through (`handleProcessPayment`, `customer.routes.ts:762-920`):**
   - Uses the same `authenticateToken` -> `authorizeRoles` -> `req.user.sub` -> `PAYMENT_<booking_id>` advisory lock -> DB join (`booking` + `service.price` check in paise, `403` ownership check, `409` duplicate payment unique guard on `payment.booking_id`).

### Simple Viva Explanation
> *"Engine 1 runs first as Express security middleware (`authenticateToken` and `authorizeRoles`): it verifies the JWT, checks the session's `token_version` in `auth_credential`, and puts the trusted user ID into `req.user.sub`. Engine 2 receives `req.user.sub` inside the route handler and immediately opens a PostgreSQL transaction (`BEGIN`, advisory locks, verification/FK/overlap SQL checks, `INSERT`, `COMMIT`/`ROLLBACK`, `client.release()`). If anything violates business rules or database constraints, PostgreSQL rolls back cleanly and `formatDatabaseErrorResponse` returns a safe HTTP status."*

---

## Question 3 – Why the Generated Prisma `worker` Model Is Large vs. Handwritten Code

### Schema Definition vs. Generated Output
- **Handwritten schema (`backend/prisma/schema.prisma:105-121`):** `model worker` is only `17` lines (`worker_id`, `owner_id`, `name`, `phone`, `worker_type`, `is_verified`, `is_active`) defining **8 relational edges**:
  1. `service_owner` (N:1, `owner_id`)
  2. `assignment` (1:N)
  3. `worker_attendance` (1:N)
  4. `worker_document` (1:N)
  5. `worker_live_tracking` (1:N)
  6. `worker_registration_request` (1:1)
  7. `worker_schedule` (1:N)
  8. `worker_skill` (1:N)
- **Auto-generated TypeScript file (`backend/generated/prisma/models/worker.ts`):** `2,431` lines produced automatically by `npx prisma generate`.
  - Why so large? For TypeScript compile-time safety without runtime reflection, Prisma generates complete generic type permutations for `worker`: `WorkerMin/Max/CountAggregateOutputType`, `WorkerSelect`, `WorkerInclude`, `WorkerWhereInput`, `WorkerWhereUniqueInput`, `WorkerOrderByWithRelationInput`, nested `Create`/`Update`/`Upsert`/`ConnectOrCreate` inputs across all 8 related tables, `WorkerGetPayload`, and `WorkerDelegate`.
  - Lines `1–10` confirm `/* This file exports the worker model and its related types. */` — it contains **zero handwritten business logic**.

### Support for S2 Database Requirements & Actual Handwritten Callers
- **S2 Requirements Supported:** Normalized many-to-one enterprise ownership, unique skills (`@@id([worker_id, skill_name])`), daily attendance uniqueness (`@@unique([worker_id, attendance_date])`), shift scheduling, KYC document traceability, onboarding audit trail, booking assignments, and live tracking rows (`onDelete: Cascade`).
- **Actual Handwritten Logic Using These Relations:**
  - `backend/src/services/candidate.service.ts` (E3): Queries `worker` with `worker_skill`, `worker_schedule`, `worker_attendance`, and `assignment` to perform Linear Search, eligibility checks, IST shift scanning, active workload grouping, and Quick Sort.
  - `backend/src/services/assignment.service.ts` (E4): Locks `booking` and `worker` with `FOR UPDATE`, re-checks ownership/active/verified status and overlapping `assignment` rows, and persists assignments atomically.
  - `backend/src/routes/ownerWorkers.routes.ts`, `backend/src/routes/worker.routes.ts`, `backend/src/routes/admin.routes.ts`: Workforce listing, attendance, 6-worker cap enforcement, KYC documents, credential activation, job transitions, and GPS tracking.
