import {
  ownerApiGetProfile,
  ownerApiGetWorkers,
  ownerApiGetRequests,
  ownerApiGetAttendance,
  ownerApiGetPayments,
  ownerApiGetWorkerRequests,
  ownerApiGetWorkerDocuments
} from './api.js';

const SESSION_KEY = 'swm_owner_session';

export function getOwnerSession() {
  try {
    const raw = sessionStorage.getItem(SESSION_KEY) || localStorage.getItem(SESSION_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch (e) {
    return null;
  }
}

export function setOwnerSession(sessionData) {
  try {
    sessionStorage.setItem(SESSION_KEY, JSON.stringify(sessionData));
    localStorage.setItem(SESSION_KEY, JSON.stringify(sessionData));
  } catch (e) {}
}

export function clearOwnerSession() {
  try {
    sessionStorage.removeItem(SESSION_KEY);
    localStorage.removeItem(SESSION_KEY);
  } catch (e) {}
}

class OwnerStore {
  constructor() {
    this.listeners = new Set();
    this.state = {
      owner: getOwnerSession() || {
        owner_id: 'SO-101',
        business_name: 'Apex Electrical & Engineering Solutions',
        email: 'apex.electricals@hubballi.in',
        phone: '+91 98450 12345',
        operating_area: 'Vidyanagar & Unkal, Hubballi',
        role: 'SERVICE_OWNER'
      },
      workers: [],
      requests: [],
      attendance: null,
      payments: null,
      worker_requests: [],
      worker_documents: [],
      isLoaded: false
    };
  }

  subscribe(listener) {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  _notify() {
    for (const listener of this.listeners) {
      try {
        listener(this.state);
      } catch (e) {
        console.error("OwnerStore listener error:", e);
      }
    }
  }

  getState() {
    return this.state;
  }

  getOwnerId() {
    return this.state.owner?.owner_id || 'SO-101';
  }

  setOwner(ownerData) {
    const existing = getOwnerSession();
    this.state.owner = { ...this.state.owner, ...existing, ...ownerData };
    setOwnerSession(this.state.owner);
    this._notify();
  }

  async syncWithDatabase() {
    const ownerId = this.getOwnerId();
    try {
      const [workers, requests, attendance, payments, workerReqs, workerDocs, profile] = await Promise.all([
        ownerApiGetWorkers(ownerId),
        ownerApiGetRequests(ownerId),
        ownerApiGetAttendance(ownerId),
        ownerApiGetPayments(ownerId),
        ownerApiGetWorkerRequests(ownerId),
        ownerApiGetWorkerDocuments(ownerId),
        ownerApiGetProfile(ownerId)
      ]);

      if (profile) {
        const token = this.state.owner?.token || getOwnerSession()?.token;
        this.state.owner = { ...this.state.owner, ...profile, ...(token ? { token } : {}) };
        setOwnerSession(this.state.owner);
      }

      this.state.workers = workers;
      this.state.requests = requests;
      this.state.attendance = attendance;
      this.state.payments = payments;
      this.state.worker_requests = workerReqs;
      this.state.worker_documents = workerDocs;
      this.state.isLoaded = true;

      this._notify();
      return true;
    } catch (err) {
      console.error("OwnerStore sync failed:", err);
      return false;
    }
  }

  getMetrics() {
    const totalWorkers = this.state.workers.length;
    const verifiedWorkers = this.state.workers.filter(w => w.is_verified).length;
    const pendingRequests = this.state.requests.filter(r => r.status === 'Pending').length;
    const totalRequests = this.state.requests.length;

    let totalAttendance = 0;
    let presentAttendance = 0;
    if (this.state.attendance?.summary) {
      totalAttendance = this.state.attendance.summary.total_workers;
      presentAttendance = this.state.attendance.summary.present_workers;
    }

    let todayRev = 0;
    if (this.state.payments?.summary) {
      todayRev = this.state.payments.summary.today_total_amount;
    }

    return {
      totalWorkers,
      verifiedWorkers,
      pendingRequests,
      totalRequests,
      totalAttendance,
      presentAttendance,
      todayRevenue: todayRev
    };
  }
}

export const ownerStore = new OwnerStore();
