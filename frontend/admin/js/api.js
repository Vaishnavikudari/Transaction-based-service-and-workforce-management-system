/**
 * API Client & Neon PostgreSQL Backend Bridge
 * Communicates with the Express & Prisma backend (http://localhost:5000)
 */

export const BACKEND_BASE_URL = window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1'
  ? 'http://localhost:5000'
  : '';
const ADMIN_SESSION_KEY = 'swm_admin_session';

function getAdminAuthHeaders(extraHeaders = {}) {
  try {
    const session = JSON.parse(
      sessionStorage.getItem(ADMIN_SESSION_KEY) || 'null'
    );

    if (!session?.token || session.token.startsWith('auth_')) {
      return extraHeaders;
    }

    return {
      ...extraHeaders,
      Authorization: `Bearer ${session.token}`
    };
  } catch {
    return extraHeaders;
  }
}

async function handleAdminResponse(res) {
  if (res.status === 401) {
    window.dispatchEvent(new CustomEvent('admin:unauthorized'));
    return null;
  }
  try {
    return await res.json();
  } catch {
    return null;
  }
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
  } catch (e) {
    // Backend offline / not reachable
  }
  return { connected: false };
}

// Fetch Metrics from Database
export async function apiGetMetrics() {
  try {
    const res = await fetch(`${BACKEND_BASE_URL}/api/admin/metrics`, {
      headers: getAdminAuthHeaders()
    });
    const json = await handleAdminResponse(res);
    if (res.ok && json?.success) {
      return json.data;
    }
  } catch (e) {
    console.warn("apiGetMetrics failed:", e);
  }
  return null;
}

// Fetch Service Owners from Database
export async function apiGetOwners() {
  try {
    const res = await fetch(`${BACKEND_BASE_URL}/api/admin/owners`, {
      headers: getAdminAuthHeaders()
    });
    const json = await handleAdminResponse(res);
    if (res.ok && json?.success) {
      return json.data;
    }
  } catch (e) {
    console.warn("apiGetOwners failed:", e);
  }
  return null;
}

// Fetch Detailed Owner Dossier
export async function apiGetOwnerDetail(ownerId) {
  try {
    const res = await fetch(`${BACKEND_BASE_URL}/api/admin/owners/${encodeURIComponent(ownerId)}`, {
      headers: getAdminAuthHeaders()
    });
    const json = await handleAdminResponse(res);
    if (res.ok && json?.success) {
      return json.data;
    }
  } catch (e) {
    console.warn("apiGetOwnerDetail failed:", e);
  }
  return null;
}

// Fetch Workers from Database
export async function apiGetWorkers() {
  try {
    const res = await fetch(`${BACKEND_BASE_URL}/api/admin/workers`, {
      headers: getAdminAuthHeaders()
    });
    const json = await handleAdminResponse(res);
    if (res.ok && json?.success) {
      return json.data;
    }
  } catch (e) {
    console.warn("apiGetWorkers failed:", e);
  }
  return null;
}

// Decommission Worker in Database
export async function apiDecommissionWorker(workerId, reason) {
  try {
    const res = await fetch(`${BACKEND_BASE_URL}/api/admin/workers/${encodeURIComponent(workerId)}/decommission`, {
      method: 'POST',
      headers: getAdminAuthHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify({ reason })
    });
    const json = await handleAdminResponse(res);
    return json || { success: false, message: 'Unauthorized or failed to decommission worker' };
  } catch (e) {
    return { success: false, message: e.message || 'Network error while decommissioning worker' };
  }
}

// Fetch Services from Database
export async function apiGetServices() {
  try {
    const res = await fetch(`${BACKEND_BASE_URL}/api/admin/services`, {
      headers: getAdminAuthHeaders()
    });
    const json = await handleAdminResponse(res);
    if (res.ok && json?.success) {
      return json.data;
    }
  } catch (e) {
    console.warn("apiGetServices failed:", e);
  }
  return null;
}

// Create Service in Database
export async function apiCreateService(serviceData) {
  try {
    const res = await fetch(`${BACKEND_BASE_URL}/api/admin/services`, {
      method: 'POST',
      headers: getAdminAuthHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify(serviceData)
    });
    const json = await handleAdminResponse(res);
    return json || { success: false, message: 'Unauthorized or failed to create service' };
  } catch (e) {
    return { success: false, message: e.message || 'Network error while creating service' };
  }
}

// Fetch Onboarding Requests
export async function apiGetRequests() {
  try {
    const res = await fetch(`${BACKEND_BASE_URL}/api/admin/requests`, {
      headers: getAdminAuthHeaders()
    });
    const json = await handleAdminResponse(res);
    if (res.ok && json?.success) {
      return json.data;
    }
  } catch (e) {
    console.warn("apiGetRequests failed:", e);
  }
  return null;
}

// Accept Request in Database
export async function apiAcceptRequest(requestId) {
  try {
    const res = await fetch(`${BACKEND_BASE_URL}/api/admin/requests/${encodeURIComponent(requestId)}/accept`, {
      method: 'POST',
      headers: getAdminAuthHeaders({ 'Content-Type': 'application/json' })
    });
    const json = await handleAdminResponse(res);
    return json || { success: false, message: 'Unauthorized or failed to accept request' };
  } catch (e) {
    return { success: false, message: e.message || 'Network error while accepting request' };
  }
}

// Reject Request in Database
export async function apiRejectRequest(requestId, category, remarks) {
  try {
    const res = await fetch(`${BACKEND_BASE_URL}/api/admin/requests/${encodeURIComponent(requestId)}/reject`, {
      method: 'POST',
      headers: getAdminAuthHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify({ category, remarks })
    });
    const json = await handleAdminResponse(res);
    return json || { success: false, message: 'Unauthorized or failed to reject request' };
  } catch (e) {
    return { success: false, message: e.message || 'Network error while rejecting request' };
  }
}

// Admin Login Authentication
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
