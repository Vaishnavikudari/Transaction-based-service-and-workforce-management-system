import { ownerStore, getOwnerSession, clearOwnerSession, setOwnerSession } from './store.js';
import { renderOwnerLoginView } from './views/loginView.js';
import { renderWorkersView } from './views/workersView.js';
import { renderAttendanceView } from './views/attendanceView.js';
import { renderRequestsView } from './views/requestsView.js';
import { renderRegistrationView } from './views/registrationView.js';
import { renderPaymentsView } from './views/paymentsView.js';
import { renderCandidateSearchView } from './views/candidateSearchView.js';
import { renderOwnerAccountView } from './views/accountView.js';
import { ownerApiChangePassword } from './api.js';
import { initModalListeners } from './modal.js';
import { showToast } from './toast.js';
import { renderPasswordChangeForm } from '../../shared/js/passwordUI.js';

class ServiceOwnerApp {
  constructor() {
    this.activeTab = 'requests';
    this._navInitialized = false;
    this.init();
  }

  async init() {
    initModalListeners();

    ownerStore.subscribe(() => {
      const s = getOwnerSession();
      if (!s || s.must_change_password === true) return;
      this.updateNavCounters();
      this.refreshCurrentView();
    });

    let isHandlingExpiry = false;
    const handleAuthExpired = () => {
      if (isHandlingExpiry) return;
      isHandlingExpiry = true;
      clearOwnerSession();
      showToast('Your enterprise session has expired. Please sign in again.', 'warning', 'Session Expired');
      this.showLogin();
      setTimeout(() => { isHandlingExpiry = false; }, 3000);
    };
    window.addEventListener('swm_owner_auth_expired', handleAuthExpired);
    window.addEventListener('owner:unauthorized', handleAuthExpired);
    window.addEventListener('swm_owner_pwd_change_required', () => {
      const s = getOwnerSession();
      if (s) {
        s.must_change_password = true;
        setOwnerSession(s);
        this.showMandatoryPasswordChange(s);
      }
    });

    const session = getOwnerSession();
    if (!session || session.role !== 'SERVICE_OWNER' || !session.token) {
      clearOwnerSession();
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
      renderOwnerLoginView(loginContainer, async (session) => {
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
        roleLabel: 'Service Owner',
        accountDisplayName: session.business_name || session.email,
        onSubmitPasswordChange: (cur, next, conf) => ownerApiChangePassword(cur, next, conf),
        onSuccess: async (updatedSession) => {
          setOwnerSession(updatedSession);
          ownerStore.setOwner(updatedSession);
          showToast('New strong password saved cleanly.', 'success', 'Account Activated');
          await this.showDashboard(updatedSession);
        },
        onCancelSession: () => {
          clearOwnerSession();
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

    ownerStore.setOwner(session);

    const enterpriseNameEl = document.getElementById('header-enterprise-name');
    const ownerAreaEl = document.getElementById('header-owner-area');
    const shortEl = document.getElementById('topbar-owner-short');

    if (enterpriseNameEl) enterpriseNameEl.textContent = session.business_name || 'Enterprise Portal';
    if (ownerAreaEl) ownerAreaEl.textContent = `${session.owner_id} • ${session.operating_area || 'Hubballi'}`;
    if (shortEl) shortEl.textContent = (session.business_name || 'Owner').split(' ')[0];

    const menuBtn = document.getElementById('owner-mobile-menu-btn');
    const sidebar = document.getElementById('portal-sidebar');
    if (menuBtn && sidebar) {
      menuBtn.onclick = () => sidebar.classList.toggle('open');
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

    const sidebar = document.getElementById('portal-sidebar');
    document.querySelectorAll('.nav-card').forEach(card => {
      card.addEventListener('click', () => {
        const tab = card.getAttribute('data-tab');
        if (sidebar) sidebar.classList.remove('open');
        if (tab) {
          if (tab === this.activeTab) {
            ownerStore.syncWithDatabase().then(() => this.refreshCurrentView());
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
    if (workersCounter) workersCounter.textContent = metrics.totalWorkers;

    const attendanceCounter = document.getElementById('nav-counter-attendance');
    if (attendanceCounter) attendanceCounter.textContent = `${metrics.presentAttendance}/${metrics.totalAttendance || metrics.totalWorkers}`;

    const requestsCounter = document.getElementById('nav-counter-requests');
    if (requestsCounter) requestsCounter.textContent = metrics.pendingRequests;

    const capacityCounter = document.getElementById('nav-counter-verification');
    if (capacityCounter) capacityCounter.textContent = `${metrics.totalWorkers}/6`;

    const paymentsCounter = document.getElementById('nav-counter-payments');
    if (paymentsCounter) paymentsCounter.textContent = `₹${metrics.todayRevenue.toLocaleString()}`;

    const kpiPending = document.getElementById('kpi-pending-req');
    if (kpiPending) kpiPending.textContent = metrics.pendingRequests;
    const kpiWorkers = document.getElementById('kpi-active-workers');
    if (kpiWorkers) kpiWorkers.textContent = `${metrics.totalWorkers} / 6`;
    const kpiAtt = document.getElementById('kpi-attendance');
    if (kpiAtt) kpiAtt.textContent = `${metrics.presentAttendance} / ${metrics.totalAttendance || metrics.totalWorkers}`;
    const kpiRev = document.getElementById('kpi-revenue');
    if (kpiRev) kpiRev.textContent = `₹${metrics.todayRevenue.toLocaleString()}`;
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
      case 'security':
        renderOwnerAccountView(container);
        break;
      default:
        renderRequestsView(container);
    }
  }
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', () => new ServiceOwnerApp());
} else {
  new ServiceOwnerApp();
}
