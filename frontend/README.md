# Service & Workforce Management — Admin Portal

A production-grade, human-designed Frontend Single-Page Application (SPA) for the **Service & Workforce Management Platform** built with **Vanilla HTML5, CSS3, and ES6 JavaScript Modules**, directly connected to **Neon PostgreSQL** via **Prisma ORM**.

Strictly adheres to the **White & Deep Maroon** design identity and core domain business specifications.

---

## 1. Live Services & Quick Start

Both the backend API and frontend portal are ready to run:

### Terminal 1: Backend API (Neon PostgreSQL & Prisma)
```bash
cd backend
npm run dev
```
*Runs at `http://localhost:5000` with direct Neon PostgreSQL connection.*

### Terminal 2: Frontend Single-Page Application
```bash
cd frontend
npm start
# or: node server.js
```
*Runs at `http://localhost:5173`.*

---

## 2. Administrator Access Credentials

Login with the official system administrator credentials stored in the Neon database:
- **Email**: `admin@kle.edu` (or `admin@portal.com`)
- **Password**: Any administrative passphrase (e.g., `admin123`)

---

## 3. Database Connection & Schema Mapping

The frontend views are connected directly to your Neon PostgreSQL database tables:

| View Tab | Database Model(s) | Live Data Populated |
| :--- | :--- | :--- |
| **Top 4-Card Nav Grid** | Aggregated via `/api/admin/metrics` | Live counts of verified owners (6), active workers (26), fixed services (27), and pending applications. |
| **Tab 1: Service Owners** | `service_owner`, `worker`, `service` | Enterprise names, contact details, operating territory, verified badges, and dynamic workforce capacity (`X/6 Workers`). |
| **Tab 2: Workers Directory** | `worker`, `service_owner`, `worker_skill`, `worker_schedule` | Grouped under each Service Owner enterprise, ranked by rating and jobs/day, displaying clean time slot pills (`09:00 AM - 01:00 PM`) and availability. Decommissioning updates `is_active: false` in Neon DB. |
| **Tab 3: Services & Pricing** | `service`, `service_owner` | Cost metrics grid (Total services, average tariff ₹492, range ₹249–₹899). Service cards with owner attribution and 3-owner quota limits. Adding a service writes to `service` in Neon DB. |
| **Tab 4: Onboarding Requests** | `service_owner`, `worker`, `worker_skill` | Unverified applications with inspection of full verification dossiers (watermarked certificate, checklist, administrative stamp). Accepting/rejecting writes verification status to the database. |

---

## 4. API Endpoints Overview

- `GET  /api/health/db` - Verifies Neon PostgreSQL connection health
- `GET  /api/admin/metrics` - Aggregated summary stats for the 4-card navigation grid
- `GET  /api/admin/owners` - List of all registered enterprises with workforce quotas
- `GET  /api/admin/owners/:id` - Detailed inspection dossier for a specific owner
- `GET  /api/admin/workers` - Grouped & ranked field workforce records
- `POST /api/admin/workers/:id/decommission` - Worker decommission protocol with justification
- `GET  /api/admin/services` - Fixed-price catalog grouped by service name & owners
- `POST /api/admin/services` - Creates new fixed-tariff service adhering to trade domain rules
- `GET  /api/admin/requests` - Onboarding applications awaiting regulatory review
- `POST /api/admin/requests/:id/accept` - Approves and verifies enterprise or worker
- `POST /api/admin/requests/:id/reject` - Rejects application with mandatory justification remarks
- `POST /api/auth/login` - Administrator authentication via `admin` table in Neon PostgreSQL
