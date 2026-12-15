import { ownerStore, getOwnerSession, clearOwnerSession } from './store.js';
import { renderOwnerLoginView } from './views/loginView.js';
import { renderWorkersView } from './views/workersView.js';
import { renderAttendanceView } from './views/attendanceView.js';
import { renderRequestsView } from './views/requestsView.js';
import { renderRegistrationView } from './views/registrationView.js';
import { renderPaymentsView } from './views/paymentsView.js';
import { renderCandidateSearchView } from './views/candidateSearchView.js';
import { initModalListeners } from './modal.js';
import { showToast } from './toast.js';

class ServiceOwnerApp {
  constructor() {
    this.activeTab = 'workers';
    this._navInitialized = false;
    this.init();
  }

  async init() {
    initModalListeners();

    ownerStore.subscribe(() => {
      this.updateNavCounters();
      this.refreshCurrentView();
    });

    let isHandlingExpiry = false;
    const handleAuthExpired = () => {
      if (isHandlingExpiry) return;
      isHandlingExpiry = true;
      clearOwnerSession();
      showToast('Your enterprise session has expired. Please log in again.', 'warning', 'Session Expired');
      this.showLogin();
      setTimeout(() => { isHandlingExpiry = false; }, 3000);
    };
    window.addEventListener('swm_owner_auth_expired', handleAuthExpired);
    window.addEventListener('owner:unauthorized', handleAuthExpired);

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

    ownerStore.setOwner(session);

    const enterpriseNameEl = document.getElementById('header-enterprise-name');
    const ownerAreaEl = document.getElementById('header-owner-area');

    if (enterpriseNameEl) {
      enterpriseNameEl.textContent = session.business_name || 'Enterprise Owner';
    }

    if (ownerAreaEl) {
      ownerAreaEl.textContent = `${session.owner_id} • ${session.operating_area || 'Hubballi'}`;
    }

    const logoutBtn = document.getElementById('header-logout-btn');

    if (logoutBtn) {
      logoutBtn.onclick = () => {
        clearOwnerSession();
        showToast('Logged out of enterprise session.', 'info', 'Session Ended');
        this.showLogin();
      };
    }

    this.setupNavGrid();

    this.updateNavCounters();
    this.switchTab(this.activeTab);

    try {
      const synced = await ownerStore.syncWithDatabase();

      if (synced) {
        this.updateNavCounters();
        this.refreshCurrentView();
      }
    } catch (e) {
      console.warn('Sync error:', e);
    }
  }

  setupNavGrid() {
    if (this._navInitialized) return;
    this._navInitialized = true;

    const navCards = document.querySelectorAll('.nav-card');

    navCards.forEach(card => {
      card.addEventListener('click', () => {
        const tab = card.getAttribute('data-tab');
        if (tab) {
          if (tab === this.activeTab) {
            ownerStore.syncWithDatabase().then(() => {
              this.refreshCurrentView();
            });
          } else {
            this.switchTab(tab);
          }
        }
      });
    });
  }

  updateNavCounters() {
    const metrics = ownerStore.getMetrics();

    const workersCounter = document.getElementById('nav-counter-workers');
    if (workersCounter) {
      workersCounter.textContent = metrics.totalWorkers;
    }

    const attendanceCounter = document.getElementById('nav-counter-attendance');
    if (attendanceCounter) {
      attendanceCounter.textContent = `${metrics.presentAttendance}/${metrics.totalAttendance || metrics.totalWorkers}`;
    }

    const requestsCounter = document.getElementById('nav-counter-requests');
    if (requestsCounter) {
      requestsCounter.textContent = metrics.pendingRequests;
    }

    const capacityCounter = document.getElementById('nav-counter-verification');
    if (capacityCounter) {
      capacityCounter.textContent = `${metrics.totalWorkers}/6`;
    }

    const paymentsCounter = document.getElementById('nav-counter-payments');
    if (paymentsCounter) {
      paymentsCounter.textContent = `₹${metrics.todayRevenue.toLocaleString()}`;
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

      case 'candidate-search':
        renderCandidateSearchView(container);
        break;

      default:
        renderWorkersView(container);
    }
  }
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', () => {
    new ServiceOwnerApp();
  });
} else {
  new ServiceOwnerApp();
}
