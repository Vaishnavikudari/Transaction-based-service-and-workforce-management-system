ALTER TABLE "auth_credential"
  ADD COLUMN IF NOT EXISTS "login_identifier" VARCHAR(150),
  ADD COLUMN IF NOT EXISTS "must_change_password" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS "password_updated_at" TIMESTAMP(6),
  ADD COLUMN IF NOT EXISTS "token_version" INTEGER NOT NULL DEFAULT 1;

CREATE UNIQUE INDEX IF NOT EXISTS "auth_credential_role_login_identifier_key"
  ON "auth_credential"("role", "login_identifier");

CREATE TABLE IF NOT EXISTS "audit_log" (
  "log_id" VARCHAR(36) NOT NULL,
  "actor_id" VARCHAR(36) NOT NULL,
  "actor_role" VARCHAR(20) NOT NULL,
  "action" VARCHAR(60) NOT NULL,
  "target_role" VARCHAR(20) NOT NULL,
  "target_id" VARCHAR(20) NOT NULL,
  "details" TEXT,
  "created_at" TIMESTAMP(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "audit_log_pkey" PRIMARY KEY ("log_id")
);

CREATE INDEX IF NOT EXISTS "audit_log_target_role_target_id_idx"
  ON "audit_log"("target_role", "target_id");

CREATE INDEX IF NOT EXISTS "audit_log_created_at_idx"
  ON "audit_log"("created_at");
