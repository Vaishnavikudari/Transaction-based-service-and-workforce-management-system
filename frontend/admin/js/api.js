export const BACKEND_BASE_URL = window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1'
  ? 'http://localhost:5000'
  : '';

export async function getValidAdminToken() {
  try {
    const raw = sessionStorage.getItem('swm_admin_session') || localStorage.getItem('swm_admin_session');
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed.token && typeof parsed.token === 'string' && !parsed.token.startsWith('auth_')) {
        return parsed.token;
      }
    }
  } catch (e) {}

  return null;
}

export function getAdminHeaders(extra = {}) {
  let token = null;
  try {
    const raw = sessionStorage.getItem('swm_admin_session') || localStorage.getItem('swm_admin_session');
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

export async function apiFetchWithAuth(url, options = {}) {
  const token = await getValidAdminToken();
  if (!token) {
    window.dispatchEvent(new CustomEvent('swm_admin_auth_required', {
      detail: { message: 'Administrator authentication is required.' }
    }));
    return new Response(
      JSON.stringify({ success: false, message: 'Authentication token is required.' }),
      { status: 401, headers: { 'Content-Type': 'application/json' } }
    );
  }

  const headers = {
    'Content-Type': 'application/json',
    'Authorization': `Bearer ${token}`,
    ...(options.headers || {})
  };

  const res = await fetch(url, { ...options, headers });

  if (res.status === 401) {
    sessionStorage.removeItem('swm_admin_session');
    localStorage.removeItem('swm_admin_session');
    window.dispatchEvent(new CustomEvent('swm_admin_auth_required', {
      detail: { message: 'Administrator session expired. Please log in again.' }
    }));
  }

  return res;
}

export async function checkBackendHealth() {
  try {
    const res = await fetch(`${BACKEND_BASE_URL}/api/health/db`, {
      method: 'GET',
      headers: { 'Accept': 'application/json' }
    });
    if (res.ok) {
      const data = await res.json();
      return { connected: true, data };
    }
  } catch (e) {}
  return { connected: false };
}

export async function apiGetMetrics() {
  try {
    const res = await apiFetchWithAuth(`${BACKEND_BASE_URL}/api/admin/metrics`);
    if (res.ok) {
      const json = await res.json();
      return json.data;
    }
  } catch (e) {
    console.warn("apiGetMetrics failed:", e);
  }
  return null;
}

export async function apiGetOwners() {
  try {
    const res = await apiFetchWithAuth(`${BACKEND_BASE_URL}/api/admin/owners`);
    if (res.ok) {
      const json = await res.json();
      return json.data;
    }
  } catch (e) {
    console.warn("apiGetOwners failed:", e);
  }
  return null;
}

export async function apiGetOwnerDetail(ownerId) {
  try {
    const res = await apiFetchWithAuth(`${BACKEND_BASE_URL}/api/admin/owners/${encodeURIComponent(ownerId)}`);
    if (res.ok) {
      const json = await res.json();
      return json.data;
    }
  } catch (e) {
    console.warn("apiGetOwnerDetail failed:", e);
  }
  return null;
}

export async function apiGetWorkers() {
  try {
    const res = await apiFetchWithAuth(`${BACKEND_BASE_URL}/api/admin/workers`);
    if (res.ok) {
      const json = await res.json();
      return json.data;
    }
  } catch (e) {
    console.warn("apiGetWorkers failed:", e);
  }
  return null;
}

export async function apiDecommissionWorker(workerId, reason) {
  try {
    const res = await apiFetchWithAuth(`${BACKEND_BASE_URL}/api/admin/workers/${encodeURIComponent(workerId)}/decommission`, {
      method: 'POST',
      body: JSON.stringify({ reason })
    });
    return await res.json();
  } catch (e) {
    return { success: false, message: e.message || 'Network error while decommissioning worker' };
  }
}

export async function apiGetServices() {
  try {
    const res = await apiFetchWithAuth(`${BACKEND_BASE_URL}/api/admin/services`);
    if (res.ok) {
      const json = await res.json();
      return json.data;
    }
  } catch (e) {
    console.warn("apiGetServices failed:", e);
  }
  return null;
}

export async function apiCreateService(serviceData) {
  try {
    const res = await apiFetchWithAuth(`${BACKEND_BASE_URL}/api/admin/services`, {
      method: 'POST',
      body: JSON.stringify(serviceData)
    });
    return await res.json();
  } catch (e) {
    return { success: false, message: e.message || 'Network error while creating service' };
  }
}

export async function apiGetRequests() {
  try {
    const res = await apiFetchWithAuth(`${BACKEND_BASE_URL}/api/admin/requests`);
    if (res.ok) {
      const json = await res.json();
      return json.data;
    }
  } catch (e) {
    console.warn("apiGetRequests failed:", e);
  }
  return null;
}

export async function apiAcceptRequest(requestId) {
  try {
    const res = await apiFetchWithAuth(`${BACKEND_BASE_URL}/api/admin/requests/${encodeURIComponent(requestId)}/accept`, {
      method: 'POST'
    });
    return await res.json();
  } catch (e) {
    return { success: false, message: e.message || 'Network error while accepting request' };
  }
}

export async function apiRejectRequest(requestId, category, remarks) {
  try {
    const res = await apiFetchWithAuth(`${BACKEND_BASE_URL}/api/admin/requests/${encodeURIComponent(requestId)}/reject`, {
      method: 'POST',
      body: JSON.stringify({ category, remarks })
    });
    return await res.json();
  } catch (e) {
    return { success: false, message: e.message || 'Network error while rejecting request' };
  }
}

export async function apiLogin(email, password) {
  try {
    const res = await fetch(`${BACKEND_BASE_URL}/api/admin/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, password })
    });
    const json = await res.json();
    return json;
  } catch (e) {
    return { success: false, message: 'Backend connection unreachable' };
  }
}

export async function apiResetOwnerPassword(ownerId) {
  try {
    const res = await apiFetchWithAuth(`${BACKEND_BASE_URL}/api/admin/owners/${encodeURIComponent(ownerId)}/reset-password`, {
      method: 'POST'
    });
    return await res.json();
  } catch (e) {
    return { success: false, message: 'Network error resetting Service Owner password.' };
  }
}

export async function apiResetWorkerPassword(workerId) {
  try {
    const res = await apiFetchWithAuth(`${BACKEND_BASE_URL}/api/admin/workers/${encodeURIComponent(workerId)}/reset-password`, {
      method: 'POST'
    });
    return await res.json();
  } catch (e) {
    return { success: false, message: 'Network error resetting Worker password.' };
  }
}

export async function apiGetCustomers() {
  try {
    const res = await apiFetchWithAuth(`${BACKEND_BASE_URL}/api/admin/customers`);
    if (res.ok) return (await res.json()).data || [];
  } catch {}
  return [];
}

export async function apiGetBookings() {
  try {
    const res = await apiFetchWithAuth(`${BACKEND_BASE_URL}/api/admin/bookings`);
    if (res.ok) return (await res.json()).data || [];
  } catch {}
  return [];
}

export async function apiGetPayments() {
  try {
    const res = await apiFetchWithAuth(`${BACKEND_BASE_URL}/api/admin/payments`);
    if (res.ok) return (await res.json()).data || [];
  } catch {}
  return [];
}

export async function apiGetReports() {
  try {
    const res = await apiFetchWithAuth(`${BACKEND_BASE_URL}/api/admin/reports`);
    if (res.ok) return (await res.json()).data || null;
  } catch {}
  return null;
}
