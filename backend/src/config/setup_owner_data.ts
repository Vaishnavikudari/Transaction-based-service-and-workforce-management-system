import { pool } from './prisma';

export async function setupServiceOwnerData() {
  try {
    // 1. Create helper tables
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

    // Check if attendance data already seeded
    const attCount = await pool.query('SELECT COUNT(*) FROM worker_attendance');
    if (parseInt(attCount.rows[0].count) === 0) {
      console.log('Seeding initial attendance records...');
      const workersRes = await pool.query('SELECT worker_id, owner_id FROM worker WHERE is_active = true');
      const today = new Date().toISOString().split('T')[0];

      let attIdx = 1;
      for (const w of workersRes.rows) {
        // Assign diverse statuses
        const statuses = ['Present', 'In Progress', 'Present', 'Absent', 'Not Marked'];
        const status = statuses[attIdx % statuses.length];
        const checkIn = (status === 'Present' || status === 'In Progress') ? '08:55:00' : null;
        const checkOut = status === 'Present' ? '17:05:00' : null;

        await pool.query(`
          INSERT INTO worker_attendance (attendance_id, worker_id, attendance_date, status, check_in, check_out)
          VALUES ($1, $2, $3, $4, $5, $6)
          ON CONFLICT (attendance_id) DO NOTHING
        `, [`ATT-${String(attIdx).padStart(3, '0')}`, w.worker_id, today, status, checkIn, checkOut]);

        attIdx++;
      }
      console.log(`Seeded ${attIdx - 1} attendance records.`);
    }

    // Check if registration requests exist
    const reqCount = await pool.query('SELECT COUNT(*) FROM worker_registration_request');
    if (parseInt(reqCount.rows[0].count) === 0) {
      await pool.query(`
        INSERT INTO worker_registration_request (request_id, owner_id, worker_name, phone, address, skills, start_time, end_time, working_hours, notes, status, submitted_at)
        VALUES 
        ('WRQ-101', 'SO-101', 'Mahesh Patil', '+91 98450 77112', 'Plot 45, Shirur Park, Vidyanagar, Hubballi', ARRAY['Industrial Wiring', 'Panel Board Assembly'], '09:00:00', '17:00:00', 8, 'Certified Diploma in Electrical with 4 years industrial plant experience.', 'Pending Approval', CURRENT_TIMESTAMP - INTERVAL '1 day'),
        ('WRQ-102', 'SO-101', 'Suresh Hosamani', '+91 97412 33445', 'Near Railway Workshop, Bhavani Nagar, Hubballi', ARRAY['Inverter Repair', 'Battery Testing'], '10:00:00', '18:00:00', 8, 'Ex-Microtek certified technician.', 'Approved', CURRENT_TIMESTAMP - INTERVAL '3 days')
        ON CONFLICT (request_id) DO NOTHING;
      `);
      console.log('Seeded worker registration requests.');
    }

    // Check if worker documents exist
    const docCount = await pool.query('SELECT COUNT(*) FROM worker_document');
    if (parseInt(docCount.rows[0].count) === 0) {
      await pool.query(`
        INSERT INTO worker_document (document_id, worker_id, doc_type, file_name, file_url, status, admin_remarks, submitted_at)
        VALUES
        ('DOC-201', 'WK-201', 'Government Electrical Wireman License Class-1', 'santosh_wireman_license.pdf', '/uploads/docs/santosh_wireman_license.pdf', 'Verified', 'Official CEIG Karnataka license verified valid up to 2028.', CURRENT_TIMESTAMP - INTERVAL '10 days'),
        ('DOC-202', 'WK-202', 'Aadhaar Identification & Address KYC', 'ravi_aadhaar_kyc.pdf', '/uploads/docs/ravi_aadhaar_kyc.pdf', 'Verified', 'Aadhaar QR offline verification passed.', CURRENT_TIMESTAMP - INTERVAL '8 days'),
        ('DOC-203', 'WK-203', 'Trade Apprenticeship Certificate', 'kiran_trade_cert.pdf', '/uploads/docs/kiran_trade_cert.pdf', 'Pending Verification', 'Under scrutiny by Hubballi district verification desk.', CURRENT_TIMESTAMP - INTERVAL '2 days'),
        ('DOC-204', 'WK-204', 'Police Clearance & Character Certificate', 'prakash_police_clearance.pdf', '/uploads/docs/prakash_police_clearance.pdf', 'Rejected', 'Certificate expired. Please upload current clearance issued within last 6 months.', CURRENT_TIMESTAMP - INTERVAL '5 days')
        ON CONFLICT (document_id) DO NOTHING;
      `);
      console.log('Seeded worker documents.');
    }

    // Check if pending customer requests exist for SO-101 so customer requests tab has active pending requests to assign
    const pendingBooking = await pool.query("SELECT COUNT(*) FROM booking WHERE owner_id = 'SO-101' AND status = 'Pending'");
    if (parseInt(pendingBooking.rows[0].count) === 0) {
      await pool.query(`
        INSERT INTO booking (booking_id, customer_id, owner_id, service_id, slot_start, slot_end, status, created_at)
        VALUES 
        ('BK-806', 'CUST-501', 'SO-101', 'SRV-301', CURRENT_TIMESTAMP + INTERVAL '2 hours', CURRENT_TIMESTAMP + INTERVAL '3 hours', 'Pending', CURRENT_TIMESTAMP - INTERVAL '30 minutes'),
        ('BK-807', 'CUST-502', 'SO-101', 'SRV-303', CURRENT_TIMESTAMP + INTERVAL '4 hours', CURRENT_TIMESTAMP + INTERVAL '5 hours', 'Pending', CURRENT_TIMESTAMP - INTERVAL '1 hour')
        ON CONFLICT (booking_id) DO NOTHING;
      `);
      console.log('Seeded pending bookings for SO-101.');
    }

    // Check if payments exist for today/current month
    const payToday = await pool.query("SELECT COUNT(*) FROM payment WHERE created_at >= CURRENT_DATE");
    if (parseInt(payToday.rows[0].count) === 0) {
      await pool.query(`
        INSERT INTO payment (payment_id, booking_id, amount, method, payment_status, created_at)
        VALUES 
        ('PAY-704', 'BK-805', 249.00, 'UPI / PhonePe', 'Completed', CURRENT_TIMESTAMP - INTERVAL '2 hours')
        ON CONFLICT (payment_id) DO NOTHING;
      `);
      console.log('Seeded recent payments.');
    }

  } catch (err) {
    console.error("Error setting up Service Owner data:", err);
  }
}
