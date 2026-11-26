/**
 * Service Owner Dashboard Application Orchestrator & Router
 * Manages 5-card navigation grid, session guard, view switching, and reactive store updates.
 */

import { ownerStore, getOwnerSession, clearOwnerSession } from './store.js';
import { renderOwnerLoginView } from './views/loginView.js';
import { renderWorkersView } from './views/workersView.js';
import { renderAttendanceView } from './views/attendanceView.js';
import { renderRequestsView } from './views/requestsView.js';
import { renderRegistrationView } from './views/registrationView.js';
import { renderPaymentsView } from './views/paymentsView.js';
import { initModalListeners } from './modal.js';
import { showToast } from './toast.js';

class ServiceOwnerApp {
  constructor() {
    this.activeTab = 'workers'; // 'workers', 'attendance', 'requests', 'verification', 'payments'
    this._navInitialized = false;
    this.init();
  }

  async init() {
    initModalListeners();

    // Subscribe to store updates to keep nav counters in sync
    ownerStore.subscribe(() => {
      this.updateNavCounters();
      this.refreshCurrentView();
    });

    // Redirect to login if backend rejects token with 401
    window.addEventListener('owner:unauthorized', () => {
      clearOwnerSession();
      showToast('Session expired or unauthorized. Please log in again.', 'warning', 'Authentication Required');
      this.showLogin();
    });

    // Check for authenticated session with valid JWT token
    const session = getOwnerSession();
    if (!session || session.role !== 'SERVICE_OWNER' || !session.token) {
      clearOwnerSession();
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
      renderOwnerLoginView(loginContainer, async (session) => {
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
    const enterpriseNameEl = document.getElementById('header-enterprise-name');
    const ownerAreaEl = document.getElementById('header-owner-area');
    if (enterpriseNameEl) enterpriseNameEl.textContent = session.business_name || 'Enterprise Owner';
    if (ownerAreaEl) ownerAreaEl.textContent = `${session.owner_id} • ${session.operating_area || 'Hubballi'}`;

    // Logout button listener
    const logoutBtn = document.getElementById('header-logout-btn');
    if (logoutBtn) {
      logoutBtn.onclick = () => {
        clearOwnerSession();
        showToast('Logged out of enterprise session.', 'info', 'Session Ended');
        this.showLogin();
      };
    }

    // Setup 5-card navigation grid
    this.setupNavGrid();

    // Immediate initial render
    this.updateNavCounters();
    this.switchTab(this.activeTab);

    // Sync live database data
    try {
      const synced = await ownerStore.syncWithDatabase();
      if (synced) {
        this.updateNavCounters();
        this.refreshCurrentView();
      }
    } catch (e) {
      console.warn("Sync error:", e);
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
    const metrics = ownerStore.getMetrics();
    const state = ownerStore.getState();

    // 1. Worker Management counter
    const workersCounter = document.getElementById('nav-counter-workers');
    if (workersCounter) workersCounter.textContent = metrics.totalWorkers;

    // 2. Attendance counter
    const attendanceCounter = document.getElementById('nav-counter-attendance');
    if (attendanceCounter) attendanceCounter.textContent = `${metrics.presentAttendance}/${metrics.totalAttendance || metrics.totalWorkers}`;

    // 3. Customer Requests counter
    const requestsCounter = document.getElementById('nav-counter-requests');
    if (requestsCounter) requestsCounter.textContent = metrics.pendingRequests;

    // 4. Worker Registration counter (capacity)
    const capacityCounter = document.getElementById('nav-counter-verification');
    if (capacityCounter) capacityCounter.textContent = `${metrics.totalWorkers}/6`;

    // 5. Payments counter (today revenue)
    const paymentsCounter = document.getElementById('nav-counter-payments');
    if (paymentsCounter) paymentsCounter.textContent = `₹${metrics.todayRevenue.toLocaleString()}`;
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
      case 'workers':
        renderWorkersView(container);
        break;
      case 'attendance':
        renderAttendanceView(container);
        break;
      case 'requests':
        renderRequestsView(container);
        break;
      case 'verification':
        renderRegistrationView(container);
        break;
      case 'payments':
        renderPaymentsView(container);
        break;
      default:
        renderWorkersView(container);
    }
  }
}

document.addEventListener('DOMContentLoaded', () => {
  new ServiceOwnerApp();
});
