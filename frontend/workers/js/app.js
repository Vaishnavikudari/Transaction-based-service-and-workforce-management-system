import { workerStore, getWorkerSession, clearWorkerSession, setWorkerSession } from './store.js';
import { renderWorkerLoginView } from './views/loginView.js';
import { renderAssignmentsView } from './views/assignmentsView.js';
import { renderLocationView } from './views/locationView.js';
import { renderPaymentsView } from './views/paymentsView.js';
import { renderWorkerAccountView } from './views/accountView.js';
import { workerApiChangePassword } from './api.js';
import { locationTracker } from './tracker.js';
import { initModalListeners } from './modal.js';
import { showToast } from './toast.js';
import { renderPasswordChangeForm } from '../../shared/js/passwordUI.js';

class WorkerApp {
  constructor() {
    this.activeTab = 'assignments';
    this._navInitialized = false;
    this.init();
  }

  async init() {
    initModalListeners();

    workerStore.subscribe((_state, eventType) => {
      const s = getWorkerSession();
      if (!s || s.must_change_password === true) return;
      this.updateNavCounters();
      if (eventType !== 'tracking' && this.activeTab !== 'location') {
        this.refreshCurrentView();
      }
    });

    let isHandlingExpiry = false;
    const handleWorkerAuthExpired = () => {
      if (isHandlingExpiry) return;
      isHandlingExpiry = true;
      if (locationTracker.isTracking()) {
        locationTracker.stopTracking();
      }
      clearWorkerSession();
      showToast('Your worker session has expired. Please sign in again.', 'warning', 'Session Expired');
      this.showLogin();
      setTimeout(() => { isHandlingExpiry = false; }, 3000);
    };
    window.addEventListener('swm_worker_auth_expired', handleWorkerAuthExpired);
    window.addEventListener('worker:unauthorized', handleWorkerAuthExpired);
    window.addEventListener('swm_worker_pwd_change_required', () => {
      const s = getWorkerSession();
      if (s) {
        s.must_change_password = true;
        setWorkerSession(s);
        this.showMandatoryPasswordChange(s);
      }
    });

    const session = getWorkerSession();
    if (!session || session.role !== 'WORKER' || !session.token) {
      this.showLogin();
    } else if (session.must_change_password === true) {
      this.showMandatoryPasswordChange(session);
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
      renderWorkerLoginView(loginContainer, async (session) => {
        if (session.must_change_password === true) {
          this.showMandatoryPasswordChange(session);
        } else {
          await this.showDashboard(session);
        }
      });
    }
  }

  showMandatoryPasswordChange(session) {
    const shell = document.getElementById('portal-shell');
    const header = document.getElementById('app-header');
    const mainContent = document.getElementById('main-content');
    const loginContainer = document.getElementById('login-container');

    if (shell) shell.style.display = 'none';
    if (header) header.style.display = 'none';
    if (mainContent) mainContent.style.display = 'none';
    if (loginContainer) {
      loginContainer.style.display = 'block';
      renderPasswordChangeForm(loginContainer, {
        isMandatory: true,
        roleLabel: 'Worker',
        accountDisplayName: `${session.name || ''} (${session.worker_id || ''})`,
        onSubmitPasswordChange: (cur, next, conf) => workerApiChangePassword(cur, next, conf),
        onSuccess: async (updatedSession) => {
          setWorkerSession(updatedSession);
          workerStore.setWorker(updatedSession);
          showToast('New personal password saved cleanly.', 'success', 'Account Activated');
          await this.showDashboard(updatedSession);
        },
        onCancelSession: () => {
          clearWorkerSession();
          this.showLogin();
        }
      });
    }
  }

  async showDashboard(session) {
    if (session.must_change_password === true) {
      this.showMandatoryPasswordChange(session);
      return;
    }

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

    workerStore.setWorker(session);

    const workerNameEl = document.getElementById('header-worker-name');
    const enterpriseNameEl = document.getElementById('header-worker-enterprise');
    const shortEl = document.getElementById('topbar-worker-short');
    if (workerNameEl) workerNameEl.textContent = `${session.name || 'Field Worker'} (${session.worker_id || 'WK'})`;
    if (enterpriseNameEl) enterpriseNameEl.textContent = `${session.service_owner_name || 'Enterprise'} • ${session.operating_area || 'Hubballi'}`;
    if (shortEl) shortEl.textContent = (session.name || 'Worker').split(' ')[0];

    const menuBtn = document.getElementById('worker-mobile-menu-btn');
    const sidebar = document.getElementById('portal-sidebar');
    if (menuBtn && sidebar) {
      menuBtn.onclick = () => sidebar.classList.toggle('open');
    }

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

    this.setupNavGrid();
    this.updateNavCounters();
    this.switchTab(this.activeTab);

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
    const metrics = workerStore.getMetrics();

    const assignCounter = document.getElementById('nav-counter-assignments');
    if (assignCounter) assignCounter.textContent = metrics.activeCount;

    const locationCounter = document.getElementById('nav-counter-location');
    if (locationCounter) {
      locationCounter.textContent = metrics.isTracking ? 'Live' : 'Idle';
    }

    const paymentsCounter = document.getElementById('nav-counter-payments');
    if (paymentsCounter) paymentsCounter.textContent = metrics.paymentsCount;

    const kpiActive = document.getElementById('kpi-wrk-active');
    if (kpiActive) kpiActive.textContent = metrics.activeCount;
    const kpiGps = document.getElementById('kpi-wrk-gps');
    if (kpiGps) {
      kpiGps.textContent = metrics.isTracking ? 'Live Sharing' : 'Idle';
      kpiGps.style.color = metrics.isTracking ? '#15803d' : '#0f172a';
    }
    const kpiPay = document.getElementById('kpi-wrk-payments');
    if (kpiPay) kpiPay.textContent = metrics.paymentsCount;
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
    const container = document.getElementById('view-content-container');
    if (!container) return;

    switch (this.activeTab) {
      case 'assignments':
        renderAssignmentsView(container, () => this.switchTab('location'));
        break;
      case 'location':
        renderLocationView(container);
        break;
      case 'payments':
        renderPaymentsView(container);
        break;
      case 'account':
        renderWorkerAccountView(container);
        break;
      default:
        renderAssignmentsView(container, () => this.switchTab('location'));
    }
  }
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', () => new WorkerApp());
} else {
  new WorkerApp();
}
