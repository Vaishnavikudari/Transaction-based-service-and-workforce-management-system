# Transaction-Based Service & Workforce Management System

A full-stack, enterprise-grade platform connecting customers with verified local service owners, specialized technicians, electricians, and plumbers across Hubballi-Dharwad.

---

## 🏗️ Architecture & Portals

The platform is designed around 4 distinct portals:

1. **Admin Portal (`/admin/`)**:
   - Platform overview, analytics, and verification of service owners and workers.
   - Comprehensive audit logging and system health checks.

2. **Service Owner Portal (`/service_owner/`)**:
   - Fleet and worker management (max 6 workers per owner).
   - Time-slot-based attendance monitoring.
   - Incoming customer requests review and worker assignment.
   - Worker onboarding requests & verification document submissions.
   - Daily and monthly financial transaction summaries.

3. **Worker Portal (`/workers/`)**:
   - Real-time scheduled service assignments.
   - Customer location viewing and live GPS location streaming.
   - Service lifecycle tracking (`Assigned` → `In Progress` → `Completed`).
   - Dynamic UPI QR code presentation for direct owner payments.

4. **Customer Portal (`/customer/`)**:
   - Customer registration and login.
   - Service browsing by categories (Plumbing, Electrical, Technical).
   - Custom service requirements with voice dictation (Web Speech API).
   - Date and time-slot scheduling with real-time worker availability checks.
   - Service request submission and live tracking.
   - Post-completion 1–5 star ratings and reviews.

---

## 🛠️ Tech Stack

- **Backend**: Node.js, Express, TypeScript, Prisma ORM, Neon PostgreSQL.
- **Frontend**: Responsive Single-Page Application (SPA) with pure Vanilla JavaScript, modern CSS variables, responsive grids, and accessible dialogs.
- **Database**: PostgreSQL hosted on Neon Serverless Cloud.

---

## 🚀 Getting Started

### 1. Prerequisites
- Node.js (v18 or higher)
- npm

### 2. Backend Setup
```bash
cd backend
npm install
cp .env.example .env
# Update .env with your Neon PostgreSQL connection string and secrets
npm run dev
```
Backend runs on `http://localhost:5000`.

### 3. Frontend Setup
```bash
cd frontend
node server.js
```
Frontend runs on `http://localhost:5173`.

### 4. Portal URLs
- **Portal Hub (All 4 Portals)**: `http://localhost:5173/`
- **Customer Portal**: `http://localhost:5173/customer/`
- **Service Owner Portal**: `http://localhost:5173/service_owner/`
- **Worker Portal**: `http://localhost:5173/workers/`
- **Admin Portal**: `http://localhost:5173/admin/`

---

## 📁 Repository Structure

```
├── backend/
│   ├── prisma/             # Prisma schema & migrations
│   ├── src/
│   │   ├── config/         # Prisma & DB pool configuration
│   │   ├── routes/         # Admin, Owner, Worker, Customer API routes
│   │   ├── app.ts          # Express application setup
│   │   └── server.ts       # Server listener
│   ├── package.json
│   └── .env.example
├── frontend/
│   ├── admin/              # Admin Portal views, components & styles
│   ├── service_owner/      # Service Owner Portal views & logic
│   ├── workers/            # Worker Portal views & live tracking
│   ├── customer/           # Customer Portal views & voice dictation
│   ├── server.js           # Multi-portal Node.js server
│   └── index.html          # Portal navigation hub
├── database/               # SQL schema definitions & seed scripts
└── postman/                # Postman API collections & environments
```
