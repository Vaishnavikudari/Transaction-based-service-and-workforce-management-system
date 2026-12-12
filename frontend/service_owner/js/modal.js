/**
 * Modal Manager Module
 * Handles opening, closing, and keyboard/focus management for all application modals.
 */

export function openModal(modalOrOptions) {
  if (typeof modalOrOptions === 'string') {
    const modal = document.getElementById(modalOrOptions);
    if (!modal) return;
    modal.classList.add('open');
    modal.setAttribute('aria-hidden', 'false');
    document.body.style.overflow = 'hidden';

    // Focus first input or close button
    const focusable = modal.querySelector('button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])');
    if (focusable) {
      setTimeout(() => focusable.focus(), 50);
    }
    return;
  }

  if (!modalOrOptions || typeof modalOrOptions !== 'object') return;

  const {
    id = 'app-dynamic-modal',
    title = '',
    content = '',
    actions = [],
    size = ''
  } = modalOrOptions;

  // Close any other open modal backdrop so sequential modals (e.g. details -> assign) never stack
  document.querySelectorAll('.modal-backdrop.open').forEach(openBackdrop => {
    if (openBackdrop.id !== id) {
      openBackdrop.classList.remove('open');
      openBackdrop.setAttribute('aria-hidden', 'true');
    }
  });

  let modal = document.getElementById(id);
  if (!modal) {
    modal = document.createElement('div');
    modal.id = id;
    modal.className = 'modal-backdrop';
    modal.setAttribute('role', 'dialog');
    modal.setAttribute('aria-modal', 'true');
    modal.setAttribute('aria-hidden', 'true');
    document.body.appendChild(modal);
  }

  const dialog = document.createElement('div');
  dialog.className = size === 'lg' ? 'modal-dialog modal-lg' : 'modal-dialog';

  const header = document.createElement('div');
  header.className = 'modal-header';
  const heading = document.createElement('h3');
  heading.textContent = title;
  const closeBtn = document.createElement('button');
  closeBtn.type = 'button';
  closeBtn.className = 'modal-close-btn';
  closeBtn.setAttribute('data-modal-close', '');
  closeBtn.setAttribute('aria-label', 'Close modal');
  closeBtn.innerHTML = `
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
      <line x1="18" y1="6" x2="6" y2="18"></line>
      <line x1="6" y1="6" x2="18" y2="18"></line>
    </svg>
  `;
  header.appendChild(heading);
  header.appendChild(closeBtn);

  const body = document.createElement('div');
  body.className = 'modal-body';
  body.innerHTML = content;

  dialog.appendChild(header);
  dialog.appendChild(body);

  if (Array.isArray(actions) && actions.length > 0) {
    const footer = document.createElement('div');
    footer.className = 'modal-footer';

    actions.forEach(action => {
      const btn = document.createElement('button');
      btn.type = 'button';
      const variantClass = action.variant === 'primary'
        ? 'btn-primary'
        : action.variant === 'outline'
          ? 'btn-outline'
          : 'btn-secondary';
      btn.className = `btn ${variantClass}`;
      btn.textContent = action.label || 'Close';
      btn.addEventListener('click', () => {
        const result = typeof action.onClick === 'function' ? action.onClick() : true;
        if (result !== false) {
          closeModal(id);
        }
      });
      footer.appendChild(btn);
    });

    dialog.appendChild(footer);
  }

  modal.innerHTML = '';
  modal.appendChild(dialog);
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
  
  // If no other modal is open, restore overflow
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

// Global listener for Escape key and backdrop clicks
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

