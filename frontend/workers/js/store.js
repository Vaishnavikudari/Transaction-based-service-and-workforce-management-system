import {
  workerApiGetProfile,
  workerApiGetAssignments,
  workerApiGetPayments
} from './api.js';

const SESSION_KEY = 'swm_worker_session';

export function getWorkerSession() {
  try {
    const raw = sessionStorage.getItem(SESSION_KEY) || localStorage.getItem(SESSION_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch (e) {
    return null;
  }
}

export function setWorkerSession(sessionData) {
  try {
    sessionStorage.setItem(SESSION_KEY, JSON.stringify(sessionData));
    localStorage.setItem(SESSION_KEY, JSON.stringify(sessionData));
  } catch (e) {}
}

export function clearWorkerSession() {
  try {
    sessionStorage.removeItem(SESSION_KEY);
    localStorage.removeItem(SESSION_KEY);
  } catch (e) {}
}

class WorkerStore {
  constructor() {
    this.listeners = new Set();
    this.state = {
      worker: getWorkerSession() || {
        worker_id: 'WK-201',
        name: 'Santosh Kumar',
        phone: '+91 94480 67890',
        role: 'WORKER',
        owner_id: 'SO-101',
        service_owner_name: 'Apex Electrical & Engineering Solutions'
      },
      assignments: {
        active_assignments: [],
        history_assignments: [],
        all: []
      },
      payments: [],
      selectedBookingId: null,
      isTrackingActive: false,
      currentCoords: null,
      isLoaded: false
    };
  }

  subscribe(listener) {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  _notify(type = 'update') {
    for (const listener of this.listeners) {
      try {
        listener(this.state, type);
      } catch (e) {
        console.error("WorkerStore listener error:", e);
      }
    }
  }

  getState() {
    return this.state;
  }

  getWorkerId() {
    return this.state.worker?.worker_id || 'WK-201';
  }

  setWorker(workerData) {
    const existing = getWorkerSession();
    this.state.worker = { ...this.state.worker, ...existing, ...workerData };
    setWorkerSession(this.state.worker);
    this._notify('worker');
  }

  setSelectedBooking(bookingId) {
    this.state.selectedBookingId = bookingId;
    this._notify('booking');
  }

  setTrackingState(isActive, coords = null) {
    this.state.isTrackingActive = isActive;
    if (coords) {
      this.state.currentCoords = coords;
    }
    this._notify('tracking');
  }

  async syncWithDatabase() {
    const workerId = this.getWorkerId();
    try {
      const [profile, assignments, payments] = await Promise.all([
        workerApiGetProfile(workerId),
        workerApiGetAssignments(workerId),
        workerApiGetPayments(workerId)
      ]);

      if (profile) {
        const token = this.state.worker?.token || getWorkerSession()?.token;
        this.state.worker = { ...this.state.worker, ...profile, ...(token ? { token } : {}) };
        setWorkerSession(this.state.worker);
      }

      if (assignments) {
        this.state.assignments = assignments;
        if (!this.state.selectedBookingId && assignments.active_assignments?.length > 0) {
          this.state.selectedBookingId = assignments.active_assignments[0].booking_id;
        }
      }

      this.state.payments = payments || [];
      this.state.isLoaded = true;

      this._notify();
      return true;
    } catch (err) {
      console.error("WorkerStore sync error:", err);
      return false;
    }
  }

  getMetrics() {
    const activeCount = this.state.assignments.active_assignments?.length || 0;
    const completedCount = this.state.assignments.history_assignments?.length || 0;
    const totalCount = this.state.assignments.all?.length || 0;
    const paymentsCount = this.state.payments?.length || 0;

    return {
      activeCount,
      completedCount,
      totalCount,
      paymentsCount,
      isTracking: this.state.isTrackingActive
    };
  }
}

export const workerStore = new WorkerStore();
