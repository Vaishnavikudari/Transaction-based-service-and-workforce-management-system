import { customerApi } from '../api.js';
import { store } from '../store.js';
import { showToast } from '../toast.js';
import { showModal } from '../modal.js';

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
          const rawStatus = b.status || 'Pending';
          let displayStatus = rawStatus;
          let badgeClass = 'badge-pending';
          if (rawStatus === 'Accepted' || rawStatus === 'Assigned') {
            displayStatus = 'Accepted';
            badgeClass = 'badge-accepted';
          } else if (rawStatus === 'In Progress' || rawStatus === 'In_Progress' || rawStatus === 'In-Progress') {
            displayStatus = 'In Progress';
            badgeClass = 'badge-inprogress';
          } else if (rawStatus === 'Completed') {
            displayStatus = 'Completed';
            badgeClass = 'badge-completed';
          } else if (rawStatus === 'Cancelled' || rawStatus === 'Rejected') {
            displayStatus = rawStatus;
            badgeClass = 'badge-cancelled';
          }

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

                <div style="display: flex; align-items: center; gap: 8px; flex-wrap: wrap;">
                  <span style="font-family: monospace; font-size: 0.85rem; font-weight: 700; color: #0f172a; background: #f1f5f9; padding: 4px 10px; border-radius: 8px;">
                    ${b.price || '₹299.00'}
                  </span>
                  ${b.payment_status === 'Completed' || b.payment_status === 'Held_in_Escrow' || b.payment_status === 'Held in Escrow' ? `
                    <span class="status-badge badge-completed" style="padding: 5px 10px; border-radius: 14px; font-size: 0.75rem; font-weight: 700;">
                      ${b.payment_status === 'Completed' ? 'Paid' : 'Escrow'}
                    </span>
                  ` : ''}
                  <span class="status-badge ${badgeClass}" style="padding: 6px 14px; border-radius: 20px; font-size: 0.8rem; font-weight: 700; text-transform: uppercase; letter-spacing: 0.04em;">
                    ${displayStatus}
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
                  ${displayStatus === 'Pending' ? 'Waiting for service owner to accept and assign worker.' : ''}
                  ${displayStatus === 'Accepted' ? 'Service confirmed. Worker is preparing for scheduled visit.' : ''}
                  ${displayStatus === 'In Progress' ? 'Worker is currently on the way or performing the service.' : ''}
                  ${displayStatus === 'Completed' ? 'Service successfully completed!' : ''}
                  ${displayStatus === 'Cancelled' || displayStatus === 'Rejected' ? 'This booking was cancelled or rejected.' : ''}
                </div>

                <div style="display: flex; align-items: center; gap: 8px; flex-wrap: wrap;">
                  ${b.worker_name && (displayStatus === 'Accepted' || displayStatus === 'In Progress') ? `
                    <button class="auth-btn-primary btn-track-worker" data-booking-id="${b.booking_id}" style="width: auto; padding: 7px 14px; font-size: 0.85rem; display: inline-flex; align-items: center; gap: 6px; background: #0f766e;">
                      <span>Track Worker</span>
                    </button>
                  ` : ''}

                  ${!b.payment_id && displayStatus !== 'Cancelled' && displayStatus !== 'Rejected' ? `
                    <button class="auth-btn-primary btn-pay-now" data-booking-id="${b.booking_id}" style="width: auto; padding: 7px 14px; font-size: 0.85rem; background: #1e3a5f;">
                      Pay Now
                    </button>
                  ` : ''}

                  ${(rawStatus === 'Pending' || rawStatus === 'Assigned' || rawStatus === 'Accepted') && !b.payment_id ? `
                    <button class="btn-cancel-booking" data-booking-id="${b.booking_id}" style="padding: 7px 12px; font-size: 0.83rem; border-radius: 8px; border: 1px solid #fecaca; background: #fef2f2; color: #b91c1c; font-weight: 600; cursor: pointer;">
                      Cancel Booking
                    </button>
                  ` : ''}

                  ${displayStatus === 'Completed' && !b.is_reviewed ? `
                    <button class="auth-btn-primary btn-rate-now" data-booking-id="${b.booking_id}" style="width: auto; padding: 7px 16px; font-size: 0.85rem; display: flex; align-items: center; gap: 6px;">
                      <span>★ Rate & Review</span>
                    </button>
                  ` : ''}

                  ${displayStatus === 'Completed' && b.is_reviewed ? `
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

    listContainer.querySelectorAll('.btn-track-worker').forEach(btn => {
      btn.addEventListener('click', () => {
        const bkId = btn.dataset.bookingId;
        const bk = allBookings.find(item => item.booking_id === bkId);
        if (bk) openTrackingModal(bk);
      });
    });

    listContainer.querySelectorAll('.btn-pay-now').forEach(btn => {
      btn.addEventListener('click', () => {
        const bkId = btn.dataset.bookingId;
        const bk = allBookings.find(item => item.booking_id === bkId);
        if (bk) openPaymentModal(bk);
      });
    });

    listContainer.querySelectorAll('.btn-cancel-booking').forEach(btn => {
      btn.addEventListener('click', () => {
        const bkId = btn.dataset.bookingId;
        const bk = allBookings.find(item => item.booking_id === bkId);
        if (bk) openCancelModal(bk);
      });
    });
  }

  function openPaymentModal(booking) {
    const amountVal = Number(booking.price_amount || String(booking.price || '').replace(/[^\d.]/g, '') || 299);
    const modal = showModal(
      `Complete Payment — ${booking.booking_id}`,
      `
        <form id="cust-payment-form">
          <div style="background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 8px; padding: 14px; margin-bottom: 16px;">
            <div style="font-size: 0.8rem; color: #64748b;">Service Booking</div>
            <div style="font-weight: 700; color: #0f172a; margin: 2px 0;">${booking.service_type || booking.service_name}</div>
            <div style="font-size: 0.85rem; color: #475569;">${booking.shop_name} • ${booking.slot_date}</div>
            <div style="margin-top: 10px; font-size: 1.15rem; font-weight: 800; color: var(--primary-maroon);">
              Fixed Amount: ₹${amountVal.toFixed(2)}
            </div>
          </div>

          <div class="auth-form-group" style="margin-bottom: 16px;">
            <label for="cust-pay-method" style="display: block; font-size: 0.85rem; font-weight: 600; margin-bottom: 6px;">Payment Method</label>
            <select id="cust-pay-method" style="width: 100%; padding: 10px; border-radius: 8px; border: 1px solid #cbd5e1;" required>
              <option value="UPI">UPI (Instant Settlement)</option>
              <option value="Card">Debit / Credit Card</option>
              <option value="NetBanking">Net Banking</option>
              <option value="Cash">Cash on Completion</option>
            </select>
          </div>

          <div style="display: flex; justify-content: flex-end; gap: 10px;">
            <button type="button" id="cust-pay-cancel" style="padding: 9px 16px; border-radius: 8px; border: 1px solid #cbd5e1; background: #fff; cursor: pointer;">Close</button>
            <button type="submit" id="cust-pay-submit" class="auth-btn-primary" style="width: auto; padding: 9px 20px;">Confirm Payment</button>
          </div>
        </form>
      `
    );

    modal.querySelector('#cust-pay-cancel')?.addEventListener('click', modal.close);
    const form = modal.querySelector('#cust-payment-form');
    form?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const submitBtn = modal.querySelector('#cust-pay-submit');
      const method = modal.querySelector('#cust-pay-method')?.value || 'UPI';
      submitBtn.disabled = true;
      submitBtn.textContent = 'Processing...';
      try {
        const res = await customerApi.processPayment(booking.booking_id, {
          amount: amountVal,
          method
        });
        if (res.success) {
          showToast(`Payment recorded (${res.data?.payment_id || 'Confirmed'}).`, 'success', 'Payment Complete');
          modal.close();
          await loadBookings();
        } else {
          showToast(res.message || 'Unable to process payment.', 'error', 'Payment Failed');
        }
      } finally {
        if (submitBtn) {
          submitBtn.disabled = false;
          submitBtn.textContent = 'Confirm Payment';
        }
      }
    });
  }

  function openCancelModal(booking) {
    const modal = showModal(
      `Cancel Booking — ${booking.booking_id}`,
      `
        <div>
          <p style="color: #334155; font-size: 0.92rem; line-height: 1.5; margin-bottom: 16px;">
            Are you sure you want to cancel <strong>${booking.service_type || booking.service_name}</strong> scheduled on <strong>${booking.slot_date}</strong> (${booking.slot_time})?
          </p>
          <div style="display: flex; justify-content: flex-end; gap: 10px;">
            <button type="button" id="cust-cancel-no" style="padding: 8px 16px; border-radius: 8px; border: 1px solid #cbd5e1; background: #fff; cursor: pointer;">Keep Booking</button>
            <button type="button" id="cust-cancel-yes" style="padding: 8px 16px; border-radius: 8px; border: none; background: #dc2626; color: #fff; font-weight: 600; cursor: pointer;">Confirm Cancellation</button>
          </div>
        </div>
      `
    );

    modal.querySelector('#cust-cancel-no')?.addEventListener('click', modal.close);
    const yesBtn = modal.querySelector('#cust-cancel-yes');
    yesBtn?.addEventListener('click', async () => {
      yesBtn.disabled = true;
      yesBtn.textContent = 'Cancelling...';
      const res = await customerApi.cancelBooking(booking.booking_id);
      if (res.success) {
        showToast(`Booking ${booking.booking_id} cancelled.`, 'success', 'Booking Cancelled');
        modal.close();
        await loadBookings();
      } else {
        showToast(res.message || 'Unable to cancel booking.', 'error', 'Cancellation Failed');
        yesBtn.disabled = false;
        yesBtn.textContent = 'Confirm Cancellation';
      }
    });
  }

  async function loadBookings() {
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
      store.state.bookings = allBookings;
      renderList(allBookings);
    } catch (err) {
      console.error("Error loading customer bookings:", err);
      listContainer.innerHTML = `
        <div class="customer-empty-state">
          <p style="color: #ef4444;">Failed to load bookings: ${err.message || 'Unknown network error'}</p>
        </div>
      `;
    }
  }

  async function openTrackingModal(booking) {
    const bookingId = booking.booking_id;
    let mapInstance = null;
    let workerMarker = null;
    let socket = null;
    let isClosed = false;

    const modal = showModal(
      `Live Worker Tracking — ${bookingId}`,
      `
        <div id="cust-tracking-panel">
          <div style="display: flex; justify-content: space-between; align-items: center; gap: 12px; flex-wrap: wrap; background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 8px; padding: 12px 14px; margin-bottom: 12px;">
            <div>
              <div style="font-weight: 700; color: #0f172a;">${booking.worker_name || 'Assigned Worker'}</div>
              <div style="font-size: 0.82rem; color: #64748b;">${booking.service_type || booking.service_name} • ${booking.shop_name || ''}</div>
            </div>
            <span id="cust-track-badge" style="padding: 4px 10px; border-radius: 14px; font-size: 0.78rem; font-weight: 700; background: #e0f2fe; color: #0369a1;">Connecting...</span>
          </div>

          <div id="cust-track-status-msg" style="font-size: 0.85rem; padding: 8px 12px; border-radius: 6px; margin-bottom: 10px; background: #f1f5f9; color: #334155;">
            Fetching latest saved worker location...
          </div>

          <div id="cust-live-map" style="width: 100%; height: 290px; border-radius: 10px; border: 1px solid #cbd5e1; background: #f8fafc; margin-bottom: 10px; overflow: hidden;"></div>

          <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 10px; font-size: 0.82rem; background: #f8fafc; padding: 10px 12px; border-radius: 8px; border: 1px solid #e2e8f0;">
            <div>
              <span style="color: #64748b; display: block;">Coordinates</span>
              <strong id="cust-track-coords" class="font-mono" style="color: #0f172a;">--</strong>
            </div>
            <div>
              <span style="color: #64748b; display: block;">Last Updated</span>
              <strong id="cust-track-updated" style="color: #0f172a;">--</strong>
            </div>
          </div>
        </div>
      `
    );

    const cleanup = () => {
      isClosed = true;
      if (socket) {
        socket.emit('tracking:leave', { booking_id: bookingId });
        socket.disconnect();
        socket = null;
      }
      if (mapInstance) {
        try { mapInstance.remove(); } catch {}
        mapInstance = null;
      }
      workerMarker = null;
    };

    const closeBtn = document.getElementById('modal-close-btn');
    const backdrop = document.getElementById('modal-container');
    if (closeBtn) closeBtn.addEventListener('click', cleanup, { once: true });
    if (backdrop) {
      backdrop.addEventListener('click', (e) => {
        if (e.target === backdrop) cleanup();
      }, { once: true });
    }

    const badgeEl = modal.querySelector('#cust-track-badge');
    const msgEl = modal.querySelector('#cust-track-status-msg');
    const coordsEl = modal.querySelector('#cust-track-coords');
    const updatedEl = modal.querySelector('#cust-track-updated');
    const mapEl = modal.querySelector('#cust-live-map');

    function updateMap(lat, lng, label) {
      if (isClosed || !mapEl) return;
      if (coordsEl) coordsEl.textContent = `${Number(lat).toFixed(6)}, ${Number(lng).toFixed(6)}`;

      if (typeof L === 'undefined') {
        mapEl.innerHTML = `
          <div style="display:flex;flex-direction:column;align-items:center;justify-content:center;height:100%;padding:16px;text-align:center;">
            <strong style="color:var(--primary-maroon);">Worker Position</strong>
            <span class="font-mono" style="margin-top:6px;">${Number(lat).toFixed(6)}, ${Number(lng).toFixed(6)}</span>
          </div>
        `;
        return;
      }

      if (!mapInstance) {
        mapEl.innerHTML = '';
        mapInstance = L.map(mapEl).setView([lat, lng], 15);
        L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
          attribution: '&copy; OpenStreetMap contributors'
        }).addTo(mapInstance);
        workerMarker = L.marker([lat, lng]).addTo(mapInstance);
        if (label) workerMarker.bindPopup(label).openPopup();
        setTimeout(() => { try { mapInstance?.invalidateSize(); } catch {} }, 100);
      } else {
        workerMarker.setLatLng([lat, lng]);
        if (label) workerMarker.setPopupContent(label);
        mapInstance.panTo([lat, lng]);
      }
    }

    function applyLocationPayload(data) {
      if (isClosed) return;
      if (data.work_status === 'Completed' || data.work_status === 'Cancelled') {
        if (badgeEl) {
          badgeEl.textContent = data.work_status;
          badgeEl.style.background = '#e2e8f0';
          badgeEl.style.color = '#334155';
        }
        if (msgEl) {
          msgEl.textContent = data.message || `Service ${data.work_status.toLowerCase()}. Live tracking has ended.`;
          msgEl.style.background = '#fef2f2';
          msgEl.style.color = '#991b1b';
        }
        if (coordsEl) coordsEl.textContent = 'Tracking Stopped';
        if (socket) {
          socket.emit('tracking:leave', { booking_id: bookingId });
          socket.disconnect();
          socket = null;
        }
        return;
      }

      if (data.updated_at && updatedEl) {
        updatedEl.textContent = new Date(data.updated_at).toLocaleTimeString();
      }

      if (!data.is_tracking_active || data.latitude === null || data.longitude === null || data.latitude === undefined) {
        if (badgeEl) {
          badgeEl.textContent = 'Location Unavailable';
          badgeEl.style.background = '#fef3c7';
          badgeEl.style.color = '#92400e';
        }
        if (msgEl) {
          msgEl.textContent = 'Worker location is currently unavailable. Waiting for worker to share GPS.';
          msgEl.style.background = '#fffbeb';
          msgEl.style.color = '#92400e';
        }
        return;
      }

      const isStale = Boolean(
        data.is_stale || (data.updated_at && (Date.now() - new Date(data.updated_at).getTime() > 120000))
      );

      if (isStale) {
        if (badgeEl) {
          badgeEl.textContent = 'Stale Signal';
          badgeEl.style.background = '#fef3c7';
          badgeEl.style.color = '#92400e';
        }
        if (msgEl) {
          msgEl.textContent = 'Location signal may be outdated (last update over 2 minutes ago). Showing last known position.';
          msgEl.style.background = '#fffbeb';
          msgEl.style.color = '#92400e';
        }
      } else {
        if (badgeEl) {
          badgeEl.textContent = 'Live GPS Active';
          badgeEl.style.background = '#dcfce7';
          badgeEl.style.color = '#166534';
        }
        if (msgEl) {
          msgEl.textContent = `Receiving live updates for ${booking.worker_name || 'assigned worker'}.`;
          msgEl.style.background = '#f0fdf4';
          msgEl.style.color = '#166534';
        }
      }

      updateMap(Number(data.latitude), Number(data.longitude), `<strong>${booking.worker_name || 'Worker'}</strong><br>${data.work_status || 'Active'}`);
    }

    // 1. Fetch latest saved DB location on open / refresh
    const initialRes = await customerApi.getBookingLocation(bookingId);
    if (isClosed) return;
    if (initialRes && initialRes.success && initialRes.data) {
      applyLocationPayload(initialRes.data);
    } else if (msgEl) {
      msgEl.textContent = initialRes?.message || 'Unable to load worker location.';
      msgEl.style.background = '#fef2f2';
      msgEl.style.color = '#991b1b';
    }

    // 2. Subscribe to authorized Socket.IO room for real-time updates
    const token = customerApi.getToken();
    if (typeof io !== 'undefined' && token && !isClosed && initialRes?.data?.work_status !== 'Completed' && initialRes?.data?.work_status !== 'Cancelled') {
      socket = io('http://localhost:5000', { auth: { token } });
      socket.on('connect', () => {
        socket?.emit('tracking:join', { booking_id: bookingId });
      });
      socket.on('tracking:location', (loc) => {
        if (loc && loc.booking_id === bookingId) {
          applyLocationPayload(loc);
        }
      });
      socket.on('tracking:status', (st) => {
        if (st && st.booking_id === bookingId && badgeEl && st.work_status) {
          badgeEl.textContent = st.work_status;
        }
      });
      socket.on('tracking:stopped', (stopData) => {
        if (stopData && stopData.booking_id === bookingId) {
          applyLocationPayload(stopData);
        }
      });
    }
  }

  await loadBookings();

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
        renderList(allBookings.filter(b => ['Pending', 'Accepted', 'Assigned', 'In Progress', 'In_Progress', 'In-Progress'].includes(b.status)));
      } else if (filter === 'Completed') {
        renderList(allBookings.filter(b => b.status === 'Completed'));
      }
    });
  });
}
