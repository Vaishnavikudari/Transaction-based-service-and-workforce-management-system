-- CreateSchema
CREATE SCHEMA IF NOT EXISTS "public";

-- CreateEnum
CREATE TYPE "attendance_status_enum" AS ENUM ('Present', 'Absent', 'On_Leave', 'Inactive');

-- CreateEnum
CREATE TYPE "booking_status_enum" AS ENUM ('Pending', 'Assigned', 'In-Progress', 'Completed', 'Cancelled');

-- CreateEnum
CREATE TYPE "doc_status_enum" AS ENUM ('Pending', 'Verified', 'Rejected');

-- CreateEnum
CREATE TYPE "doc_type_enum" AS ENUM ('Aadhaar_KYC', 'Trade_License', 'Police_Clearance');

-- CreateEnum
CREATE TYPE "payment_status_enum" AS ENUM ('Pending', 'Held in Escrow', 'Completed', 'Refunded');

-- CreateEnum
CREATE TYPE "request_status_enum" AS ENUM ('Pending', 'Approved', 'Rejected');

-- CreateEnum
CREATE TYPE "tracking_status_enum" AS ENUM ('En_Route', 'On_Site', 'Completed', 'Standby');

-- CreateEnum
CREATE TYPE "work_status_enum" AS ENUM ('Scheduled', 'In-Progress', 'Completed');

-- CreateEnum
CREATE TYPE "worker_domain_enum" AS ENUM ('Electrician', 'Technician', 'Plumber');

-- CreateTable
CREATE TABLE "admin" (
    "admin_id" VARCHAR(20) NOT NULL,
    "name" VARCHAR(100) NOT NULL,
    "email" VARCHAR(100) NOT NULL,
    "password_hash" VARCHAR(255) NOT NULL,

    CONSTRAINT "admin_pkey" PRIMARY KEY ("admin_id")
);

-- CreateTable
CREATE TABLE "assignment" (
    "assignment_id" VARCHAR(20) NOT NULL,
    "booking_id" VARCHAR(20) NOT NULL,
    "worker_id" VARCHAR(20) NOT NULL,
    "assigned_at" TIMESTAMP(6) DEFAULT CURRENT_TIMESTAMP,
    "work_status" "work_status_enum" DEFAULT 'Scheduled',

    CONSTRAINT "assignment_pkey" PRIMARY KEY ("assignment_id")
);

-- CreateTable
CREATE TABLE "booking" (
    "booking_id" VARCHAR(20) NOT NULL,
    "customer_id" VARCHAR(20) NOT NULL,
    "owner_id" VARCHAR(20) NOT NULL,
    "service_id" VARCHAR(20) NOT NULL,
    "slot_start" TIMESTAMP(6) NOT NULL,
    "slot_end" TIMESTAMP(6) NOT NULL,
    "status" "booking_status_enum" DEFAULT 'Pending',
    "created_at" TIMESTAMP(6) DEFAULT CURRENT_TIMESTAMP,
    "custom_description" TEXT,

    CONSTRAINT "booking_pkey" PRIMARY KEY ("booking_id")
);

-- CreateTable
CREATE TABLE "customer" (
    "customer_id" VARCHAR(20) NOT NULL,
    "name" VARCHAR(100) NOT NULL,
    "email" VARCHAR(100) NOT NULL,
    "phone" VARCHAR(20) NOT NULL,
    "address" VARCHAR(255) NOT NULL,
    "password_hash" VARCHAR(255),

    CONSTRAINT "customer_pkey" PRIMARY KEY ("customer_id")
);

-- CreateTable
CREATE TABLE "payment" (
    "payment_id" VARCHAR(20) NOT NULL,
    "booking_id" VARCHAR(20) NOT NULL,
    "amount" DECIMAL(10,2) NOT NULL,
    "method" VARCHAR(30) NOT NULL,
    "payment_status" "payment_status_enum" DEFAULT 'Completed',
    "created_at" TIMESTAMP(6) DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "payment_pkey" PRIMARY KEY ("payment_id")
);

-- CreateTable
CREATE TABLE "review" (
    "review_id" VARCHAR(20) NOT NULL,
    "booking_id" VARCHAR(20) NOT NULL,
    "rating" DECIMAL(2,1) NOT NULL,
    "comment" TEXT,
    "created_at" TIMESTAMP(6) DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "review_pkey" PRIMARY KEY ("review_id")
);

-- CreateTable
CREATE TABLE "service" (
    "service_id" VARCHAR(20) NOT NULL,
    "owner_id" VARCHAR(20) NOT NULL,
    "service_category" "worker_domain_enum" NOT NULL,
    "service_name" VARCHAR(150) NOT NULL,
    "description" TEXT,
    "price" DECIMAL(10,2) NOT NULL,
    "duration_min" INTEGER NOT NULL,

    CONSTRAINT "service_pkey" PRIMARY KEY ("service_id")
);

-- CreateTable
CREATE TABLE "service_owner" (
    "owner_id" VARCHAR(20) NOT NULL,
    "admin_id" VARCHAR(20) NOT NULL,
    "business_name" VARCHAR(150) NOT NULL,
    "email" VARCHAR(100) NOT NULL,
    "phone" VARCHAR(20) NOT NULL,
    "operating_area" VARCHAR(150) NOT NULL,
    "is_verified" BOOLEAN DEFAULT false,

    CONSTRAINT "service_owner_pkey" PRIMARY KEY ("owner_id")
);

-- CreateTable
CREATE TABLE "worker" (
    "worker_id" VARCHAR(20) NOT NULL,
    "owner_id" VARCHAR(20) NOT NULL,
    "name" VARCHAR(100) NOT NULL,
    "phone" VARCHAR(20) NOT NULL,
    "worker_type" "worker_domain_enum" NOT NULL,
    "is_verified" BOOLEAN DEFAULT false,
    "is_active" BOOLEAN DEFAULT true,

    CONSTRAINT "worker_pkey" PRIMARY KEY ("worker_id")
);

-- CreateTable
CREATE TABLE "worker_schedule" (
    "schedule_id" VARCHAR(20) NOT NULL,
    "worker_id" VARCHAR(20) NOT NULL,
    "working_days" VARCHAR(50) NOT NULL DEFAULT 'Mon,Tue,Wed,Thu,Fri,Sat',
    "slot_start" TIME(6) NOT NULL,
    "slot_end" TIME(6) NOT NULL,
    "break_duration_minutes" INTEGER NOT NULL DEFAULT 30,
    "availability" VARCHAR(30) DEFAULT 'Available',

    CONSTRAINT "worker_schedule_pkey" PRIMARY KEY ("schedule_id")
);

-- CreateTable
CREATE TABLE "worker_skill" (
    "worker_id" VARCHAR(20) NOT NULL,
    "skill_name" VARCHAR(100) NOT NULL,

    CONSTRAINT "worker_skill_pkey" PRIMARY KEY ("worker_id","skill_name")
);

-- CreateTable
CREATE TABLE "worker_attendance" (
    "attendance_id" VARCHAR(20) NOT NULL,
    "worker_id" VARCHAR(20) NOT NULL,
    "attendance_date" DATE NOT NULL,
    "check_in_time" TIME(6),
    "check_out_time" TIME(6),
    "status" "attendance_status_enum" NOT NULL,
    "check_in" TIME(6),
    "check_out" TIME(6),

    CONSTRAINT "worker_attendance_pkey" PRIMARY KEY ("attendance_id")
);

-- CreateTable
CREATE TABLE "worker_document" (
    "document_id" VARCHAR(20) NOT NULL,
    "request_id" VARCHAR(20) NOT NULL,
    "worker_id" VARCHAR(20),
    "document_type" "doc_type_enum" NOT NULL,
    "document_number" VARCHAR(50) NOT NULL,
    "file_url" VARCHAR(255) NOT NULL,
    "verification_status" "doc_status_enum" DEFAULT 'Pending',
    "uploaded_at" TIMESTAMP(6) DEFAULT CURRENT_TIMESTAMP,
    "doc_type" VARCHAR(100),
    "file_name" VARCHAR(255),
    "status" VARCHAR(30),
    "submitted_at" TIMESTAMP(6) DEFAULT CURRENT_TIMESTAMP,
    "admin_remarks" TEXT,

    CONSTRAINT "worker_document_pkey" PRIMARY KEY ("document_id")
);

-- CreateTable
CREATE TABLE "worker_live_tracking" (
    "tracking_id" VARCHAR(20) NOT NULL,
    "assignment_id" VARCHAR(20) NOT NULL,
    "worker_id" VARCHAR(20) NOT NULL,
    "current_lat" DECIMAL(10,8) NOT NULL,
    "current_lng" DECIMAL(11,8) NOT NULL,
    "tracking_status" "tracking_status_enum" NOT NULL,
    "last_updated" TIMESTAMP(6) DEFAULT CURRENT_TIMESTAMP,
    "booking_id" VARCHAR(20),
    "latitude" DECIMAL(10,8),
    "longitude" DECIMAL(11,8),
    "is_active" BOOLEAN DEFAULT true,
    "updated_at" TIMESTAMP(6) DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "worker_live_tracking_pkey" PRIMARY KEY ("tracking_id")
);

-- CreateTable
CREATE TABLE "worker_registration_request" (
    "request_id" VARCHAR(20) NOT NULL,
    "owner_id" VARCHAR(20) NOT NULL,
    "admin_id" VARCHAR(20) NOT NULL,
    "worker_id" VARCHAR(20),
    "applicant_name" VARCHAR(100) NOT NULL,
    "applicant_phone" VARCHAR(20) NOT NULL,
    "proposed_worker_type" "worker_domain_enum" NOT NULL,
    "status" "request_status_enum" DEFAULT 'Pending',
    "remarks" VARCHAR(255),
    "submitted_at" TIMESTAMP(6) DEFAULT CURRENT_TIMESTAMP,
    "reviewed_at" TIMESTAMP(6),
    "worker_name" VARCHAR(100),
    "phone" VARCHAR(20),
    "address" VARCHAR(255),
    "skills" TEXT[],
    "start_time" TIME(6),
    "end_time" TIME(6),
    "working_hours" INTEGER,
    "notes" TEXT,

    CONSTRAINT "worker_registration_request_pkey" PRIMARY KEY ("request_id")
);

-- CreateIndex
CREATE UNIQUE INDEX "admin_email_key" ON "admin"("email");

-- CreateIndex
CREATE UNIQUE INDEX "assignment_booking_id_key" ON "assignment"("booking_id");

-- CreateIndex
CREATE UNIQUE INDEX "customer_email_key" ON "customer"("email");

-- CreateIndex
CREATE UNIQUE INDEX "payment_booking_id_key" ON "payment"("booking_id");

-- CreateIndex
CREATE UNIQUE INDEX "review_booking_id_key" ON "review"("booking_id");

-- CreateIndex
CREATE UNIQUE INDEX "service_owner_email_key" ON "service_owner"("email");

-- CreateIndex
CREATE UNIQUE INDEX "worker_attendance_worker_id_attendance_date_key" ON "worker_attendance"("worker_id", "attendance_date");

-- CreateIndex
CREATE UNIQUE INDEX "worker_live_tracking_assignment_id_key" ON "worker_live_tracking"("assignment_id");

-- CreateIndex
CREATE UNIQUE INDEX "worker_registration_request_worker_id_key" ON "worker_registration_request"("worker_id");

-- AddForeignKey
ALTER TABLE "assignment" ADD CONSTRAINT "assignment_booking_id_fkey" FOREIGN KEY ("booking_id") REFERENCES "booking"("booking_id") ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "assignment" ADD CONSTRAINT "assignment_worker_id_fkey" FOREIGN KEY ("worker_id") REFERENCES "worker"("worker_id") ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "booking" ADD CONSTRAINT "booking_customer_id_fkey" FOREIGN KEY ("customer_id") REFERENCES "customer"("customer_id") ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "booking" ADD CONSTRAINT "booking_owner_id_fkey" FOREIGN KEY ("owner_id") REFERENCES "service_owner"("owner_id") ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "booking" ADD CONSTRAINT "booking_service_id_fkey" FOREIGN KEY ("service_id") REFERENCES "service"("service_id") ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "payment" ADD CONSTRAINT "payment_booking_id_fkey" FOREIGN KEY ("booking_id") REFERENCES "booking"("booking_id") ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "review" ADD CONSTRAINT "review_booking_id_fkey" FOREIGN KEY ("booking_id") REFERENCES "booking"("booking_id") ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "service" ADD CONSTRAINT "service_owner_id_fkey" FOREIGN KEY ("owner_id") REFERENCES "service_owner"("owner_id") ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "service_owner" ADD CONSTRAINT "service_owner_admin_id_fkey" FOREIGN KEY ("admin_id") REFERENCES "admin"("admin_id") ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "worker" ADD CONSTRAINT "worker_owner_id_fkey" FOREIGN KEY ("owner_id") REFERENCES "service_owner"("owner_id") ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "worker_schedule" ADD CONSTRAINT "worker_schedule_worker_id_fkey" FOREIGN KEY ("worker_id") REFERENCES "worker"("worker_id") ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "worker_skill" ADD CONSTRAINT "worker_skill_worker_id_fkey" FOREIGN KEY ("worker_id") REFERENCES "worker"("worker_id") ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "worker_attendance" ADD CONSTRAINT "worker_attendance_worker_id_fkey" FOREIGN KEY ("worker_id") REFERENCES "worker"("worker_id") ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "worker_document" ADD CONSTRAINT "worker_document_request_id_fkey" FOREIGN KEY ("request_id") REFERENCES "worker_registration_request"("request_id") ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "worker_document" ADD CONSTRAINT "worker_document_worker_id_fkey" FOREIGN KEY ("worker_id") REFERENCES "worker"("worker_id") ON DELETE SET NULL ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "worker_live_tracking" ADD CONSTRAINT "worker_live_tracking_assignment_id_fkey" FOREIGN KEY ("assignment_id") REFERENCES "assignment"("assignment_id") ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "worker_live_tracking" ADD CONSTRAINT "worker_live_tracking_worker_id_fkey" FOREIGN KEY ("worker_id") REFERENCES "worker"("worker_id") ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "worker_registration_request" ADD CONSTRAINT "worker_registration_request_admin_id_fkey" FOREIGN KEY ("admin_id") REFERENCES "admin"("admin_id") ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "worker_registration_request" ADD CONSTRAINT "worker_registration_request_owner_id_fkey" FOREIGN KEY ("owner_id") REFERENCES "service_owner"("owner_id") ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "worker_registration_request" ADD CONSTRAINT "worker_registration_request_worker_id_fkey" FOREIGN KEY ("worker_id") REFERENCES "worker"("worker_id") ON DELETE SET NULL ON UPDATE NO ACTION;

ALTER TABLE "review" ADD CONSTRAINT "review_rating_check" CHECK (rating >= 1.0 AND rating <= 5.0);
