/**
 * Worker API Client & Neon PostgreSQL Backend Bridge
 * Communicates with backend endpoints at http://localhost:5000/api/worker
 */

export const BACKEND_BASE_URL = window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1'
  ? 'http://localhost:5000'
  : '';

// List all active registered workers (for login selector & verification)
export async function workerApiGetWorkerList() {
  try {
    const res = await fetch(`${BACKEND_BASE_URL}/api/worker/list`);
    if (res.ok) {
      const json = await res.json();
      return json.data || [];
    }
  } catch (e) {
    console.warn("workerApiGetWorkerList error:", e);
  }
  return [];
}

// Worker Login
export async function workerApiLogin(workerId, phone) {
  try {
    const res = await fetch(`${BACKEND_BASE_URL}/api/worker/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ worker_id: workerId, phone })
    });
    const json = await res.json();
    return json;
  } catch (e) {
    return { success: false, message: 'Backend service unreachable. Check server connection.' };
  }
}

// Get Worker Profile & Schedule
export async function workerApiGetProfile(workerId) {
  try {
    const res = await fetch(`${BACKEND_BASE_URL}/api/worker/me?worker_id=${encodeURIComponent(workerId)}`);
    if (res.ok) {
      const json = await res.json();
      return json.data;
    }
  } catch (e) {
    console.warn("workerApiGetProfile error:", e);
  }
  return null;
}

// Tab 1: Get My Assignments (Active and Completed History)
export async function workerApiGetAssignments(workerId) {
  try {
    const res = await fetch(`${BACKEND_BASE_URL}/api/worker/assignments?worker_id=${encodeURIComponent(workerId)}`);
    if (res.ok) {
      const json = await res.json();
      return json.data;
    }
  } catch (e) {
    console.warn("workerApiGetAssignments error:", e);
  }
  return { active_assignments: [], history_assignments: [], all: [] };
}

// Tab 2: Update Work Status (Assigned -> Travelling -> Work In Progress -> Completed)
export async function workerApiUpdateStatus(bookingId, status, workerId, latitude = null, longitude = null) {
  try {
    const payload = {
      status,
      worker_id: workerId,
      latitude,
      longitude
    };
    const res = await fetch(`${BACKEND_BASE_URL}/api/worker/assignments/${encodeURIComponent(bookingId)}/status`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    });
    const json = await res.json();
    return json;
  } catch (e) {
    return { success: false, message: 'Network error updating work status.' };
  }
}

// Tab 2: Send Live GPS Location Update
export async function workerApiSendLocation(bookingId, workerId, latitude, longitude) {
  try {
    const res = await fetch(`${BACKEND_BASE_URL}/api/worker/location`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        booking_id: bookingId,
        worker_id: workerId,
        latitude,
        longitude
      })
    });
    const json = await res.json();
    return json;
  } catch (e) {
    return { success: false, message: 'Network error pushing GPS coordinates.' };
  }
}

// Tab 2: Fetch Current Live Tracking Location (for verification and map sync)
export async function workerApiGetLocation(bookingId) {
  try {
    const res = await fetch(`${BACKEND_BASE_URL}/api/worker/assignments/${encodeURIComponent(bookingId)}/location`);
    if (res.ok) {
      const json = await res.json();
      return json.data;
    }
  } catch (e) {
    console.warn("workerApiGetLocation error:", e);
  }
  return null;
}

// Tab 3: Get Payments & Service Owner QR Specifications
export async function workerApiGetPayments(workerId) {
  try {
    const res = await fetch(`${BACKEND_BASE_URL}/api/worker/payments?worker_id=${encodeURIComponent(workerId)}`);
    if (res.ok) {
      const json = await res.json();
      return json.data || [];
    }
  } catch (e) {
    console.warn("workerApiGetPayments error:", e);
  }
  return [];
}
