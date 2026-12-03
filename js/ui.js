/**
 * Small UI building blocks shared by the customer site and admin:
 * toasts, copy to clipboard, dialogs, button loading states, inline
 * field errors and the "track a shipment" form.
 */
import { icon } from './icons.js';
import { escapeHtml, normaliseTrackingId, isValidTrackingId } from './utils.js';

/* ==================================================================
 * Icons in static HTML
 * ================================================================== */

/** Replace <span data-icon="name"> placeholders with inline SVG icons. */
export function hydrateIcons(root = document) {
  root.querySelectorAll('[data-icon]').forEach((el) => {
    const size = Number(el.dataset.iconSize) || (el.classList.contains('icon-tile') ? 22 : 18);
    el.innerHTML = icon(el.dataset.icon, size);
  });
}

/* ==================================================================
 * Toasts
 * ================================================================== */

let toastRegion = null;

function getToastRegion() {
  if (!toastRegion) {
    toastRegion = document.createElement('div');
    toastRegion.className = 'toast-region';
    toastRegion.setAttribute('role', 'status');
    toastRegion.setAttribute('aria-live', 'polite');
  }
  // Modal dialogs render in the browser's top layer, so the toast
  // region is moved inside the top-most open dialog to stay visible.
  const openDialogs = document.querySelectorAll('dialog[open]');
  const host = openDialogs.length ? openDialogs[openDialogs.length - 1] : document.body;
  if (toastRegion.parentElement !== host) host.appendChild(toastRegion);
  return toastRegion;
}

/**
 * Show a short confirmation message.
 * @param {string} message
 * @param {{ tone?: 'default'|'success'|'error', action?: { label: string, onClick: Function }, duration?: number }} options
 */
export function toast(message, { tone = 'default', action = null, duration = 4000 } = {}) {
  const region = getToastRegion();
  const el = document.createElement('div');
  el.className = `toast toast-${tone}`;
  const iconName = tone === 'error' ? 'alert' : 'check';
  el.innerHTML = `
    <span class="toast-icon">${icon(iconName, 18)}</span>
    <span class="toast-message">${escapeHtml(message)}</span>
    ${action ? `<button type="button" class="toast-action">${escapeHtml(action.label)}</button>` : ''}
  `;
  region.appendChild(el);

  const remove = () => {
    if (!el.isConnected) return;
    el.classList.add('is-leaving');
    setTimeout(() => el.remove(), 250);
  };

  if (action) {
    el.querySelector('.toast-action').addEventListener('click', () => {
      action.onClick();
      remove();
    });
  }

  // Trigger the enter transition on the next frame.
  requestAnimationFrame(() => el.classList.add('is-visible'));
  setTimeout(remove, duration);
}

/* ==================================================================
 * Clipboard
 * ================================================================== */

export async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    // Fallback for older browsers or insecure contexts.
    const area = document.createElement('textarea');
    area.value = text;
    area.setAttribute('readonly', '');
    area.style.position = 'fixed';
    area.style.opacity = '0';
    document.body.appendChild(area);
    area.select();
    let ok = false;
    try {
      ok = document.execCommand('copy');
    } catch {
      ok = false;
    }
    area.remove();
    return ok;
  }
}

/** Wire a copy button: swaps to a tick briefly and shows a toast. */
export function bindCopyButton(button, getText) {
  button.addEventListener('click', async (event) => {
    event.stopPropagation();
    const ok = await copyText(getText());
    if (ok) {
      button.classList.add('is-copied');
      button.innerHTML = icon('check', 16);
      toast('Tracking number copied');
      setTimeout(() => {
        button.classList.remove('is-copied');
        button.innerHTML = icon('copy', 16);
      }, 1600);
    } else {
      toast('Could not copy. Select the number and copy it manually.', { tone: 'error' });
    }
  });
}

/* ==================================================================
 * Dialogs (native <dialog> for focus handling and Escape to close)
 * ================================================================== */

export function openDialog(dialog) {
  if (!dialog.open) dialog.showModal();
}

export function closeDialog(dialog) {
  if (dialog.open) dialog.close();
}

/** Close a dialog when its backdrop (the area outside it) is clicked. */
export function enableBackdropClose(dialog) {
  dialog.addEventListener('click', (event) => {
    if (event.target === dialog) closeDialog(dialog);
  });
  dialog.querySelectorAll('[data-close-dialog]').forEach((btn) => {
    btn.addEventListener('click', () => closeDialog(dialog));
  });
}

/**
 * Ask the user to confirm an action. Resolves true or false.
 * @param {{ title: string, message: string, confirmLabel?: string, danger?: boolean }} options
 */
export function confirmDialog({ title, message, confirmLabel = 'Confirm', danger = false }) {
  return new Promise((resolve) => {
    const dialog = document.createElement('dialog');
    dialog.className = 'dialog dialog-sm';
    dialog.innerHTML = `
      <div class="dialog-body">
        <h2 class="dialog-title">${escapeHtml(title)}</h2>
        <p class="dialog-text">${escapeHtml(message)}</p>
      </div>
      <div class="dialog-actions">
        <button type="button" class="btn btn-secondary" data-answer="no">Cancel</button>
        <button type="button" class="btn ${danger ? 'btn-danger' : 'btn-primary'}" data-answer="yes">${escapeHtml(confirmLabel)}</button>
      </div>
    `;
    document.body.appendChild(dialog);

    let answer = false;
    dialog.addEventListener('click', (event) => {
      const btn = event.target.closest('[data-answer]');
      if (btn) {
        answer = btn.dataset.answer === 'yes';
        dialog.close();
      } else if (event.target === dialog) {
        dialog.close();
      }
    });
    dialog.addEventListener('close', () => {
      dialog.remove();
      resolve(answer);
    });

    dialog.showModal();
    dialog.querySelector('[data-answer="no"]').focus();
  });
}

/* ==================================================================
 * Buttons and form fields
 * ================================================================== */

/** Put a button into a busy state with alternative text. */
export function setButtonLoading(button, loading, loadingText = 'Please wait') {
  if (!button) return;
  if (loading) {
    if (!button.dataset.label) button.dataset.label = button.innerHTML;
    button.disabled = true;
    button.setAttribute('aria-busy', 'true');
    button.innerHTML = `<span class="btn-loading-dots" aria-hidden="true"><i></i><i></i><i></i></span><span>${escapeHtml(loadingText)}</span>`;
  } else {
    button.disabled = false;
    button.removeAttribute('aria-busy');
    if (button.dataset.label) button.innerHTML = button.dataset.label;
    delete button.dataset.label;
  }
}

/** Show an inline error below a field (or clear it with an empty message). */
export function setFieldError(input, message) {
  const field = input.closest('.field');
  if (!field) return;
  let el = field.querySelector('.field-error');
  if (!el) {
    el = document.createElement('p');
    el.className = 'field-error';
    el.id = `${input.id || input.name}-error`;
    field.appendChild(el);
  }
  el.textContent = message || '';
  input.classList.toggle('is-invalid', Boolean(message));
  if (message) {
    input.setAttribute('aria-invalid', 'true');
    input.setAttribute('aria-describedby', el.id);
  } else {
    input.removeAttribute('aria-invalid');
  }
}

/** Clear all inline errors within a form. */
export function clearFormErrors(form) {
  form.querySelectorAll('.is-invalid').forEach((el) => setFieldError(el, ''));
}

/** Show or hide a form-level alert box (element with class .form-alert). */
export function setFormAlert(alertEl, message, tone = 'error') {
  if (!alertEl) return;
  if (!message) {
    alertEl.hidden = true;
    alertEl.textContent = '';
    return;
  }
  alertEl.className = `form-alert form-alert-${tone}`;
  alertEl.innerHTML = `${icon(tone === 'error' ? 'alert' : 'check', 18)}<span>${escapeHtml(message)}</span>`;
  alertEl.hidden = false;
}

/* ==================================================================
 * Track form (homepage hero, track page and dashboard)
 * ================================================================== */

/**
 * Validate a tracking number and send the visitor to the track page.
 * The form needs an input[name="trackingId"] and an element with
 * class .track-form-error for messages.
 */
export function bindTrackForm(form, { trackPagePath = 'track.html' } = {}) {
  const input = form.querySelector('input[name="trackingId"]');
  const errorEl = form.parentElement.querySelector('.track-form-error');

  const showError = (message) => {
    if (errorEl) errorEl.textContent = message;
    form.classList.toggle('has-error', Boolean(message));
    input.setAttribute('aria-invalid', message ? 'true' : 'false');
  };

  input.addEventListener('input', () => showError(''));

  form.addEventListener('submit', (event) => {
    event.preventDefault();
    const id = normaliseTrackingId(input.value);
    if (!id) {
      showError('Enter your tracking number.');
      input.focus();
      return;
    }
    if (!isValidTrackingId(id)) {
      showError('Tracking numbers start with AGL and end with AU, for example AGL4829301756AU.');
      input.focus();
      return;
    }
    window.location.href = `${trackPagePath}?id=${encodeURIComponent(id)}`;
  });
}
