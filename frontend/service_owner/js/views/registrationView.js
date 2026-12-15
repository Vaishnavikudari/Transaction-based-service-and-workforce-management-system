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
  let activeSubTab = 'add-worker';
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

    if (activeSubTab === 'add-worker') {
      attachAddWorkerListeners();
    } else {
      attachDocumentUploadListeners(workers);
    }
  }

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

          <form id="add-worker-request-form" novalidate autocomplete="off">
            
            <div class="form-group">
              <label class="form-label" for="req-worker-name">Worker Full Name <span class="required">*</span></label>
              <input type="text" id="req-worker-name" class="form-input" placeholder="e.g. Ramesh Kumar" required />
              <div class="form-error-msg" id="err-worker-name"></div>
            </div>

            <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 1rem;">
              <div class="form-group">
                <label class="form-label" for="req-phone">Phone Number <span class="required">*</span></label>
                <input type="tel" id="req-phone" class="form-input" placeholder="e.g. 98450 12345 or +91 98450 12345" maxlength="17" required />
                <div class="form-input-help">Must be a valid 10-digit mobile number (starts with 6, 7, 8, 9).</div>
                <div class="form-error-msg" id="err-phone"></div>
              </div>
              <div class="form-group">
                <label class="form-label" for="req-hours">Total Daily Working Hours <span class="required">*</span></label>
                <input type="number" id="req-hours" class="form-input" placeholder="8" min="4" max="12" value="8" required />
                <div class="form-input-help">Allowed shift: 4 to 12 hours.</div>
                <div class="form-error-msg" id="err-hours"></div>
              </div>
            </div>

            <div class="form-group">
              <label class="form-label" for="req-address">Residential Address <span class="required">*</span></label>
              <input type="text" id="req-address" class="form-input" placeholder="Full residential locality, Hubballi" required />
              <div class="form-error-msg" id="err-address"></div>
            </div>

            <div class="form-group">
              <label class="form-label" for="req-skills">Skills & Qualified Services <span class="required">*</span></label>
              <input type="text" id="req-skills" class="form-input" placeholder="Comma-separated: Wiring, MCB Diagnostics, Inverter Setup" required />
              <div class="form-input-help">Enter services the candidate is certified or experienced in.</div>
              <div class="form-error-msg" id="err-skills"></div>
            </div>

            <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 1rem;">
              <div class="form-group">
                <label class="form-label" for="req-start-time">Daily Working Start Time <span class="required">*</span></label>
                <input type="time" id="req-start-time" class="form-input" value="09:00" required />
                <div class="form-error-msg" id="err-start-time"></div>
              </div>
              <div class="form-group">
                <label class="form-label" for="req-end-time">Daily Working End Time <span class="required">*</span></label>
                <input type="time" id="req-end-time" class="form-input" value="17:00" required />
                <div class="form-error-msg" id="err-end-time"></div>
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

    const nameInput = container.querySelector('#req-worker-name');
    const phoneInput = container.querySelector('#req-phone');
    const hoursInput = container.querySelector('#req-hours');
    const addressInput = container.querySelector('#req-address');
    const skillsInput = container.querySelector('#req-skills');
    const startTimeInput = container.querySelector('#req-start-time');
    const endTimeInput = container.querySelector('#req-end-time');
    const notesInput = container.querySelector('#req-notes');

    const errName = container.querySelector('#err-worker-name');
    const errPhone = container.querySelector('#err-phone');
    const errHours = container.querySelector('#err-hours');
    const errAddress = container.querySelector('#err-address');
    const errSkills = container.querySelector('#err-skills');
    const errStartTime = container.querySelector('#err-start-time');
    const errEndTime = container.querySelector('#err-end-time');

    function setFieldError(input, errEl, message) {
      if (!input || !errEl) return;
      if (message) {
        input.classList.add('is-invalid');
        input.classList.remove('is-valid');
        errEl.textContent = message;
        errEl.style.display = 'block';
      } else {
        input.classList.remove('is-invalid');
        input.classList.add('is-valid');
        errEl.textContent = '';
        errEl.style.display = 'none';
      }
    }

    function clearFieldError(input, errEl) {
      if (!input || !errEl) return;
      input.classList.remove('is-invalid', 'is-valid');
      errEl.textContent = '';
      errEl.style.display = 'none';
    }

    function validatePhoneValue(val) {
      const raw = (val || '').trim();
      if (!raw) {
        return { valid: false, message: 'Phone number is required.' };
      }
      const digits = raw.replace(/^(\+91|0)/, '').replace(/\D/g, '');
      if (digits.length !== 10) {
        return {
          valid: false,
          message: `Phone number must be exactly 10 digits (currently ${digits.length} digits).`
        };
      }
      if (!/^[6-9]/.test(digits)) {
        return {
          valid: false,
          message: 'Indian mobile number must begin with 6, 7, 8, or 9.'
        };
      }
      return {
        valid: true,
        formatted: `+91 ${digits.slice(0, 5)} ${digits.slice(5)}`,
        digits
      };
    }

    function validateNameValue(val) {
      const trimmed = (val || '').trim();
      if (!trimmed) {
        return { valid: false, message: 'Worker full name is required.' };
      }
      if (trimmed.length < 2) {
        return { valid: false, message: 'Worker name must be at least 2 characters.' };
      }
      if (trimmed.length > 60) {
        return { valid: false, message: 'Worker name cannot exceed 60 characters.' };
      }
      if (!/^[a-zA-Z\s.'-]+$/.test(trimmed)) {
        return { valid: false, message: 'Worker name can only contain letters, spaces, dots, and hyphens.' };
      }
      return { valid: true, value: trimmed };
    }

    function validateAddressValue(val) {
      const trimmed = (val || '').trim();
      if (!trimmed) {
        return { valid: false, message: 'Residential address is required.' };
      }
      if (trimmed.length < 5) {
        return { valid: false, message: 'Address must be at least 5 characters long.' };
      }
      return { valid: true, value: trimmed };
    }

    function validateHoursValue(val) {
      const num = parseInt(val, 10);
      if (isNaN(num)) {
        return { valid: false, message: 'Working hours is required.' };
      }
      if (num < 4 || num > 12) {
        return { valid: false, message: 'Daily working hours must be between 4 and 12.' };
      }
      return { valid: true, value: num };
    }

    function validateSkillsValue(val) {
      const trimmed = (val || '').trim();
      if (!trimmed) {
        return { valid: false, message: 'Skills are required.' };
      }
      const list = trimmed.split(',').map(s => s.trim()).filter(Boolean);
      if (list.length === 0) {
        return { valid: false, message: 'Please enter at least one qualified skill.' };
      }
      return { valid: true, list };
    }

    function validateTimes() {
      const start = startTimeInput.value;
      const end = endTimeInput.value;
      if (!start) {
        setFieldError(startTimeInput, errStartTime, 'Start time is required.');
        return false;
      }
      clearFieldError(startTimeInput, errStartTime);

      if (!end) {
        setFieldError(endTimeInput, errEndTime, 'End time is required.');
        return false;
      }
      if (start >= end) {
        setFieldError(endTimeInput, errEndTime, 'Daily working end time must be after start time.');
        return false;
      }
      setFieldError(endTimeInput, errEndTime, '');
      return true;
    }

    if (nameInput) {
      nameInput.addEventListener('input', () => {
        if (nameInput.classList.contains('is-invalid')) {
          const res = validateNameValue(nameInput.value);
          if (res.valid) clearFieldError(nameInput, errName);
        }
      });
      nameInput.addEventListener('blur', () => {
        const res = validateNameValue(nameInput.value);
        setFieldError(nameInput, errName, res.valid ? '' : res.message);
      });
    }

    if (phoneInput) {
      phoneInput.addEventListener('input', () => {
        if (phoneInput.classList.contains('is-invalid')) {
          const res = validatePhoneValue(phoneInput.value);
          if (res.valid) clearFieldError(phoneInput, errPhone);
        }
      });
      phoneInput.addEventListener('blur', () => {
        const res = validatePhoneValue(phoneInput.value);
        setFieldError(phoneInput, errPhone, res.valid ? '' : res.message);
      });
    }

    if (hoursInput) {
      hoursInput.addEventListener('input', () => {
        const res = validateHoursValue(hoursInput.value);
        setFieldError(hoursInput, errHours, res.valid ? '' : res.message);
      });
      hoursInput.addEventListener('blur', () => {
        const res = validateHoursValue(hoursInput.value);
        setFieldError(hoursInput, errHours, res.valid ? '' : res.message);
      });
    }

    if (addressInput) {
      addressInput.addEventListener('input', () => {
        if (addressInput.classList.contains('is-invalid')) {
          const res = validateAddressValue(addressInput.value);
          if (res.valid) clearFieldError(addressInput, errAddress);
        }
      });
      addressInput.addEventListener('blur', () => {
        const res = validateAddressValue(addressInput.value);
        setFieldError(addressInput, errAddress, res.valid ? '' : res.message);
      });
    }

    if (skillsInput) {
      skillsInput.addEventListener('input', () => {
        if (skillsInput.classList.contains('is-invalid')) {
          const res = validateSkillsValue(skillsInput.value);
          if (res.valid) clearFieldError(skillsInput, errSkills);
        }
      });
      skillsInput.addEventListener('blur', () => {
        const res = validateSkillsValue(skillsInput.value);
        setFieldError(skillsInput, errSkills, res.valid ? '' : res.message);
      });
    }

    if (startTimeInput) startTimeInput.addEventListener('change', validateTimes);
    if (endTimeInput) endTimeInput.addEventListener('change', validateTimes);

    form.addEventListener('submit', async (e) => {
      e.preventDefault();

      const nameRes = validateNameValue(nameInput.value);
      setFieldError(nameInput, errName, nameRes.valid ? '' : nameRes.message);

      const phoneRes = validatePhoneValue(phoneInput.value);
      setFieldError(phoneInput, errPhone, phoneRes.valid ? '' : phoneRes.message);

      const hoursRes = validateHoursValue(hoursInput.value);
      setFieldError(hoursInput, errHours, hoursRes.valid ? '' : hoursRes.message);

      const addressRes = validateAddressValue(addressInput.value);
      setFieldError(addressInput, errAddress, addressRes.valid ? '' : addressRes.message);

      const skillsRes = validateSkillsValue(skillsInput.value);
      setFieldError(skillsInput, errSkills, skillsRes.valid ? '' : skillsRes.message);

      const timesValid = validateTimes();

      if (!nameRes.valid || !phoneRes.valid || !hoursRes.valid || !addressRes.valid || !skillsRes.valid || !timesValid) {
        showToast('Please correct the highlighted form errors before submitting.', 'error', 'Validation Failed');
        const firstInvalid = form.querySelector('.is-invalid');
        if (firstInvalid) firstInvalid.focus();
        return;
      }

      const submitBtn = container.querySelector('#submit-worker-req-btn');
      submitBtn.disabled = true;
      submitBtn.textContent = 'Transmitting to Admin...';

      try {
        const res = await ownerApiRequestAddWorker({
          owner_id: ownerStore.getOwnerId(),
          worker_name: nameRes.value,
          phone: phoneRes.formatted,
          address: addressRes.value,
          skills: skillsRes.list,
          start_time: startTimeInput.value + ':00',
          end_time: endTimeInput.value + ':00',
          working_hours: hoursRes.value,
          notes: (notesInput.value || '').trim()
        });

        if (res && res.success) {
          showToast(`Worker addition request for ${nameRes.value} submitted to Admin.`, 'success', 'Request Dispatched');
          form.reset();
          [nameInput, phoneInput, hoursInput, addressInput, skillsInput, startTimeInput, endTimeInput].forEach(inp => {
            if (inp) inp.classList.remove('is-valid', 'is-invalid');
          });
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
