import { customerApi } from '../api.js';
import { store } from '../store.js';
import { showToast } from '../toast.js';

export async function renderProfileView(container) {
  const customer = store.state.currentCustomer;
  if (!customer) return;

  container.innerHTML = `
    <div style="max-width: 680px; margin: 0 auto;">
      <div style="margin-bottom: 24px;">
        <h2 style="margin: 0 0 4px 0; font-size: 1.4rem; color: #0f172a; font-weight: 700;">Customer Profile</h2>
        <p style="margin: 0; color: #64748b; font-size: 0.9rem;">View and manage your registered contact and delivery address details.</p>
      </div>

      <!-- Profile Card -->
      <div style="background: #ffffff; border: 1px solid #e2e8f0; border-radius: 12px; padding: 28px; box-shadow: 0 2px 10px rgba(0,0,0,0.03);">
        <!-- Top Identity Bar -->
        <div style="display: flex; align-items: center; gap: 16px; margin-bottom: 24px; padding-bottom: 20px; border-bottom: 1px solid #f1f5f9;">
          <div style="width: 56px; height: 56px; border-radius: 50%; background: var(--maroon-light); color: var(--primary-maroon); display: flex; align-items: center; justify-content: center; font-size: 1.5rem; font-weight: 700; border: 2px solid var(--primary-maroon);">
            ${customer.name ? customer.name.charAt(0).toUpperCase() : 'C'}
          </div>
          <div>
            <h3 style="margin: 0 0 4px 0; font-size: 1.2rem; color: #0f172a;">${customer.name}</h3>
            <div style="display: flex; align-items: center; gap: 8px;">
              <span style="font-family: monospace; font-size: 0.8rem; background: var(--maroon-light); color: var(--primary-maroon); padding: 2px 8px; border-radius: 4px; font-weight: 600;">
                ID: ${customer.customer_id}
              </span>
              <span style="font-size: 0.8rem; color: #64748b;">• Registered Customer</span>
            </div>
          </div>
        </div>

        <!-- Lifetime Stats -->
        <div id="profile-stats-row" style="display: grid; grid-template-columns: repeat(3, 1fr); gap: 12px; margin-bottom: 24px; text-align: center;">
          <div style="background: #f8fafc; padding: 12px; border-radius: 8px; border: 1px solid #e2e8f0;">
            <div style="font-size: 1.3rem; font-weight: 700; color: var(--primary-maroon);" id="stat-total-bookings">-</div>
            <div style="font-size: 0.775rem; color: #64748b;">Total Bookings</div>
          </div>
          <div style="background: #f8fafc; padding: 12px; border-radius: 8px; border: 1px solid #e2e8f0;">
            <div style="font-size: 1.3rem; font-weight: 700; color: #166534;" id="stat-completed-bookings">-</div>
            <div style="font-size: 0.775rem; color: #64748b;">Completed</div>
          </div>
          <div style="background: #f8fafc; padding: 12px; border-radius: 8px; border: 1px solid #e2e8f0;">
            <div style="font-size: 1.3rem; font-weight: 700; color: #854d0e;" id="stat-total-reviews">-</div>
            <div style="font-size: 0.775rem; color: #64748b;">Reviews Given</div>
          </div>
        </div>

        <!-- Profile Edit Form -->
        <form id="customer-profile-form">
          <div class="auth-form-group">
            <label for="prof-name">Full Name *</label>
            <input type="text" id="prof-name" value="${customer.name || ''}" required>
          </div>

          <div class="auth-form-group">
            <label for="prof-email">Email Address (Locked / Immutable)</label>
            <input type="email" id="prof-email" value="${customer.email || ''}" disabled style="background: #f1f5f9; cursor: not-allowed; color: #64748b;">
            <span style="font-size: 0.75rem; color: #94a3b8; margin-top: 4px; display: block;">Contact administration if you require an email change.</span>
          </div>

          <div class="auth-form-group">
            <label for="prof-phone">Phone Number *</label>
            <input type="tel" id="prof-phone" value="${customer.phone || ''}" required>
          </div>

          <div class="auth-form-group">
            <label for="prof-address">Primary Service Address *</label>
            <textarea id="prof-address" rows="3" required>${customer.address || ''}</textarea>
            <span style="font-size: 0.75rem; color: #64748b; margin-top: 4px; display: block;">This address is auto-attached to your service bookings.</span>
          </div>

          <div style="margin-top: 24px; display: flex; justify-content: flex-end;">
            <button type="submit" class="auth-btn-primary" style="width: auto; padding: 10px 24px;" id="btn-save-profile">
              Save Profile Changes
            </button>
          </div>
        </form>
      </div>
    </div>
  `;

  // Fetch updated stats and profile
  customerApi.getProfile(customer.customer_id).then(res => {
    if (res.success && res.data) {
      const stats = res.data.stats || {};
      container.querySelector('#stat-total-bookings').textContent = stats.total_bookings || '0';
      container.querySelector('#stat-completed-bookings').textContent = stats.completed_bookings || '0';
      container.querySelector('#stat-total-reviews').textContent = stats.total_reviews || '0';
    }
  }).catch(console.error);

  // Form submit handler
  const form = container.querySelector('#customer-profile-form');
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const name = container.querySelector('#prof-name').value.trim();
    const phone = container.querySelector('#prof-phone').value.trim();
    const address = container.querySelector('#prof-address').value.trim();

    const btn = container.querySelector('#btn-save-profile');
    btn.disabled = true;
    btn.textContent = 'Saving...';

    const res = await customerApi.updateProfile({
      customer_id: customer.customer_id,
      name,
      phone,
      address
    });

    btn.disabled = false;
    btn.textContent = 'Save Profile Changes';

    if (res.success) {
      showToast('Profile updated successfully!', 'success');
      // Update session store
      store.setCustomer({
        ...customer,
        name,
        phone,
        address
      });
    } else {
      showToast(res.message || 'Failed to update profile.', 'error');
    }
  });
}
