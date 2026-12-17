export const BACKEND_BASE_URL = window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1'
  ? 'http://localhost:5000'
  : '';

const SESSION_KEY = 'swm_owner_session';

function getAuthToken() {
  try {
    const raw = sessionStorage.getItem(SESSION_KEY) || localStorage.getItem(SESSION_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return parsed?.token || null;
  } catch {
    return null;
  }
}

function getOwnerHeaders(extra = {}) {
  const token = getAuthToken();
  return {
    'Content-Type': 'application/json',
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
    ...extra
  };
}

function getMultipartHeaders(extra = {}) {
  const token = getAuthToken();
  return {
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
    ...extra
  };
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
    localStorage.removeItem(SESSION_KEY);
    window.dispatchEvent(new CustomEvent('swm_owner_auth_expired'));
  } else if (res.status === 403 && json?.code === 'PASSWORD_CHANGE_REQUIRED') {
    window.dispatchEvent(new CustomEvent('swm_owner_pwd_change_required'));
  }

  return { ok: res.ok, status: res.status, json };
}

export async function ownerApiRegister(payload) {
  try {
    const res = await fetch(`${BACKEND_BASE_URL}/api/owner/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    });
    return await res.json();
  } catch (e) {
    return { success: false, message: 'Backend unreachable. Check server.' };
  }
}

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

export async function ownerApiLogin(identifier, password, ownerId) {
  try {
    const payload = ownerId
      ? { owner_id: ownerId, identifier, password }
      : { identifier, password };

    const res = await fetch(`${BACKEND_BASE_URL}/api/owner/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    });
    return await res.json();
  } catch (e) {
    return { success: false, message: 'Backend unreachable. Check server.' };
  }
}

export async function ownerApiChangePassword(current_password, new_password, confirm_password) {
  try {
    const res = await fetch(`${BACKEND_BASE_URL}/api/owner/change-password`, {
      method: 'POST',
      headers: getOwnerHeaders(),
      body: JSON.stringify({ current_password, new_password, confirm_password })
    });
    return await res.json();
  } catch (e) {
    return { success: false, message: 'Unable to reach server while updating password.' };
  }
}

export async function ownerApiGetProfile(ownerId) {
  try {
    const q = ownerId ? `?owner_id=${encodeURIComponent(ownerId)}` : '';
    const res = await fetch(`${BACKEND_BASE_URL}/api/owner/me${q}`, {
      headers: getOwnerHeaders()
    });
    const { ok, json } = await handleApiResponse(res);
    if (ok && json) return json.data;
  } catch (e) {
    console.warn("ownerApiGetProfile error:", e);
  }
  return null;
}

export async function ownerApiGetWorkersResult(ownerId) {
  try {
    const q = ownerId ? `?owner_id=${encodeURIComponent(ownerId)}` : '';
    const res = await fetch(`${BACKEND_BASE_URL}/api/owner/workers${q}`, {
      headers: getOwnerHeaders()
    });
    const { ok, json } = await handleApiResponse(res);
    if (ok && json) {
      return { ok: true, data: json.data || [], message: '' };
    }
    return {
      ok: false,
      data: [],
      message: json?.message || `Unable to load workers (HTTP ${res.status}).`
    };
  } catch (e) {
    console.warn("ownerApiGetWorkers error:", e);
    return {
      ok: false,
      data: [],
      message: 'Unable to reach backend server (http://localhost:5000) while fetching workers.'
    };
  }
}

export async function ownerApiGetWorkers(ownerId) {
  const result = await ownerApiGetWorkersResult(ownerId);
  return result.data;
}

export async function ownerApiGetEligibleWorkers(_ownerId, serviceType = '', timeSlot = '', dateOrBooking = '', bookingId = '') {
  try {
    let resolvedDate = dateOrBooking;
    let resolvedBookingId = bookingId;
    if (dateOrBooking && !/^\d{4}-\d{2}-\d{2}$/.test(dateOrBooking) && !bookingId) {
      resolvedBookingId = dateOrBooking;
      resolvedDate = '';
    }

    const params = new URLSearchParams();
    if (serviceType) params.append('service_type', serviceType);
    if (timeSlot) params.append('time_slot', timeSlot);
    if (resolvedDate) params.append('date', resolvedDate);
    if (resolvedBookingId) params.append('booking_id', resolvedBookingId);

    const res = await fetch(`${BACKEND_BASE_URL}/api/owner/workers/eligible?${params.toString()}`, {
      headers: getOwnerHeaders()
    });
    const { ok, json } = await handleApiResponse(res);
    if (ok && json) return json.data || [];
  } catch (e) {
    console.warn("ownerApiGetEligibleWorkers error:", e);
  }
  return [];
}

export async function ownerApiGetAttendance(_ownerId, date = '') {
  try {
    const params = new URLSearchParams();
    if (date) params.append('date', date);
    const queryStr = params.toString();
    const url = queryStr
      ? `${BACKEND_BASE_URL}/api/owner/attendance?${queryStr}`
      : `${BACKEND_BASE_URL}/api/owner/attendance`;
    const res = await fetch(url, {
      headers: getOwnerHeaders()
    });
    const { json } = await handleApiResponse(res);
    if (json) return json;
  } catch (e) {
    console.warn("ownerApiGetAttendance error:", e);
  }
  return null;
}

export async function ownerApiGetRequests(ownerId) {
  try {
    const q = ownerId ? `?owner_id=${encodeURIComponent(ownerId)}` : '';
    const res = await fetch(`${BACKEND_BASE_URL}/api/owner/requests${q}`, {
      headers: getOwnerHeaders()
    });
    const { ok, json } = await handleApiResponse(res);
    if (ok && json) return json.data || [];
  } catch (e) {
    console.warn("ownerApiGetRequests error:", e);
  }
  return [];
}

export async function ownerApiAssignWorker(bookingId, workerId, ownerId) {
  try {
    const res = await fetch(`${BACKEND_BASE_URL}/api/owner/requests/${encodeURIComponent(bookingId)}/assign`, {
      method: 'POST',
      headers: getOwnerHeaders(),
      body: JSON.stringify({ worker_id: workerId, ...(ownerId ? { owner_id: ownerId } : {}) })
    });
    const { json } = await handleApiResponse(res);
    return json || { success: false, message: 'Unexpected server response.' };
  } catch (e) {
    return { success: false, message: 'Network error while assigning worker.' };
  }
}

export async function ownerApiRequestAddWorker(data) {
  try {
    const res = await fetch(`${BACKEND_BASE_URL}/api/owner/workers/request-add`, {
      method: 'POST',
      headers: getOwnerHeaders(),
      body: JSON.stringify(data)
    });
    const { json } = await handleApiResponse(res);
    return json || { success: false, message: 'Unexpected server response.' };
  } catch (e) {
    return { success: false, message: 'Network error while submitting worker request.' };
  }
}

export async function ownerApiGetWorkerRequests(ownerId) {
  try {
    const q = ownerId ? `?owner_id=${encodeURIComponent(ownerId)}` : '';
    const res = await fetch(`${BACKEND_BASE_URL}/api/owner/workers/requests${q}`, {
      headers: getOwnerHeaders()
    });
    const { ok, json } = await handleApiResponse(res);
    if (ok && json) return json.data || [];
  } catch (e) {
    console.warn("ownerApiGetWorkerRequests error:", e);
  }
  return [];
}

export async function ownerApiSubmitDocument(payload) {
  try {
    const isFormData = typeof FormData !== 'undefined' && payload instanceof FormData;
    const res = await fetch(`${BACKEND_BASE_URL}/api/owner/workers/submit-document`, {
      method: 'POST',
      headers: isFormData ? getMultipartHeaders() : getOwnerHeaders(),
      body: isFormData ? payload : JSON.stringify(payload)
    });
    const { json } = await handleApiResponse(res);
    return json || { success: false, message: 'Unexpected server response.' };
  } catch (e) {
    return { success: false, message: 'Network error while submitting document.' };
  }
}

export async function ownerApiGetWorkerDocuments(ownerId) {
  try {
    const q = ownerId ? `?owner_id=${encodeURIComponent(ownerId)}` : '';
    const res = await fetch(`${BACKEND_BASE_URL}/api/owner/workers/documents${q}`, {
      headers: getOwnerHeaders()
    });
    const { ok, json } = await handleApiResponse(res);
    if (ok && json) return json.data || [];
  } catch (e) {
    console.warn("ownerApiGetWorkerDocuments error:", e);
  }
  return [];
}

export async function ownerApiGetPayments(ownerId) {
  try {
    const q = ownerId ? `?owner_id=${encodeURIComponent(ownerId)}` : '';
    const res = await fetch(`${BACKEND_BASE_URL}/api/owner/payments${q}`, {
      headers: getOwnerHeaders()
    });
    const { ok, json } = await handleApiResponse(res);
    if (ok && json) return json;
  } catch (e) {
    console.warn("ownerApiGetPayments error:", e);
  }
  return null;
}

export async function ownerApiSearchCandidates(data) {
  try {
    const res = await fetch(`${BACKEND_BASE_URL}/api/owner/candidates/search`, {
      method: 'POST',
      headers: getOwnerHeaders(),
      body: JSON.stringify(data)
    });
    const { ok, json } = await handleApiResponse(res);
    if (!ok) {
      return {
        success: false,
        message: json?.message || 'Candidate search failed.',
        candidates: [],
        excluded: [],
        exclusion_summary: null
      };
    }
    return json;
  } catch (e) {
    console.error('ownerApiSearchCandidates error:', e);
    return {
      success: false,
      message: 'Cannot connect to backend. Please check that the backend server is running.',
      candidates: [],
      excluded: [],
      exclusion_summary: null
    };
  }
}

export async function ownerApiGetRequestCandidates(bookingId, ownerId) {
  try {
    const params = new URLSearchParams();
    if (ownerId) params.append('owner_id', ownerId);
    const res = await fetch(
      `${BACKEND_BASE_URL}/api/owner/requests/${encodeURIComponent(bookingId)}/candidates?${params.toString()}`,
      { headers: getOwnerHeaders() }
    );
    const { ok, json } = await handleApiResponse(res);
    if (!ok) {
      return {
        success: false,
        message: json?.message || 'Failed to evaluate Engine 3 candidates.',
        candidates: [],
        excluded: [],
        exclusion_summary: null
      };
    }
    return json;
  } catch (e) {
    console.warn('ownerApiGetRequestCandidates error:', e);
    return {
      success: false,
      message: 'Engine 3 candidate endpoint unreachable.',
      candidates: [],
      excluded: [],
      exclusion_summary: null
    };
  }
}

export function ownerApiGetToken() {
  return getAuthToken();
}

export async function ownerApiGetBookingLocation(bookingId) {
  try {
    const res = await fetch(`${BACKEND_BASE_URL}/api/worker/assignments/${encodeURIComponent(bookingId)}/location`, {
      headers: getOwnerHeaders()
    });
    const { json } = await handleApiResponse(res);
    return json || { success: false, message: 'Unable to retrieve worker location.' };
  } catch (e) {
    console.warn("ownerApiGetBookingLocation error:", e);
    return { success: false, message: 'Network error while fetching worker location.' };
  }
}
