export function openModal(options) {
  if (typeof options === 'string') {
    const modal = document.getElementById(options);
    if (!modal) return;
    modal.classList.add('open');
    modal.style.display = 'flex';
    modal.setAttribute('aria-hidden', 'false');
    document.body.style.overflow = 'hidden';
    return;
  }

  const { id = 'dynamic-modal', title = 'Modal', content = '', actions = [] } = options;

  let modal = document.getElementById(id);
  if (!modal) {
    modal = document.createElement('div');
    modal.id = id;
    modal.className = 'modal-backdrop';
    document.body.appendChild(modal);
  }

  modal.innerHTML = `
    <div class="modal-dialog" style="max-width: 650px; width: 92%; max-height: 90vh; overflow-y: auto; background: #ffffff; border-radius: 12px; border: 1.5px solid var(--subtle-maroon-border); box-shadow: 0 10px 30px rgba(0,0,0,0.15); margin: auto;">
      <div class="modal-header" style="display: flex; justify-content: space-between; align-items: center; padding: 1.25rem 1.5rem; border-bottom: 1.5px solid var(--subtle-maroon-border); background: var(--soft-maroon-tint);">
        <h3 class="modal-title" style="margin: 0; font-size: 1.15rem; font-weight: 750; color: var(--primary-maroon);">${title}</h3>
        <button type="button" class="modal-close-btn" data-modal-close style="background: none; border: none; font-size: 1.5rem; cursor: pointer; color: var(--text-muted); line-height: 1;">&times;</button>
      </div>
      <div class="modal-body" style="padding: 1.5rem;">
        ${content}
      </div>
      ${actions && actions.length > 0 ? `
        <div class="modal-footer" style="display: flex; gap: 0.75rem; justify-content: flex-end; padding: 1rem 1.5rem; border-top: 1.5px solid var(--subtle-maroon-border); background: #fafafa;">
          ${actions.map((act, idx) => `
            <button type="button" class="btn ${act.variant === 'primary' ? 'btn-primary' : 'btn-outline'} modal-action-btn-${idx}" style="padding: 0.5rem 1.25rem; font-size: 0.85rem; cursor: pointer;">
              ${act.label}
            </button>
          `).join('')}
        </div>
      ` : ''}
    </div>
  `;

  if (actions && actions.length > 0) {
    actions.forEach((act, idx) => {
      const btn = modal.querySelector(`.modal-action-btn-${idx}`);
      if (btn && act.onClick) {
        btn.addEventListener('click', () => {
          const close = act.onClick();
          if (close !== false) closeModal(id);
        });
      }
    });
  }

  const closeBtn = modal.querySelector('[data-modal-close]');
  if (closeBtn) {
    closeBtn.addEventListener('click', () => closeModal(id));
  }

  modal.classList.add('open');
  modal.style.display = 'flex';
  modal.setAttribute('aria-hidden', 'false');
  document.body.style.overflow = 'hidden';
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

