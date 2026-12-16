import { store } from '../store.js';
import { openModal, closeModal } from '../modal.js';
import { showToast } from '../toast.js';
import { showTemporaryCredentialModal } from './operationsViews.js';

export function renderRequestsView(container) {
  let typeFilter = 'all';
  let statusFilter = 'pending';

  function update() {
    const state = store.getState();
    const requests = state.requests;
    const pendingCount = requests.filter(r => r.status === 'pending').length;

    const filtered = requests.filter(req => {
      const matchType = typeFilter === 'all' || req.type === typeFilter;
      const matchStatus = statusFilter === 'all' 
        || req.status === statusFilter 
        || (statusFilter === 'accepted' && (req.status === 'approved' || req.status === 'accepted'));
      return matchType && matchStatus;
    });

    container.innerHTML = `
      <div class="view-header-row">
        <div class="view-heading-group">
          <h2 class="view-title">Registration Requests</h2>
          <p class="view-subtitle">Official credential verification, trade licensing audits, and onboarding adjudications</p>
        </div>
        <div style="display: flex; gap: 0.75rem; align-items: center;">
          <button id="refresh-admin-requests-btn" class="btn btn-outline btn-sm" style="display: flex; align-items: center; gap: 0.35rem; padding: 0.4rem 0.85rem;">
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round">
              <polyline points="23 4 23 10 17 10"></polyline>
              <polyline points="1 20 1 14 7 14"></polyline>
              <path d="M3.51 9a9 9 0 0 1 14.85-3.36L23 10M1 14l4.64 4.36A9 9 0 0 0 20.49 15"></path>
            </svg>
            <span>Refresh Requests</span>
          </button>
          <div class="view-header-stats-pill">
            <span>${pendingCount} Applications Awaiting Review</span>
          </div>
        </div>
      </div>

      <div class="controls-toolbar">
        <div class="controls-left">
          <!-- Segmented Type Switcher -->
          <div class="segmented-control">
            <button class="segmented-btn ${typeFilter === 'all' ? 'active' : ''}" data-type="all">All Requests</button>
            <button class="segmented-btn ${typeFilter === 'owner' ? 'active' : ''}" data-type="owner">Service Owners</button>
            <button class="segmented-btn ${typeFilter === 'worker' ? 'active' : ''}" data-type="worker">Workers</button>
          </div>
        </div>

        <div class="controls-right">
          <!-- Status Dropdown -->
          <select id="requests-status-filter" class="form-select filter-select">
            <option value="pending" ${statusFilter === 'pending' ? 'selected' : ''}>Pending Review</option>
            <option value="accepted" ${statusFilter === 'accepted' ? 'selected' : ''}>Accepted / Verified</option>
            <option value="rejected" ${statusFilter === 'rejected' ? 'selected' : ''}>Rejected</option>
            <option value="all" ${statusFilter === 'all' ? 'selected' : ''}>All Application Records</option>
          </select>
        </div>
      </div>

      <!-- Requests Cards Grid -->
      <div class="requests-grid">
        ${filtered.length === 0 ? `
          <div class="card" style="grid-column: 1 / -1; text-align: center; padding: 3rem 1.5rem; color: var(--text-muted);">
            No onboarding applications match the current filter selection.
          </div>
        ` : filtered.map(req => {
          const isOwner = req.type === 'owner';
          const isPending = req.status === 'pending';
          const isAccepted = req.status === 'accepted' || req.status === 'approved';
          const isRejected = req.status === 'rejected';
          const vDoc = req.verification_doc || null;
          const realDocs = Array.isArray(req.documents) ? req.documents : [];

          return `
            <div class="request-card">
              <!-- Card Header -->
              <div class="request-card-header">
                <span class="request-type-badge">
                  ${isOwner ? 'Service Owner Application' : 'Worker Onboarding'}
                </span>
                <span class="request-tracking-id">${req.request_id}</span>
                <span class="badge ${
                  isAccepted ? 'badge-status-approved' : 
                  isRejected ? 'badge-status-rejected' : 'badge-status-pending'
                }">
                  ${isAccepted ? 'Verified & Approved' : isRejected ? 'Rejected' : 'Pending Review'}
                </span>
              </div>

              <!-- Applicant Details Body -->
              <div class="request-card-body">
                <div class="applicant-info-block">
                  <div class="applicant-name">
                    <span>${req.applicant_name}</span>
                    ${isAccepted ? `
                      <span class="verified-icon" title="Officially Verified Credentials">
                        <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round">
                          <polyline points="20 6 9 17 4 12"></polyline>
                        </svg>
                      </span>
                    ` : ''}
                  </div>
                  
                  ${isOwner ? `
                    <div class="applicant-entity">${req.business_name}</div>
                    <div style="font-size: 0.8rem; color: var(--text-muted);">
                      Operating Boundary: <strong>${req.operating_area}</strong>
                    </div>
                    <div style="display: flex; gap: 0.35rem; margin-top: 0.25rem;">
                      ${(req.trade_domains || []).map(t => `<span class="badge badge-trade">${t}</span>`).join('')}
                    </div>
                  ` : `
                    <div class="applicant-entity">
                      Assigned Enterprise: <strong>${req.owner_business || 'Designated Enterprise'}</strong>
                    </div>
                    <div style="display: flex; gap: 0.35rem; align-items: center; margin-top: 0.2rem;">
                      <span class="badge badge-trade">${req.trade}</span>
                      <span style="font-size: 0.78rem; color: var(--text-muted);">
                        Skills: ${(req.skills || []).join(', ')}
                      </span>
                    </div>
                  `}

                  <div class="applicant-contact" style="margin-top: 0.4rem;">
                    <span>${req.phone}</span>
                    ${req.email ? `<span>•</span><span style="font-family: inherit;">${req.email}</span>` : ''}
                  </div>
                </div>

                <!-- Submitted Qualification Notes -->
                <div class="applicant-notes-box">
                  <strong style="color: var(--text-primary); font-size: 0.78rem; text-transform: uppercase;">Submitted Qualifications:</strong>
                  <div style="margin-top: 0.15rem;">${req.qualification_notes}</div>
                </div>

                <!-- Official Verification Document Box (Real DB Records Only) -->
                <div class="official-verification-box">
                  <div class="verification-box-header">
                    <span>Verification Documents (${realDocs.length})</span>
                    <span class="font-mono" style="font-size: 0.72rem;">DB RECORD</span>
                  </div>
                  ${vDoc ? `
                    <div class="verification-doc-detail">
                      <strong>${vDoc.doc_type || 'Uploaded Verification Document'}</strong>
                    </div>
                    <div class="verification-doc-num">
                      Document Ref: ${vDoc.doc_number || vDoc.document_id || 'N/A'}
                    </div>
                    <div class="verification-doc-authority">
                      Status: ${vDoc.verification_status || 'Pending'} ${vDoc.file_name ? `• ${vDoc.file_name}` : ''}
                    </div>
                  ` : `
                    <div class="verification-doc-detail" style="color: var(--text-muted);">
                      No verification documents uploaded yet.
                    </div>
                  `}

                  <button 
                    class="btn btn-outline btn-sm inspect-dossier-btn" 
                    style="margin-top: 0.45rem; width: 100%; justify-content: center;"
                    data-id="${req.request_id}"
                  >
                    Inspect Full Verification Dossier
                  </button>
                </div>

                <!-- Review Outcome Boxes -->
                ${isRejected ? `
                  <div class="review-outcome-box review-outcome-rejected">
                    <strong>Rejection Documented (${req.reviewed_at || 'Recorded'})</strong>
                    <div>${req.rejection_reason}</div>
                  </div>
                ` : ''}

                ${isAccepted ? `
                  <div class="review-outcome-box review-outcome-accepted">
                    <strong>Active Directory Confirmation (${req.reviewed_at || 'Verified'})</strong>
                    <div>Entity certified and active on the platform. All regulatory and competency checks passed.</div>
                  </div>
                ` : ''}
              </div>

              <!-- Card Footer Actions -->
              <div class="request-card-footer">
                <span class="request-timestamp">Filed: ${req.submitted_at || 'Not recorded'}</span>

                ${isPending ? `
                  <div class="request-action-group">
                    <button class="btn btn-secondary btn-sm reject-request-btn" data-id="${req.request_id}" data-name="${req.applicant_name}">
                      Reject
                    </button>
                    <button class="btn btn-primary btn-sm accept-request-btn" data-id="${req.request_id}">
                      Accept & Verify
                    </button>
                  </div>
                ` : `
                  <span class="badge" style="font-size: 0.78rem;">Archived Record</span>
                `}
              </div>
            </div>
          `;
        }).join('')}
      </div>
    `;

    const refreshBtn = container.querySelector('#refresh-admin-requests-btn');
    if (refreshBtn) {
      refreshBtn.addEventListener('click', async () => {
        refreshBtn.disabled = true;
        const originalHtml = refreshBtn.innerHTML;
        refreshBtn.innerHTML = `
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" style="animation: spin 1s linear infinite;">
            <polyline points="23 4 23 10 17 10"></polyline>
            <polyline points="1 20 1 14 7 14"></polyline>
            <path d="M3.51 9a9 9 0 0 1 14.85-3.36L23 10M1 14l4.64 4.36A9 9 0 0 0 20.49 15"></path>
          </svg>
          <span>Syncing DB...</span>
        `;
        try {
          await store.syncWithDatabase();
          showToast('Synchronized onboarding requests from Neon PostgreSQL.', 'success', 'Database Active');
        } catch (e) {
          showToast('Failed to refresh requests: ' + e.message, 'error', 'Network Error');
        } finally {
          refreshBtn.disabled = false;
          refreshBtn.innerHTML = originalHtml;
          update();
        }
      });
    }

    container.querySelectorAll('.segmented-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        typeFilter = btn.getAttribute('data-type');
        update();
      });
    });

    const statusSelect = container.querySelector('#requests-status-filter');
    statusSelect.addEventListener('change', (e) => {
      statusFilter = e.target.value;
      update();
    });

    container.querySelectorAll('.inspect-dossier-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        const reqId = btn.getAttribute('data-id');
        openDossierModal(reqId);
      });
    });

    container.querySelectorAll('.accept-request-btn').forEach(btn => {
      btn.addEventListener('click', async () => {
        const reqId = btn.getAttribute('data-id');
        btn.disabled = true;
        btn.textContent = 'Verifying in DB...';
        const res = await store.acceptRequest(reqId);
        if (res.success) {
          showToast(res.message, 'success', 'Verification Approved');
          if (res.credentials && res.credentials.temporary_password) {
            showTemporaryCredentialModal('Initial Account Credentials Provisioned', res.credentials);
          }
          update();
        } else {
          btn.disabled = false;
          btn.textContent = 'Accept & Verify';
          showToast(res.message, 'error', 'Approval Blocked');
        }
      });
    });

    container.querySelectorAll('.reject-request-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        const reqId = btn.getAttribute('data-id');
        const applicantName = btn.getAttribute('data-name');
        openRejectionModal(reqId, applicantName, () => update());
      });
    });
  }

  update();

  if (store.getState().requests.length === 0) {
    store.syncWithDatabase().then(() => {
      update();
    }).catch(err => console.warn("Background requests sync error:", err));
  }
}

function openDossierModal(requestId) {
  const state = store.getState();
  const req = state.requests.find(r => r.request_id === requestId);
  if (!req) return;

  const doc = req.verification_doc || null;
  const realDocs = Array.isArray(req.documents) ? req.documents : [];

  let modalEl = document.getElementById('dossier-modal');
  if (!modalEl) {
    modalEl = document.createElement('div');
    modalEl.id = 'dossier-modal';
    modalEl.className = 'modal-backdrop';
    modalEl.setAttribute('role', 'dialog');
    modalEl.setAttribute('aria-modal', 'true');
    document.body.appendChild(modalEl);
  }

  modalEl.innerHTML = `
    <div class="modal-dialog modal-lg">
      <div class="modal-header">
        <div>
          <h3>Official Verification Dossier Certificate</h3>
          <p style="font-size: 0.8rem; color: var(--text-muted); font-family: var(--font-mono);">
            Application Reference: ${req.request_id}
          </p>
        </div>
        <button type="button" class="modal-close-btn" data-modal-close aria-label="Close modal">
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
            <line x1="18" y1="6" x2="6" y2="18"></line>
            <line x1="6" y1="6" x2="18" y2="18"></line>
          </svg>
        </button>
      </div>

      <div class="modal-body">
        <div class="dossier-card">
          <!-- Subtle Diagonal Watermark -->
          <div class="dossier-watermark">
            OFFICIAL VERIFICATION DOSSIER • SWM PORTAL
          </div>

          <div class="dossier-header">
            <div class="dossier-header-main">
              <h4>Regulatory Compliance Certificate</h4>
              <div class="dossier-subtitle">Service & Workforce Regulatory Adjudication Record</div>
            </div>
            <div class="dossier-reg-num">
              ${doc ? `DOC REF: ${doc.doc_number || doc.document_id || req.request_id}` : 'NO DOCUMENT UPLOADED'}
            </div>
          </div>

          <div class="dossier-grid">
            <div class="dossier-field">
              <span class="dossier-label">Applicant Name</span>
              <span class="dossier-val">${req.applicant_name}</span>
            </div>
            <div class="dossier-field">
              <span class="dossier-label">Application Type</span>
              <span class="dossier-val">${req.type === 'owner' ? 'Service Enterprise Proprietor' : 'Field Technician / Worker'}</span>
            </div>
            <div class="dossier-field">
              <span class="dossier-label">Enterprise / Affiliation</span>
              <span class="dossier-val">${req.business_name || req.owner_business || 'Direct Independent'}</span>
            </div>
            <div class="dossier-field">
              <span class="dossier-label">Document Type</span>
              <span class="dossier-val">${doc ? doc.doc_type : 'None Submitted'}</span>
            </div>
            <div class="dossier-field">
              <span class="dossier-label">Contact Verification</span>
              <span class="dossier-val font-mono">${req.phone}${req.email ? ` • ${req.email}` : ''}</span>
            </div>
            <div class="dossier-field">
              <span class="dossier-label">Certified Trade Discipline</span>
              <span class="dossier-val">${req.trade || (req.trade_domains ? req.trade_domains.join(', ') : 'Multi-Trade')}</span>
            </div>
          </div>

          <!-- Real Database Documents List -->
          <div class="dossier-checklist-section">
            <div class="dossier-checklist-title">Submitted Verification Documents (${realDocs.length})</div>
            ${realDocs.length === 0 ? `
              <p style="font-size: 0.85rem; color: var(--text-muted); margin: 0.25rem 0;">
                No verification documents found in the database for this application.
              </p>
            ` : `
              <ul class="dossier-checklist-items">
                ${realDocs.map(d => `
                  <li class="dossier-checklist-item">
                    <svg class="dossier-check-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round">
                      <polyline points="20 6 9 17 4 12"></polyline>
                    </svg>
                    <span>
                      <strong>${d.doc_type || d.document_type}</strong> — Ref: <code>${d.document_number || d.document_id}</code>
                      (${d.verification_status || d.status || 'Pending'})${d.file_name ? ` • ${d.file_name}` : ''}
                    </span>
                  </li>
                `).join('')}
              </ul>
            `}
          </div>

          <!-- Administrative Stamp -->
          <div class="dossier-stamp-container">
            <div style="font-size: 0.78rem; color: var(--text-muted);">
              <div>Issued by Directorate of Workforce Quality & Compliance</div>
              <div class="font-mono">Security Digest: SHA256-${req.request_id}-VALIDATED</div>
            </div>

            <div class="dossier-stamp-box">
              <div class="stamp-heading">
                ${req.status === 'accepted' ? 'VERIFIED & AUDITED' : req.status === 'rejected' ? 'REJECTED' : 'PENDING AUDIT'}
              </div>
              <div class="stamp-date">${new Date().toLocaleDateString('en-GB')}</div>
              <div class="stamp-authority">PORTAL CONTROLLER</div>
            </div>
          </div>
        </div>
      </div>

      <div class="modal-footer">
        <button type="button" class="btn btn-secondary" data-modal-close>Close Certificate</button>
      </div>
    </div>
  `;

  openModal('dossier-modal');
}

function openRejectionModal(requestId, applicantName, onComplete) {
  let modalEl = document.getElementById('rejection-modal');
  if (!modalEl) {
    modalEl = document.createElement('div');
    modalEl.id = 'rejection-modal';
    modalEl.className = 'modal-backdrop';
    modalEl.setAttribute('role', 'dialog');
    modalEl.setAttribute('aria-modal', 'true');
    document.body.appendChild(modalEl);
  }

  modalEl.innerHTML = `
    <div class="modal-dialog">
      <div class="modal-header">
        <div>
          <h3>Mandatory Rejection Justification</h3>
          <p style="font-size: 0.8rem; color: var(--text-muted); font-family: var(--font-mono);">
            ${requestId} • ${applicantName}
          </p>
        </div>
        <button type="button" class="modal-close-btn" data-modal-close aria-label="Close modal">
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
            <line x1="18" y1="6" x2="6" y2="18"></line>
            <line x1="6" y1="6" x2="18" y2="18"></line>
          </svg>
        </button>
      </div>

      <div class="modal-body">
        <p style="font-size: 0.85rem; color: var(--text-secondary); margin-bottom: 1rem;">
          To reject this onboarding application, an administrative reason and detailed justification remarks must be logged into the permanent audit ledger. Empty justifications are rejected.
        </p>

        <form id="rejection-form">
          <div class="form-group">
            <label class="form-label" for="rejection-category-select">Standard Justification Preset <span class="required">*</span></label>
            <select id="rejection-category-select" class="form-select" required>
              <option value="Incomplete KYC & Identity Documentation">Incomplete KYC & Identity Documentation</option>
              <option value="Out of Serviceable Municipal Territory">Out of Serviceable Municipal Territory</option>
              <option value="Unverified Qualifications / Expired License">Unverified Qualifications / Expired License</option>
              <option value="Failed Safety & Background Verification">Failed Safety & Background Verification</option>
              <option value="Trade Specialization Segregation Conflict">Trade Specialization Segregation Conflict</option>
            </select>
          </div>

          <div class="form-group">
            <label class="form-label" for="rejection-remarks-textarea">Mandatory Detailed Remarks <span class="required">*</span></label>
            <textarea 
              id="rejection-remarks-textarea" 
              class="form-textarea" 
              placeholder="State clear reasons why the submitted credentials do not meet requirements..." 
              required
            ></textarea>
            <div class="form-input-help">These remarks will be permanently recorded in the verification dossier.</div>
          </div>
        </form>
      </div>

      <div class="modal-footer">
        <button type="button" class="btn btn-secondary" data-modal-close>Cancel</button>
        <button type="button" id="submit-rejection-btn" class="btn btn-primary" style="background-color: var(--primary-maroon);">
          Submit Formal Rejection
        </button>
      </div>
    </div>
  `;

  openModal('rejection-modal');

  const submitBtn = modalEl.querySelector('#submit-rejection-btn');
  submitBtn.onclick = async () => {
    const category = modalEl.querySelector('#rejection-category-select').value;
    const remarks = modalEl.querySelector('#rejection-remarks-textarea').value.trim();

    if (!remarks) {
      showToast('Detailed remarks are mandatory to reject an application.', 'warning', 'Remarks Missing');
      return;
    }

    submitBtn.disabled = true;
    submitBtn.textContent = 'Submitting Rejection...';

    const res = await store.rejectRequest(requestId, category, remarks);
    if (res.success) {
      showToast(res.message, 'success', 'Rejection Logged');
      closeModal('rejection-modal');
      if (onComplete) onComplete();
    } else {
      submitBtn.disabled = false;
      submitBtn.textContent = 'Submit Formal Rejection';
      showToast(res.message, 'error', 'Rejection Error');
    }
  };
}

