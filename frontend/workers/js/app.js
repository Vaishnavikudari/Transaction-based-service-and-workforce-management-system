/**
 * Worker Dashboard Application Orchestrator & Router
 * Manages 3-card navigation grid, session guard, GPS lifecycle, and reactive store updates.
 */

import { workerStore, getWorkerSession, clearWorkerSession } from './store.js';
import { renderWorkerLoginView } from './views/loginView.js';
import { renderAssignmentsView } from './views/assignmentsView.js';
import { renderLocationView } from './views/locationView.js';
import { renderPaymentsView } from './views/paymentsView.js';
import { locationTracker } from './tracker.js';
import { initModalListeners } from './modal.js';
import { showToast } from './toast.js';

class WorkerApp {
  constructor() {
    this.activeTab = 'assignments'; // 'assignments', 'location', 'payments'
    this._navInitialized = false;
    this.init();
  }

  async init() {
    initModalListeners();

    // Listen for unauthorized events (401 from API) — force logout
    window.addEventListener('worker:unauthorized', () => {
      if (locationTracker.isTracking()) {
        locationTracker.stopTracking();
      }
      clearWorkerSession();
      showToast('Session expired or unauthorized. Please log in again.', 'warning', 'Session Expired');
      this.showLogin();
    });

    // Subscribe to store updates to keep nav counters in sync
    workerStore.subscribe((_state, eventType) => {
      this.updateNavCounters();
      if (eventType === 'data') {
        this.refreshCurrentView();
      }
    });

    // Check for authenticated session — require valid token
    const session = getWorkerSession();
    if (!session || session.role !== 'WORKER' || !session.token) {
      this.showLogin();
    } else {
      await this.showDashboard(session);
    }
  }

  showLogin() {
    const header = document.getElementById('app-header');
    const mainContent = document.getElementById('main-content');
    const loginContainer = document.getElementById('login-container');

    if (header) header.style.display = 'none';
    if (mainContent) mainContent.style.display = 'none';
    if (loginContainer) {
      loginContainer.style.display = 'block';
      renderWorkerLoginView(loginContainer, async (session) => {
        await this.showDashboard(session);
      });
    }
  }

  async showDashboard(session) {
    const loginContainer = document.getElementById('login-container');
    const header = document.getElementById('app-header');
    const mainContent = document.getElementById('main-content');

    if (loginContainer) {
      loginContainer.style.display = 'none';
      loginContainer.innerHTML = '';
    }
    if (header) header.style.display = 'block';
    if (mainContent) mainContent.style.display = 'block';

    // Populate header profile
    const workerNameEl = document.getElementById('header-worker-name');
    const enterpriseNameEl = document.getElementById('header-worker-enterprise');
    if (workerNameEl) workerNameEl.textContent = `${session.name || 'Field Personnel'} (${session.worker_id || 'WK'})`;
    if (enterpriseNameEl) enterpriseNameEl.textContent = `${session.service_owner_name || 'Enterprise'} • ${session.operating_area || 'Hubballi'}`;

    // Logout button listener -> GUARANTEES TRACKING TERMINATION ON LOGOUT
    const logoutBtn = document.getElementById('header-logout-btn');
    if (logoutBtn) {
      logoutBtn.onclick = () => {
        if (locationTracker.isTracking()) {
          locationTracker.stopTracking();
        }
        clearWorkerSession();
        showToast('Worker session terminated securely.', 'info', 'Logged Out');
        this.showLogin();
      };
    }

    // Setup 3-card navigation grid
    this.setupNavGrid();

    // Render immediately
    this.updateNavCounters();
    this.switchTab(this.activeTab);

    // Sync with live PostgreSQL database
    try {
      const synced = await workerStore.syncWithDatabase();
      if (synced) {
        this.updateNavCounters();
        this.refreshCurrentView();
      }
    } catch (e) {
      console.warn("Database sync warning:", e);
    }
  }

  setupNavGrid() {
    if (this._navInitialized) return;
    this._navInitialized = true;

    const navCards = document.querySelectorAll('.nav-card');
    navCards.forEach(card => {
      card.addEventListener('click', () => {
        const tab = card.getAttribute('data-tab');
        if (tab && tab !== this.activeTab) {
          this.switchTab(tab);
        }
      });
    });
  }

  updateNavCounters() {
    const metrics = workerStore.getMetrics();

    // 1. My Assignments Counter
    const assignCounter = document.getElementById('nav-counter-assignments');
    if (assignCounter) assignCounter.textContent = metrics.activeCount;

    // 2. Location Tracking Counter / Indicator
    const locationCounter = document.getElementById('nav-counter-location');
    if (locationCounter) {
      locationCounter.textContent = metrics.isTracking ? 'Active' : 'Idle';
      locationCounter.style.color = metrics.isTracking ? '#1b5e20' : 'var(--text-primary)';
    }

    // 3. Payments Counter
    const paymentsCounter = document.getElementById('nav-counter-payments');
    if (paymentsCounter) paymentsCounter.textContent = metrics.paymentsCount;
  }

  switchTab(tabId) {
    this.activeTab = tabId;

    document.querySelectorAll('.nav-card').forEach(card => {
      if (card.getAttribute('data-tab') === tabId) {
        card.classList.add('active');
        card.setAttribute('aria-selected', 'true');
      } else {
        card.classList.remove('active');
        card.setAttribute('aria-selected', 'false');
      }
    });

    this.refreshCurrentView();
  }

  refreshCurrentView() {
    const container = document.getElementById('view-content-container');
    if (!container) return;

    switch (this.activeTab) {
      case 'assignments':
        renderAssignmentsView(container, (bookingId) => {
          this.switchTab('location');
        });
        break;
      case 'location':
        renderLocationView(container);
        break;
      case 'payments':
        renderPaymentsView(container);
        break;
      default:
        renderAssignmentsView(container);
    }
  }
}

document.addEventListener('DOMContentLoaded', () => {
  new WorkerApp();
});
