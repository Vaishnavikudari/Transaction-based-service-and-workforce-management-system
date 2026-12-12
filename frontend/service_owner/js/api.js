/**
 * Service Owner API Client & Neon PostgreSQL Backend Bridge
 * Communicates with backend endpoints at http://localhost:5000/api/owner
 */

export const BACKEND_BASE_URL = window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1'
  ? 'http://localhost:5000'
  : '';

const SESSION_KEY = 'swm_owner_session';

function getAuthToken() {
  try {
    const raw = sessionStorage.getItem(SESSION_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return parsed?.token || null;
  } catch {
    return null;
  }
}

function getAuthHeaders(extra = {}) {
  const token = getAuthToken();
  return token
    ? { ...extra, Authorization: `Bearer ${token}` }
    : { ...extra };
}

async function handleApiResponse(res) {
  let json = null;
  try {
    json = await res.json();
  } catch {
    json = null;
  }

  if (res.status === 401) {
    sessionStorage.removeItem(SESSION_KEY);
    window.dispatchEvent(new CustomEvent('owner:unauthorized'));
  }

  return { ok: res.ok, status: res.status, json };
}

// List all owners for login selector
export async function ownerApiGetOwnerList() {
  try {
    const res = await fetch(`${BACKEND_BASE_URL}/api/owner/list`);
    if (res.ok) {
      const json = await res.json();
      return json.data || [];
    }
  } catch (e) {
    console.warn("ownerApiGetOwnerList error:", e);
  }
  return [];
}

// Service Owner Login (supports owner_id or email + password)
export async function ownerApiLogin(identifier, password) {
  try {
    const isEmail = typeof identifier === 'string' && identifier.includes('@');
    const payload = isEmail
      ? { email: identifier, password }
      : { owner_id: identifier, password };

    const res = await fetch(`${BACKEND_BASE_URL}/api/owner/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    });
    const json = await res.json();
    return json;
  } catch (e) {
    return { success: false, message: 'Backend unreachable. Check server.' };
  }
}

// Get Owner Profile
export async function ownerApiGetProfile() {
  try {
    const res = await fetch(`${BACKEND_BASE_URL}/api/owner/me`, {
      headers: getAuthHeaders()
    });
    const { ok, json } = await handleApiResponse(res);
    if (ok && json) return json.data;
  } catch (e) {
    console.warn("ownerApiGetProfile error:", e);
  }
  return null;
}

// Tab 1: Get Workers List with dynamic availability & workload
export async function ownerApiGetWorkers() {
  try {
    const res = await fetch(`${BACKEND_BASE_URL}/api/owner/workers`, {
      headers: getAuthHeaders()
    });
    const { ok, json } = await handleApiResponse(res);
    if (ok && json) return json.data || [];
  } catch (e) {
    console.warn("ownerApiGetWorkers error:", e);
  }
  return [];
}

// Tab 1 & Tab 3: Filter & Rank Eligible Workers (Service Type & Time Slot filters, plus optional date/booking_id)
export async function ownerApiGetEligibleWorkers(_ownerId, serviceType = '', timeSlot = '', date = '', bookingId = '') {
  try {
    const params = new URLSearchParams();
    if (serviceType) params.append('service_type', serviceType);
    if (timeSlot) params.append('time_slot', timeSlot);
    if (date) params.append('date', date);
    if (bookingId) params.append('booking_id', bookingId);

    const res = await fetch(`${BACKEND_BASE_URL}/api/owner/workers/eligible?${params.toString()}`, {
      headers: getAuthHeaders()
    });
    const { ok, json } = await handleApiResponse(res);
    if (ok && json) return json.data || [];
  } catch (e) {
    console.warn("ownerApiGetEligibleWorkers error:", e);
  }
  return [];
}

// Tab 2: Get Attendance Grouped by Time Slots
export async function ownerApiGetAttendance(_ownerId, date = '') {
  try {
    const params = new URLSearchParams();
    if (date) params.append('date', date);
    const queryStr = params.toString();
    const url = queryStr
      ? `${BACKEND_BASE_URL}/api/owner/attendance?${queryStr}`
      : `${BACKEND_BASE_URL}/api/owner/attendance`;
    const res = await fetch(url, {
      headers: getAuthHeaders()
    });
    const { json } = await handleApiResponse(res);
    if (json) return json;
  } catch (e) {
    console.warn("ownerApiGetAttendance error:", e);
  }
  return null;
}

// Tab 3: Get Customer Service Requests
export async function ownerApiGetRequests() {
  try {
    const res = await fetch(`${BACKEND_BASE_URL}/api/owner/requests`, {
      headers: getAuthHeaders()
    });
    const { ok, json } = await handleApiResponse(res);
    if (ok && json) return json.data || [];
  } catch (e) {
    console.warn("ownerApiGetRequests error:", e);
  }
  return [];
}

// Tab 3: Assign Worker & Accept Request
export async function ownerApiAssignWorker(bookingId, workerId) {
  try {
    const res = await fetch(`${BACKEND_BASE_URL}/api/owner/requests/${encodeURIComponent(bookingId)}/assign`, {
      method: 'POST',
      headers: getAuthHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify({ worker_id: workerId })
    });
    const { json } = await handleApiResponse(res);
    return json || { success: false, message: 'Unexpected server response.' };
  } catch (e) {
    return { success: false, message: 'Network error while assigning worker.' };
  }
}

// Tab 4: Request to Add New Worker
export async function ownerApiRequestAddWorker(data) {
  try {
    const res = await fetch(`${BACKEND_BASE_URL}/api/owner/workers/request-add`, {
      method: 'POST',
      headers: getAuthHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify(data)
    });
    const { json } = await handleApiResponse(res);
    return json || { success: false, message: 'Unexpected server response.' };
  } catch (e) {
    return { success: false, message: 'Network error while submitting worker request.' };
  }
}

// Tab 4: Get Worker Addition Requests
export async function ownerApiGetWorkerRequests() {
  try {
    const res = await fetch(`${BACKEND_BASE_URL}/api/owner/workers/requests`, {
      headers: getAuthHeaders()
    });
    const { ok, json } = await handleApiResponse(res);
    if (ok && json) return json.data || [];
  } catch (e) {
    console.warn("ownerApiGetWorkerRequests error:", e);
  }
  return [];
}

// Tab 4: Submit Worker Verification Document (multipart/form-data)
export async function ownerApiSubmitDocument(formData) {
  try {
    const res = await fetch(`${BACKEND_BASE_URL}/api/owner/workers/submit-document`, {
      method: 'POST',
      headers: getAuthHeaders(),
      body: formData
    });
    const { json } = await handleApiResponse(res);
    return json || { success: false, message: 'Unexpected server response.' };
  } catch (e) {
    return { success: false, message: 'Network error while submitting document.' };
  }
}

// Tab 4: Get Worker Verification Documents
export async function ownerApiGetWorkerDocuments() {
  try {
    const res = await fetch(`${BACKEND_BASE_URL}/api/owner/workers/documents`, {
      headers: getAuthHeaders()
    });
    const { ok, json } = await handleApiResponse(res);
    if (ok && json) return json.data || [];
  } catch (e) {
    console.warn("ownerApiGetWorkerDocuments error:", e);
  }
  return [];
}

// Tab 5: Get Payments & Financial Summaries
export async function ownerApiGetPayments() {
  try {
    const res = await fetch(`${BACKEND_BASE_URL}/api/owner/payments`, {
      headers: getAuthHeaders()
    });
    const { ok, json } = await handleApiResponse(res);
    if (ok && json) return json;
  } catch (e) {
    console.warn("ownerApiGetPayments error:", e);
  }
  return null;
}

// Live Worker Tracking for an active booking owned by this Service Owner
export function ownerApiGetToken() {
  return getAuthToken();
}

export async function ownerApiGetBookingLocation(bookingId) {
  try {
    const res = await fetch(`${BACKEND_BASE_URL}/api/worker/assignments/${encodeURIComponent(bookingId)}/location`, {
      headers: getAuthHeaders()
    });
    const { json } = await handleApiResponse(res);
    return json || { success: false, message: 'Unable to retrieve worker location.' };
  } catch (e) {
    console.warn("ownerApiGetBookingLocation error:", e);
    return { success: false, message: 'Network error while fetching worker location.' };
  }
}
