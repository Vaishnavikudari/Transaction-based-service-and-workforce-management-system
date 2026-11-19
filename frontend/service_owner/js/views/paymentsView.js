/**
 * Tab 5: Payment Management View
 * Features:
 * - 8.1 Financial Summary Cards (Today's count/amount, Current month's count/amount)
 * - 8.2 Daily Transactions Table with dynamic filtering
 * - 8.3 Monthly Transactions Breakdown (Completed, Pending, Failed)
 * - 8.4 Consistency with real Neon PostgreSQL database records
 */

import { ownerStore } from '../store.js';
import { ownerApiGetPayments } from '../api.js';
import { showToast } from '../toast.js';

export function renderPaymentsView(container) {
  let paymentData = null;
  let isLoading = false;

  async function loadData() {
    isLoading = true;
    render();
    try {
      const res = await ownerApiGetPayments(ownerStore.getOwnerId());
      if (res && res.success) {
        paymentData = res;
      }
    } catch (e) {
      console.error("Payments fetch error:", e);
    }
    isLoading = false;
    render();
  }

  function render() {
    const summary = paymentData?.summary || {
      today_total_transactions: 0,
      today_total_amount: 0,
      month_total_transactions: 0,
      month_total_amount: 0
    };

    const monthly = paymentData?.monthly_breakdown || {
      total_transactions: 0,
      total_amount: 0,
      completed_transactions: 0,
      pending_transactions: 0,
      failed_transactions: 0
    };

    const dailyTransactions = paymentData?.daily_transactions || [];

    container.innerHTML = `
      <div class="view-header-row">
        <div class="view-heading-group">
          <h2 class="view-title">Payment Management</h2>
          <p class="view-subtitle">Live financial settlements, daily cash receipts, UPI escrow transfers & monthly revenue metrics</p>
        </div>
        <div class="view-header-stats-pill">
          <span class="font-mono" style="font-weight: 750; color: var(--primary-maroon);">₹${summary.month_total_amount.toLocaleString()}</span>
          <span>Settled This Month</span>
        </div>
      </div>

      <!-- Section 8.1: Financial Summary Cards (4 Cards) -->
      <div class="cost-summary-grid" style="margin-bottom: 2rem;">
        
        <div class="cost-summary-card">
          <div class="cost-summary-label">Today's Transactions</div>
          <div class="cost-summary-value">${summary.today_total_transactions}</div>
          <div class="cost-summary-sub">Completed customer billings today</div>
        </div>

        <div class="cost-summary-card">
          <div class="cost-summary-label">Today's Total Amount</div>
          <div class="cost-summary-value" style="color: var(--primary-maroon);">₹${summary.today_total_amount.toLocaleString()}</div>
          <div class="cost-summary-sub">Gross revenue for current date</div>
        </div>

        <div class="cost-summary-card">
          <div class="cost-summary-label">Current Month's Transactions</div>
          <div class="cost-summary-value">${summary.month_total_transactions}</div>
          <div class="cost-summary-sub">All bookings billed in current calendar month</div>
        </div>

        <div class="cost-summary-card">
          <div class="cost-summary-label">Current Month's Total Amount</div>
          <div class="cost-summary-value" style="color: var(--primary-maroon);">₹${summary.month_total_amount.toLocaleString()}</div>
          <div class="cost-summary-sub">Total enterprise monthly turnover</div>
        </div>

      </div>

      <!-- Section 8.3: Monthly Transactions Health Breakdown -->
      <div class="card" style="padding: 1.25rem 1.5rem; margin-bottom: 2rem; border: 1.5px solid var(--subtle-maroon-border); background: var(--bg-surface);">
        <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 1rem;">
          <div style="font-size: 0.95rem; font-weight: 800; color: var(--primary-maroon);">
            Monthly Settlement Reconciliation
          </div>
          <span class="badge badge-neutral font-mono">
            Total Volume: ₹${monthly.total_amount.toLocaleString()}
          </span>
        </div>

        <div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(140px, 1fr)); gap: 1rem;">
          <div style="border-right: 1px solid var(--subtle-maroon-border); padding-right: 1rem;">
            <div style="font-size: 0.75rem; text-transform: uppercase; color: var(--text-muted); font-weight: 700;">Completed</div>
            <div class="font-mono" style="font-size: 1.25rem; font-weight: 800; color: #1b5e20;">${monthly.completed_transactions}</div>
            <div style="font-size: 0.75rem; color: var(--text-secondary);">Verified settlements</div>
          </div>
          <div style="border-right: 1px solid var(--subtle-maroon-border); padding-right: 1rem;">
            <div style="font-size: 0.75rem; text-transform: uppercase; color: var(--text-muted); font-weight: 700;">Pending / In Escrow</div>
            <div class="font-mono" style="font-size: 1.25rem; font-weight: 800; color: #e65100;">${monthly.pending_transactions}</div>
            <div style="font-size: 0.75rem; color: var(--text-secondary);">Held awaiting completion</div>
          </div>
          <div>
            <div style="font-size: 0.75rem; text-transform: uppercase; color: var(--text-muted); font-weight: 700;">Failed / Void</div>
            <div class="font-mono" style="font-size: 1.25rem; font-weight: 800; color: #b71c1c;">${monthly.failed_transactions}</div>
            <div style="font-size: 0.75rem; color: var(--text-secondary);">Payment gateway drops</div>
          </div>
        </div>
      </div>

      <!-- Section 8.2: Daily Transactions Table -->
      <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 1rem;">
        <h3 style="font-size: 1.15rem; font-weight: 800; color: var(--primary-maroon);">
          Recorded Transactions Log
        </h3>
        <span class="badge badge-neutral font-mono">
          ${dailyTransactions.length} Total Records
        </span>
      </div>

      ${isLoading ? `
        <div class="empty-state">
          <div class="empty-state-title">Loading Payment Records...</div>
        </div>
      ` : (dailyTransactions.length === 0 ? `
        <div class="empty-state">
          <div class="empty-state-title">No Transactions Recorded</div>
          <p class="empty-state-desc">Transactions associated with your completed bookings will be recorded here.</p>
        </div>
      ` : `
        <div class="table-container">
          <table class="data-table">
            <thead>
              <tr>
                <th>Transaction ID</th>
                <th>Booking Ref</th>
                <th>Customer Name</th>
                <th>Assigned Worker</th>
                <th>Service Package</th>
                <th>Amount (₹)</th>
                <th>Date & Timestamp</th>
                <th>Method</th>
                <th>Status</th>
              </tr>
            </thead>
            <tbody>
              ${dailyTransactions.map(t => `
                <tr>
                  <td>
                    <span class="font-mono" style="font-weight: 750; color: var(--primary-maroon);">${t.transaction_id}</span>
                  </td>
                  <td>
                    <span class="font-mono text-muted" style="font-size: 0.82rem;">${t.booking_id}</span>
                  </td>
                  <td>
                    <div style="font-weight: 700; color: var(--text-primary);">${t.customer_name}</div>
                  </td>
                  <td>
                    <div style="font-weight: 600; color: var(--primary-maroon);">${t.assigned_worker}</div>
                  </td>
                  <td>
                    <div style="font-size: 0.85rem;">${t.service_type}</div>
                  </td>
                  <td>
                    <span class="font-mono" style="font-weight: 800; color: var(--primary-maroon); font-size: 0.95rem;">
                      ₹${t.amount}
                    </span>
                  </td>
                  <td>
                    <span class="font-mono text-muted" style="font-size: 0.8rem;">${t.payment_date}</span>
                  </td>
                  <td>
                    <span class="badge badge-neutral font-mono" style="font-size: 0.78rem;">${t.method}</span>
                  </td>
                  <td>
                    ${renderPaymentStatusBadge(t.status)}
                  </td>
                </tr>
              `).join('')}
            </tbody>
          </table>
        </div>
      `)}
    `;
  }

  function renderPaymentStatusBadge(status) {
    switch (status) {
      case 'Completed':
        return `<span class="badge badge-approved" style="font-weight: 700;">Completed</span>`;
      case 'Held in Escrow':
      case 'Pending':
        return `<span class="badge badge-pending" style="color: #e65100; border-color: #e65100; font-weight: 700;">${status}</span>`;
      case 'Failed':
        return `<span class="badge badge-rejected" style="font-weight: 700;">Failed</span>`;
      default:
        return `<span class="badge badge-neutral">${status}</span>`;
    }
  }

  loadData();
}
