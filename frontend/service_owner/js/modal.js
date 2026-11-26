/**
 * Modal Manager Module
 * Handles opening, closing, and keyboard/focus management for all application modals.
 * Supports both pre-existing DOM modal IDs (string) and dynamic config objects ({ id, title, content, actions }).
 */

export function openModal(modalOrConfig) {
  let modal = null;

  if (typeof modalOrConfig === 'string') {
    modal = document.getElementById(modalOrConfig);
  } else if (modalOrConfig && typeof modalOrConfig === 'object') {
    const id = modalOrConfig.id || 'dynamic-app-modal';
    modal = document.getElementById(id);
    if (!modal) {
      modal = document.createElement('div');
      modal.id = id;
      modal.className = 'modal-backdrop';
      modal.setAttribute('role', 'dialog');
      modal.setAttribute('aria-modal', 'true');
      document.body.appendChild(modal);
    }

    const actions = Array.isArray(modalOrConfig.actions) ? modalOrConfig.actions : [];
    modal.innerHTML = `
      <div class="modal-dialog" style="max-width: 680px; width: 92%;">
        <div class="modal-header">
          <h3 class="modal-title">${modalOrConfig.title || ''}</h3>
          <button type="button" class="modal-close-btn" data-modal-close aria-label="Close modal">&times;</button>
        </div>
        <div class="modal-body">
          ${modalOrConfig.content || ''}
        </div>
        ${actions.length > 0 ? `
          <div class="modal-footer" style="display: flex; justify-content: flex-end; gap: 0.75rem; padding: 1rem 1.5rem; border-top: 1px solid var(--subtle-maroon-border);">
            ${actions.map((a, idx) => `
              <button type="button" class="btn ${a.variant === 'primary' ? 'btn-primary' : (a.variant === 'secondary' ? 'btn-outline' : 'btn-outline')} dynamic-modal-action" data-action-idx="${idx}">
                ${a.label || 'OK'}
              </button>
            `).join('')}
          </div>
        ` : ''}
      </div>
    `;

    modal.querySelectorAll('.dynamic-modal-action').forEach((btn) => {
      const idx = Number(btn.getAttribute('data-action-idx'));
      const action = actions[idx];
      if (action && typeof action.onClick === 'function') {
        btn.addEventListener('click', async () => {
          const shouldClose = await action.onClick();
          if (shouldClose !== false) {
            closeModal(id);
          }
        });
      }
    });
  }

  if (!modal) return;
  modal.classList.add('open');
  modal.setAttribute('aria-hidden', 'false');
  document.body.style.overflow = 'hidden';

  const focusable = modal.querySelector('button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])');
  if (focusable) {
    setTimeout(() => focusable.focus(), 50);
  }
}

export function closeModal(modalId) {
  const modal = document.getElementById(modalId);
  if (!modal) return;
  modal.classList.remove('open');
  modal.setAttribute('aria-hidden', 'true');

  if (!document.querySelector('.modal-backdrop.open')) {
    document.body.style.overflow = '';
  }
}

export function closeAllModals() {
  const openModals = document.querySelectorAll('.modal-backdrop.open');
  openModals.forEach(modal => {
    modal.classList.remove('open');
    modal.setAttribute('aria-hidden', 'true');
  });
  document.body.style.overflow = '';
}

export function initModalListeners() {
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      closeAllModals();
    }
  });

  document.addEventListener('click', (e) => {
    if (e.target.classList.contains('modal-backdrop')) {
      closeAllModals();
    }
    if (e.target.closest('[data-modal-close]')) {
      const modal = e.target.closest('.modal-backdrop');
      if (modal) {
        closeModal(modal.id);
      }
    }
  });
}
