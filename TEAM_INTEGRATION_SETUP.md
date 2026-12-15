# Team Integration Setup & Runbook

Follow these instructions to configure, migrate, run, and test the integrated 4-engine application locally on the `integration` branch.

---

## 1. Prerequisites
- **Node.js** v20+ (tested on Node v24.15.0)
- **PostgreSQL 16–18** running locally for development/testing (or a Neon connection string for shared staging)
- **Git**

---

## 2. Installation

From the repository root:

```bash
cd backend
npm install
```

> `npm install` triggers `postinstall` (`prisma generate`), which generates the Prisma Client into `backend/generated/prisma` cleanly even before `.env` is configured.

---

## 3. Environment Setup

Create `backend/.env` from `backend/.env.example` (never commit `.env` or `.env.*`):

```env
DATABASE_URL="postgresql://<db_user>:<db_password>@127.0.0.1:5432/<your_db_name>"
DIRECT_URL="postgresql://<db_user>:<db_password>@127.0.0.1:5432/<your_db_name>"
JWT_SECRET="<random_secret_string_at_least_32_characters_long>"
PORT=5000
FRONTEND_URL="http://localhost:5173"
```

> **Security Requirement:** `backend/src/utils/jwt.ts` enforces that `JWT_SECRET` is set and at least **32 characters** long; startup/token signing fails fast otherwise.

For isolated automated testing, configure an **isolated test database** (for example `swms_e2_test` with `TEST_DB_NAME` containing `"test"` — runtime suites actively refuse to execute against non-local or non-`test` databases):

```env
# backend/.env.test (ignored by Git)
TEST_DB_USER=postgres
TEST_DB_PASSWORD=<local_postgres_password>
TEST_DB_HOST=127.0.0.1
TEST_DB_PORT=5432
TEST_DB_NAME=swms_e2_test
```

---

## 4. Database Migrations & Prisma Generation

Apply all 5 integrated migrations safely (do **not** use `prisma migrate reset` on databases containing real data):

```bash
cd backend
npx prisma migrate deploy
npx prisma migrate status
npx prisma validate
npx prisma generate
```

---

## 5. Starting the Servers

### Terminal 1 — Backend API + Socket.IO Server (Port `5000`)
```bash
cd backend
npm run dev
# Health check: GET http://localhost:5000/api/health/db
```

### Terminal 2 — Frontend Portal Server (Port `5173`)
```bash
cd frontend
node server.js
```

Open in your browser:
- Landing Page: `http://localhost:5173/`
- Admin Portal: `http://localhost:5173/admin/`
- Customer Portal: `http://localhost:5173/customer/`
- Service Owner Portal: `http://localhost:5173/service_owner/`
- Worker Portal: `http://localhost:5173/workers/`

*(If your local accounts were provisioned without bcrypt credentials yet, run `npx tsx src/scripts/provision_admin_password.ts` or `npx tsx src/scripts/provision_owner_password.ts`, or configure credentials via the Admin Portal.)*

---

## 6. Running Automated Tests

Ensure `DATABASE_URL` and `DIRECT_URL` point ONLY to your local isolated test database (e.g., `swms_e2_test`) and `JWT_SECRET` has 32+ characters before running PG integration/concurrency suites.

```bash
cd backend

# 1. Type check & Prisma validation
npx prisma validate
npx tsc --noEmit

# 2. Engine 3 Vitest unit & API suites (44 tests)
npm test

# 3. Engine 1 & Engine 2 suites
npx tsx src/test_phase1.ts
npx tsx src/test_onboarding_auth_e2.ts
npx tsx src/test_booking_e2.ts
npx tsx src/test_phase2_e2.ts
npx tsx src/test_completion_e2.ts
npx tsx src/test_real_integration_e2.ts

# 4. Engine 4 concurrency, locking, tracking & team E2E suites
npx tsx src/tests/e4-phase1.test.ts
npx tsx src/tests/e4-phase2.test.ts
npx tsx src/tests/e4-phase3.test.ts
```
