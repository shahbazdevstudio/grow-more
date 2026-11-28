import { $, html, icon, mount } from '../js/core/dom.js';

/**
 * Accessible modal built on <dialog> (focus trap + Esc + inert page for free).
 * On phones it becomes a bottom sheet. Returns { el, body, foot, close }.
 */
export function openModal({ title, body, footer, size = '', mobile = 'sheet', onClose, canClose, labelledBy = 'modal-title' }) {
  const dlg = document.createElement('dialog');
  dlg.className = `modal ${size} ${mobile === 'center' ? 'center-mobile' : ''}`;
  dlg.setAttribute('aria-labelledby', labelledBy);
  mount(dlg, html`<div class="modal-card"><div class="sheet-handle"></div>
    <div class="modal-head"><h2 id="${labelledBy}">${title}</h2><button class="icon-btn sm plain" type="button" data-close aria-label="Close">${icon('x')}</button></div>
    <div class="modal-body">${body}</div>${footer ? html`<div class="modal-foot">${footer}</div>` : ''}</div>`);
  $('#modal-root').append(dlg);
  let closed = false; let locked = false;
  const close = (result) => { if (closed) return; closed = true; if (dlg.open) dlg.close(); dlg.remove(); document.documentElement.style.overflow = ''; onClose && onClose(result); };
  // a validation/server error disappears as soon as the user edits something
  const clearErr = () => dlg.querySelectorAll('[data-err] .form-error').forEach((e) => e.remove());
  dlg.addEventListener('input', clearErr); dlg.addEventListener('change', clearErr);
  // dismissing (Esc, backdrop, ✕) can be vetoed, e.g. to protect unsaved text; save paths call close() directly
  const requestClose = async () => { if (locked) return; if (canClose && !(await canClose())) return; close(); };
  dlg.addEventListener('cancel', (e) => { e.preventDefault(); requestClose(); });
  dlg.addEventListener('mousedown', (e) => { if (e.target === dlg && !canClose && !locked) close(); });
  dlg.addEventListener('click', (e) => { if (e.target.closest('[data-close]')) requestClose(); });
  dlg.showModal();
  document.documentElement.style.overflow = 'hidden';
  // while a save is running the dialog cannot be dismissed (Esc, backdrop, X), so the progress never disappears half-way
  const lock = (on) => { locked = !!on; dlg.classList.toggle('is-locked', locked); dlg.querySelectorAll('[data-close]').forEach((b) => { b.disabled = locked; }); };
  return { el: dlg, body: $('.modal-body', dlg), foot: $('.modal-foot', dlg), close, lock };
}

export function confirmDialog({ title, message, confirmText = 'Delete', cancelText = 'Cancel', danger = true }) {
  return new Promise((resolve) => {
    let answer = false;
    const m = openModal({
      title, size: 'narrow', mobile: 'center', labelledBy: 'confirm-title',
      body: html`<p class="muted" style="font-size:15px">${message}</p>`,
      footer: html`<button class="btn btn-ghost" type="button" data-close>${cancelText}</button><button class="btn ${danger ? 'btn-danger' : 'btn-primary'}" type="button" data-ok>${confirmText}</button>`,
      onClose: () => resolve(answer),
    });
    $('[data-ok]', m.el).addEventListener('click', () => { answer = true; m.close(); });
    $('[data-close].btn', m.el).focus();
  });
}

/**
 * Runs `fn` while the button shows a spinner. The spinner stays until `fn` has really finished (no timeout of its own),
 * so a slow request - for example creating a 1000-day challenge - keeps showing "processing" until the server answers.
 *  - calling it again on the same button while it runs returns the same promise (a double tap or Enter can never send twice)
 *  - { modal }    locks that dialog so it cannot be closed mid-save
 *  - { busyText } replaces the button label while it runs
 *  - { onSlow }   is called once if it takes longer than `slowAfter` ms (to show a "please wait" note)
 */
export function withLoading(btn, fn, { modal, busyText, onSlow, slowAfter = 3000 } = {}) {
  if (btn._inflight) return btn._inflight;
  const label = btn.innerHTML;
  btn.classList.add('is-loading'); btn.setAttribute('aria-busy', 'true'); btn.disabled = true;
  if (busyText) btn.textContent = busyText;
  if (modal) modal.lock(true);
  const warn = (e) => { e.preventDefault(); e.returnValue = ''; };
  window.addEventListener('beforeunload', warn); // closing the tab mid-save would lose the request
  const slow = onSlow ? setTimeout(onSlow, slowAfter) : null;
  const done = () => {
    clearTimeout(slow); window.removeEventListener('beforeunload', warn); btn._inflight = null;
    btn.classList.remove('is-loading'); btn.removeAttribute('aria-busy'); btn.disabled = false; if (busyText) btn.innerHTML = label;
    if (modal) modal.lock(false);
  };
  btn._inflight = Promise.resolve().then(fn).finally(done);
  return btn._inflight;
}
