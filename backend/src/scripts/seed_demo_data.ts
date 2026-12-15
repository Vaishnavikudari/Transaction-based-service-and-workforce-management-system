/**
 * Idempotent Hubballi-Dharwad Enterprise Demo Seed Script
 *
 * Usage:
 *   $env:DEMO_OWNER_PASSWORD="..."
 *   $env:DEMO_CUSTOMER_PASSWORD="..."
 *   npx tsx src/scripts/seed_demo_data.ts
 *
 * Non-destructive: uses upsert / createMany(skipDuplicates) so existing records are preserved.
 */
import dotenv from "dotenv";
import path from "path";
import bcrypt from "bcrypt";

dotenv.config({ path: path.resolve(process.cwd(), ".env") });

import { prisma } from "../config/prisma";

async function main() {
  const ownerPassword = process.env.DEMO_OWNER_PASSWORD;
  const customerPassword = process.env.DEMO_CUSTOMER_PASSWORD;

  if (!ownerPassword || ownerPassword.length < 8) {
    throw new Error("DEMO_OWNER_PASSWORD env var must be set (min 8 chars).");
  }
  if (!customerPassword || customerPassword.length < 8) {
    throw new Error("DEMO_CUSTOMER_PASSWORD env var must be set (min 8 chars).");
  }

  const admin = await prisma.admin.findFirst({ orderBy: { admin_id: "asc" } });
  if (!admin) {
    throw new Error("No admin record found. Provision an admin first.");
  }

  const ownerHash = await bcrypt.hash(ownerPassword, 12);
  const customerHash = await bcrypt.hash(customerPassword, 12);

  // 1. Service Owners (SO-101 .. SO-106)
  const owners = [
    {
      owner_id: "SO-101",
      business_name: "Apex Electrical & Engineering Solutions",
      email: "apex.electrical@hubballi.in",
      phone: "+91 98450 11201",
      operating_area: "Vidyanagar & Unkal, Hubballi",
      is_verified: true
    },
    {
      owner_id: "SO-102",
      business_name: "QuickFix Electro-Tech Care",
      email: "quickfix.tech@hubballi.in",
      phone: "+91 98450 11202",
      operating_area: "Gokul Road & Bhavani Nagar, Hubballi",
      is_verified: true
    },
    {
      owner_id: "SO-103",
      business_name: "MasterFlow Plumbing & Sanitary Systems",
      email: "masterflow@dharwad.in",
      phone: "+91 98450 11203",
      operating_area: "Dharwad Central & CBT Area",
      is_verified: true
    },
    {
      owner_id: "SO-104",
      business_name: "AquaPure Pipe & Sanitary Works",
      email: "aquapure@hubballi.in",
      phone: "+91 98450 11204",
      operating_area: "Keshwapur & Deshpande Nagar, Hubballi",
      is_verified: true
    },
    {
      owner_id: "SO-105",
      business_name: "Shree Renuka Electrical Works",
      email: "renuka.electrical@hubballi.in",
      phone: "+91 98450 11205",
      operating_area: "Old Hubballi & Station Road",
      is_verified: true
    },
    {
      owner_id: "SO-106",
      business_name: "CoolCare Appliance & HVAC Technicians",
      email: "coolcare.hvac@hubballi.in",
      phone: "+91 98450 11206",
      operating_area: "Navanagar & Rayapur, Hubballi-Dharwad",
      is_verified: true
    }
  ];

  for (const o of owners) {
    await prisma.$transaction(async (tx) => {
      await tx.service_owner.upsert({
        where: { owner_id: o.owner_id },
        create: {
          ...o,
          admin_id: admin.admin_id,
          password_hash: ownerHash
        },
        update: {
          business_name: o.business_name,
          operating_area: o.operating_area,
          is_verified: o.is_verified,
          password_hash: ownerHash
        }
      });
      await tx.auth_credential.upsert({
        where: {
          role_user_id: {
            role: "SERVICE_OWNER",
            user_id: o.owner_id
          }
        },
        create: {
          role: "SERVICE_OWNER",
          user_id: o.owner_id,
          password_hash: ownerHash
        },
        update: {
          password_hash: ownerHash
        }
      });
    });
  }

  // 2. Workers (WK-201 .. WK-209)
  const workers = [
    { worker_id: "WK-201", owner_id: "SO-101", name: "Santosh Kumar", phone: "+91 94480 67890", worker_type: "Electrician" as const, skills: ["Electrical Wiring", "Circuit Breaker & MCB", "Inverter Setup"] },
    { worker_id: "WK-202", owner_id: "SO-101", name: "Mahesh Patil", phone: "+91 94480 67891", worker_type: "Electrician" as const, skills: ["Electrical Wiring", "Ceiling Fan & Lighting", "Earthing Inspection"] },
    { worker_id: "WK-203", owner_id: "SO-101", name: "Ravi Kulkarni", phone: "+91 94480 67892", worker_type: "Electrician" as const, skills: ["Electrical Wiring", "Circuit Breaker & MCB", "Meter Panel"] },
    { worker_id: "WK-204", owner_id: "SO-102", name: "Vinayak Joshi", phone: "+91 94480 67893", worker_type: "Technician" as const, skills: ["AC Servicing", "Refrigerator Repair", "Appliance Diagnostics"] },
    { worker_id: "WK-205", owner_id: "SO-102", name: "Prakash Deshpande", phone: "+91 94480 67894", worker_type: "Technician" as const, skills: ["Washing Machine Repair", "Microwave Repair", "UPS & Inverter"] },
    { worker_id: "WK-206", owner_id: "SO-103", name: "Ramesh Gouda", phone: "+91 94480 67895", worker_type: "Plumber" as const, skills: ["Pipe Leak Repair", "Valve Replacement", "Sanitary Fitting"] },
    { worker_id: "WK-207", owner_id: "SO-104", name: "Basavaraj Hiremath", phone: "+91 94480 67896", worker_type: "Plumber" as const, skills: ["Tank Cleaning & Piping", "Drainage Clearing", "Tap & Mixer"] },
    { worker_id: "WK-208", owner_id: "SO-105", name: "Shivanand Angadi", phone: "+91 94480 67897", worker_type: "Electrician" as const, skills: ["House Rewiring", "Switchboard Repair"] },
    { worker_id: "WK-209", owner_id: "SO-106", name: "Kiran Nadkarni", phone: "+91 94480 67898", worker_type: "Technician" as const, skills: ["Split AC Installation", "HVAC Maintenance"] }
  ];

  const slotStartTime = new Date("1970-01-01T09:00:00.000Z");
  const slotEndTime = new Date("1970-01-01T20:00:00.000Z");
  const todayStr = new Date().toISOString().slice(0, 10);
  const todayDate = new Date(`${todayStr}T00:00:00.000Z`);

  for (const w of workers) {
    await prisma.worker.upsert({
      where: { worker_id: w.worker_id },
      create: {
        worker_id: w.worker_id,
        owner_id: w.owner_id,
        name: w.name,
        phone: w.phone,
        worker_type: w.worker_type,
        is_verified: true,
        is_active: true
      },
      update: {
        name: w.name,
        phone: w.phone,
        is_verified: true,
        is_active: true
      }
    });

    await prisma.worker_skill.createMany({
      data: w.skills.map(skill_name => ({ worker_id: w.worker_id, skill_name })),
      skipDuplicates: true
    });

    await prisma.worker_schedule.upsert({
      where: { schedule_id: `SCH-${w.worker_id}` },
      create: {
        schedule_id: `SCH-${w.worker_id}`,
        worker_id: w.worker_id,
        working_days: "Mon,Tue,Wed,Thu,Fri,Sat,Sun",
        slot_start: slotStartTime,
        slot_end: slotEndTime,
        break_duration_minutes: 30,
        availability: "Available"
      },
      update: {
        working_days: "Mon,Tue,Wed,Thu,Fri,Sat,Sun",
        slot_start: slotStartTime,
        slot_end: slotEndTime
      }
    });

    await prisma.worker_attendance.upsert({
      where: {
        worker_id_attendance_date: {
          worker_id: w.worker_id,
          attendance_date: todayDate
        }
      },
      create: {
        attendance_id: `ATT-${w.worker_id}-${todayStr.replace(/-/g, "").slice(2)}`,
        worker_id: w.worker_id,
        attendance_date: todayDate,
        check_in_time: new Date("1970-01-01T09:05:00.000Z"),
        status: "Present"
      },
      update: {}
    });
  }

  // 3. Services (SRV-301 .. SRV-308)
  const services = [
    { service_id: "SRV-301", owner_id: "SO-101", service_category: "Electrician" as const, service_name: "Electrical Wiring & MCB Repair", description: "Complete residential wiring fault diagnosis, MCB replacement, and load balancing.", price: 550, duration_min: 90 },
    { service_id: "SRV-302", owner_id: "SO-101", service_category: "Electrician" as const, service_name: "Inverter & Home Backup Setup", description: "Single/double battery inverter installation and changeover testing.", price: 850, duration_min: 120 },
    { service_id: "SRV-303", owner_id: "SO-102", service_category: "Technician" as const, service_name: "Split AC General Servicing", description: "Indoor coil wash, filter cleaning, drain flush, and cooling check.", price: 650, duration_min: 90 },
    { service_id: "SRV-304", owner_id: "SO-102", service_category: "Technician" as const, service_name: "Refrigerator Cooling Diagnostics", description: "Thermostat, relay, and compressor inspection.", price: 500, duration_min: 60 },
    { service_id: "SRV-305", owner_id: "SO-103", service_category: "Plumber" as const, service_name: "Concealed Pipe Leak & Valve Fix", description: "Pressurized leak detection and brass valve replacement.", price: 450, duration_min: 60 },
    { service_id: "SRV-306", owner_id: "SO-104", service_category: "Plumber" as const, service_name: "Overhead Tank & Sanitary Fitting", description: "Float valve, inlet/outlet line fitting, and sanitary fixture seal.", price: 600, duration_min: 90 },
    { service_id: "SRV-307", owner_id: "SO-105", service_category: "Electrician" as const, service_name: "Switchboard & Ceiling Fan Installation", description: "Modular switchboard wiring and ceiling fan mounting.", price: 400, duration_min: 60 },
    { service_id: "SRV-308", owner_id: "SO-106", service_category: "Technician" as const, service_name: "HVAC & Deep Freezer Maintenance", description: "Commercial/domestic HVAC coil and pressure calibration.", price: 950, duration_min: 120 }
  ];

  for (const s of services) {
    await prisma.service.upsert({
      where: { service_id: s.service_id },
      create: s,
      update: {
        service_name: s.service_name,
        price: s.price,
        duration_min: s.duration_min
      }
    });
  }

  // 4. Customers (CUST-501 .. CUST-503)
  const customers = [
    { customer_id: "CUST-501", name: "Ananya Deshpande", email: "ananya.deshpande@hubballi.in", phone: "+91 99001 44101", address: "Plot 14, Shirur Park, Vidyanagar, Hubballi" },
    { customer_id: "CUST-502", name: "Rohan Nadgouda", email: "rohan.nadgouda@dharwad.in", phone: "+91 99001 44102", address: "2nd Cross, Saptapur, Dharwad" },
    { customer_id: "CUST-503", name: "Meera Shetty", email: "meera.shetty@hubballi.in", phone: "+91 99001 44103", address: "Silver Town, Gokul Road, Hubballi" }
  ];

  for (const c of customers) {
    await prisma.customer.upsert({
      where: { customer_id: c.customer_id },
      create: { ...c, password_hash: customerHash },
      update: { password_hash: customerHash }
    });
  }

  // 5. Bookings, Assignments, Payments, Reviews
  const tomorrow = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
  const yesterday = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString().slice(0, 10);

  const bookings = [
    // Pending bookings for SO-101 (ready to demonstrate Assign Worker!)
    {
      booking_id: "BK-1001",
      customer_id: "CUST-501",
      owner_id: "SO-101",
      service_id: "SRV-301",
      slot_start: new Date(`${tomorrow}T09:00:00.000Z`),
      slot_end: new Date(`${tomorrow}T11:00:00.000Z`),
      status: "Pending" as const,
      custom_description: "Main MCB tripping whenever geyser is switched on."
    },
    {
      booking_id: "BK-1002",
      customer_id: "CUST-503",
      owner_id: "SO-101",
      service_id: "SRV-302",
      slot_start: new Date(`${tomorrow}T11:00:00.000Z`),
      slot_end: new Date(`${tomorrow}T13:00:00.000Z`),
      status: "Pending" as const,
      custom_description: "New 150Ah inverter setup in utility balcony."
    },
    // Assigned booking for WK-201 (visible in Worker Portal + Owner Requests)
    {
      booking_id: "BK-1003",
      customer_id: "CUST-502",
      owner_id: "SO-101",
      service_id: "SRV-301",
      slot_start: new Date(`${todayStr}T14:00:00.000Z`),
      slot_end: new Date(`${todayStr}T16:00:00.000Z`),
      status: "Assigned" as const,
      custom_description: "Living room distribution board inspection."
    },
    // Assigned booking for SO-102 / WK-204
    {
      booking_id: "BK-1004",
      customer_id: "CUST-503",
      owner_id: "SO-102",
      service_id: "SRV-303",
      slot_start: new Date(`${tomorrow}T10:00:00.000Z`),
      slot_end: new Date(`${tomorrow}T12:00:00.000Z`),
      status: "Assigned" as const,
      custom_description: "1.5 Ton Split AC pre-summer servicing."
    },
    // Completed booking for SO-101 / WK-201 (for History & Payments & Reviews)
    {
      booking_id: "BK-1005",
      customer_id: "CUST-501",
      owner_id: "SO-101",
      service_id: "SRV-301",
      slot_start: new Date(`${yesterday}T10:00:00.000Z`),
      slot_end: new Date(`${yesterday}T11:30:00.000Z`),
      status: "Completed" as const,
      custom_description: "Earthing and phase load balancing."
    },
    // Pending booking for SO-103
    {
      booking_id: "BK-1006",
      customer_id: "CUST-502",
      owner_id: "SO-103",
      service_id: "SRV-305",
      slot_start: new Date(`${tomorrow}T15:00:00.000Z`),
      slot_end: new Date(`${tomorrow}T16:30:00.000Z`),
      status: "Pending" as const,
      custom_description: "Kitchen sink angle valve leaking."
    }
  ];

  for (const b of bookings) {
    await prisma.booking.upsert({
      where: { booking_id: b.booking_id },
      create: b,
      update: {}
    });
  }

  await prisma.assignment.upsert({
    where: { booking_id: "BK-1003" },
    create: { assignment_id: "ASG-1003", booking_id: "BK-1003", worker_id: "WK-201", work_status: "Scheduled" },
    update: {}
  });
  await prisma.assignment.upsert({
    where: { booking_id: "BK-1004" },
    create: { assignment_id: "ASG-1004", booking_id: "BK-1004", worker_id: "WK-204", work_status: "Scheduled" },
    update: {}
  });
  await prisma.assignment.upsert({
    where: { booking_id: "BK-1005" },
    create: { assignment_id: "ASG-1005", booking_id: "BK-1005", worker_id: "WK-201", work_status: "Completed" },
    update: {}
  });

  await prisma.payment.upsert({
    where: { booking_id: "BK-1005" },
    create: {
      payment_id: "PAY-1005",
      booking_id: "BK-1005",
      amount: 550,
      method: "UPI",
      payment_status: "Completed"
    },
    update: {}
  });

  await prisma.review.upsert({
    where: { booking_id: "BK-1005" },
    create: {
      review_id: "REV-1005",
      booking_id: "BK-1005",
      rating: 4.8,
      comment: "Prompt arrival and clean MCB panel work."
    },
    update: {}
  });

  console.log("Seeded Hubballi-Dharwad enterprise dataset successfully into local database.");
}

main()
  .catch((err) => {
    console.error("Seed failed:", err instanceof Error ? err.message : err);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
