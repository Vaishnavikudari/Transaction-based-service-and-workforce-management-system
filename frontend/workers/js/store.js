/**
 * Worker Dashboard Store & Reactive State Manager
 * Maintains state for the authenticated field worker.
 */

import {
  workerApiGetProfile,
  workerApiGetAssignments,
  workerApiGetPayments
} from './api.js';

const SESSION_KEY = 'swm_worker_session';

export function getWorkerSession() {
  try {
    const raw = sessionStorage.getItem(SESSION_KEY);
    if (!raw) return null;
    const session = JSON.parse(raw);
    // Require valid token in session
    if (!session || !session.token || !session.worker_id) return null;
    return session;
  } catch (e) {
    return null;
  }
}

export function setWorkerSession(sessionData) {
  sessionStorage.setItem(SESSION_KEY, JSON.stringify(sessionData));
}

export function clearWorkerSession() {
  sessionStorage.removeItem(SESSION_KEY);
}

class WorkerStore {
  constructor() {
    this.listeners = new Set();
    this.state = {
      worker: getWorkerSession() || null,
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

  _notify(eventType = 'data') {
    for (const listener of this.listeners) {
      try {
        listener(this.state, eventType);
      } catch (e) {
        console.error("WorkerStore listener error:", e);
      }
    }
  }

  getState() {
    return this.state;
  }

  getWorkerId() {
    return this.state.worker?.worker_id || null;
  }

  setWorker(workerData) {
    this.state.worker = workerData;
    setWorkerSession(workerData);
    this._notify('data');
  }

  setSelectedBooking(bookingId) {
    this.state.selectedBookingId = bookingId;
    this._notify('selection');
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
    if (!workerId) return false;

    try {
      const [profile, assignments, payments] = await Promise.all([
        workerApiGetProfile(),
        workerApiGetAssignments(),
        workerApiGetPayments()
      ]);

      if (profile) {
        this.state.worker = { ...this.state.worker, ...profile };
        setWorkerSession(this.state.worker);
      }

      if (assignments) {
        this.state.assignments = assignments;
        // If no booking selected and active assignments exist, select first active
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
