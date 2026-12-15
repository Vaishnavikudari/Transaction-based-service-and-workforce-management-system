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
    this.activeTab = 'owners';
    this.init();
  }

  async init() {
    initModalListeners();

    store.subscribe(() => {
      this.updateNavCounters();
      this.refreshCurrentView();
    });

    let isHandlingAuth = false;
    const handleAuthRequired = (e) => {
      if (isHandlingAuth) return;
      isHandlingAuth = true;
      clearSession();
      showToast(e?.detail?.message || 'Administrator authentication required.', 'warning', 'Session Required');
      this.showLogin();
      setTimeout(() => { isHandlingAuth = false; }, 3000);
    };
    window.addEventListener('swm_admin_auth_required', handleAuthRequired);
    window.addEventListener('admin:unauthorized', handleAuthRequired);

    const session = getSession();
    if (!session || session.role !== 'ADMIN' || !session.token || String(session.token).startsWith('auth_')) {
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

    const userNameEl = document.getElementById('header-user-name');
    if (userNameEl) userNameEl.textContent = session.name || 'Administrator';

    const logoutBtn = document.getElementById('header-logout-btn');
    if (logoutBtn) {
      logoutBtn.onclick = () => {
        clearSession();
        showToast('Logged out securely.', 'info', 'Session Terminated');
        this.showLogin();
      };
    }

    this.setupNavGrid();

    this.updateNavCounters();
    this.switchTab(this.activeTab);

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

    const ownersCounter = document.getElementById('nav-counter-owners');
    if (ownersCounter) ownersCounter.textContent = metrics.verifiedOwners;

    const workersCounter = document.getElementById('nav-counter-workers');
    if (workersCounter) workersCounter.textContent = metrics.verifiedWorkers;

    const servicesCounter = document.getElementById('nav-counter-services');
    if (servicesCounter) servicesCounter.textContent = metrics.totalServices;

    const requestsCounter = document.getElementById('nav-counter-requests');
    if (requestsCounter) requestsCounter.textContent = metrics.pendingRequests;

    const requestsBadge = document.getElementById('nav-badge-requests');
    if (requestsBadge) {
      requestsBadge.textContent = `${metrics.pendingRequests} Pending`;
    }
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

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', () => {
    new App();
  });
} else {
  new App();
}
