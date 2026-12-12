export const BACKEND_BASE_URL = window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1'
  ? 'http://localhost:5000'
  : '';

function getOwnerHeaders(extra = {}) {
  let token = null;
  try {
    const raw = sessionStorage.getItem('swm_owner_session') || localStorage.getItem('swm_owner_session');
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
    window.dispatchEvent(new CustomEvent('swm_owner_auth_expired'));
  }
  return res;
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

export async function ownerApiLogin(email, password, ownerId) {
  try {
    const res = await fetch(`${BACKEND_BASE_URL}/api/owner/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, password, owner_id: ownerId })
    });
    const json = await res.json();
    return json;
  } catch (e) {
    return { success: false, message: 'Backend unreachable. Check server.' };
  }
}

export async function ownerApiGetProfile(ownerId) {
  try {
    const res = await authFetch(`${BACKEND_BASE_URL}/api/owner/me?owner_id=${encodeURIComponent(ownerId)}`, {
      headers: getOwnerHeaders()
    });
    if (res.ok) {
      const json = await res.json();
      return json.data;
    }
  } catch (e) {
    console.warn("ownerApiGetProfile error:", e);
  }
  return null;
}

export async function ownerApiGetWorkers(ownerId) {
  try {
    const res = await authFetch(`${BACKEND_BASE_URL}/api/owner/workers?owner_id=${encodeURIComponent(ownerId)}`, {
      headers: getOwnerHeaders()
    });
    if (res.ok) {
      const json = await res.json();
      return json.data || [];
    }
  } catch (e) {
    console.warn("ownerApiGetWorkers error:", e);
  }
  return [];
}

export async function ownerApiGetEligibleWorkers(ownerId, serviceType = '', timeSlot = '', bookingId = '') {
  try {
    const params = new URLSearchParams({
      owner_id: ownerId,
      service_type: serviceType,
      time_slot: timeSlot
    });
    if (bookingId) {
      params.append('booking_id', bookingId);
    }
    const res = await authFetch(`${BACKEND_BASE_URL}/api/owner/workers/eligible?${params.toString()}`, {
      headers: getOwnerHeaders()
    });
    if (res.ok) {
      const json = await res.json();
      return json.data || [];
    }
  } catch (e) {
    console.warn("ownerApiGetEligibleWorkers error:", e);
  }
  return [];
}

export async function ownerApiGetAttendance(ownerId, date = '') {
  try {
    const params = new URLSearchParams({ owner_id: ownerId });
    if (date) params.append('date', date);
    const res = await authFetch(`${BACKEND_BASE_URL}/api/owner/attendance?${params.toString()}`, {
      headers: getOwnerHeaders()
    });
    if (res.ok) {
      const json = await res.json();
      return json;
    }
  } catch (e) {
    console.warn("ownerApiGetAttendance error:", e);
  }
  return null;
}

export async function ownerApiGetRequests(ownerId) {
  try {
    const res = await authFetch(`${BACKEND_BASE_URL}/api/owner/requests?owner_id=${encodeURIComponent(ownerId)}`, {
      headers: getOwnerHeaders()
    });
    if (res.ok) {
      const json = await res.json();
      return json.data || [];
    }
  } catch (e) {
    console.warn("ownerApiGetRequests error:", e);
  }
  return [];
}

export async function ownerApiAssignWorker(bookingId, workerId, ownerId) {
  try {
    const res = await authFetch(`${BACKEND_BASE_URL}/api/owner/requests/${encodeURIComponent(bookingId)}/assign`, {
      method: 'POST',
      headers: getOwnerHeaders(),
      body: JSON.stringify({ worker_id: workerId, owner_id: ownerId })
    });
    const json = await res.json();
    return json;
  } catch (e) {
    return { success: false, message: 'Network error while assigning worker.' };
  }
}

export async function ownerApiRequestAddWorker(data) {
  try {
    const res = await authFetch(`${BACKEND_BASE_URL}/api/owner/workers/request-add`, {
      method: 'POST',
      headers: getOwnerHeaders(),
      body: JSON.stringify(data)
    });
    const json = await res.json();
    return json;
  } catch (e) {
    return { success: false, message: 'Network error while submitting worker request.' };
  }
}

export async function ownerApiGetWorkerRequests(ownerId) {
  try {
    const res = await authFetch(`${BACKEND_BASE_URL}/api/owner/workers/requests?owner_id=${encodeURIComponent(ownerId)}`, {
      headers: getOwnerHeaders()
    });
    if (res.ok) {
      const json = await res.json();
      return json.data || [];
    }
  } catch (e) {
    console.warn("ownerApiGetWorkerRequests error:", e);
  }
  return [];
}

export async function ownerApiSubmitDocument(data) {
  try {
    const res = await authFetch(`${BACKEND_BASE_URL}/api/owner/workers/submit-document`, {
      method: 'POST',
      headers: getOwnerHeaders(),
      body: JSON.stringify(data)
    });
    const json = await res.json();
    return json;
  } catch (e) {
    return { success: false, message: 'Network error while submitting document.' };
  }
}

export async function ownerApiGetWorkerDocuments(ownerId) {
  try {
    const res = await authFetch(`${BACKEND_BASE_URL}/api/owner/workers/documents?owner_id=${encodeURIComponent(ownerId)}`, {
      headers: getOwnerHeaders()
    });
    if (res.ok) {
      const json = await res.json();
      return json.data || [];
    }
  } catch (e) {
    console.warn("ownerApiGetWorkerDocuments error:", e);
  }
  return [];
}

export async function ownerApiGetPayments(ownerId) {
  try {
    const res = await authFetch(`${BACKEND_BASE_URL}/api/owner/payments?owner_id=${encodeURIComponent(ownerId)}`, {
      headers: getOwnerHeaders()
    });
    if (res.ok) {
      const json = await res.json();
      return json;
    }
  } catch (e) {
    console.warn("ownerApiGetPayments error:", e);
  }
  return null;
}
