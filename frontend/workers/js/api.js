/**
 * Worker API Client & Backend Bridge
 * Communicates with backend endpoints at http://localhost:5000/api/worker
 * All authenticated endpoints use JWT Bearer tokens.
 */

export const BACKEND_BASE_URL = window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1'
  ? 'http://localhost:5000'
  : '';

const SESSION_KEY = 'swm_worker_session';

// Get the stored JWT token from session
function getAuthToken() {
  try {
    const raw = sessionStorage.getItem(SESSION_KEY);
    if (!raw) return null;
    const session = JSON.parse(raw);
    return session?.token || null;
  } catch {
    return null;
  }
}

// Build Authorization header for authenticated requests
function getAuthHeaders() {
  const token = getAuthToken();
  const headers = { 'Content-Type': 'application/json' };
  if (token) {
    headers['Authorization'] = `Bearer ${token}`;
  }
  return headers;
}

// Handle API responses: dispatch unauthorized event on 401
async function handleApiResponse(res) {
  if (res.status === 401) {
    window.dispatchEvent(new CustomEvent('worker:unauthorized'));
    return null;
  }
  try {
    return await res.json();
  } catch {
    return null;
  }
}

// List all active registered workers (for login selector — unauthenticated)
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

// Worker Login (unauthenticated — returns JWT)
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

// Get Worker Profile & Schedule (authenticated)
export async function workerApiGetProfile() {
  try {
    const res = await fetch(`${BACKEND_BASE_URL}/api/worker/me`, {
      headers: getAuthHeaders()
    });
    const json = await handleApiResponse(res);
    if (json?.success) return json.data;
  } catch (e) {
    console.warn("workerApiGetProfile error:", e);
  }
  return null;
}

// Tab 1: Get My Assignments (Active and Completed History) (authenticated)
export async function workerApiGetAssignments() {
  try {
    const res = await fetch(`${BACKEND_BASE_URL}/api/worker/assignments`, {
      headers: getAuthHeaders()
    });
    const json = await handleApiResponse(res);
    if (json?.success) return json.data;
  } catch (e) {
    console.warn("workerApiGetAssignments error:", e);
  }
  return { active_assignments: [], history_assignments: [], all: [] };
}

// Tab 2: Update Work Status (Assigned -> Travelling -> Work In Progress -> Completed) (authenticated)
export async function workerApiUpdateStatus(bookingId, status, latitude = null, longitude = null) {
  try {
    const payload = { status };
    if (latitude !== null && longitude !== null) {
      payload.latitude = latitude;
      payload.longitude = longitude;
    }
    const res = await fetch(`${BACKEND_BASE_URL}/api/worker/assignments/${encodeURIComponent(bookingId)}/status`, {
      method: 'POST',
      headers: getAuthHeaders(),
      body: JSON.stringify(payload)
    });
    const json = await handleApiResponse(res);
    return json || { success: false, message: 'Failed to update status.' };
  } catch (e) {
    return { success: false, message: 'Network error updating work status.' };
  }
}

// Tab 2: Send Live GPS Location Update (authenticated)
export async function workerApiSendLocation(bookingId, latitude, longitude) {
  try {
    const res = await fetch(`${BACKEND_BASE_URL}/api/worker/location`, {
      method: 'POST',
      headers: getAuthHeaders(),
      body: JSON.stringify({
        booking_id: bookingId,
        latitude,
        longitude
      })
    });
    const json = await handleApiResponse(res);
    return json || { success: false, message: 'Failed to push GPS coordinates.' };
  } catch (e) {
    return { success: false, message: 'Network error pushing GPS coordinates.' };
  }
}

// Tab 2: Fetch Current Live Tracking Location (for verification and map sync)
export async function workerApiGetLocation(bookingId) {
  try {
    const res = await fetch(`${BACKEND_BASE_URL}/api/worker/assignments/${encodeURIComponent(bookingId)}/location`, {
      headers: getAuthHeaders()
    });
    if (res.ok) {
      const json = await res.json();
      return json.data;
    }
  } catch (e) {
    console.warn("workerApiGetLocation error:", e);
  }
  return null;
}

// Tab 3: Get Payments & Service Owner QR Specifications (authenticated)
export async function workerApiGetPayments() {
  try {
    const res = await fetch(`${BACKEND_BASE_URL}/api/worker/payments`, {
      headers: getAuthHeaders()
    });
    const json = await handleApiResponse(res);
    if (json?.success) return json.data || [];
  } catch (e) {
    console.warn("workerApiGetPayments error:", e);
  }
  return [];
}
