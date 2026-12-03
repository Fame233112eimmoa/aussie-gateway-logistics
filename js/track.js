/**
 * Tracking page (track.html?id=AGL...AU)
 *
 * - Listens to shipments/{id} and its updates subcollection with
 *   onSnapshot so the page changes live when an admin updates it.
 * - Renders the summary card, animated progress stepper and timeline.
 * - Saves the shipment to the signed-in user's history.
 */
import { db } from './firebase-config.js';
import {
  doc,
  collection,
  query,
  orderBy,
  onSnapshot,
  setDoc,
  serverTimestamp,
} from 'https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js';
import { initSiteLayout } from './layout.js';
import { BRAND, STATUS_STAGES, STATUS_ON_HOLD } from './config.js';
import { icon, STATUS_ICONS } from './icons.js';
import { bindTrackForm, bindCopyButton, hydrateIcons, toast } from './ui.js';
import {
  escapeHtml,
  formatDateTime,
  formatDateOnly,
  formatWeight,
  formatPlace,
  normaliseTrackingId,
  isValidTrackingId,
  reachedStageIndex,
  statusBadge,
  cloudinaryUrl,
  prefersReducedMotion,
  wait,
} from './utils.js';

/* ------------------------------------------------------------------
 * State
 * ------------------------------------------------------------------ */
const STEP_MS = 300; // time for the progress line to travel one stage

const root = document.getElementById('track-root');
const announcer = document.getElementById('live-announcer');

const state = {
  id: '',
  shipment: null,
  updates: [],
  gotShipment: false,
  gotUpdates: false,
  rendered: false,
  lastStatus: null,
  displayedStage: -1,
  animToken: 0,
  knownUpdateIds: new Set(),
  user: null,
  historySaved: false,
  imageUrl: null,
};

const refs = {}; // DOM references inside the rendered shell
const unsubscribers = [];

/* ------------------------------------------------------------------
 * Page states: empty, not found, error
 * ------------------------------------------------------------------ */
function setBusy(busy) {
  root.setAttribute('aria-busy', String(busy));
}

function renderMessage({ iconName, title, body, actions = '' }) {
  state.rendered = false;
  state.displayedStage = -1;
  setBusy(false);
  root.innerHTML = `
    <div class="card empty-state fade-in">
      <h2>${title}</h2>
      <p>${body}</p>
      ${actions ? `<div class="actions">${actions}</div>` : ''}
    </div>`;
}

function renderNoId() {
  renderMessage({
    iconName: 'search',
    title: 'Enter a tracking number',
    body: 'Type your AGL tracking number in the box above to see where your shipment is.',
  });
  document.getElementById('track-search-input').focus();
}

function renderNotFound(id) {
  renderMessage({
    iconName: 'package',
    title: 'We couldn’t find that shipment',
    body: `No shipment matches <strong class="tracking-number">${escapeHtml(id)}</strong>. Check the number on your receipt and try again. New shipments can take a few minutes to appear.`,
    actions: `
      <a class="btn btn-secondary" href="index.html">Back to home</a>
      <a class="btn btn-ghost" href="mailto:${escapeHtml(BRAND.supportEmail)}">Contact support</a>`,
  });
}

function renderError(error) {
  const offline = !navigator.onLine || error?.code === 'unavailable';
  renderMessage({
    iconName: 'alert',
    title: 'Tracking is unavailable right now',
    body: offline
      ? 'You appear to be offline. Check your connection and try again.'
      : 'We couldn’t load this shipment. Please try again in a moment.',
    actions: `<button type="button" class="btn btn-secondary" id="retry-btn">${icon('refresh', 16)}Try again</button>`,
  });
  document.getElementById('retry-btn').addEventListener('click', () => window.location.reload());
}

/* ------------------------------------------------------------------
 * Shell (built once, then updated in place)
 * ------------------------------------------------------------------ */
function buildShell() {
  const steps = STATUS_STAGES.map(
    (stage, i) => `
      <li class="step is-upcoming" data-index="${i}">
        <span class="step-dot">${icon(STATUS_ICONS[stage], 18)}</span>
        <span class="step-text">
          <span class="step-label">${escapeHtml(stage)}</span>
          <span class="step-date"></span>
        </span>
      </li>`
  ).join('');

  root.innerHTML = `
    <div class="track-layout fade-in">
      <section class="card summary" aria-labelledby="summary-id">
        <div class="summary-main">
          <div class="summary-head">
            <div>
              <span class="label">Tracking number</span>
              <div class="id-row">
                <span class="tracking-number" id="summary-id">${escapeHtml(state.id)}</span>
                <button type="button" class="btn-icon" id="copy-id" aria-label="Copy tracking number">${icon('copy', 16)}</button>
              </div>
            </div>
            <div data-ref="badge"></div>
          </div>

          <div class="route">
            <div class="route-point">
              <span class="label">From</span>
              <span class="route-place" data-ref="origin"></span>
            </div>
            <span class="route-line" aria-hidden="true">${icon('arrowRight', 18)}</span>
            <div class="route-point">
              <span class="label">To</span>
              <span class="route-place" data-ref="destination"></span>
            </div>
          </div>

          <dl class="meta-grid">
            <div><dt data-ref="etaLabel">Estimated delivery</dt><dd data-ref="eta"></dd></div>
            <div><dt>Delivering to</dt><dd data-ref="deliverTo"></dd></div>
            <div><dt>Receiver</dt><dd data-ref="receiver"></dd></div>
            <div><dt>Current location</dt><dd data-ref="location"></dd></div>
            <div><dt>Weight</dt><dd data-ref="weight"></dd></div>
            <div><dt>Last updated</dt><dd data-ref="updated"></dd></div>
            <div class="meta-wide"><dt>Description</dt><dd data-ref="description"></dd></div>
          </dl>

          <div class="summary-hold" data-ref="hold" hidden></div>
        </div>
        <div class="summary-media" data-ref="media"></div>
      </section>

      <section class="card card-pad" aria-labelledby="progress-title">
        <div class="card-head">
          <h2 class="card-title" id="progress-title">Progress</h2>
          <span class="live-indicator"><span class="live-dot" aria-hidden="true"></span>Live</span>
        </div>
        <div class="stepper" data-ref="stepper">
          <div class="stepper-track" aria-hidden="true"><span class="stepper-fill"></span></div>
          <ol class="stepper-list">${steps}</ol>
        </div>
      </section>

      <section class="card card-pad" aria-labelledby="timeline-title">
        <div class="card-head">
          <h2 class="card-title" id="timeline-title">Tracking history</h2>
          <span class="text-secondary" style="font-size: 0.8125rem">Sydney time</span>
        </div>
        <ol class="timeline" data-ref="timeline"></ol>
      </section>
    </div>`;

  root.querySelectorAll('[data-ref]').forEach((el) => {
    refs[el.dataset.ref] = el;
  });
  refs.steps = [...root.querySelectorAll('.step')];

  bindCopyButton(document.getElementById('copy-id'), () => state.id);
  state.rendered = true;
  state.imageUrl = null;
  state.knownUpdateIds = new Set();
}

/* ------------------------------------------------------------------
 * Summary card
 * ------------------------------------------------------------------ */
function latestUpdateWithStatus(status) {
  return state.updates.find((u) => u.status === status) || null;
}

function updateSummary(isFirstRender) {
  const s = state.shipment;
  const status = s.currentStatus || STATUS_STAGES[0];

  refs.badge.innerHTML = statusBadge(status).replace('class="badge', 'class="badge badge-lg');
  if (!isFirstRender && state.lastStatus && state.lastStatus !== status) {
    refs.badge.firstElementChild.classList.add('is-changed');
    announcer.textContent = `Status updated: ${status}`;
    toast(`Status updated: ${status}`);
  }
  state.lastStatus = status;

  refs.origin.textContent = s.origin || 'Not set';
  refs.destination.textContent = s.destination || 'Not set';

  // Estimated delivery, or the actual delivery time once delivered.
  if (status === 'Delivered') {
    const delivered = latestUpdateWithStatus('Delivered');
    refs.etaLabel.textContent = 'Delivered';
    refs.eta.textContent = delivered ? formatDateTime(delivered.timestamp) : 'Delivered';
  } else {
    refs.etaLabel.textContent = 'Estimated delivery';
    refs.eta.textContent = formatDateOnly(s.estimatedDelivery) || 'To be confirmed';
  }

  const place = formatPlace(s);
  refs.deliverTo.textContent = place || 'Not provided';
  refs.receiver.textContent = s.receiverName || 'Not provided';
  refs.location.textContent = s.currentLocation || 'Not available';
  refs.weight.textContent = formatWeight(s.weight) || 'Not provided';
  refs.updated.textContent = formatDateTime(s.updatedAt) || 'Not available';
  refs.description.textContent = s.description || 'No description';

  // On Hold notice
  if (status === STATUS_ON_HOLD) {
    const hold = latestUpdateWithStatus(STATUS_ON_HOLD);
    const note = hold?.note
      ? escapeHtml(hold.note)
      : `We’re resolving an issue with this shipment and will update this page as soon as it’s moving again. For help, <a class="text-link" href="${escapeHtml(BRAND.whatsappUrl)}" target="_blank" rel="noopener">message us on WhatsApp</a>.`;
    refs.hold.innerHTML = `
      <div class="notice notice-hold">
        ${icon('pause', 18)}
        <div><strong>This shipment is on hold</strong>${note}</div>
      </div>`;
    refs.hold.hidden = false;
  } else {
    refs.hold.hidden = true;
    refs.hold.innerHTML = '';
  }

  // Package image (only re-render when the URL changes)
  const url = s.imageUrl || '';
  if (url !== state.imageUrl) {
    state.imageUrl = url;
    const placeholder = `<div class="media-placeholder">${icon('image', 28)}<span>No package photo</span></div>`;
    if (url) {
      refs.media.innerHTML = `<img src="${escapeHtml(cloudinaryUrl(url, 'f_auto,q_auto,w_700'))}" alt="Photo of package ${escapeHtml(state.id)}" loading="lazy" decoding="async">`;
      refs.media.querySelector('img').addEventListener('error', () => {
        refs.media.innerHTML = placeholder;
      });
    } else {
      refs.media.innerHTML = placeholder;
    }
  }
}

/* ------------------------------------------------------------------
 * Progress stepper
 * ------------------------------------------------------------------ */

/** Paint the stepper at a given stage without animating between stages. */
function paintStepper(index, hold) {
  const last = STATUS_STAGES.length - 1;
  refs.stepper.style.setProperty('--progress', String(index / last));

  refs.steps.forEach((li, i) => {
    let mode = 'upcoming';
    if (i < index) mode = 'complete';
    else if (i === index) mode = hold ? 'hold' : 'current';

    const isFinal = i === last && mode === 'current';
    if (li.dataset.mode !== mode || li.classList.contains('is-final') !== isFinal) {
      li.className = `step is-${mode}${isFinal ? ' is-final' : ''}`;
      li.dataset.mode = mode;

      const stage = STATUS_STAGES[i];
      let iconName = STATUS_ICONS[stage];
      if (mode === 'complete' || isFinal) iconName = 'check';
      if (mode === 'hold') iconName = 'pause';
      li.querySelector('.step-dot').innerHTML = icon(iconName, 18);

      const tag = li.querySelector('.step-hold-tag');
      if (mode === 'hold' && !tag) {
        li.querySelector('.step-text').insertAdjacentHTML('beforeend', '<span class="step-hold-tag">On hold</span>');
      } else if (mode !== 'hold' && tag) {
        tag.remove();
      }
    }
    if (mode === 'current' || mode === 'hold') li.setAttribute('aria-current', 'step');
    else li.removeAttribute('aria-current');
  });

  state.displayedStage = index;
}

/** Fill in the date each stage was reached (latest scan of that stage). */
function updateStepDates(target) {
  refs.steps.forEach((li, i) => {
    const update = i <= target ? latestUpdateWithStatus(STATUS_STAGES[i]) : null;
    li.querySelector('.step-date').textContent = update ? formatDateTime(update.timestamp, { withZone: false }) : '';
  });
}

/** Move the progress line stage by stage to the target. */
async function animateStepper(target, hold) {
  const token = ++state.animToken;
  const from = state.displayedStage;

  if (prefersReducedMotion() || from === target) {
    paintStepper(target, hold);
    return;
  }

  let current = from;
  if (current < 0) {
    // First load: start at stage one, then travel to the target.
    paintStepper(0, target === 0 && hold);
    current = 0;
    await wait(STEP_MS);
  }

  const dir = target > current ? 1 : -1;
  while (current !== target) {
    if (token !== state.animToken) return; // a newer update took over
    current += dir;
    paintStepper(current, current === target && hold);
    await wait(STEP_MS);
  }
}

function updateStepper() {
  const status = state.shipment.currentStatus;
  const target = reachedStageIndex(status, state.updates);
  const hold = status === STATUS_ON_HOLD;
  updateStepDates(target);
  animateStepper(target, hold);
}

/* ------------------------------------------------------------------
 * Timeline (newest first)
 * ------------------------------------------------------------------ */
function updateTimeline(isFirstRender) {
  if (!state.updates.length) {
    refs.timeline.innerHTML = '<li class="text-secondary">No scan events yet. Updates will appear here as your shipment moves.</li>';
    return;
  }

  refs.timeline.innerHTML = state.updates
    .map((u, i) => {
      const isNew = !isFirstRender && !state.knownUpdateIds.has(u.id);
      const classes = ['timeline-item'];
      if (i === 0) classes.push('is-latest');
      if (u.status === STATUS_ON_HOLD) classes.push('is-hold');
      if (isNew) classes.push('is-new');
      return `
        <li class="${classes.join(' ')}">
          <span class="timeline-marker" aria-hidden="true"></span>
          <div class="timeline-body">
            <div class="timeline-top">
              <span class="timeline-status">${escapeHtml(u.status)}</span>
              <time class="timeline-time">${escapeHtml(formatDateTime(u.timestamp))}</time>
            </div>
            ${u.location ? `<div class="timeline-location">${escapeHtml(u.location)}</div>` : ''}
            ${u.note ? `<p class="timeline-note">${escapeHtml(u.note)}</p>` : ''}
          </div>
        </li>`;
    })
    .join('');

  state.knownUpdateIds = new Set(state.updates.map((u) => u.id));
}

/* ------------------------------------------------------------------
 * History for signed-in customers
 * ------------------------------------------------------------------ */
function maybeSaveHistory() {
  if (!state.user || !state.shipment || state.historySaved) return;
  state.historySaved = true;
  setDoc(
    doc(db, 'users', state.user.uid, 'history', state.id),
    { trackingId: state.id, lastViewedAt: serverTimestamp() },
    { merge: true }
  ).catch(() => {
    // Saving history is a convenience; tracking still works without it.
    state.historySaved = false;
  });
}

/* ------------------------------------------------------------------
 * Render loop
 * ------------------------------------------------------------------ */
function render() {
  if (!state.gotShipment || !state.gotUpdates || !state.shipment) return;

  const isFirstRender = !state.rendered;
  if (isFirstRender) buildShell();
  setBusy(false);

  updateSummary(isFirstRender);
  updateStepper();
  updateTimeline(isFirstRender);
  maybeSaveHistory();
}

function subscribe(id) {
  const shipmentRef = doc(db, 'shipments', id);
  const updatesQuery = query(collection(db, 'shipments', id, 'updates'), orderBy('timestamp', 'desc'));

  unsubscribers.push(
    onSnapshot(
      shipmentRef,
      (snap) => {
        state.gotShipment = true;
        if (!snap.exists()) {
          state.shipment = null;
          renderNotFound(id);
          return;
        }
        state.shipment = snap.data({ serverTimestamps: 'estimate' });
        render();
      },
      (error) => renderError(error)
    )
  );

  unsubscribers.push(
    onSnapshot(
      updatesQuery,
      (snap) => {
        state.gotUpdates = true;
        state.updates = snap.docs.map((d) => ({ id: d.id, ...d.data({ serverTimestamps: 'estimate' }) }));
        render();
      },
      (error) => {
        // Only show the error if the shipment itself loaded fine.
        if (state.shipment) renderError(error);
      }
    )
  );
}

/* ------------------------------------------------------------------
 * Start
 * ------------------------------------------------------------------ */
function init() {
  initSiteLayout({
    onUser: (user) => {
      state.user = user;
      state.historySaved = false;
      maybeSaveHistory();
    },
  });
  hydrateIcons();
  bindTrackForm(document.getElementById('track-search-form'));

  const id = normaliseTrackingId(new URLSearchParams(window.location.search).get('id'));
  state.id = id;

  if (!id) {
    renderNoId();
    return;
  }
  if (!isValidTrackingId(id)) {
    renderNotFound(id);
    return;
  }

  document.title = `${id} | Tracking | Aussie Gateway Logistics`;
  subscribe(id);
}

init();
