import { customerApi } from '../api.js';
import { store } from '../store.js';
import { showToast } from '../toast.js';
import { showModal } from '../modal.js';

export async function renderServicesView(container) {
  const customer = store.state.currentCustomer;
  if (!customer) return;

  container.innerHTML = `
    <!-- Welcome Header Banner -->
    <div style="background: linear-gradient(135deg, var(--primary-maroon) 0%, var(--maroon-dark) 100%); color: #ffffff; padding: 24px 28px; border-radius: 12px; margin-bottom: 28px; display: flex; justify-content: space-between; align-items: center; box-shadow: 0 4px 16px rgba(114, 18, 18, 0.12);">
      <div>
        <h2 style="margin: 0 0 6px 0; font-size: 1.5rem; font-weight: 700;">Welcome, ${customer.name}!</h2>
        <p style="margin: 0; opacity: 0.9; font-size: 0.95rem;">Select a service, choose your preferred slot, and book certified local experts in Hubballi-Dharwad.</p>
      </div>
      <div style="text-align: right; background: rgba(255, 255, 255, 0.15); padding: 8px 16px; border-radius: 8px;">
        <div style="font-size: 0.75rem; text-transform: uppercase; letter-spacing: 0.05em; opacity: 0.85;">Current Location</div>
        <div style="font-weight: 600; font-size: 0.9rem;">${customer.address ? customer.address.split(',')[0] : 'Hubballi'}</div>
      </div>
    </div>

    <!-- STEP 1: Main Service Categories -->
    <div style="margin-bottom: 24px;">
      <h3 class="section-subhead">
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M4 6h16M4 12h16M4 18h7"/></svg>
        Step 1: Select Main Service Category
      </h3>
      <div class="category-cards-grid" id="categories-container">
        <div style="grid-column: 1/-1; text-align: center; padding: 20px; color: #64748b;">Loading categories...</div>
      </div>
    </div>

    <!-- STEP 2: Service Types (Dynamically Loaded) -->
    <div id="service-types-wrapper" style="display: none;" class="service-types-container">
      <h3 class="section-subhead">
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="10"/><path d="m9 12 2 2 4-4"/></svg>
        Step 2: Choose Service Type
      </h3>
      <p style="margin: -8px 0 16px 0; color: #64748b; font-size: 0.875rem;">Pick from standard packages or select custom requirement below.</p>
      <div class="service-types-grid" id="service-types-grid"></div>
    </div>

    <!-- STEP 3: Other Service / Custom Voice & Text Input -->
    <div class="custom-requirement-card" id="custom-service-card">
      <div class="custom-card-header">
        <div>
          <h4 style="margin: 0 0 4px 0; font-size: 1rem; color: #0f172a; display: flex; align-items: center; gap: 8px;">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="var(--primary-maroon)" stroke-width="2"><circle cx="12" cy="12" r="10"/><path d="M12 8v8M8 12h8"/></svg>
            Other Service / Describe Your Requirement
          </h4>
          <span style="font-size: 0.825rem; color: #64748b;">Type your problem or use microphone voice dictation</span>
        </div>
        <button type="button" class="mic-toggle-btn" id="btn-voice-mic" title="Click to speak">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 2a3 3 0 0 0-3 3v7a3 3 0 0 0 6 0V5a3 3 0 0 0-3-3Z"/><path d="M19 10v2a7 7 0 0 1-14 0v-2"/><line x1="12" x2="12" y1="19" y2="22"/></svg>
          <span id="mic-btn-text">Voice Input</span>
        </button>
      </div>

      <textarea id="custom-service-desc" rows="2" style="width: 100%; padding: 10px 14px; border: 1.5px solid #cbd5e1; border-radius: 8px; font-family: inherit; font-size: 0.925rem; box-sizing: border-box;" placeholder="e.g. Water tank overflow alarm not sounding and bathroom floor drain clogged..."></textarea>
      <div class="voice-status-text" id="voice-status-msg">Voice recognition ready. Click microphone and speak.</div>
    </div>

    <!-- STEP 4: Date and Time Slot Selection -->
    <div class="schedule-container">
      <h3 class="section-subhead">
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="4" width="18" height="18" rx="2" ry="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/></svg>
        Step 3: Preferred Date & Time Slot
      </h3>
      <div class="schedule-row">
        <div>
          <label style="display: block; font-size: 0.85rem; font-weight: 600; color: #334155; margin-bottom: 8px;">Select Service Date</label>
          <input type="date" id="schedule-date-input" style="width: 100%; padding: 9px 12px; border: 1.5px solid #cbd5e1; border-radius: 8px; font-family: inherit; font-size: 0.95rem; color: #1e293b;">
        </div>
        <div>
          <label style="display: block; font-size: 0.85rem; font-weight: 600; color: #334155; margin-bottom: 8px;">Available Time Slots</label>
          <div class="slots-grid" id="slots-container">
            <button type="button" class="slot-chip selected" data-slot="09:00 AM – 11:00 AM">09:00 AM – 11:00 AM</button>
            <button type="button" class="slot-chip" data-slot="11:00 AM – 01:00 PM">11:00 AM – 01:00 PM</button>
            <button type="button" class="slot-chip" data-slot="01:00 PM – 03:00 PM">01:00 PM – 03:00 PM</button>
            <button type="button" class="slot-chip" data-slot="03:00 PM – 05:00 PM">03:00 PM – 05:00 PM</button>
            <button type="button" class="slot-chip" data-slot="05:00 PM – 07:00 PM">05:00 PM – 07:00 PM</button>
          </div>
        </div>
      </div>
    </div>

    <!-- STEP 5: Available Service Owners Section -->
    <div style="margin-bottom: 32px;">
      <div style="display: flex; justify-content: space-between; align-items: center;">
        <h3 class="section-subhead" style="margin: 0;">
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/></svg>
          Step 4: Available Service Owners in Your Area
        </h3>
        <span style="font-size: 0.85rem; color: #64748b;" id="owners-count-label">Checking available service owners...</span>
      </div>
      <div class="owners-grid" id="available-owners-grid">
        <div style="grid-column: 1/-1; text-align: center; padding: 30px; color: #64748b;">
          Select a category above to view available service owners.
        </div>
      </div>
    </div>
  `;

  // Set date picker default to tomorrow
  const dateInput = container.querySelector('#schedule-date-input');
  const today = new Date();
  const tomorrow = new Date(today);
  tomorrow.setDate(tomorrow.getDate() + 1);
  const minDateStr = today.toISOString().split('T')[0];
  const tomorrowStr = tomorrow.toISOString().split('T')[0];
  dateInput.min = minDateStr;
  dateInput.value = store.state.selectedDate || tomorrowStr;

  let selectedSlot = store.state.selectedSlot || '09:00 AM – 11:00 AM';
  let selectedCategoryObj = null;
  let selectedServiceObj = null;

  // Fetch categories
  const categoriesRes = await customerApi.getCategories();
  const categoriesContainer = container.querySelector('#categories-container');

  if (categoriesRes.success && Array.isArray(categoriesRes.data)) {
    store.state.categories = categoriesRes.data;
    renderCategories(categoriesRes.data);
  }

  function renderCategories(categories) {
    categoriesContainer.innerHTML = categories.map(cat => {
      const isSel = store.state.selectedCategory?.id === cat.id;
      const iconSvg = cat.icon === 'wrench'
        ? `<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.77-3.77a6 6 0 0 1-7.94 7.94l-6.91 6.91a2.12 2.12 0 0 1-3-3l6.91-6.91a6 6 0 0 1 7.94-7.94l-3.76 3.76z"/></svg>`
        : cat.icon === 'zap'
        ? `<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2"/></svg>`
        : `<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="4" y="4" width="16" height="16" rx="2"/><rect x="9" y="9" width="6" height="6"/><line x1="9" y1="1" x2="9" y2="4"/><line x1="15" y1="1" x2="15" y2="4"/><line x1="9" y1="20" x2="9" y2="23"/><line x1="15" y1="20" x2="15" y2="23"/><line x1="20" y1="9" x2="23" y2="9"/><line x1="20" y1="14" x2="23" y2="14"/><line x1="1" y1="9" x2="4" y2="9"/><line x1="1" y1="14" x2="4" y2="14"/></svg>`;

      return `
        <div class="cat-card ${isSel ? 'selected' : ''}" data-cat-id="${cat.id}">
          <div class="cat-icon-box">${iconSvg}</div>
          <h4 class="cat-title">${cat.name}</h4>
          <p class="cat-desc">${cat.description}</p>
        </div>
      `;
    }).join('');

    // Attach click events
    categoriesContainer.querySelectorAll('.cat-card').forEach(card => {
      card.addEventListener('click', () => {
        const catId = card.dataset.catId;
        const cat = categories.find(c => c.id === catId);
        selectCategory(cat);
      });
    });

    // Auto-select first category if none selected
    if (!store.state.selectedCategory && categories.length > 0) {
      selectCategory(categories[0]);
    } else if (store.state.selectedCategory) {
      selectCategory(store.state.selectedCategory);
    }
  }

  function selectCategory(cat) {
    selectedCategoryObj = cat;
    store.state.selectedCategory = cat;

    // Update active UI cards
    categoriesContainer.querySelectorAll('.cat-card').forEach(c => {
      c.classList.toggle('selected', c.dataset.catId === cat.id);
    });

    // Render service types
    const typesWrapper = container.querySelector('#service-types-wrapper');
    const typesGrid = container.querySelector('#service-types-grid');
    typesWrapper.style.display = 'block';

    typesGrid.innerHTML = cat.serviceTypes.map((st, idx) => `
      <div class="srv-type-btn ${idx === 0 ? 'selected' : ''}" data-srv-id="${st.id}">
        <span class="srv-name">${st.name}</span>
        <span class="srv-meta">
          <span>Est: ${st.estPrice}</span>
          <span>⏱ ${st.estDuration}</span>
        </span>
      </div>
    `).join('');

    selectedServiceObj = cat.serviceTypes[0];

    typesGrid.querySelectorAll('.srv-type-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        typesGrid.querySelectorAll('.srv-type-btn').forEach(b => b.classList.remove('selected'));
        btn.classList.add('selected');
        selectedServiceObj = cat.serviceTypes.find(s => s.id === btn.dataset.srvId);
      });
    });

    // Fetch owners for this category
    fetchOwners();
  }

  // Voice Input Setup (Web Speech API)
  const micBtn = container.querySelector('#btn-voice-mic');
  const micBtnText = container.querySelector('#mic-btn-text');
  const customDescTextarea = container.querySelector('#custom-service-desc');
  const voiceStatusMsg = container.querySelector('#voice-status-msg');

  const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
  let recognition = null;
  let isRecording = false;

  if (SpeechRecognition) {
    recognition = new SpeechRecognition();
    recognition.continuous = false;
    recognition.interimResults = false;
    recognition.lang = 'en-IN'; // Indian English

    recognition.onstart = () => {
      isRecording = true;
      micBtn.classList.add('recording');
      micBtnText.textContent = 'Listening...';
      voiceStatusMsg.textContent = '🎤 Listening... Please speak your service requirements clearly.';
      voiceStatusMsg.style.color = '#ef4444';
    };

    recognition.onresult = (event) => {
      const transcript = event.results[0][0].transcript;
      const current = customDescTextarea.value.trim();
      customDescTextarea.value = current ? `${current} ${transcript}` : transcript;
      voiceStatusMsg.textContent = `✓ Recognized: "${transcript}". You can edit the text above.`;
      voiceStatusMsg.style.color = '#16a34a';
      showToast('Voice transcribed successfully!', 'success');
    };

    recognition.onerror = (event) => {
      console.warn('Speech recognition error:', event.error);
      micBtn.classList.remove('recording');
      micBtnText.textContent = 'Voice Input';
      isRecording = false;
      if (event.error === 'not-allowed') {
        voiceStatusMsg.textContent = 'Microphone permission was denied. Please type your requirement.';
        showToast('Microphone access blocked. Please type manually.', 'info');
      } else {
        voiceStatusMsg.textContent = `Speech recognition ended (${event.error}). You can type manually.`;
      }
      voiceStatusMsg.style.color = '#64748b';
    };

    recognition.onend = () => {
      isRecording = false;
      micBtn.classList.remove('recording');
      micBtnText.textContent = 'Voice Input';
    };

    micBtn.addEventListener('click', () => {
      if (isRecording) {
        recognition.stop();
      } else {
        try {
          recognition.start();
        } catch (e) {
          console.error(e);
        }
      }
    });
  } else {
    voiceStatusMsg.textContent = 'Web Speech API is not supported in this browser. Please type your requirement above.';
    micBtn.disabled = true;
    micBtn.style.opacity = '0.5';
  }

  // Time slot chips selection
  container.querySelectorAll('.slot-chip').forEach(chip => {
    chip.addEventListener('click', () => {
      container.querySelectorAll('.slot-chip').forEach(c => c.classList.remove('selected'));
      chip.classList.add('selected');
      selectedSlot = chip.dataset.slot;
      fetchOwners();
    });
  });

  // Date input change
  dateInput.addEventListener('change', () => {
    fetchOwners();
  });

  // Fetch Available Owners
  async function fetchOwners() {
    const ownersGrid = container.querySelector('#available-owners-grid');
    const ownersCountLabel = container.querySelector('#owners-count-label');
    const catId = selectedCategoryObj ? selectedCategoryObj.id : 'plumbing';
    const srvName = selectedServiceObj ? selectedServiceObj.name : '';
    const dateVal = dateInput.value;

    ownersGrid.innerHTML = `
      <div style="grid-column: 1/-1; text-align: center; padding: 30px; color: #64748b;">
        <div style="margin-bottom: 8px;">Finding verified service owners and checking worker slots...</div>
      </div>
    `;

    const res = await customerApi.getAvailableOwners({
      category: catId,
      service_name: srvName,
      date: dateVal,
      slot: selectedSlot
    });

    if (res.success && Array.isArray(res.data) && res.data.length > 0) {
      ownersCountLabel.textContent = `${res.data.length} verified service owners available for this slot`;
      renderOwners(res.data);
    } else {
      ownersCountLabel.textContent = '0 available';
      ownersGrid.innerHTML = `
        <div class="customer-empty-state" style="grid-column: 1/-1;">
          <svg width="40" height="40" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="10"/><line x1="12" y1="8" x2="12" y2="12"/><line x1="12" y1="16" x2="12.01" y2="16"/></svg>
          <h3>No Service Owners Available for this Slot</h3>
          <p>All workers are booked for the selected date and time. Please select another time slot or date.</p>
        </div>
      `;
    }
  }

  function renderOwners(owners) {
    const ownersGrid = container.querySelector('#available-owners-grid');
    ownersGrid.innerHTML = owners.map(o => `
      <div class="owner-card" data-owner-id="${o.owner_id}">
        <div>
          <div class="owner-card-top">
            <div>
              <h4 class="owner-shop-name">${o.business_name}</h4>
              <div class="owner-location">
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0 1 18 0z"/><circle cx="12" cy="10" r="3"/></svg>
                ${o.operating_area}
              </div>
            </div>
            <div class="rating-badge">
              <span>★</span> ${o.rating}
              <span style="font-size: 0.72rem; color: #a16207; font-weight: normal;">(${o.review_count || 3})</span>
            </div>
          </div>

          <div class="owner-stats-bar">
            <span>
              <strong>${o.price_estimate}</strong>
              <div style="font-size: 0.7rem; color: #64748b;">Est. Standard Rate</div>
            </span>
            <span class="avail-pill">
              <span class="avail-dot"></span>
              ${o.available_workers} Qualified Workers
            </span>
          </div>
        </div>

        <button type="button" class="btn-send-request" data-owner-id="${o.owner_id}" data-owner-name="${o.business_name}">
          <span>Select & Send Booking Request</span>
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><line x1="5" y1="12" x2="19" y2="12"/><polyline points="12 5 19 12 12 19"/></svg>
        </button>
      </div>
    `).join('');

    // Attach click events on "Select & Send Booking Request"
    ownersGrid.querySelectorAll('.btn-send-request').forEach(btn => {
      btn.addEventListener('click', () => {
        const ownerId = btn.dataset.ownerId;
        const owner = owners.find(o => o.owner_id === ownerId);
        openBookingConfirmationModal(owner);
      });
    });
  }

  // Booking Confirmation Modal
  function openBookingConfirmationModal(owner) {
    const customText = customDescTextarea.value.trim();
    const serviceTitle = customText ? customText : (selectedServiceObj?.name || 'Standard Service');
    const catName = selectedCategoryObj?.name || 'General Service';
    const dateVal = dateInput.value;

    const modalBody = `
      <div style="font-family: inherit;">
        <p style="margin-top: 0; color: #475569; font-size: 0.925rem;">
          Please review your booking details before sending the request to <strong>${owner.business_name}</strong>.
        </p>

        <div style="background: var(--maroon-light); border: 1px solid var(--maroon-border); border-radius: 8px; padding: 16px; margin: 16px 0;">
          <table style="width: 100%; font-size: 0.9rem; border-collapse: collapse;">
            <tr>
              <td style="padding: 6px 0; color: #64748b; width: 140px;">Service Category:</td>
              <td style="padding: 6px 0; font-weight: 600; color: #1e293b;">${catName}</td>
            </tr>
            <tr>
              <td style="padding: 6px 0; color: #64748b;">Service Requirement:</td>
              <td style="padding: 6px 0; font-weight: 600; color: var(--primary-maroon);">${serviceTitle}</td>
            </tr>
            <tr>
              <td style="padding: 6px 0; color: #64748b;">Scheduled Date:</td>
              <td style="padding: 6px 0; font-weight: 600; color: #1e293b;">${dateVal}</td>
            </tr>
            <tr>
              <td style="padding: 6px 0; color: #64748b;">Time Slot:</td>
              <td style="padding: 6px 0; font-weight: 600; color: #1e293b;">${selectedSlot}</td>
            </tr>
            <tr>
              <td style="padding: 6px 0; color: #64748b;">Service Provider:</td>
              <td style="padding: 6px 0; font-weight: 600; color: #1e293b;">${owner.business_name}</td>
            </tr>
            <tr>
              <td style="padding: 6px 0; color: #64748b;">Service Location:</td>
              <td style="padding: 6px 0; font-weight: 600; color: #1e293b;">${customer.address}</td>
            </tr>
          </table>
        </div>

        <p style="font-size: 0.8rem; color: #64748b; margin-bottom: 20px;">
          Note: Your request will be created with status <strong>Pending</strong>. The service owner will accept the request and allocate an available certified worker to your location.
        </p>

        <div style="display: flex; gap: 12px; justify-content: flex-end;">
          <button type="button" class="btn-secondary" id="btn-cancel-modal">Cancel</button>
          <button type="button" class="auth-btn-primary" style="width: auto; padding: 10px 20px;" id="btn-confirm-booking">
            Confirm & Send Request
          </button>
        </div>
      </div>
    `;

    const modal = showModal('Confirm Service Booking', modalBody);

    const cancelBtn = modal.querySelector('#btn-cancel-modal');
    if (cancelBtn) {
      cancelBtn.addEventListener('click', () => modal.close());
    }

    const confirmBtn = modal.querySelector('#btn-confirm-booking');
    if (confirmBtn) {
      confirmBtn.addEventListener('click', async () => {
        confirmBtn.disabled = true;
        confirmBtn.textContent = 'Submitting Request...';

        const payload = {
          customer_id: customer.customer_id,
          owner_id: owner.owner_id,
          service_name: selectedServiceObj?.name || 'General Service',
          category: selectedCategoryObj?.name || 'General',
          custom_description: customText || selectedServiceObj?.name,
          date: dateVal,
          slot: selectedSlot
        };

        const res = await customerApi.createBooking(payload);
        modal.close();

        if (res.success) {
          showToast('Your service request has been sent successfully!', 'success');
          // Navigate to My Bookings tab
          store.setActiveTab('bookings');
        } else {
          showToast(res.message || 'Failed to submit booking.', 'error');
        }
      });
    }
  }
}
