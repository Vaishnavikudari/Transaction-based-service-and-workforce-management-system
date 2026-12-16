export const BACKEND_BASE_URL = window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1'
  ? 'http://localhost:5000'
  : '';

const SESSION_KEY = 'swm_worker_session';

function getAuthToken() {
  try {
    const raw = sessionStorage.getItem(SESSION_KEY) || localStorage.getItem(SESSION_KEY);
    if (!raw) return null;
    const session = JSON.parse(raw);
    return session?.token || null;
  } catch {
    return null;
  }
}

function getWorkerHeaders(extra = {}) {
  const token = getAuthToken();
  return {
    'Content-Type': 'application/json',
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
    window.dispatchEvent(new CustomEvent('swm_worker_auth_expired'));
    return null;
  }
  if (res.status === 403 && json?.code === 'PASSWORD_CHANGE_REQUIRED') {
    window.dispatchEvent(new CustomEvent('swm_worker_pwd_change_required'));
  }
  return json;
}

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

export async function workerApiLogin(identifier, password) {
  try {
    const res = await fetch(`${BACKEND_BASE_URL}/api/worker/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ identifier, password })
    });
    return await res.json();
  } catch (e) {
    return { success: false, message: 'Backend service unreachable. Check server connection.' };
  }
}

export async function workerApiChangePassword(current_password, new_password, confirm_password) {
  try {
    const res = await fetch(`${BACKEND_BASE_URL}/api/worker/change-password`, {
      method: 'POST',
      headers: getWorkerHeaders(),
      body: JSON.stringify({ current_password, new_password, confirm_password })
    });
    return await res.json();
  } catch (e) {
    return { success: false, message: 'Unable to update password right now.' };
  }
}

export async function workerApiGetProfile(workerId) {
  try {
    const q = workerId ? `?worker_id=${encodeURIComponent(workerId)}` : '';
    const res = await fetch(`${BACKEND_BASE_URL}/api/worker/me${q}`, {
      headers: getWorkerHeaders()
    });
    const json = await handleApiResponse(res);
    if (json?.success) return json.data;
  } catch (e) {
    console.warn("workerApiGetProfile error:", e);
  }
  return null;
}

export async function workerApiGetAssignments(workerId) {
  try {
    const q = workerId ? `?worker_id=${encodeURIComponent(workerId)}` : '';
    const res = await fetch(`${BACKEND_BASE_URL}/api/worker/assignments${q}`, {
      headers: getWorkerHeaders()
    });
    const json = await handleApiResponse(res);
    if (json?.success) return json.data;
  } catch (e) {
    console.warn("workerApiGetAssignments error:", e);
  }
  return { active_assignments: [], history_assignments: [], all: [] };
}

export async function workerApiUpdateStatus(bookingId, status, workerIdOrLat = null, latOrLng = null, maybeLng = null) {
  try {
    let latitude = null;
    let longitude = null;
    if (typeof workerIdOrLat === 'number' && typeof latOrLng === 'number') {
      latitude = workerIdOrLat;
      longitude = latOrLng;
    } else if (typeof latOrLng === 'number' && typeof maybeLng === 'number') {
      latitude = latOrLng;
      longitude = maybeLng;
    }

    const payload = { status };
    if (latitude !== null && longitude !== null) {
      payload.latitude = latitude;
      payload.longitude = longitude;
    }

    const res = await fetch(`${BACKEND_BASE_URL}/api/worker/assignments/${encodeURIComponent(bookingId)}/status`, {
      method: 'POST',
      headers: getWorkerHeaders(),
      body: JSON.stringify(payload)
    });
    const json = await handleApiResponse(res);
    return json || { success: false, message: 'Failed to update status.' };
  } catch (e) {
    return { success: false, message: 'Network error updating work status.' };
  }
}

export async function workerApiSendLocation(bookingId, workerIdOrLat, latOrLng, maybeLng) {
  try {
    const latitude = typeof workerIdOrLat === 'number' ? workerIdOrLat : latOrLng;
    const longitude = typeof workerIdOrLat === 'number' ? latOrLng : maybeLng;

    const res = await fetch(`${BACKEND_BASE_URL}/api/worker/location`, {
      method: 'POST',
      headers: getWorkerHeaders(),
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

export async function workerApiGetLocation(bookingId) {
  try {
    const res = await fetch(`${BACKEND_BASE_URL}/api/worker/assignments/${encodeURIComponent(bookingId)}/location`, {
      headers: getWorkerHeaders()
    });
    const json = await handleApiResponse(res);
    if (json?.success) return json.data;
  } catch (e) {
    console.warn("workerApiGetLocation error:", e);
  }
  return null;
}

export async function workerApiGetPayments(workerId) {
  try {
    const q = workerId ? `?worker_id=${encodeURIComponent(workerId)}` : '';
    const res = await fetch(`${BACKEND_BASE_URL}/api/worker/payments${q}`, {
      headers: getWorkerHeaders()
    });
    const json = await handleApiResponse(res);
    if (json?.success) return json.data || [];
  } catch (e) {
    console.warn("workerApiGetPayments error:", e);
  }
  return [];
}
