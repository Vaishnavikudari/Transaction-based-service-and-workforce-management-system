/**
 * Tab 3: Services & Fixed-Price Management View
 * Features:
 * - 3 Cost Summary Metrics Cards (Total Services, Average Tariff, Tariff Range)
 * - Search, domain filter, and tariff sorting
 * - Service Cards Grid with Provider Capacity badge (X/3 Owners) & Fixed Tariff box
 * - Add Service Modal enforcing maximum 3 owners per service and domain specialization rules
 */

import { store } from '../store.js';
import { openModal, closeModal } from '../modal.js';
import { showToast } from '../toast.js';

export function renderServicesView(container) {
  let searchTerm = '';
  let domainFilter = 'all'; // 'all', 'Electrician', 'Technician', 'Plumber'
  let sortBy = 'default'; // 'default', 'price-asc', 'price-desc', 'duration-asc'

  function update() {
    const state = store.getState();
    const services = state.service_types;
    const owners = state.service_owners;
    const metrics = store.getMetrics();

    // Filter services
    let filtered = services.filter(service => {
      // Find attached owners
      const attachedOwners = (service.owner_ids || []).map(id => owners.find(o => o.owner_id === id)).filter(Boolean);
      const ownerNames = attachedOwners.map(o => o.business_name.toLowerCase() + ' ' + o.proprietor_name.toLowerCase()).join(' ');

      const matchSearch = !searchTerm || (
        service.service_name.toLowerCase().includes(searchTerm) ||
        service.description.toLowerCase().includes(searchTerm) ||
        String(service.price).includes(searchTerm) ||
        ownerNames.includes(searchTerm)
      );

      const matchDomain = domainFilter === 'all' || service.category === domainFilter;

      return matchSearch && matchDomain;
    });

    // Sort services
    if (sortBy === 'price-asc') {
      filtered.sort((a, b) => a.price - b.price);
    } else if (sortBy === 'price-desc') {
      filtered.sort((a, b) => b.price - a.price);
    } else if (sortBy === 'duration-asc') {
      filtered.sort((a, b) => a.duration_min - b.duration_min);
    }

    container.innerHTML = `
      <div class="view-header-row">
        <div class="view-heading-group">
          <h2 class="view-title">Services & Pricing</h2>
          <p class="view-subtitle">Fixed-price catalog, non-negotiable tariffs, and enterprise provider quotas</p>
        </div>
        <div>
          <button id="add-service-btn" class="btn btn-primary">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round">
              <line x1="12" y1="5" x2="12" y2="19"></line>
              <line x1="5" y1="12" x2="19" y2="12"></line>
            </svg>
            Add Service
          </button>
        </div>
      </div>

      <!-- Cost Summary Metrics Grid (3 Cards) -->
      <div class="cost-summary-grid">
        <div class="cost-summary-card">
          <div class="cost-summary-label">Total Services</div>
          <div class="cost-summary-value">${metrics.totalServices}</div>
          <div class="cost-summary-sub">Registered across Electrician, Tech & Plumbing</div>
        </div>
        <div class="cost-summary-card">
          <div class="cost-summary-label">Average Tariff</div>
          <div class="cost-summary-value">₹${metrics.avgTariff}</div>
          <div class="cost-summary-sub">Standardized fixed-rate median across city sectors</div>
        </div>
        <div class="cost-summary-card">
          <div class="cost-summary-label">Tariff Range</div>
          <div class="cost-summary-value">₹${metrics.minTariff} – ₹${metrics.maxTariff}</div>
          <div class="cost-summary-sub">From rapid diagnostics to complex overhauls</div>
        </div>
      </div>

      <!-- Controls & Filter Toolbar -->
      <div class="controls-toolbar">
        <div class="controls-left">
          <div class="search-input-wrapper">
            <svg class="search-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
              <circle cx="11" cy="11" r="8"></circle>
              <line x1="21" y1="21" x2="16.65" y2="16.65"></line>
            </svg>
            <input 
              type="text" 
              id="services-search-input" 
              class="form-input" 
              placeholder="Search by service name, fixed price, or provider..."
              value="${searchTerm}"
            />
          </div>
        </div>

        <div class="controls-right">
          <!-- Trade Domain Dropdown -->
          <select id="services-domain-filter" class="form-select filter-select">
            <option value="all" ${domainFilter === 'all' ? 'selected' : ''}>All Trade Domains</option>
            <option value="Electrician" ${domainFilter === 'Electrician' ? 'selected' : ''}>Electrician Services</option>
            <option value="Technician" ${domainFilter === 'Technician' ? 'selected' : ''}>Technician Services</option>
            <option value="Plumber" ${domainFilter === 'Plumber' ? 'selected' : ''}>Plumbing Services</option>
          </select>

          <!-- Tariff Sorting Dropdown -->
          <select id="services-sort-select" class="form-select filter-select">
            <option value="default" ${sortBy === 'default' ? 'selected' : ''}>Sort By: Default</option>
            <option value="price-asc" ${sortBy === 'price-asc' ? 'selected' : ''}>Tariff: Low to High</option>
            <option value="price-desc" ${sortBy === 'price-desc' ? 'selected' : ''}>Tariff: High to Low</option>
            <option value="duration-asc" ${sortBy === 'duration-asc' ? 'selected' : ''}>Estimated Duration</option>
          </select>
        </div>
      </div>

      <!-- Services Cards Grid -->
      <div class="services-grid">
        ${filtered.length === 0 ? `
          <div class="card" style="grid-column: 1 / -1; text-align: center; padding: 3rem 1.5rem; color: var(--text-muted);">
            No services match the specified criteria.
          </div>
        ` : filtered.map(service => {
          const ownerCount = (service.owner_ids || []).length;
          const isCapacityReached = ownerCount >= 3;
          
          const attachedOwners = (service.owner_ids || []).map(id => {
            return owners.find(o => o.owner_id === id);
          }).filter(Boolean);

          return `
            <div class="service-card">
              <div>
                <div class="service-card-top">
                  <span class="badge badge-trade">${service.category}</span>
                  <span class="badge badge-capacity ${isCapacityReached ? 'full' : ''}" title="Quota: Maximum 3 enterprise owners per service">
                    ${ownerCount}/3 Owners
                  </span>
                </div>

                <div class="service-card-title">${service.service_name}</div>
                <div class="service-card-description">${service.description}</div>
              </div>

              <div>
                <!-- Service Owner Attribution -->
                <div class="service-card-attribution">
                  <span style="font-size: 0.76rem; text-transform: uppercase; letter-spacing: 0.04em;">Authorized Providers:</span>
                  <div style="margin-top: 0.25rem;">
                    ${attachedOwners.length === 0 ? `
                      <span style="color: var(--text-muted);">No provider currently assigned</span>
                    ` : attachedOwners.map(o => `
                      <div style="font-size: 0.8rem; margin-bottom: 2px;">
                        <strong>${o.business_name}</strong> (${o.proprietor_name})
                      </div>
                    `).join('')}
                  </div>
                </div>

                <!-- Fixed Tariff Box -->
                <div class="service-fixed-tariff-box">
                  <div>
                    <div class="service-tariff-amount">₹${service.price}</div>
                    <div style="font-size: 0.72rem; color: var(--text-muted); text-transform: uppercase; font-weight: 600;">Fixed Tariff</div>
                  </div>
                  <div class="service-duration-badge">
                    Est. ${service.duration_min} mins
                  </div>
                </div>
              </div>
            </div>
          `;
        }).join('')}
      </div>
    `;

    // Attach listeners
    const searchInput = container.querySelector('#services-search-input');
    searchInput.addEventListener('input', (e) => {
      searchTerm = e.target.value.toLowerCase().trim();
      update();
      const re = container.querySelector('#services-search-input');
      re.focus();
      re.setSelectionRange(re.value.length, re.value.length);
    });

    const domainSelect = container.querySelector('#services-domain-filter');
    domainSelect.addEventListener('change', (e) => {
      domainFilter = e.target.value;
      update();
    });

    const sortSelect = container.querySelector('#services-sort-select');
    sortSelect.addEventListener('change', (e) => {
      sortBy = e.target.value;
      update();
    });

    const addBtn = container.querySelector('#add-service-btn');
    if (addBtn) {
      addBtn.addEventListener('click', () => {
        openAddServiceModal(() => update());
      });
    }
  }

  update();
}

function openAddServiceModal(onComplete) {
  const state = store.getState();
  const owners = state.service_owners;

  let modalEl = document.getElementById('add-service-modal');
  if (!modalEl) {
    modalEl = document.createElement('div');
    modalEl.id = 'add-service-modal';
    modalEl.className = 'modal-backdrop';
    modalEl.setAttribute('role', 'dialog');
    modalEl.setAttribute('aria-modal', 'true');
    document.body.appendChild(modalEl);
  }

  modalEl.innerHTML = `
    <div class="modal-dialog">
      <div class="modal-header">
        <div>
          <h3>Add Fixed-Price Service</h3>
          <p style="font-size: 0.8rem; color: var(--text-muted);">Enforce domain specialization & 3-owner quota</p>
        </div>
        <button type="button" class="modal-close-btn" data-modal-close aria-label="Close modal">
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
            <line x1="18" y1="6" x2="6" y2="18"></line>
            <line x1="6" y1="6" x2="18" y2="18"></line>
          </svg>
        </button>
      </div>

      <div class="modal-body">
        <form id="new-service-form">
          <div class="form-group">
            <label class="form-label" for="service-name-input">Service Title / Scope <span class="required">*</span></label>
            <input 
              type="text" 
              id="service-name-input" 
              class="form-input" 
              placeholder="e.g., Heavy-Duty MCB Terminal Overhaul" 
              required
            />
          </div>

          <div class="form-group">
            <label class="form-label" for="service-owner-select">Assign Enterprise Provider <span class="required">*</span></label>
            <select id="service-owner-select" class="form-select" required>
              <option value="">Select Service Owner Enterprise...</option>
              ${owners.map(o => `
                <option value="${o.owner_id}">
                  ${o.business_name} (${o.trade_domains.join(', ')}) [${o.is_verified ? 'Verified' : 'Pending'}]
                </option>
              `).join('')}
            </select>
          </div>

          <div class="form-group">
            <label class="form-label" for="service-trade-select">Trade Domain Category <span class="required">*</span></label>
            <select id="service-trade-select" class="form-select" required>
              <option value="Electrician">Electrician</option>
              <option value="Technician">Technician</option>
              <option value="Plumber">Plumber</option>
            </select>
            <div class="form-input-help">
              Rule: A Plumber enterprise cannot offer Electrical/Technician services; Electrician & Technician enterprises cannot offer Plumbing.
            </div>
          </div>

          <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 1rem;">
            <div class="form-group">
              <label class="form-label" for="service-price-input">Fixed Tariff (₹) <span class="required">*</span></label>
              <input 
                type="number" 
                id="service-price-input" 
                class="form-input font-mono" 
                placeholder="e.g. 799" 
                min="100" 
                step="1"
                required
              />
            </div>
            <div class="form-group">
              <label class="form-label" for="service-duration-input">Duration (Minutes) <span class="required">*</span></label>
              <input 
                type="number" 
                id="service-duration-input" 
                class="form-input font-mono" 
                placeholder="e.g. 90" 
                min="15" 
                step="5"
                required
              />
            </div>
          </div>

          <div class="form-group">
            <label class="form-label" for="service-desc-input">Technical Scope Description <span class="required">*</span></label>
            <textarea 
              id="service-desc-input" 
              class="form-textarea" 
              placeholder="State clear, non-negotiable service deliverables, materials, and warranty boundaries..." 
              required
            ></textarea>
          </div>
        </form>
      </div>

      <div class="modal-footer">
        <button type="button" class="btn btn-secondary" data-modal-close>Cancel</button>
        <button type="button" id="submit-new-service-btn" class="btn btn-primary">Create Service</button>
      </div>
    </div>
  `;

  openModal('add-service-modal');

  const submitBtn = modalEl.querySelector('#submit-new-service-btn');
  submitBtn.onclick = async () => {
    const serviceName = modalEl.querySelector('#service-name-input').value.trim();
    const ownerId = modalEl.querySelector('#service-owner-select').value;
    const category = modalEl.querySelector('#service-trade-select').value;
    const price = modalEl.querySelector('#service-price-input').value;
    const duration = modalEl.querySelector('#service-duration-input').value;
    const description = modalEl.querySelector('#service-desc-input').value.trim();

    if (!serviceName || !ownerId || !category || !price || !duration || !description) {
      showToast('All fields are mandatory to define fixed-price service tariffs.', 'warning', 'Incomplete Submission');
      return;
    }

    submitBtn.disabled = true;
    submitBtn.textContent = 'Registering in DB...';

    const result = await store.addService({
      service_name: serviceName,
      owner_id: ownerId,
      category,
      price,
      duration_min: duration,
      description
    });

    if (result.success) {
      showToast(result.message, 'success', 'Service Registered');
      closeModal('add-service-modal');
      if (onComplete) onComplete();
    } else {
      submitBtn.disabled = false;
      submitBtn.textContent = 'Create Service';
      showToast(result.message, 'error', 'Validation Conflict');
    }
  };
}

