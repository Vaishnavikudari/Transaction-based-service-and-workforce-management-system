
CREATE TABLE "auth_credential" (
    "credential_id" VARCHAR(36) NOT NULL,
    "role" VARCHAR(20) NOT NULL,
    "user_id" VARCHAR(20) NOT NULL,
    "password_hash" VARCHAR(255) NOT NULL,
    "created_at" TIMESTAMP(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(6) NOT NULL,

    CONSTRAINT "auth_credential_pkey" PRIMARY KEY ("credential_id")
);

CREATE UNIQUE INDEX "auth_credential_role_user_id_key"
ON "auth_credential"("role", "user_id");