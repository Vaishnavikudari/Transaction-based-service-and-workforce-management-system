import { ownerApiSearchCandidates } from '../api.js';
import { ownerStore } from '../store.js';
import { showToast } from '../toast.js';

let searchState = {
  loading: false,
  candidates: [],
  searched: false,
  error: ''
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
  const skills = worker.worker_skill || [];

  if (!skills.length) {
    return '<span class="cs-muted">No skills listed</span>';
  }

  return skills.map(skill => {
    const name = typeof skill === 'string' ? skill : skill.skill_name;
    return `<span class="cs-skill">${escapeHTML(name)}</span>`;
  }).join('');
}

function renderCandidates(candidates) {
  if (!candidates.length) {
    return `
      <div class="cs-empty">
        <div class="cs-empty-icon">🔍</div>
        <h3>No workers found</h3>
        <p>Try changing the category, skills, date, or time slot.</p>
      </div>
    `;
  }

  return candidates.map((worker, index) => `
    <div class="cs-candidate-card">
      <div class="cs-candidate-header">
        <div class="cs-avatar">👷</div>
        <div class="cs-candidate-info">
          <h3>${escapeHTML(worker.worker_id || 'Worker')}</h3>
          <span class="cs-category">${escapeHTML(worker.worker_type || 'Worker')}</span>
        </div>
        <span class="cs-available-badge">Available</span>
      </div>

      <div class="cs-rank-workload">
        <span class="cs-rank-badge">Rank #${index + 1}</span>
        <span class="cs-workload-badge">
          ${Number(worker.workload_jobs ?? 0)} active job(s)
        </span>
      </div>

      <div class="cs-skills-section">
        <strong>Skills</strong>
        <div class="cs-skills-list">
          ${formatSkills(worker)}
        </div>
      </div>
    </div>
  `).join('');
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
      <h3>Search Results</h3>
      <span class="cs-result-count">${searchState.candidates.length} worker(s)</span>
    </div>
    <div class="cs-candidates-grid">
      ${renderCandidates(searchState.candidates)}
    </div>
  `;
}

export function renderCandidateSearchView(container) {
  searchState = {
    loading: false,
    candidates: [],
    searched: false,
    error: ''
  };

  container.innerHTML = `
    <div class="candidate-search-view">
      <div class="cs-page-header">
        <div>
          <h2>Worker Search</h2>
          <p>Find eligible workers based on skills, service category, and availability.</p>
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

    if (!skillsInput) {
      showToast('Please enter at least one required skill.', 'warning');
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