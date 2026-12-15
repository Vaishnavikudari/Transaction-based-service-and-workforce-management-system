-- Non-destructive migration: add nullable password_hash for Service Owner authentication.
-- Preserves all existing service_owner records without assigning a universal default password.
ALTER TABLE "service_owner" ADD COLUMN IF NOT EXISTS "password_hash" VARCHAR(255);
