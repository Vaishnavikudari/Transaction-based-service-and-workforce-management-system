import { ownerApiSearchCandidates } from '../api.js';
import { ownerStore } from '../store.js';
import { showToast } from '../toast.js';

let searchState = {
  loading: false,
  candidates: [],
  excluded: [],
  exclusionSummary: null,
  searched: false,
  error: ''
};

const EXCLUSION_REASON_LABELS = {
  unverified: 'Unverified',
  inactive: 'Inactive',
  absent: 'Absent / On Leave',
  category_mismatch: 'Category Mismatch',
  skill_mismatch: 'Skill Mismatch',
  outside_schedule: 'Outside Schedule',
  overlapping_assignment: 'Overlapping Assignment'
};

function escapeHTML(value) {
  return String(value ?? '').replace(/[&<>"']/g, (char) => {
    const entities = {
      '&': '&amp;',
      '<': '&lt;',
      '>': '&gt;',
      '"': '&quot;',
      "'": '&#39;'
    };
    return entities[char];
  });
}

function formatSkills(worker) {
  const matched = Array.isArray(worker.matched_skills) ? worker.matched_skills : [];
  const allSkills = Array.isArray(worker.worker_skill)
    ? worker.worker_skill.map(s => (typeof s === 'string' ? s : s.skill_name))
    : [];
  const displaySkills = matched.length > 0 ? matched : allSkills;

  if (!displaySkills.length) {
    return '<span class="cs-muted">No skills listed</span>';
  }

  return displaySkills.map(name => `<span class="cs-skill">${escapeHTML(name)}</span>`).join('');
}

function formatScheduleFit(worker) {
  const fit = worker.schedule_fit;
  if (!fit) {
    return '<span class="cs-muted">Schedule verified</span>';
  }
  return `
    <span class="cs-schedule-fit">
      ${escapeHTML(fit.working_days)} • ${escapeHTML(fit.slot_start)} – ${escapeHTML(fit.slot_end)}
    </span>
  `;
}

function renderCandidates(candidates) {
  if (!candidates.length) {
    return `
      <div class="cs-empty">
        <div class="cs-empty-icon">🔍</div>
        <h3>No eligible workers found</h3>
        <p>Try changing the category, skills, date, or time slot. Check the exclusion summary below for details.</p>
      </div>
    `;
  }

  return candidates.map((worker, index) => {
    const rankNum = Number(worker.rank ?? index + 1);
    const displayName = worker.worker_name || worker.name || worker.worker_id || 'Worker';
    return `
      <div class="cs-candidate-card">
        <div class="cs-candidate-header">
          <div class="cs-avatar">👷</div>
          <div class="cs-candidate-info">
            <h3>${escapeHTML(displayName)}</h3>
            <span class="cs-category">${escapeHTML(worker.worker_id || '')} • ${escapeHTML(worker.worker_type || 'Worker')}</span>
          </div>
          <span class="cs-available-badge">Available</span>
        </div>

        <div class="cs-rank-workload">
          <span class="cs-rank-badge">Rank #${rankNum}</span>
          <span class="cs-workload-badge">
            ${Number(worker.workload_jobs ?? 0)} active job(s)
          </span>
        </div>

        <div class="cs-schedule-section">
          <strong>Schedule Fit</strong>
          <div>${formatScheduleFit(worker)}</div>
        </div>

        <div class="cs-skills-section">
          <strong>Matched Skills</strong>
          <div class="cs-skills-list">
            ${formatSkills(worker)}
          </div>
        </div>
      </div>
    `;
  }).join('');
}

function renderExclusionSummary(excluded, summary) {
  if (!summary || summary.excluded_count === 0) {
    return '';
  }

  const reasonEntries = Object.entries(summary.reasons || {})
    .filter(([, count]) => count > 0);

  return `
    <div class="cs-exclusion-panel">
      <div class="cs-exclusion-header">
        <div>
          <h4>Exclusion Summary</h4>
          <p>${Number(summary.excluded_count)} of ${Number(summary.total_evaluated)} worker(s) excluded by Engine 3 eligibility rules</p>
        </div>
        <div class="cs-exclusion-pills">
          ${reasonEntries.map(([reason, count]) => `
            <span class="cs-exclusion-pill">
              ${escapeHTML(EXCLUSION_REASON_LABELS[reason] || reason)}: ${Number(count)}
            </span>
          `).join('')}
        </div>
      </div>

      ${excluded && excluded.length > 0 ? `
        <div class="cs-exclusion-list">
          ${excluded.map(item => `
            <div class="cs-exclusion-item">
              <div class="cs-exclusion-worker">
                <strong>${escapeHTML(item.worker_name || item.worker_id)}</strong>
                <span class="cs-category">${escapeHTML(item.worker_id)} • ${escapeHTML(item.worker_type || '')}</span>
              </div>
              <div class="cs-exclusion-reason-col">
                <span class="cs-exclusion-reason-badge">${escapeHTML(EXCLUSION_REASON_LABELS[item.reason] || item.reason)}</span>
                <span class="cs-exclusion-detail">${escapeHTML(item.detail)}</span>
              </div>
            </div>
          `).join('')}
        </div>
      ` : ''}
    </div>
  `;
}

function renderResults(container) {
  const resultsContainer = container.querySelector('#cs-results');
  if (!resultsContainer) return;

  if (searchState.loading) {
    resultsContainer.innerHTML = `
      <div class="cs-loading">
        <div class="cs-spinner"></div>
        <p>Searching available workers...</p>
      </div>
    `;
    return;
  }

  if (searchState.error) {
    resultsContainer.innerHTML = `
      <div class="cs-error">
        <h3>Search failed</h3>
        <p>${escapeHTML(searchState.error)}</p>
      </div>
    `;
    return;
  }

  if (!searchState.searched) {
    resultsContainer.innerHTML = `
      <div class="cs-placeholder">
        <div class="cs-placeholder-icon">👥</div>
        <h3>Find the right worker</h3>
        <p>Enter your service requirements and time slot to find available workers.</p>
      </div>
    `;
    return;
  }

  resultsContainer.innerHTML = `
    <div class="cs-results-heading">
      <h3>Search Results (Ranked by Lowest Active Workload)</h3>
      <span class="cs-result-count">${searchState.candidates.length} eligible worker(s)</span>
    </div>
    <div class="cs-candidates-grid">
      ${renderCandidates(searchState.candidates)}
    </div>
    ${renderExclusionSummary(searchState.excluded, searchState.exclusionSummary)}
  `;
}

export function renderCandidateSearchView(container) {
  searchState = {
    loading: false,
    candidates: [],
    excluded: [],
    exclusionSummary: null,
    searched: false,
    error: ''
  };

  container.innerHTML = `
    <div class="candidate-search-view">
      <div class="cs-page-header">
        <div>
          <h2>Worker Search</h2>
          <p>Find eligible workers based on skills, service category, attendance, and availability.</p>
        </div>
      </div>

      <div class="cs-search-panel">
        <form id="cs-search-form">
          <div class="cs-form-grid">

            <div class="cs-field">
  <label for="cs-category">Service Category *</label>
  <select id="cs-category" required>
    <option value="">Select Service Category</option>
    <option value="Electrician">Electrician</option>
    <option value="Technician">Technician</option>
    <option value="Plumber">Plumber</option>
  </select>
</div>

            <div class="cs-field">
              <label for="cs-skills">Required Skills</label>
              <input
                type="text"
                id="cs-skills"
                placeholder="e.g. Wiring, Earthing"
              />
            </div>

            <div class="cs-field">
              <label for="cs-date">Booking Date *</label>
              <input
                type="date"
                id="cs-date"
                required
              />
            </div>

            <div class="cs-field">
              <label for="cs-start-time">Start Time *</label>
              <input
                type="time"
                id="cs-start-time"
                required
              />
            </div>

            <div class="cs-field">
              <label for="cs-end-time">End Time *</label>
              <input
                type="time"
                id="cs-end-time"
                required
              />
            </div>

          </div>

          <div class="cs-form-actions">
            <button type="submit" class="btn btn-primary" id="cs-search-btn">
              <span>🔍</span> Search Workers
            </button>
          </div>
        </form>
      </div>

      <div class="cs-results-section" id="cs-results">
        <div class="cs-placeholder">
          <div class="cs-placeholder-icon">👥</div>
          <h3>Find the right worker</h3>
          <p>Enter your service requirements and time slot to find available workers.</p>
        </div>
      </div>
    </div>
  `;

  const dateInput = container.querySelector('#cs-date');

  // Default date to today
  const today = new Date();
  const localToday = new Date(today.getTime() - today.getTimezoneOffset() * 60000)
    .toISOString()
    .split('T')[0];

  dateInput.value = localToday;
  dateInput.min = localToday;

  const form = container.querySelector('#cs-search-form');

  form.addEventListener('submit', async (event) => {
    event.preventDefault();

    const category = container.querySelector('#cs-category').value.trim();
    const skillsInput = container.querySelector('#cs-skills').value.trim();
    const bookingDate = dateInput.value;
    const startTime = container.querySelector('#cs-start-time').value;
    const endTime = container.querySelector('#cs-end-time').value;

    if (!category) {
      showToast('Please enter a service category.', 'warning');
      return;
    }

    if (!bookingDate || !startTime || !endTime) {
      showToast('Please complete the date and time fields.', 'warning');
      return;
    }

    if (startTime >= endTime) {
      showToast('End time must be later than start time.', 'warning');
      return;
    }

    const requiredSkills = skillsInput
      ? skillsInput.split(',').map(skill => skill.trim()).filter(Boolean)
      : [];

    // Convert local booking date/time to ISO timestamps
    const slotStart = new Date(`${bookingDate}T${startTime}`);
    const slotEnd = new Date(`${bookingDate}T${endTime}`);

    const requestData = {
      owner_id: ownerStore.getOwnerId(),
      service_category: category,
      required_skills: requiredSkills,
      slot_start: slotStart.toISOString(),
      slot_end: slotEnd.toISOString()
    };

    searchState.loading = true;
    searchState.searched = false;
    searchState.error = '';
    searchState.candidates = [];
    searchState.excluded = [];
    searchState.exclusionSummary = null;

    const searchButton = container.querySelector('#cs-search-btn');
    searchButton.disabled = true;
    searchButton.innerHTML = 'Searching...';

    renderResults(container);

    try {
      const response = await ownerApiSearchCandidates(requestData);

      if (!response || !response.success) {
        searchState.error = response?.message || 'Worker search failed.';
      } else {
        searchState.candidates = response.candidates || [];
        searchState.excluded = response.excluded || [];
        searchState.exclusionSummary = response.exclusion_summary || null;
        searchState.searched = true;
      }
    } catch (error) {
      searchState.error = 'An unexpected error occurred while searching.';
      console.error('Candidate search view error:', error);
    }

    searchState.loading = false;
    searchButton.disabled = false;
    searchButton.innerHTML = '<span>🔍</span> Search Workers';

    renderResults(container);
  });
}
