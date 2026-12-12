import { customerApi } from '../api.js';
import { store } from '../store.js';
import { showToast } from '../toast.js';

export async function renderBookingsView(container) {
  const customer = store.state.currentCustomer;
  if (!customer) return;

  container.innerHTML = `
    <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 24px; flex-wrap: wrap; gap: 12px;">
      <div>
        <h2 style="margin: 0 0 4px 0; font-size: 1.4rem; color: #0f172a; font-weight: 700;">My Service Bookings</h2>
        <p style="margin: 0; color: #64748b; font-size: 0.9rem;">Track real-time status of all your booked service requests.</p>
      </div>

      <!-- Filter Buttons -->
      <div style="display: flex; gap: 8px;">
        <button class="btn-filter active" data-filter="all" style="padding: 6px 14px; border-radius: 20px; border: 1px solid #cbd5e1; background: var(--primary-maroon); color: #fff; font-size: 0.825rem; font-weight: 600; cursor: pointer;">All</button>
        <button class="btn-filter" data-filter="active" style="padding: 6px 14px; border-radius: 20px; border: 1px solid #cbd5e1; background: #fff; color: #475569; font-size: 0.825rem; font-weight: 600; cursor: pointer;">Active</button>
        <button class="btn-filter" data-filter="Completed" style="padding: 6px 14px; border-radius: 20px; border: 1px solid #cbd5e1; background: #fff; color: #475569; font-size: 0.825rem; font-weight: 600; cursor: pointer;">Completed</button>
      </div>
    </div>

    <div id="bookings-list-container">
      <div style="text-align: center; padding: 40px; color: #64748b;">Loading your bookings...</div>
    </div>
  `;

  const listContainer = container.querySelector('#bookings-list-container');
  let allBookings = [];

  function renderList(bookings) {
    if (bookings.length === 0) {
      listContainer.innerHTML = `
        <div class="customer-empty-state">
          <svg width="48" height="48" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="4" width="18" height="18" rx="2" ry="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/></svg>
          <h3>No Bookings Found</h3>
          <p>You haven't requested any services in this view.</p>
          <button class="auth-btn-primary" id="btn-browse-services-empty" style="width: auto; padding: 8px 18px; margin-top: 12px;">Browse & Book Services</button>
        </div>
      `;
      const btn = listContainer.querySelector('#btn-browse-services-empty');
      if (btn) btn.addEventListener('click', () => store.setActiveTab('services'));
      return;
    }

    listContainer.innerHTML = `
      <div style="display: flex; flex-direction: column; gap: 16px;">
        ${bookings.map(b => {
          const status = b.status || 'Pending';
          let badgeClass = 'badge-pending';
          if (status === 'Accepted') badgeClass = 'badge-accepted';
          if (status === 'In Progress') badgeClass = 'badge-inprogress';
          if (status === 'Completed') badgeClass = 'badge-completed';
          if (status === 'Cancelled' || status === 'Rejected') badgeClass = 'badge-cancelled';

          return `
            <div style="background: #ffffff; border: 1px solid #e2e8f0; border-radius: 12px; padding: 20px; box-shadow: 0 2px 6px rgba(0,0,0,0.03); transition: border-color 0.2s ease;">
              <div style="display: flex; justify-content: space-between; align-items: flex-start; margin-bottom: 12px; flex-wrap: wrap; gap: 8px;">
                <div>
                  <div style="display: flex; align-items: center; gap: 10px;">
                    <span style="font-family: monospace; font-weight: 700; color: var(--primary-maroon); font-size: 0.95rem; background: var(--maroon-light); padding: 3px 8px; border-radius: 6px;">
                      ${b.booking_id}
                    </span>
                    <span style="font-size: 0.85rem; color: #64748b; font-weight: 500;">
                      ${b.main_service} Service
                    </span>
                  </div>
                  <h3 style="margin: 8px 0 4px 0; font-size: 1.15rem; color: #0f172a; font-weight: 700;">
                    ${b.service_type || b.service_name}
                  </h3>
                </div>

                <div style="display: flex; align-items: center; gap: 8px;">
                  <span class="status-badge ${badgeClass}" style="padding: 6px 14px; border-radius: 20px; font-size: 0.8rem; font-weight: 700; text-transform: uppercase; letter-spacing: 0.04em;">
                    ${status}
                  </span>
                </div>
              </div>

              <!-- Details Grid -->
              <div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(200px, 1fr)); gap: 14px; background: #f8fafc; padding: 14px 16px; border-radius: 8px; font-size: 0.875rem; margin-bottom: 14px;">
                <div>
                  <span style="color: #64748b; display: block; font-size: 0.775rem;">Service Provider & Shop</span>
                  <strong style="color: #1e293b;">${b.shop_name}</strong>
                  <div style="color: #64748b; font-size: 0.8rem;">📍 ${b.shop_location}</div>
                </div>

                <div>
                  <span style="color: #64748b; display: block; font-size: 0.775rem;">Date & Slot</span>
                  <strong style="color: #1e293b;">🗓 ${b.slot_date}</strong>
                  <div style="color: #64748b; font-size: 0.8rem;">⏱ ${b.slot_time}</div>
                </div>

                <div>
                  <span style="color: #64748b; display: block; font-size: 0.775rem;">Assigned Technician</span>
                  ${b.worker_name ? `
                    <strong style="color: #166534;">👤 ${b.worker_name}</strong>
                    <div style="color: #64748b; font-size: 0.8rem;">📞 ${b.worker_phone || 'Contact provided on dispatch'}</div>
                  ` : `
                    <span style="color: #94a3b8; font-style: italic;">Will be allocated upon confirmation</span>
                  `}
                </div>
              </div>

              <!-- Action / Review Area -->
              <div style="display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 8px;">
                <div style="font-size: 0.825rem; color: #64748b;">
                  ${status === 'Pending' ? 'Waiting for service owner to accept and assign worker.' : ''}
                  ${status === 'Accepted' ? 'Service confirmed. Worker is preparing for scheduled visit.' : ''}
                  ${status === 'In Progress' ? 'Worker is currently on the way or performing the service.' : ''}
                  ${status === 'Completed' ? 'Service successfully completed!' : ''}
                </div>

                <div>
                  ${status === 'Completed' && !b.is_reviewed ? `
                    <button class="auth-btn-primary btn-rate-now" data-booking-id="${b.booking_id}" style="width: auto; padding: 7px 16px; font-size: 0.85rem; display: flex; align-items: center; gap: 6px;">
                      <span>★ Rate & Review</span>
                    </button>
                  ` : ''}

                  ${status === 'Completed' && b.is_reviewed ? `
                    <span style="display: inline-flex; align-items: center; gap: 4px; font-size: 0.85rem; font-weight: 600; color: #854d0e; background: #fef9c3; padding: 4px 10px; border-radius: 6px;">
                      ★ Rated ${b.review?.rating || '5.0'} / 5.0
                    </span>
                  ` : ''}
                </div>
              </div>
            </div>
          `;
        }).join('')}
      </div>
    `;

    listContainer.querySelectorAll('.btn-rate-now').forEach(btn => {
      btn.addEventListener('click', () => {
        store.setActiveTab('reviews');
      });
    });
  }

  try {
    const res = await customerApi.getBookings(customer.customer_id);

    if (!res.success) {
      const isAuthError = res.message && (res.message.includes('token') || res.message.includes('expired') || res.message.includes('Authentication'));
      listContainer.innerHTML = `
        <div class="customer-empty-state">
          <svg width="48" height="48" viewBox="0 0 24 24" fill="none" stroke="${isAuthError ? '#dc2626' : '#ef4444'}" stroke-width="2"><circle cx="12" cy="12" r="10"/><line x1="12" y1="8" x2="12" y2="12"/><line x1="12" y1="16" x2="12.01" y2="16"/></svg>
          <h3 style="margin-top: 12px; color: #1e293b;">${isAuthError ? 'Session Expired' : 'Failed to Load Bookings'}</h3>
          <p style="color: #64748b; max-width: 400px; margin: 6px auto 16px auto;">${isAuthError ? 'Your login session has expired. Please sign in again to view your bookings.' : res.message}</p>
          ${isAuthError ? `
            <button class="auth-btn-primary" id="btn-session-relogin" style="width: auto; padding: 10px 24px; margin: 0 auto; background: var(--primary-maroon); cursor: pointer;">
              Sign In Again
            </button>
          ` : ''}
        </div>
      `;
      if (isAuthError) {
        const btn = listContainer.querySelector('#btn-session-relogin');
        if (btn) btn.addEventListener('click', () => store.logout());
      }
      return;
    }

    allBookings = res.data || [];
    store.state.bookings = allBookings; // Cache locally without re-notifying to prevent infinite render loops
    renderList(allBookings);
  } catch (err) {
    console.error("Error loading customer bookings:", err);
    listContainer.innerHTML = `
      <div class="customer-empty-state">
        <p style="color: #ef4444;">Failed to load bookings: ${err.message || 'Unknown network error'}</p>
      </div>
    `;
    return;
  }

  const filterBtns = container.querySelectorAll('.btn-filter');
  filterBtns.forEach(btn => {
    btn.addEventListener('click', () => {
      filterBtns.forEach(b => {
        b.style.background = '#fff';
        b.style.color = '#475569';
      });
      btn.style.background = 'var(--primary-maroon)';
      btn.style.color = '#fff';

      const filter = btn.dataset.filter;
      if (filter === 'all') {
        renderList(allBookings);
      } else if (filter === 'active') {
        renderList(allBookings.filter(b => ['Pending', 'Accepted', 'In Progress'].includes(b.status)));
      } else if (filter === 'Completed') {
        renderList(allBookings.filter(b => b.status === 'Completed'));
      }
    });
  });
}
