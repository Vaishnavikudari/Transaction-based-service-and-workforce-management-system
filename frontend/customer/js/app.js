import { store } from './store.js';
import { customerApi } from './api.js';
import { showToast } from './toast.js';

import { renderLoginView } from './views/loginView.js';
import { renderServicesView } from './views/servicesView.js';
import { renderBookingsView } from './views/bookingsView.js';
import { renderReviewsView } from './views/reviewsView.js';
import { renderProfileView } from './views/profileView.js';

document.addEventListener('DOMContentLoaded', () => {
  const appHeader = document.getElementById('app-header');
  const loginContainer = document.getElementById('login-container');
  const mainContent = document.getElementById('main-content');
  const viewHost = document.getElementById('view-host');

  const headerCustomerName = document.getElementById('header-customer-name');
  const headerCustomerId = document.getElementById('header-customer-id');
  const headerAvatar = document.getElementById('header-avatar');
  const headerLogoutBtn = document.getElementById('header-logout-btn');

  // Handle Logout
  headerLogoutBtn.addEventListener('click', () => {
    store.logout();
    showToast('You have been logged out securely.', 'info');
  });

  // Setup Navigation Tabs
  const navCards = document.querySelectorAll('.nav-card');
  navCards.forEach(card => {
    card.addEventListener('click', () => {
      const tab = card.dataset.tab;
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

  // Reactive render on state changes
  function render(state) {
    const customer = state.currentCustomer;

    if (!customer) {
      // Unauthenticated state
      appHeader.style.display = 'none';
      mainContent.style.display = 'none';
      loginContainer.style.display = 'block';
      renderLoginView(loginContainer);
      return;
    }

    // Authenticated state
    loginContainer.style.display = 'none';
    appHeader.style.display = 'block';
    mainContent.style.display = 'block';

    // Populate Header
    headerCustomerName.textContent = customer.name;
    headerCustomerId.textContent = `${customer.customer_id} • ${customer.phone || 'Customer'}`;
    headerAvatar.textContent = customer.name ? customer.name.charAt(0).toUpperCase() : 'C';

    // Update active tab styling
    navCards.forEach(card => {
      const isSel = card.dataset.tab === state.activeTab;
      card.classList.toggle('active', isSel);
      card.setAttribute('aria-selected', isSel ? 'true' : 'false');
    });

    // Render active tab view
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

    // Refresh dynamic counters
    updateCounters(customer);
  }

  // Handle unauthorized (401) responses by clearing stale session
  window.addEventListener('customer:unauthorized', () => {
    store.logout();
    showToast('Session expired. Please sign in again.', 'warning');
  });

  // Subscribe to reactive store
  store.subscribe(render);

  // Initialize store from localStorage session
  store.init();
  render(store.state);
});
