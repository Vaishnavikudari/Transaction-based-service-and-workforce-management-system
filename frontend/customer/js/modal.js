export function openModal(modalId) {
  const modal = document.getElementById(modalId);
  if (!modal) return;
  modal.style.display = 'flex';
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
  modal.style.display = 'none';
  modal.setAttribute('aria-hidden', 'true');

  if (!document.querySelector('.modal-backdrop.open')) {
    document.body.style.overflow = '';
  }
}

export function closeAllModals() {
  const openModals = document.querySelectorAll('.modal-backdrop.open');
  openModals.forEach(modal => {
    modal.classList.remove('open');
    modal.style.display = 'none';
    modal.setAttribute('aria-hidden', 'true');
  });
  document.body.style.overflow = '';
}

export function showModal(title, contentHtml) {
  const container = document.getElementById('modal-container');
  const titleEl = document.getElementById('modal-title');
  const bodyEl = document.getElementById('modal-body');
  const closeBtn = document.getElementById('modal-close-btn');

  if (titleEl) titleEl.textContent = title;
  if (bodyEl) bodyEl.innerHTML = contentHtml;

  if (container) {
    container.style.display = 'flex';
    container.classList.add('open');
    container.setAttribute('aria-hidden', 'false');
    document.body.style.overflow = 'hidden';
  }

  const closeFn = () => {
    if (container) {
      container.classList.remove('open');
      container.style.display = 'none';
      container.setAttribute('aria-hidden', 'true');
    }
    if (!document.querySelector('.modal-backdrop.open')) {
      document.body.style.overflow = '';
    }
  };

  if (closeBtn) {
    closeBtn.onclick = closeFn;
  }

  return {
    element: container,
    querySelector: (sel) => (container ? container.querySelector(sel) : null),
    querySelectorAll: (sel) => (container ? container.querySelectorAll(sel) : []),
    close: closeFn
  };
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

