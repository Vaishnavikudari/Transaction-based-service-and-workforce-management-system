import { pool } from './prisma';
export async function initServiceOwnerTables() {
  try {
    await pool.query(`
      CREATE TABLE IF NOT EXISTS worker_attendance (
        attendance_id VARCHAR(30) PRIMARY KEY,
        worker_id VARCHAR(20) REFERENCES worker(worker_id) ON DELETE CASCADE,
        attendance_date DATE NOT NULL,
        status VARCHAR(20) NOT NULL DEFAULT 'Present',
        check_in TIME,
        check_out TIME,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      );

      CREATE TABLE IF NOT EXISTS worker_registration_request (
        request_id VARCHAR(30) PRIMARY KEY,
        owner_id VARCHAR(20) REFERENCES service_owner(owner_id) ON DELETE CASCADE,
        worker_name VARCHAR(100) NOT NULL,
        phone VARCHAR(20) NOT NULL,
        address VARCHAR(255) NOT NULL,
        skills TEXT[] NOT NULL,
        start_time TIME NOT NULL,
        end_time TIME NOT NULL,
        working_hours INT NOT NULL,
        notes TEXT,
        status VARCHAR(30) NOT NULL DEFAULT 'Pending Approval',
        submitted_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        reviewed_at TIMESTAMP
      );

      CREATE TABLE IF NOT EXISTS worker_document (
        document_id VARCHAR(30) PRIMARY KEY,
        worker_id VARCHAR(20) REFERENCES worker(worker_id) ON DELETE CASCADE,
        doc_type VARCHAR(100) NOT NULL,
        file_name VARCHAR(255),
        file_url TEXT,
        status VARCHAR(30) NOT NULL DEFAULT 'Pending Verification',
        admin_remarks TEXT,
        submitted_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      );
    `);
    console.log("Service Owner extension tables verified/created successfully.");
  } catch (err) {
    console.error("Error creating Service Owner tables:", err);
  }
}
