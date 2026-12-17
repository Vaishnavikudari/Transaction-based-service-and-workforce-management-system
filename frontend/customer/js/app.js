import { store } from './store.js';
import { customerApi } from './api.js';
import { showToast } from './toast.js';

import { renderLoginView } from './views/loginView.js';
import { renderServicesView } from './views/servicesView.js';
import { renderBookingsView } from './views/bookingsView.js';
import { renderReviewsView } from './views/reviewsView.js';
import { renderProfileView } from './views/profileView.js';

function initCustomerApp() {
  const portalShell = document.getElementById('portal-shell');
  const appHeader = document.getElementById('app-header');
  const loginContainer = document.getElementById('login-container');
  const mainContent = document.getElementById('main-content');
  const viewHost = document.getElementById('view-host');
  const sidebar = document.getElementById('portal-sidebar');
  const mobileMenuBtn = document.getElementById('customer-mobile-menu-btn');

  if (mobileMenuBtn && sidebar) {
    mobileMenuBtn.addEventListener('click', () => sidebar.classList.toggle('open'));
  }

  const headerCustomerName = document.getElementById('header-customer-name');
  const headerCustomerId = document.getElementById('header-customer-id');
  const headerAvatar = document.getElementById('header-avatar');
  const headerLogoutBtn = document.getElementById('header-logout-btn');

  if (headerLogoutBtn) {
    headerLogoutBtn.addEventListener('click', () => {
      store.logout();
      window.location.href = '/?logged_out=1&role=CUSTOMER';
    });
  }

  window.addEventListener('swm_auth_expired', () => {
    store.logout();
    showToast('Your session has expired. Please log in again.', 'warning');
  });

  const navCards = document.querySelectorAll('.nav-card');
  navCards.forEach(card => {
    card.addEventListener('click', () => {
      const tab = card.dataset.tab;
      if (sidebar) sidebar.classList.remove('open');
      if (tab) {
        store.setActiveTab(tab);
      }
    });
  });

  async function updateCounters(customer) {
    if (!customer) return;
    try {
      const bRes = await customerApi.getBookings(customer.customer_id);
      if (bRes.success && Array.isArray(bRes.data)) {
        const bookingsCounter = document.getElementById('nav-counter-bookings');
        if (bookingsCounter) bookingsCounter.textContent = bRes.data.length;
      }

      const rRes = await customerApi.getReviews(customer.customer_id);
      if (rRes.success) {
        const reviewsCounter = document.getElementById('nav-counter-reviews');
        const pendingCount = rRes.pending_review_bookings?.length || 0;
        if (reviewsCounter) {
          reviewsCounter.textContent = pendingCount > 0 ? `! ${pendingCount}` : '★';
        }
      }
    } catch (e) {
      console.error('Error updating nav counters:', e);
    }
  }

  function render(state) {
    const customer = state.currentCustomer;
    const isValidCustomerSession = Boolean(
      customer &&
      customer.token &&
      customer.customer_id &&
      (!customer.role || customer.role === 'CUSTOMER')
    );

    if (!isValidCustomerSession) {
      if (customer) {
        localStorage.removeItem('swm_customer_session');
        state.currentCustomer = null;
      }
      if (portalShell) portalShell.style.display = 'none';
      if (appHeader) appHeader.style.display = 'none';
      if (mainContent) mainContent.style.display = 'none';
      if (loginContainer) {
        loginContainer.style.display = 'block';
        renderLoginView(loginContainer);
      }
      return;
    }

    if (loginContainer) loginContainer.style.display = 'none';
    if (portalShell) portalShell.style.display = 'flex';
    if (appHeader) appHeader.style.display = 'flex';
    if (mainContent) mainContent.style.display = 'block';

    if (headerCustomerName) headerCustomerName.textContent = customer.name;
    if (headerCustomerId) headerCustomerId.textContent = `${customer.customer_id} • ${customer.phone || 'Customer'}`;
    if (headerAvatar) headerAvatar.textContent = customer.name ? customer.name.charAt(0).toUpperCase() : 'C';

    navCards.forEach(card => {
      const isSel = card.dataset.tab === state.activeTab;
      card.classList.toggle('active', isSel);
      card.setAttribute('aria-selected', isSel ? 'true' : 'false');
    });

    if (viewHost) {
      switch (state.activeTab) {
        case 'services':
          renderServicesView(viewHost);
          break;
        case 'bookings':
          renderBookingsView(viewHost);
          break;
        case 'reviews':
          renderReviewsView(viewHost);
          break;
        case 'profile':
          renderProfileView(viewHost);
          break;
        default:
          renderServicesView(viewHost);
          break;
      }
    }

    updateCounters(customer);
  }

  window.addEventListener('customer:unauthorized', () => {
    store.logout();
    showToast('Session expired. Please sign in again.', 'warning');
  });

  store.subscribe(render);

  store.init();
  render(store.state);
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', initCustomerApp);
} else {
  initCustomerApp();
}
