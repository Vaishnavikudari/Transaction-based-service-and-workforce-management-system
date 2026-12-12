-- ====================================================================
-- MIGRATION: 20261125230000_add_performance_indexes
-- Phase 2 E2: Database & Transaction Management
-- Purpose: Support high-frequency queries and range overlap checks
-- ====================================================================

-- 1. Index on booking for owner overlap and schedule range queries
CREATE INDEX IF NOT EXISTS "idx_booking_owner_slots_status"
ON "booking" ("owner_id", "slot_start", "slot_end", "status");

-- 2. Index on booking for customer overlap and booking history
CREATE INDEX IF NOT EXISTS "idx_booking_customer_slots_status"
ON "booking" ("customer_id", "slot_start", "slot_end", "status");

-- 3. Index on assignment for worker lookup and workload queries
CREATE INDEX IF NOT EXISTS "idx_assignment_worker_status"
ON "assignment" ("worker_id", "work_status");

-- 4. Index on service for owner service queries
CREATE INDEX IF NOT EXISTS "idx_service_owner_category"
ON "service" ("owner_id", "service_category");

-- 5. Index on worker for owner fleet queries
CREATE INDEX IF NOT EXISTS "idx_worker_owner_status"
ON "worker" ("owner_id", "is_active", "is_verified");
