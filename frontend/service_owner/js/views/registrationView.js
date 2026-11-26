/**
 * Tab 4: Worker Registration & Document Verification View
 * Implements two distinct operational sections:
 * 7.1 Request to Add a New Worker (form to Admin with Pending Approval/Approved/Rejected tracking)
 * 7.2 Submit Worker Verification Documents (worker select, doc upload, verification status & remarks)
 */

import { ownerStore } from '../store.js';
import {
  ownerApiRequestAddWorker,
  ownerApiGetWorkerRequests,
  ownerApiSubmitDocument,
  ownerApiGetWorkerDocuments
} from '../api.js';
import { showToast } from '../toast.js';
import { openModal, closeModal } from '../modal.js';

export function renderRegistrationView(container) {
  let activeSubTab = 'add-worker'; // 'add-worker' or 'verification-docs'
  let workerRequests = [];
  let workerDocuments = [];
  let isLoading = false;

  async function loadData() {
    isLoading = true;
    render();
    try {
      const [reqs, docs] = await Promise.all([
        ownerApiGetWorkerRequests(ownerStore.getOwnerId()),
        ownerApiGetWorkerDocuments(ownerStore.getOwnerId())
      ]);
      workerRequests = reqs || [];
      workerDocuments = docs || [];
    } catch (e) {
      console.error("Registration data error:", e);
    }
    isLoading = false;
    render();
  }

  function render() {
    const state = ownerStore.getState();
    const workers = state.workers || [];

    container.innerHTML = `
      <div class="view-header-row">
        <div class="view-heading-group">
          <h2 class="view-title">Worker Registration & Verification</h2>
          <p class="view-subtitle">Formal workforce expansion requests to Administrator & KYC compliance document management</p>
        </div>
        <div class="view-header-stats-pill">
          <span class="font-mono" style="font-weight: 750; color: var(--primary-maroon);">${workers.length}/6</span>
          <span>Enterprise Workforce Capacity</span>
        </div>
      </div>

      <!-- Segmented Sub-Tab Switcher -->
      <div class="segmented-control" style="margin-bottom: 2rem; max-width: 560px;">
        <button class="segmented-btn ${activeSubTab === 'add-worker' ? 'active' : ''}" id="tab-add-worker">
          1. Request New Worker Addition (${workerRequests.length})
        </button>
        <button class="segmented-btn ${activeSubTab === 'verification-docs' ? 'active' : ''}" id="tab-verification-docs">
          2. Worker Verification Documents (${workerDocuments.length})
        </button>
      </div>

      ${activeSubTab === 'add-worker' ? renderAddWorkerSection() : renderVerificationDocumentsSection(workers)}
    `;

    // Sub-tab switcher listeners
    const btnAdd = container.querySelector('#tab-add-worker');
    const btnDocs = container.querySelector('#tab-verification-docs');

    if (btnAdd) {
      btnAdd.addEventListener('click', () => {
        activeSubTab = 'add-worker';
        render();
      });
    }

    if (btnDocs) {
      btnDocs.addEventListener('click', () => {
        activeSubTab = 'verification-docs';
        render();
      });
    }

    // Attach form submit listeners
    if (activeSubTab === 'add-worker') {
      attachAddWorkerListeners();
    } else {
      attachDocumentUploadListeners(workers);
    }
  }

  // -------------------------------------------------------------
  // Section 7.1: Request to Add a New Worker
  // -------------------------------------------------------------
  function renderAddWorkerSection() {
    return `
      <div style="display: grid; grid-template-columns: 1.15fr 1fr; gap: 2rem; align-items: flex-start;">
        
        <!-- Left: Add Worker Request Form -->
        <div class="card" style="padding: 1.75rem; border: 1.5px solid var(--subtle-maroon-border);">
          <div style="font-size: 1.15rem; font-weight: 800; color: var(--primary-maroon); margin-bottom: 0.35rem;">
            Formal Request to Add New Worker
          </div>
          <p class="text-muted" style="font-size: 0.85rem; margin-bottom: 1.5rem;">
            Submit field staff candidate details to the System Administrator for formal verification & credential issuance.
          </p>

          <form id="add-worker-request-form" autocomplete="off">
            
            <div class="form-group">
              <label class="form-label" for="req-worker-name">Worker Full Name <span class="required">*</span></label>
              <input type="text" id="req-worker-name" class="form-input" placeholder="e.g. Ramesh Kumar" required />
            </div>

            <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 1rem;">
              <div class="form-group">
                <label class="form-label" for="req-phone">Phone Number <span class="required">*</span></label>
                <input type="tel" id="req-phone" class="form-input" placeholder="+91 98450 00000" required />
              </div>
              <div class="form-group">
                <label class="form-label" for="req-hours">Total Daily Working Hours <span class="required">*</span></label>
                <input type="number" id="req-hours" class="form-input" placeholder="8" min="4" max="12" value="8" required />
              </div>
            </div>

            <div class="form-group">
              <label class="form-label" for="req-address">Residential Address <span class="required">*</span></label>
              <input type="text" id="req-address" class="form-input" placeholder="Full residential locality, Hubballi" required />
            </div>

            <div class="form-group">
              <label class="form-label" for="req-skills">Skills & Qualified Services <span class="required">*</span></label>
              <input type="text" id="req-skills" class="form-input" placeholder="Comma-separated: Wiring, MCB Diagnostics, Inverter Setup" required />
              <div class="form-input-help">Enter services the candidate is certified or experienced in.</div>
            </div>

            <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 1rem;">
              <div class="form-group">
                <label class="form-label" for="req-start-time">Daily Working Start Time <span class="required">*</span></label>
                <input type="time" id="req-start-time" class="form-input" value="09:00" required />
              </div>
              <div class="form-group">
                <label class="form-label" for="req-end-time">Daily Working End Time <span class="required">*</span></label>
                <input type="time" id="req-end-time" class="form-input" value="17:00" required />
              </div>
            </div>

            <div class="form-group">
              <label class="form-label" for="req-notes">Qualification & Sponsoring Notes</label>
              <textarea id="req-notes" class="form-textarea" placeholder="Years of field experience, apprenticeship, ITI/Diploma credentials..."></textarea>
            </div>

            <button type="submit" id="submit-worker-req-btn" class="btn btn-primary" style="width: 100%; padding: 0.75rem;">
              Send Addition Request to Administrator
            </button>
          </form>
        </div>

        <!-- Right: Submitted Requests Tracking Table -->
        <div>
          <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 1rem;">
            <div style="font-size: 1.05rem; font-weight: 800; color: var(--primary-maroon);">
              Submitted Addition Requests
            </div>
            <span class="badge badge-neutral font-mono">${workerRequests.length} Total</span>
          </div>

          ${workerRequests.length === 0 ? `
            <div class="card" style="padding: 2rem; text-align: center; border: 1.5px dashed var(--subtle-maroon-border);">
              <div style="font-weight: 700; color: var(--text-primary); margin-bottom: 0.25rem;">No Pending Addition Requests</div>
              <p class="text-muted" style="font-size: 0.85rem;">Submit candidate profiles via the left form to onboard new personnel.</p>
            </div>
          ` : `
            <div style="display: flex; flex-direction: column; gap: 1rem;">
              ${workerRequests.map(req => `
                <div class="card" style="padding: 1.25rem; border: 1.5px solid var(--subtle-maroon-border);">
                  <div style="display: flex; justify-content: space-between; align-items: flex-start; margin-bottom: 0.5rem;">
                    <div>
                      <div style="font-weight: 800; color: var(--primary-maroon); font-size: 1.05rem;">${req.worker_name}</div>
                      <div class="font-mono text-muted" style="font-size: 0.8rem;">Ref: ${req.request_id} • ${req.phone}</div>
                    </div>
                    ${renderApprovalStatusBadge(req.status)}
                  </div>
                  
                  <div style="font-size: 0.85rem; color: var(--text-secondary); margin-bottom: 0.75rem;">
                    <strong>Schedule:</strong> ${req.start_time} - ${req.end_time} (${req.working_hours} Hours)
                  </div>

                  <div style="display: flex; flex-wrap: wrap; gap: 0.35rem; margin-bottom: 0.75rem;">
                    ${(req.skills || []).map(s => `<span class="badge badge-neutral" style="font-size: 0.75rem;">${s}</span>`).join('')}
                  </div>

                  <div style="font-size: 0.8rem; color: var(--text-muted); border-top: 1px solid var(--subtle-maroon-border); padding-top: 0.5rem;">
                    Submitted: <span class="font-mono">${new Date(req.submitted_at).toLocaleString('en-GB')}</span>
                    ${req.status === 'Approved' ? ' • <span style="color: #1b5e20; font-weight: 700;">Active in workforce</span>' : ''}
                  </div>
                </div>
              `).join('')}
            </div>
          `}
        </div>

      </div>
    `;
  }

  function renderApprovalStatusBadge(status) {
    switch (status) {
      case 'Approved':
        return `<span class="badge badge-approved" style="font-weight: 700;">Approved</span>`;
      case 'Rejected':
        return `<span class="badge badge-rejected" style="font-weight: 700;">Rejected</span>`;
      case 'Pending':
      case 'Pending Approval':
      default:
        return `<span class="badge badge-pending" style="color: var(--primary-maroon); font-weight: 700;">Pending Approval</span>`;
    }
  }

  function attachAddWorkerListeners() {
    const form = container.querySelector('#add-worker-request-form');
    if (!form) return;

    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const submitBtn = container.querySelector('#submit-worker-req-btn');

      const name = container.querySelector('#req-worker-name').value.trim();
      const phone = container.querySelector('#req-phone').value.trim();
      const address = container.querySelector('#req-address').value.trim();
      const skillsRaw = container.querySelector('#req-skills').value.trim();
      const startTime = container.querySelector('#req-start-time').value;
      const endTime = container.querySelector('#req-end-time').value;
      const hours = container.querySelector('#req-hours').value;
      const notes = container.querySelector('#req-notes').value.trim();

      const skills = skillsRaw.split(',').map(s => s.trim()).filter(Boolean);

      submitBtn.disabled = true;
      submitBtn.textContent = 'Transmitting to Admin...';

      try {
        const res = await ownerApiRequestAddWorker({
          owner_id: ownerStore.getOwnerId(),
          worker_name: name,
          phone,
          address,
          skills,
          start_time: startTime + ':00',
          end_time: endTime + ':00',
          working_hours: hours,
          notes
        });

        if (res && res.success) {
          showToast(`Worker addition request for ${name} submitted to Admin.`, 'success', 'Request Dispatched');
          form.reset();
          loadData();
        } else {
          submitBtn.disabled = false;
          submitBtn.textContent = 'Send Addition Request to Administrator';
          showToast(res?.message || 'Submission failed.', 'error', 'Error');
        }
      } catch (err) {
        submitBtn.disabled = false;
        submitBtn.textContent = 'Send Addition Request to Administrator';
        showToast('Submission error: ' + err.message, 'error', 'Error');
      }
    });
  }

  // -------------------------------------------------------------
  // Section 7.2: Submit Worker Verification Documents
  // -------------------------------------------------------------
  function renderVerificationDocumentsSection(workers) {
    const docTypeOptions = [
      'Government Electrical Wireman License Class-1',
      'Aadhaar Identification & Address KYC',
      'Trade Apprenticeship Certificate (ITI/Diploma)',
      'Police Clearance & Character Certificate',
      'Experience & Sponsoring Verification Certificate'
    ];

    return `
      <div style="display: grid; grid-template-columns: 1.15fr 1fr; gap: 2rem; align-items: flex-start;">
        
        <!-- Left: Upload & Submit Document Form -->
        <div class="card" style="padding: 1.75rem; border: 1.5px solid var(--subtle-maroon-border);">
          <div style="font-size: 1.15rem; font-weight: 800; color: var(--primary-maroon); margin-bottom: 0.35rem;">
            Submit Worker Verification Documents
          </div>
          <p class="text-muted" style="font-size: 0.85rem; margin-bottom: 1.5rem;">
            Upload statutory trade licenses, government identification, and character clearance certificates to the Admin.
          </p>

          <form id="upload-doc-form">
            
            <div class="form-group">
              <label class="form-label" for="doc-worker-select">Select Registered Worker <span class="required">*</span></label>
              <select id="doc-worker-select" class="form-select" required>
                ${workers.map(w => `
                  <option value="${w.worker_id}">${w.name} (${w.worker_id} • ${w.verification_status})</option>
                `).join('')}
              </select>
            </div>

            <div class="form-group">
              <label class="form-label" for="doc-type-select">Document Name / Type <span class="required">*</span></label>
              <select id="doc-type-select" class="form-select" required>
                ${docTypeOptions.map(t => `<option value="${t}">${t}</option>`).join('')}
              </select>
            </div>

            <div class="form-group">
              <label class="form-label" for="doc-file-input">Select Document File (PDF / JPEG) <span class="required">*</span></label>
              <input type="file" id="doc-file-input" class="form-input" accept=".pdf,.jpg,.jpeg,.png" required />
              <div class="form-input-help">Certified copies with official seals will expedite Admin verification.</div>
            </div>

            <button type="submit" id="submit-doc-btn" class="btn btn-primary" style="width: 100%; padding: 0.75rem;">
              Upload & Submit Document to Admin
            </button>
          </form>
        </div>

        <!-- Right: Verification Documents Status Table -->
        <div>
          <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 1rem;">
            <div style="font-size: 1.05rem; font-weight: 800; color: var(--primary-maroon);">
              Submitted Verification Records
            </div>
            <span class="badge badge-neutral font-mono">${workerDocuments.length} Records</span>
          </div>

          ${workerDocuments.length === 0 ? `
            <div class="card" style="padding: 2rem; text-align: center; border: 1.5px dashed var(--subtle-maroon-border);">
              <div style="font-weight: 700; color: var(--text-primary); margin-bottom: 0.25rem;">No Verification Documents Found</div>
              <p class="text-muted" style="font-size: 0.85rem;">Upload candidate certificates to initiate the formal Admin verification process.</p>
            </div>
          ` : `
            <div style="display: flex; flex-direction: column; gap: 1rem;">
              ${workerDocuments.map(doc => `
                <div class="card" style="padding: 1.25rem; border: 1.5px solid var(--subtle-maroon-border);">
                  <div style="display: flex; justify-content: space-between; align-items: flex-start; margin-bottom: 0.5rem;">
                    <div>
                      <div style="font-weight: 800; color: var(--text-primary); font-size: 0.95rem;">${doc.doc_type}</div>
                      <div class="font-mono text-muted" style="font-size: 0.8rem;">Personnel: <strong>${doc.worker_name}</strong> (${doc.worker_id})</div>
                    </div>
                    ${renderDocStatusBadge(doc.status)}
                  </div>

                  <div style="font-size: 0.82rem; color: var(--text-secondary); margin-bottom: 0.5rem;">
                    File: <span class="font-mono">${doc.file_name || 'document_scan.pdf'}</span>
                  </div>

                  ${doc.admin_remarks ? `
                    <div style="background: var(--soft-maroon-tint); border: 1px solid var(--subtle-maroon-border); border-radius: var(--radius-sm); padding: 0.6rem; margin-bottom: 0.5rem; font-size: 0.82rem;">
                      <strong style="color: var(--primary-maroon);">Admin Remarks:</strong> ${doc.admin_remarks}
                    </div>
                  ` : ''}

                  <div style="display: flex; justify-content: space-between; align-items: center; border-top: 1px solid var(--subtle-maroon-border); padding-top: 0.5rem; font-size: 0.78rem; color: var(--text-muted);">
                    <div>Submitted: <span class="font-mono">${doc.submitted_date}</span></div>
                    ${doc.status === 'Rejected' ? `
                      <button class="btn btn-outline resubmit-doc-btn" data-id="${doc.document_id}" data-worker="${doc.worker_id}" style="padding: 0.25rem 0.6rem; font-size: 0.75rem;">
                        Resubmit Document
                      </button>
                    ` : ''}
                  </div>
                </div>
              `).join('')}
            </div>
          `}
        </div>

      </div>
    `;
  }

  function renderDocStatusBadge(status) {
    switch (status) {
      case 'Verified':
        return `<span class="badge badge-approved" style="font-weight: 700;">Verified</span>`;
      case 'Rejected':
        return `<span class="badge badge-rejected" style="font-weight: 700;">Rejected</span>`;
      case 'Pending':
      case 'Pending Verification':
      default:
        return `<span class="badge badge-pending" style="color: var(--primary-maroon); font-weight: 700;">Pending Verification</span>`;
    }
  }

  function attachDocumentUploadListeners(workers) {
    const form = container.querySelector('#upload-doc-form');
    if (!form) return;

    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const submitBtn = container.querySelector('#submit-doc-btn');
      const workerId = container.querySelector('#doc-worker-select').value;
      const docType = container.querySelector('#doc-type-select').value;
      const fileInput = container.querySelector('#doc-file-input');

      const file = fileInput.files && fileInput.files[0];
      if (!file) {
        showToast('Please select a PDF, JPG, or PNG document file.', 'warning', 'File Required');
        return;
      }

      if (file.size > 5 * 1024 * 1024) {
        showToast('Document file must be 5 MB or smaller.', 'warning', 'File Too Large');
        return;
      }

      const formData = new FormData();
      formData.append('worker_id', workerId);
      formData.append('doc_type', docType);
      formData.append('document', file);

      submitBtn.disabled = true;
      submitBtn.textContent = 'Uploading Document...';

      try {
        const res = await ownerApiSubmitDocument(formData);

        if (res && res.success) {
          showToast(`Document '${docType}' submitted to Admin.`, 'success', 'Document Uploaded');
          form.reset();
          loadData();
        } else {
          submitBtn.disabled = false;
          submitBtn.textContent = 'Upload & Submit Document to Admin';
          showToast(res?.message || 'Upload failed.', 'error', 'Error');
        }
      } catch (err) {
        submitBtn.disabled = false;
        submitBtn.textContent = 'Upload & Submit Document to Admin';
        showToast('Upload error: ' + err.message, 'error', 'Error');
      }
    });

    // Resubmit button listeners
    container.querySelectorAll('.resubmit-doc-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        const workerId = btn.getAttribute('data-worker');
        const workerSelect = container.querySelector('#doc-worker-select');
        if (workerSelect) workerSelect.value = workerId;
        showToast('Worker selected. Select new document file to resubmit.', 'info', 'Ready for Resubmission');
      });
    });
  }

  loadData();
}
