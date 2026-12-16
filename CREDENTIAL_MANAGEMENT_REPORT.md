# Credential Management & Security Implementation Report

**Branch:** `feature/frontend-auth-redesign`
**Objective:** Ensure every verified Service Owner and approved Worker has an individual database-backed login account, a CSPRNG temporary password provisioned on Admin approval or Admin password reset, mandatory strong-password creation on first use, session invalidation via `token_version`, and strict audit logging.

---

## 1. Database Schema & Migration Changes

### Schema Updates ([backend/prisma/schema.prisma](backend/prisma/schema.prisma))
1. **`auth_credential` extensions:**
   - `login_identifier String? @db.VarChar(150)`
   - `must_change_password Boolean @default(false)`
   - `password_updated_at DateTime? @db.Timestamp(6)`
   - `token_version Int @default(1)`
   - Composite unique index `@@unique([role, login_identifier])`
2. **New `audit_log` model:**
   - Fields: `log_id`, `actor_id`, `actor_role`, `action`, `target_role`, `target_id`, `details`, `created_at`
   - Indexed on `(target_role, target_id)` and `(created_at)`
3. **Migration Added:**
   - [backend/prisma/migrations/20261216100000_add_credential_lifecycle_and_audit/migration.sql](backend/prisma/migrations/20261216100000_add_credential_lifecycle_and_audit/migration.sql)
   - Uses `ADD COLUMN IF NOT EXISTS`, `CREATE TABLE IF NOT EXISTS`, and `CREATE INDEX IF NOT EXISTS` so existing production/shared records are preserved non-destructively.
   - Fresh deployment check (`prisma migrate deploy` + `prisma migrate status` across all 6 migrations on an isolated disposable database `swms_fresh_mig_test`) passed with exit `0`.
   - [backend/src/config/test_db.ts](backend/src/config/test_db.ts) updated (`provisionIsolatedSchemaIfNeeded`) to apply the new migration automatically in isolated test databases.

---

## 2. Backend Authentication, Policy & Provisioning Workflow

### Password Utilities ([backend/src/utils/password.ts](backend/src/utils/password.ts))
- **`generateSecureTemporaryPassword(length = 14)`:** Uses Node `crypto.randomInt` (CSPRNG) guaranteeing lowercase, uppercase, digits, and allowed special characters in shuffled order. Never generates shared/static passwords.
- **`validateStrongPassword(newPassword, confirmPassword, currentPassword)`:** Enforces:
  - Minimum `12` characters
  - At least 1 uppercase letter (`A-Z`), 1 lowercase letter (`a-z`), 1 digit (`0-9`), and 1 special character
  - Confirmation match (`newPassword === confirmPassword`)
  - Distinctness from temporary/current password (`newPassword !== currentPassword`)

### JWT & Middleware ([backend/src/utils/jwt.ts](backend/src/utils/jwt.ts), [backend/src/middleware/auth.middleware.ts](backend/src/middleware/auth.middleware.ts))
- `AuthPayload` optionally carries `tv` (`token_version`) and `pwd_change_only` (`30m` lifetime for restricted temporary-password sessions).
- Backward compatible with existing legacy/stateless unit-test tokens where `tv` is omitted.
- When `tv` or `pwd_change_only` is present:
  - Queries `auth_credential` for `token_version` and `must_change_password`.
  - Rejects stale/revoked tokens (`payload.tv !== credential.token_version`) with HTTP `401`.
  - Blocks access to any API endpoint other than `/change-password` when `must_change_password` or `pwd_change_only` is active, returning HTTP `403` with `{ code: "PASSWORD_CHANGE_REQUIRED" }`.

### Rate Limiting ([backend/src/middleware/rateLimit.middleware.ts](backend/src/middleware/rateLimit.middleware.ts))
- In-memory sliding-window limiter protecting authentication and Admin password-reset routes:
  - `authRateLimiter`: `25` requests per `60s` per route + IP + submitted login identifier.
  - `adminResetRateLimiter`: `30` requests per `60s` per route + Admin IP.

---

## 3. Role-Specific Lifecycle Details

### A. Service Owners ([backend/src/routes/owner.routes.ts](backend/src/routes/owner.routes.ts), [backend/src/routes/admin.routes.ts](backend/src/routes/admin.routes.ts))
1. **Registration:** `POST /api/owners/register` creates an unverified `service_owner` record (`is_verified: false`), stores optional initial `auth_credential` if requested securely or defers active credential creation until approval, and records an `audit_log` entry. Unverified owners cannot log in (`HTTP 403`).
2. **Admin Approval Provisioning:** `POST /api/admin/requests/:id/accept` (`REQ-O-*`) atomically marks `service_owner.is_verified = true`, generates a unique 14-char CSPRNG temporary password, hashes with bcrypt (`COST=10`), synchronizes both `service_owner.password_hash` and `auth_credential` (`must_change_password: true`, incremented `token_version`), logs `OWNER_PROVISIONED` in `audit_log`, and returns the plaintext `temporary_password` **once** in the Admin response payload.
3. **Login:** `POST /api/owners/login` accepts `identifier`, `name`, `business_name`, `email`, or `owner_id`. Matching by Registered Name triggers an explicit `HTTP 409` ambiguity error if multiple verified accounts share that name, preventing account confusion without weakening lookup. Verifies hash via `verifyPasswordWithLegacySupport`, issues a restricted `pwd_change_only` token when `must_change_password` is true, and never exposes hashes.
4. **Admin Reset:** `POST /api/admin/owners/:ownerId/reset-password` requires Admin JWT, generates a fresh unique 14-char CSPRNG temporary password, atomically updates `auth_credential` and `service_owner.password_hash`, increments `token_version` (invalidating all prior passwords and active JWTs), sets `must_change_password: true`, logs `OWNER_PASSWORD_RESET`, and returns the temporary password once.
5. **Mandatory / Self Change:** `POST /api/owners/change-password` authenticates the Owner via JWT, verifies current/temporary password, validates against the 12+ character policy, atomically updates both `auth_credential` and `service_owner.password_hash`, clears `must_change_password`, increments `token_version`, logs `OWNER_PASSWORD_CHANGED`, and returns a fresh full-access JWT.

### B. Workers ([backend/src/routes/worker.routes.ts](backend/src/routes/worker.routes.ts), [backend/src/routes/admin.routes.ts](backend/src/routes/admin.routes.ts))
1. **Approval Provisioning:** `POST /api/admin/requests/:id/accept` (`REQ-W-*` / `worker_registration_request`) atomically creates the `worker` record (`is_verified: true`, `is_active: true`), generates a unique 14-char CSPRNG temporary password, upserts `auth_credential` (`must_change_password: true`, `token_version`), logs `WORKER_PROVISIONED` in `audit_log`, and returns the plaintext `temporary_password` once.
2. **Login:** `POST /api/workers/login` requires **Registered Name / Phone / ID + verified Password** (ambiguity on duplicate names returns `HTTP 409`), enforces `worker.is_verified === true && worker.is_active === true`, validates bcrypt hash, issues `pwd_change_only` token if `must_change_password` is true, and attaches `tv`.
3. **Admin-Only Reset:** `POST /api/admin/workers/:workerId/reset-password` requires Admin JWT (Workers and Service Owners are blocked with `403`), invalidates old password and active JWTs via `token_version + 1`, sets `must_change_password: true`, logs `WORKER_PASSWORD_RESET`, and returns the new single-use temporary password once.
4. **Password Change:** `POST /api/workers/change-password` validates current password and strong policy, atomically updates `auth_credential`, clears `must_change_password`, increments `token_version`, logs `WORKER_PASSWORD_CHANGED`, and returns a fresh full-access JWT.

---

## 4. Security & Privacy Guarantees Verified

- Zero plain-text passwords stored in DB; zero `password_hash` values leaked in API responses or audit logs (verified via `credential_lifecycle.test.ts` and `audit_security_privacy.ts`).
- `auth_credential` and legacy `service_owner.password_hash` remain transactionally synchronized (`SEC-PWD-03`, `SEC-PWD-04` passed).
- Unauthenticated or non-Admin calls to reset endpoints fail with `HTTP 401` / `HTTP 403` (`SO-12`, `WRK-6` passed).
- Forgot-password UI intentionally prohibits unauthenticated self-service resets and directs users to contact the platform Administrator.
