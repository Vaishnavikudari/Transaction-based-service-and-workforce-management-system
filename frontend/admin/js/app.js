/**
 * Main Application Orchestrator & Router
 * Manages session guard, 4-card navigation grid, view switching, and reactive store subscriptions.
 */

import { store } from './store.js';
import { getSession, clearSession, renderLoginView } from './views/loginView.js';
import { renderOwnersView } from './views/ownersView.js';
import { renderWorkersView } from './views/workersView.js';
import { renderServicesView } from './views/servicesView.js';
import { renderRequestsView } from './views/requestsView.js';
import { initModalListeners } from './modal.js';
import { showToast } from './toast.js';

class App {
  constructor() {
    this.activeTab = 'owners'; // 'owners', 'workers', 'services', 'requests'
    this.init();
  }

  async init() {
    initModalListeners();

    window.addEventListener('admin:unauthorized', () => {
      clearSession();
      showToast('Session expired or unauthorized. Please log in again.', 'warning', 'Session Expired');
      this.showLogin();
    });

    // Subscribe to store updates to update nav counters reactively
    store.subscribe(() => {
      this.updateNavCounters();
      this.refreshCurrentView();
    });

    // Check if valid authenticated session exists
    const session = getSession();
    if (!session || !session.token || String(session.token).startsWith('auth_')) {
      clearSession();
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
      renderLoginView(loginContainer, async (session) => {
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

    // Set user profile info
    const userNameEl = document.getElementById('header-user-name');
    if (userNameEl) userNameEl.textContent = session.name || 'Administrator';

    // Attach logout button listener
    const logoutBtn = document.getElementById('header-logout-btn');
    if (logoutBtn) {
      logoutBtn.onclick = () => {
        clearSession();
        showToast('Logged out securely.', 'info', 'Session Terminated');
        this.showLogin();
      };
    }

    // Setup 4-Card Nav Grid listeners
    this.setupNavGrid();

    // Render immediately with existing/cached data
    this.updateNavCounters();
    this.switchTab(this.activeTab);

    // Sync with Neon PostgreSQL database in background
    try {
      const synced = await store.syncWithDatabase();
      if (synced) {
        showToast('Connected to Neon PostgreSQL database.', 'success', 'Database Active');
        this.updateNavCounters();
        this.refreshCurrentView();
      }
    } catch (e) {
      console.warn("Database sync encountered error:", e);
    }
  }

  setupNavGrid() {
    if (this._navGridInitialized) return;
    this._navGridInitialized = true;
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
    const metrics = store.getMetrics();

    // 1. Service Owner List: Displays verified enterprise count
    const ownersCounter = document.getElementById('nav-counter-owners');
    if (ownersCounter) ownersCounter.textContent = metrics.verifiedOwners;

    // 2. Worker List: Displays verified field worker count
    const workersCounter = document.getElementById('nav-counter-workers');
    if (workersCounter) workersCounter.textContent = metrics.verifiedWorkers;

    // 3. Services & Pricing: Displays count of active fixed-price service types
    const servicesCounter = document.getElementById('nav-counter-services');
    if (servicesCounter) servicesCounter.textContent = metrics.totalServices;

    // 4. Onboarding Requests: Displays live badge counter of pending applications
    const requestsCounter = document.getElementById('nav-counter-requests');
    if (requestsCounter) requestsCounter.textContent = metrics.pendingRequests;

    const requestsBadge = document.getElementById('nav-badge-requests');
    if (requestsBadge) {
      requestsBadge.textContent = `${metrics.pendingRequests} Pending`;
    }
  }

  switchTab(tabId) {
    this.activeTab = tabId;

    // Update nav cards active state
    document.querySelectorAll('.nav-card').forEach(card => {
      if (card.getAttribute('data-tab') === tabId) {
        card.classList.add('active');
        card.setAttribute('aria-selected', 'true');
      } else {
        card.classList.remove('active');
        card.setAttribute('aria-selected', 'false');
      }
    });

    // Render corresponding view
    this.refreshCurrentView();
  }

  refreshCurrentView() {
    const viewContainer = document.getElementById('view-content-container');
    if (!viewContainer) return;

    if (this.activeTab === 'owners') {
      renderOwnersView(viewContainer);
    } else if (this.activeTab === 'workers') {
      renderWorkersView(viewContainer);
    } else if (this.activeTab === 'services') {
      renderServicesView(viewContainer);
    } else if (this.activeTab === 'requests') {
      renderRequestsView(viewContainer);
    }
  }
}

// Instantiate on DOM load
document.addEventListener('DOMContentLoaded', () => {
  new App();
});
