import { store } from './store.js';
import { apiGetMetrics } from './api.js';
import { getSession, clearSession, renderLoginView } from './views/loginView.js';
import { renderOwnersView } from './views/ownersView.js';
import { renderWorkersView } from './views/workersView.js';
import { renderServicesView } from './views/servicesView.js';
import { renderRequestsView } from './views/requestsView.js';
import {
  renderCustomersView,
  renderBookingsView,
  renderPaymentsView,
  renderReportsView
} from './views/operationsViews.js';
import { initModalListeners } from './modal.js';
import { showToast } from './toast.js';

class App {
  constructor() {
    this.activeTab = 'requests';
    this._navGridInitialized = false;
    this.liveMetrics = null;
    this.init();
  }

  async init() {
    initModalListeners();

    store.subscribe(() => {
      this.updateNavCounters();
      if (['owners', 'workers', 'services', 'requests'].includes(this.activeTab)) {
        this.refreshCurrentView();
      }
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
    const shell = document.getElementById('portal-shell');
    const header = document.getElementById('app-header');
    const mainContent = document.getElementById('main-content');
    const loginContainer = document.getElementById('login-container');

    if (shell) shell.style.display = 'none';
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
    const shell = document.getElementById('portal-shell');
    const header = document.getElementById('app-header');
    const mainContent = document.getElementById('main-content');

    if (loginContainer) {
      loginContainer.style.display = 'none';
      loginContainer.innerHTML = '';
    }
    if (shell) shell.style.display = 'flex';
    if (header) header.style.display = 'flex';
    if (mainContent) mainContent.style.display = 'block';

    const userNameEl = document.getElementById('header-user-name');
    if (userNameEl) userNameEl.textContent = session.name || 'Administrator';

    const menuBtn = document.getElementById('admin-mobile-menu-btn');
    const sidebar = document.getElementById('portal-sidebar');
    if (menuBtn && sidebar) {
      menuBtn.onclick = () => sidebar.classList.toggle('open');
    }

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
      const [synced, dbMetrics] = await Promise.all([store.syncWithDatabase(), apiGetMetrics()]);
      if (dbMetrics) this.liveMetrics = dbMetrics;
      if (synced) {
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
    const sidebar = document.getElementById('portal-sidebar');
    document.querySelectorAll('.nav-card').forEach(card => {
      card.addEventListener('click', () => {
        const tab = card.getAttribute('data-tab');
        if (sidebar) sidebar.classList.remove('open');
        if (tab && tab !== this.activeTab) {
          this.switchTab(tab);
        }
      });
    });
  }

  updateNavCounters() {
    const metrics = store.getMetrics();
    const m = this.liveMetrics || {};

    const ownersCounter = document.getElementById('nav-counter-owners');
    if (ownersCounter) ownersCounter.textContent = metrics.verifiedOwners;

    const workersCounter = document.getElementById('nav-counter-workers');
    if (workersCounter) workersCounter.textContent = metrics.verifiedWorkers;

    const servicesCounter = document.getElementById('nav-counter-services');
    if (servicesCounter) servicesCounter.textContent = metrics.totalServices;

    const requestsCounter = document.getElementById('nav-counter-requests');
    if (requestsCounter) requestsCounter.textContent = metrics.pendingRequests;

    const kpiPending = document.getElementById('kpi-adm-pending');
    if (kpiPending) kpiPending.textContent = metrics.pendingRequests;
    const kpiOwners = document.getElementById('kpi-adm-owners');
    if (kpiOwners) kpiOwners.textContent = metrics.verifiedOwners;
    const kpiWorkers = document.getElementById('kpi-adm-workers');
    if (kpiWorkers) kpiWorkers.textContent = metrics.verifiedWorkers;
    const kpiBk = document.getElementById('kpi-adm-bookings');
    if (kpiBk) kpiBk.textContent = m.totalBookings ?? 0;
    const kpiRev = document.getElementById('kpi-adm-revenue');
    if (kpiRev) {
      const rev = Number(m.completedRevenue || 0).toLocaleString();
      const esc = Number(m.escrowBalance || 0).toLocaleString();
      kpiRev.textContent = `₹${rev} settled • ₹${esc} escrow`;
    }
  }

  switchTab(tabId) {
    this.activeTab = tabId;
    document.querySelectorAll('.nav-card').forEach(card => {
      const match = card.getAttribute('data-tab') === tabId;
      card.classList.toggle('active', match);
      card.setAttribute('aria-selected', match ? 'true' : 'false');
    });
    this.refreshCurrentView();
  }

  refreshCurrentView() {
    const viewContainer = document.getElementById('view-content-container');
    if (!viewContainer) return;

    switch (this.activeTab) {
      case 'owners':
        renderOwnersView(viewContainer);
        break;
      case 'workers':
        renderWorkersView(viewContainer);
        break;
      case 'customers':
        renderCustomersView(viewContainer);
        break;
      case 'bookings':
        renderBookingsView(viewContainer);
        break;
      case 'payments':
        renderPaymentsView(viewContainer);
        break;
      case 'services':
        renderServicesView(viewContainer);
        break;
      case 'requests':
        renderRequestsView(viewContainer);
        break;
      case 'reports':
        renderReportsView(viewContainer);
        break;
      default:
        renderRequestsView(viewContainer);
    }
  }
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', () => new App());
} else {
  new App();
}
