/**
 * Data Layer & Application State Management
 * Connects directly to Neon PostgreSQL / Prisma API backend,
 * and maintains reactive subscribers across the Admin Portal views.
 */

import {
  apiGetMetrics,
  apiGetOwners,
  apiGetWorkers,
  apiGetServices,
  apiGetRequests,
  apiDecommissionWorker,
  apiCreateService,
  apiAcceptRequest,
  apiRejectRequest,
  checkBackendHealth
} from './api.js';

const STORAGE_KEY = 'swm_admin_store_v2';

class Store {
  constructor() {
    this.listeners = new Set();
    this.isDbConnected = false;
    this.state = this._loadCachedState();
  }

  _loadCachedState() {
    try {
      const persisted = localStorage.getItem(STORAGE_KEY);
      if (persisted) {
        const parsed = JSON.parse(persisted);
        if (parsed.service_owners && parsed.workers && parsed.service_types && parsed.requests) {
          return parsed;
        }
      }
    } catch (e) {
      console.warn("Could not read from localStorage, initializing empty state", e);
    }

    return {
      service_owners: [],
      workers: [],
      service_types: [],
      requests: []
    };
  }

  _persist(stateToPersist = this.state) {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(stateToPersist));
    } catch (e) {
      console.error("Failed to persist state to localStorage", e);
    }
  }

  _notify() {
    this._persist();
    for (const listener of this.listeners) {
      try {
        listener(this.state);
      } catch (e) {
        console.error("Listener error in store subscription", e);
      }
    }
  }

  subscribe(listener) {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  getState() {
    return this.state;
  }

  // Load all live records from Neon PostgreSQL database
  async syncWithDatabase() {
    try {
      const health = await checkBackendHealth();
      this.isDbConnected = health.connected;

      if (!this.isDbConnected) {
        console.warn("Backend API not reachable at http://localhost:5000; serving from local cache.");
        return false;
      }

      console.log("Syncing admin portal with Neon PostgreSQL database...");

      const [owners, workers, services, requests] = await Promise.all([
        apiGetOwners(),
        apiGetWorkers(),
        apiGetServices(),
        apiGetRequests()
      ]);

      if (owners && workers && services) {
        this.state.service_owners = owners;
        this.state.workers = workers;
        this.state.service_types = services;
        this.state.requests = requests || [];

        this._notify();
        console.log(`Neon PostgreSQL sync complete: ${owners.length} owners, ${workers.length} workers, ${services.length} services loaded.`);
        return true;
      }
    } catch (err) {
      console.error("Database synchronization failed:", err);
    }
    return false;
  }

  // Statistics & Aggregations
  getMetrics() {
    const totalOwners = this.state.service_owners.length;
    const verifiedOwners = this.state.service_owners.filter(o => o.is_verified).length;
    
    const totalWorkers = this.state.workers.length;
    const verifiedWorkers = this.state.workers.filter(w => w.is_verified).length;
    
    const totalServices = this.state.service_types.length;
    
    const pendingRequests = this.state.requests.filter(r => r.status === 'pending').length;

    const prices = this.state.service_types.map(s => Number(s.price));
    const avgTariff = prices.length ? Math.round(prices.reduce((a, b) => a + b, 0) / prices.length) : 0;
    const minTariff = prices.length ? Math.min(...prices) : 0;
    const maxTariff = prices.length ? Math.max(...prices) : 0;

    return {
      totalOwners,
      verifiedOwners,
      totalWorkers,
      verifiedWorkers,
      totalServices,
      pendingRequests,
      avgTariff,
      minTariff,
      maxTariff,
      isDbConnected: this.isDbConnected
    };
  }

  getWorkersByOwner(ownerId) {
    return this.state.workers.filter(w => w.owner_id === ownerId);
  }

  getServicesByOwner(ownerId) {
    return this.state.service_types.filter(s => s.owner_ids && s.owner_ids.includes(ownerId));
  }

  // Max 6 workers capacity limit
  getOwnerCapacity(ownerId) {
    const ownerWorkers = this.getWorkersByOwner(ownerId);
    return {
      current: ownerWorkers.length,
      max: 6,
      isFull: ownerWorkers.length >= 6
    };
  }

  // Decommission Worker (calls DB API)
  async decommissionWorker(workerId, reason) {
    const apiRes = await apiDecommissionWorker(workerId, reason);
    if (apiRes && apiRes.success) {
      await this.syncWithDatabase();
      return apiRes;
    }

    // Fallback local decommission
    const workerIndex = this.state.workers.findIndex(w => w.worker_id === workerId);
    if (workerIndex === -1) {
      return { success: false, message: "Worker not found." };
    }
    const worker = this.state.workers[workerIndex];
    this.state.workers.splice(workerIndex, 1);
    this._notify();
    return {
      success: true,
      message: `Worker ${worker.name} decommissioned locally (${reason}).`
    };
  }

  // Add Service (calls DB API)
  async addService({ service_name, owner_id, category, price, duration_min, description }) {
    const apiRes = await apiCreateService({
      service_name,
      owner_id,
      category,
      price: Number(price),
      duration_min: Number(duration_min),
      description
    });

    if (apiRes && apiRes.success) {
      await this.syncWithDatabase();
      return apiRes;
    }

    if (apiRes && !apiRes.success && apiRes.message) {
      return apiRes;
    }

    // Fallback local add
    const owner = this.state.service_owners.find(o => o.owner_id === owner_id);
    const newServiceId = `SRV-${String(this.state.service_types.length + 301).padStart(3, '0')}`;
    const newService = {
      service_id: newServiceId,
      owner_ids: [owner_id],
      service_name: service_name.trim(),
      category,
      price: Number(price),
      duration_min: Number(duration_min),
      description: description ? description.trim() : "Standard certified field service."
    };
    this.state.service_types.push(newService);
    this._notify();
    return {
      success: true,
      message: `Service '${newService.service_name}' added locally.`
    };
  }

  // Accept and Verify Request (calls DB API)
  async acceptRequest(requestId) {
    const apiRes = await apiAcceptRequest(requestId);
    if (apiRes && apiRes.success) {
      await this.syncWithDatabase();
      return apiRes;
    }

    // Fallback local accept
    const req = this.state.requests.find(r => r.request_id === requestId);
    if (req) {
      req.status = "accepted";
      req.reviewed_at = new Date().toLocaleString('en-GB');
      this._notify();
      return { success: true, message: `Application ${requestId} marked accepted.` };
    }

    return { success: false, message: "Request not found." };
  }

  // Reject Request (calls DB API)
  async rejectRequest(requestId, category, remarks) {
    const apiRes = await apiRejectRequest(requestId, category, remarks);
    if (apiRes && apiRes.success) {
      await this.syncWithDatabase();
      return apiRes;
    }

    // Fallback local reject
    const req = this.state.requests.find(r => r.request_id === requestId);
    if (req) {
      req.status = "rejected";
      req.rejection_reason = `${category}: ${remarks.trim()}`;
      req.reviewed_at = new Date().toLocaleString('en-GB');
      this._notify();
      return { success: true, message: `Application ${requestId} marked rejected.` };
    }

    return { success: false, message: "Request not found." };
  }
}

export const store = new Store();
