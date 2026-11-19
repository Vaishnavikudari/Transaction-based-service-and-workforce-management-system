/**
 * Lightweight Toast Notification Module
 * Renders non-blocking notifications in white & maroon styling.
 */

let container = null;

function getToastContainer() {
  if (!container) {
    container = document.getElementById('toast-container');
    if (!container) {
      container = document.createElement('div');
      container.id = 'toast-container';
      container.className = 'toast-container';
      container.setAttribute('aria-live', 'polite');
      document.body.appendChild(container);
    }
  }
  return container;
}

export function showToast(message, type = 'info', title = null) {
  const host = getToastContainer();

  const toast = document.createElement('div');
  toast.className = `toast-item toast-${type}`;
  toast.setAttribute('role', 'alert');

  let defaultTitle = 'Notification';
  if (type === 'success') defaultTitle = 'Action Successful';
  if (type === 'error') defaultTitle = 'Action Failed';
  if (type === 'warning') defaultTitle = 'Notice';

  toast.innerHTML = `
    <div style="flex: 1;">
      <div class="toast-title">${title || defaultTitle}</div>
      <div class="toast-message">${message}</div>
    </div>
  `;

  host.appendChild(toast);

  // Auto dismiss after 3 seconds
  setTimeout(() => {
    toast.classList.add('toast-hiding');
    setTimeout(() => {
      if (toast.parentNode) {
        toast.parentNode.removeChild(toast);
      }
    }, 200);
  }, 3000);
}

