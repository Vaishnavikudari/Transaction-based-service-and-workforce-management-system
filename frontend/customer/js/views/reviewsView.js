import { customerApi } from '../api.js';
import { store } from '../store.js';
import { showToast } from '../toast.js';

export async function renderReviewsView(container) {
  const customer = store.state.currentCustomer;
  if (!customer) return;

  container.innerHTML = `
    <div style="margin-bottom: 24px;">
      <h2 style="margin: 0 0 4px 0; font-size: 1.4rem; color: #0f172a; font-weight: 700;">Ratings & Reviews</h2>
      <p style="margin: 0; color: #64748b; font-size: 0.9rem;">Share your genuine experience for completed services to help verified service providers.</p>
    </div>

    <!-- Section 1: Pending Reviews (Completed services not yet reviewed) -->
    <div style="background: #ffffff; border: 1px solid #e2e8f0; border-radius: 12px; padding: 24px; margin-bottom: 28px;">
      <h3 class="section-subhead">
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"/></svg>
        Pending Service Reviews
      </h3>
      <div id="pending-reviews-container">
        <div style="text-align: center; padding: 20px; color: #64748b;">Checking for completed services...</div>
      </div>
    </div>

    <!-- Section 2: Submitted Reviews -->
    <div style="background: #ffffff; border: 1px solid #e2e8f0; border-radius: 12px; padding: 24px;">
      <h3 class="section-subhead">
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/></svg>
        Your Past Reviews
      </h3>
      <div id="submitted-reviews-container">
        <div style="text-align: center; padding: 20px; color: #64748b;">Loading submitted reviews...</div>
      </div>
    </div>
  `;

  const pendingContainer = container.querySelector('#pending-reviews-container');
  const submittedContainer = container.querySelector('#submitted-reviews-container');

  async function loadReviews() {
    const res = await customerApi.getReviews(customer.customer_id);
    if (!res.success) {
      pendingContainer.innerHTML = `<p style="color: #ef4444;">Error: ${res.message}</p>`;
      return;
    }

    const { pending_review_bookings, submitted_reviews } = res;

    // Render Pending Reviews
    if (!pending_review_bookings || pending_review_bookings.length === 0) {
      pendingContainer.innerHTML = `
        <div class="customer-empty-state" style="padding: 24px 16px;">
          <svg width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="10"/><path d="m9 12 2 2 4-4"/></svg>
          <h4 style="margin: 0 0 4px 0; color: #334155;">No Pending Reviews</h4>
          <p style="margin: 0; font-size: 0.85rem;">All your completed services have been reviewed or you have no completed bookings yet.</p>
        </div>
      `;
    } else {
      pendingContainer.innerHTML = `
        <div style="display: flex; flex-direction: column; gap: 20px;">
          ${pending_review_bookings.map(b => `
            <div class="pending-review-card" style="border: 1.5px solid var(--maroon-border); background: var(--maroon-light); border-radius: 10px; padding: 18px;" data-booking-id="${b.booking_id}">
              <div style="display: flex; justify-content: space-between; align-items: flex-start; margin-bottom: 12px; flex-wrap: wrap; gap: 8px;">
                <div>
                  <span style="font-family: monospace; font-size: 0.85rem; font-weight: 700; color: var(--primary-maroon);">
                    ${b.booking_id}
                  </span>
                  <h4 style="margin: 4px 0; font-size: 1.05rem; color: #0f172a;">${b.service}</h4>
                  <div style="font-size: 0.85rem; color: #64748b;">
                    Provider: <strong>${b.shop_name}</strong> (${b.shop_location}) • Completed on: ${b.date}
                  </div>
                </div>
                <span class="badge-completed" style="padding: 4px 10px; border-radius: 12px; font-size: 0.75rem; font-weight: 700; text-transform: uppercase;">
                  Completed
                </span>
              </div>

              <!-- Rating Form -->
              <form class="submit-review-form" data-booking-id="${b.booking_id}" style="margin-top: 14px;">
                <div style="margin-bottom: 12px;">
                  <label style="display: block; font-size: 0.85rem; font-weight: 600; color: #334155; margin-bottom: 6px;">Your Rating (1 to 5 Stars):</label>
                  <div class="star-rating-box" id="star-box-${b.booking_id}">
                    <span class="star" data-val="1">★</span>
                    <span class="star" data-val="2">★</span>
                    <span class="star" data-val="3">★</span>
                    <span class="star" data-val="4">★</span>
                    <span class="star" data-val="5">★</span>
                    <span class="rating-label" style="font-size: 0.9rem; color: #64748b; font-weight: 600; margin-left: 8px; align-self: center;">Select Rating</span>
                  </div>
                  <input type="hidden" name="rating" id="rating-input-${b.booking_id}" value="" required>
                </div>

                <div style="margin-bottom: 14px;">
                  <label style="display: block; font-size: 0.85rem; font-weight: 600; color: #334155; margin-bottom: 6px;">Your Review Feedback:</label>
                  <textarea name="comment" rows="2" style="width: 100%; padding: 10px 12px; border: 1px solid #cbd5e1; border-radius: 8px; font-family: inherit; font-size: 0.9rem; box-sizing: border-box;" placeholder="Share your experience regarding punctuality, quality of work, cleanliness, and overall satisfaction..." required></textarea>
                </div>

                <button type="submit" class="auth-btn-primary" style="width: auto; padding: 8px 20px; font-size: 0.9rem;">
                  Submit Review
                </button>
              </form>
            </div>
          `).join('')}
        </div>
      `;

      // Interactive Star Rating Logic
      pending_review_bookings.forEach(b => {
        const starBox = pendingContainer.querySelector(`#star-box-${b.booking_id}`);
        const ratingInput = pendingContainer.querySelector(`#rating-input-${b.booking_id}`);
        const label = starBox.querySelector('.rating-label');
        const stars = starBox.querySelectorAll('.star');

        let currentVal = 0;

        stars.forEach(s => {
          s.addEventListener('mouseover', () => {
            const v = parseInt(s.dataset.val, 10);
            stars.forEach((st, idx) => st.classList.toggle('hovered', idx < v));
          });

          s.addEventListener('mouseout', () => {
            stars.forEach((st, idx) => st.classList.toggle('hovered', false));
          });

          s.addEventListener('click', () => {
            currentVal = parseInt(s.dataset.val, 10);
            ratingInput.value = currentVal;
            stars.forEach((st, idx) => st.classList.toggle('active', idx < currentVal));
            const labels = ['', '1.0 - Poor', '2.0 - Fair', '3.0 - Good', '4.0 - Very Good', '5.0 - Excellent!'];
            label.textContent = labels[currentVal] || `${currentVal}.0`;
            label.style.color = '#854d0e';
          });
        });
      });

      // Submit handlers
      pendingContainer.querySelectorAll('.submit-review-form').forEach(form => {
        form.addEventListener('submit', async (e) => {
          e.preventDefault();
          const bookingId = form.dataset.bookingId;
          const ratingVal = form.querySelector(`input[name="rating"]`).value;
          const commentVal = form.querySelector(`textarea[name="comment"]`).value.trim();

          if (!ratingVal) {
            showToast('Please select a star rating (1 to 5).', 'error');
            return;
          }

          const btn = form.querySelector('button[type="submit"]');
          btn.disabled = true;
          btn.textContent = 'Submitting...';

          const res = await customerApi.submitReview({
            customer_id: customer.customer_id,
            booking_id: bookingId,
            rating: ratingVal,
            comment: commentVal
          });

          if (res.success) {
            showToast(res.message || 'Review submitted successfully!', 'success');
            loadReviews(); // Refresh both pending and submitted lists
          } else {
            showToast(res.message || 'Failed to submit review.', 'error');
            btn.disabled = false;
            btn.textContent = 'Submit Review';
          }
        });
      });
    }

    // Render Submitted Reviews
    if (!submitted_reviews || submitted_reviews.length === 0) {
      submittedContainer.innerHTML = `
        <div class="customer-empty-state" style="padding: 24px 16px;">
          <p style="margin: 0; font-size: 0.85rem; color: #64748b;">You have not submitted any reviews yet.</p>
        </div>
      `;
    } else {
      submittedContainer.innerHTML = `
        <div style="display: flex; flex-direction: column; gap: 14px;">
          ${submitted_reviews.map(r => `
            <div style="background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 8px; padding: 16px;">
              <div style="display: flex; justify-content: space-between; align-items: flex-start; margin-bottom: 8px;">
                <div>
                  <h4 style="margin: 0 0 2px 0; font-size: 1rem; color: #0f172a;">${r.service}</h4>
                  <div style="font-size: 0.8rem; color: #64748b;">
                    Provider: <strong>${r.shop_name}</strong> (${r.shop_location})
                  </div>
                </div>
                <div style="text-align: right;">
                  <span style="display: inline-flex; align-items: center; gap: 4px; font-size: 0.95rem; font-weight: 700; color: #854d0e; background: #fef9c3; padding: 4px 10px; border-radius: 6px;">
                    ★ ${r.rating.toFixed(1)} / 5.0
                  </span>
                  <div style="font-size: 0.75rem; color: #94a3b8; margin-top: 4px;">${r.created_at}</div>
                </div>
              </div>
              <p style="margin: 0; font-size: 0.875rem; color: #334155; font-style: italic; background: #ffffff; padding: 10px 14px; border-radius: 6px; border-left: 3px solid var(--primary-maroon);">
                "${r.comment || 'No comment provided.'}"
              </p>
            </div>
          `).join('')}
        </div>
      `;
    }
  }

  loadReviews();
}
