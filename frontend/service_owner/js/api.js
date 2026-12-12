/**
 * Service Owner API Client & Neon PostgreSQL Backend Bridge
 * Communicates with backend endpoints at http://localhost:5000/api/owner
 */

export const BACKEND_BASE_URL = window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1'
  ? 'http://localhost:5000'
  : '';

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

// Service Owner Login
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

// Get Owner Profile
export async function ownerApiGetProfile(ownerId) {
  try {
    const res = await fetch(`${BACKEND_BASE_URL}/api/owner/me?owner_id=${encodeURIComponent(ownerId)}`);
    if (res.ok) {
      const json = await res.json();
      return json.data;
    }
  } catch (e) {
    console.warn("ownerApiGetProfile error:", e);
  }
  return null;
}

// Tab 1: Get Workers List with dynamic availability & workload
export async function ownerApiGetWorkers(ownerId) {
  try {
    const res = await fetch(`${BACKEND_BASE_URL}/api/owner/workers?owner_id=${encodeURIComponent(ownerId)}`);
    if (res.ok) {
      const json = await res.json();
      return json.data || [];
    }
  } catch (e) {
    console.warn("ownerApiGetWorkers error:", e);
  }
  return [];
}

// Tab 1 & Tab 3: Filter & Rank Eligible Workers (ONLY Service Type & Time Slot filters)
export async function ownerApiGetEligibleWorkers(ownerId, serviceType = '', timeSlot = '') {
  try {
    const params = new URLSearchParams({
      owner_id: ownerId,
      service_type: serviceType,
      time_slot: timeSlot
    });
    const res = await fetch(`${BACKEND_BASE_URL}/api/owner/workers/eligible?${params.toString()}`);
    if (res.ok) {
      const json = await res.json();
      return json.data || [];
    }
  } catch (e) {
    console.warn("ownerApiGetEligibleWorkers error:", e);
  }
  return [];
}

// Tab 2: Get Attendance Grouped by Time Slots
export async function ownerApiGetAttendance(ownerId, date = '') {
  try {
    const params = new URLSearchParams({ owner_id: ownerId });
    if (date) params.append('date', date);
    const res = await fetch(`${BACKEND_BASE_URL}/api/owner/attendance?${params.toString()}`);
    if (res.ok) {
      const json = await res.json();
      return json;
    }
  } catch (e) {
    console.warn("ownerApiGetAttendance error:", e);
  }
  return null;
}

// Tab 3: Get Customer Service Requests
export async function ownerApiGetRequests(ownerId) {
  try {
    const res = await fetch(`${BACKEND_BASE_URL}/api/owner/requests?owner_id=${encodeURIComponent(ownerId)}`);
    if (res.ok) {
      const json = await res.json();
      return json.data || [];
    }
  } catch (e) {
    console.warn("ownerApiGetRequests error:", e);
  }
  return [];
}

// Tab 3: Assign Worker & Accept Request
export async function ownerApiAssignWorker(bookingId, workerId, ownerId) {
  try {
    const res = await fetch(`${BACKEND_BASE_URL}/api/owner/requests/${encodeURIComponent(bookingId)}/assign`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ worker_id: workerId, owner_id: ownerId })
    });
    const json = await res.json();
    return json;
  } catch (e) {
    return { success: false, message: 'Network error while assigning worker.' };
  }
}

// Tab 4: Request to Add New Worker
export async function ownerApiRequestAddWorker(data) {
  try {
    const res = await fetch(`${BACKEND_BASE_URL}/api/owner/workers/request-add`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data)
    });
    const json = await res.json();
    return json;
  } catch (e) {
    return { success: false, message: 'Network error while submitting worker request.' };
  }
}

// Tab 4: Get Worker Addition Requests
export async function ownerApiGetWorkerRequests(ownerId) {
  try {
    const res = await fetch(`${BACKEND_BASE_URL}/api/owner/workers/requests?owner_id=${encodeURIComponent(ownerId)}`);
    if (res.ok) {
      const json = await res.json();
      return json.data || [];
    }
  } catch (e) {
    console.warn("ownerApiGetWorkerRequests error:", e);
  }
  return [];
}

// Tab 4: Submit Worker Verification Document
export async function ownerApiSubmitDocument(data) {
  try {
    const res = await fetch(`${BACKEND_BASE_URL}/api/owner/workers/submit-document`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data)
    });
    const json = await res.json();
    return json;
  } catch (e) {
    return { success: false, message: 'Network error while submitting document.' };
  }
}

// Tab 4: Get Worker Verification Documents
export async function ownerApiGetWorkerDocuments(ownerId) {
  try {
    const res = await fetch(`${BACKEND_BASE_URL}/api/owner/workers/documents?owner_id=${encodeURIComponent(ownerId)}`);
    if (res.ok) {
      const json = await res.json();
      return json.data || [];
    }
  } catch (e) {
    console.warn("ownerApiGetWorkerDocuments error:", e);
  }
  return [];
}

// Tab 5: Get Payments & Financial Summaries
export async function ownerApiGetPayments(ownerId) {
  try {
    const res = await fetch(`${BACKEND_BASE_URL}/api/owner/payments?owner_id=${encodeURIComponent(ownerId)}`);
    if (res.ok) {
      const json = await res.json();
      return json;
    }
  } catch (e) {
    console.warn("ownerApiGetPayments error:", e);
  }
  return null;
}


// Phase 2: Candidate Search API
export async function ownerApiSearchCandidates(data) {
  try {
    const res = await fetch(`${BACKEND_BASE_URL}/api/owner/candidates/search`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json'
      },
      body: JSON.stringify(data)
    });

    const json = await res.json();

    if (!res.ok) {
      return {
        success: false,
        message: json.message || 'Candidate search failed.',
        candidates: []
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

// Engine 3: Get ranked eligible candidates & exclusion summary for a booking request
export async function ownerApiGetRequestCandidates(bookingId, ownerId) {
  try {
    const params = new URLSearchParams();
    if (ownerId) params.append('owner_id', ownerId);
    const res = await fetch(
      `${BACKEND_BASE_URL}/api/owner/requests/${encodeURIComponent(bookingId)}/candidates?${params.toString()}`
    );
    const json = await res.json();
    if (!res.ok) {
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