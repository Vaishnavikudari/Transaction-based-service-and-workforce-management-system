export const BACKEND_BASE_URL = window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1'
  ? 'http://localhost:5000'
  : '';

function getWorkerHeaders(extra = {}) {
  let token = null;
  try {
    const raw = sessionStorage.getItem('swm_worker_session') || localStorage.getItem('swm_worker_session');
    if (raw) {
      const parsed = JSON.parse(raw);
      token = parsed.token;
    }
  } catch (e) {}

  return {
    'Content-Type': 'application/json',
    ...(token ? { 'Authorization': `Bearer ${token}` } : {}),
    ...extra
  };
}

async function authFetch(url, options = {}) {
  const res = await fetch(url, options);
  if (res.status === 401) {
    window.dispatchEvent(new CustomEvent('swm_worker_auth_expired'));
  }
  return res;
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

export async function workerApiLogin(workerId, phone, password = '1234') {
  try {
    const res = await fetch(`${BACKEND_BASE_URL}/api/worker/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ worker_id: workerId, phone, password })
    });
    const json = await res.json();
    return json;
  } catch (e) {
    return { success: false, message: 'Backend service unreachable. Check server connection.' };
  }
}

export async function workerApiGetProfile(workerId) {
  try {
    const res = await authFetch(`${BACKEND_BASE_URL}/api/worker/me?worker_id=${encodeURIComponent(workerId)}`, {
      headers: getWorkerHeaders()
    });
    if (res.ok) {
      const json = await res.json();
      return json.data;
    }
  } catch (e) {
    console.warn("workerApiGetProfile error:", e);
  }
  return null;
}

export async function workerApiGetAssignments(workerId) {
  try {
    const res = await authFetch(`${BACKEND_BASE_URL}/api/worker/assignments?worker_id=${encodeURIComponent(workerId)}`, {
      headers: getWorkerHeaders()
    });
    if (res.ok) {
      const json = await res.json();
      return json.data;
    }
  } catch (e) {
    console.warn("workerApiGetAssignments error:", e);
  }
  return { active_assignments: [], history_assignments: [], all: [] };
}

export async function workerApiUpdateStatus(bookingId, status, workerId, latitude = null, longitude = null) {
  try {
    const payload = {
      status,
      worker_id: workerId,
      latitude,
      longitude
    };
    const res = await authFetch(`${BACKEND_BASE_URL}/api/worker/assignments/${encodeURIComponent(bookingId)}/status`, {
      method: 'POST',
      headers: getWorkerHeaders(),
      body: JSON.stringify(payload)
    });
    const json = await res.json();
    return json;
  } catch (e) {
    return { success: false, message: 'Network error updating work status.' };
  }
}

export async function workerApiSendLocation(bookingId, workerId, latitude, longitude) {
  try {
    const res = await authFetch(`${BACKEND_BASE_URL}/api/worker/location`, {
      method: 'POST',
      headers: getWorkerHeaders(),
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

export async function workerApiGetLocation(bookingId) {
  try {
    const res = await authFetch(`${BACKEND_BASE_URL}/api/worker/assignments/${encodeURIComponent(bookingId)}/location`, {
      headers: getWorkerHeaders()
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

export async function workerApiGetPayments(workerId) {
  try {
    const res = await authFetch(`${BACKEND_BASE_URL}/api/worker/payments?worker_id=${encodeURIComponent(workerId)}`, {
      headers: getWorkerHeaders()
    });
    if (res.ok) {
      const json = await res.json();
      return json.data || [];
    }
  } catch (e) {
    console.warn("workerApiGetPayments error:", e);
  }
  return [];
}
