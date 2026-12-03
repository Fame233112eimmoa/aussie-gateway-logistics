/**
 * My Shipments dashboard (dashboard.html)
 *
 * Signed-in customers see a greeting, a tracking search bar and the
 * shipments they've tracked (users/{uid}/history), newest first.
 */
import { db } from './firebase-config.js';
import {
  collection,
  doc,
  getDoc,
  setDoc,
  deleteDoc,
  onSnapshot,
  orderBy,
  query,
  limit,
} from 'https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js';
import { initSiteLayout } from './layout.js';
import { authReady, ensureUserDoc } from './auth.js';
import { bindTrackForm, hydrateIcons, toast } from './ui.js';
import { icon } from './icons.js';
import { escapeHtml, formatDateTime, formatPlace, greeting, statusBadge, wait } from './utils.js';

const HISTORY_LIMIT = 50;

const historyRoot = document.getElementById('history-root');
const summaryEl = document.getElementById('history-summary');

/** Cache of shipment documents so re-renders don't refetch. */
const shipmentCache = new Map();

/** Guards against an older async render finishing after a newer one. */
let renderToken = 0;
let hasRendered = false;

/* ------------------------------------------------------------------
 * Greeting
 * ------------------------------------------------------------------ */
async function renderGreeting(user) {
  let name = user.displayName || '';
  try {
    const profile = await ensureUserDoc(user);
    name = profile.fullName || name;
  } catch {
    // Fall back to the auth profile name if Firestore is unavailable.
  }
  const first = (name || user.email?.split('@')[0] || '').trim().split(/\s+/)[0];
  document.getElementById('greeting').textContent = first ? `${greeting()}, ${first}` : greeting();
}

/* ------------------------------------------------------------------
 * Shipment tiles
 * ------------------------------------------------------------------ */
async function fetchShipment(id) {
  if (shipmentCache.has(id)) return shipmentCache.get(id);
  let result;
  try {
    const snap = await getDoc(doc(db, 'shipments', id));
    result = snap.exists() ? { status: 'ok', data: snap.data() } : { status: 'missing' };
  } catch {
    result = { status: 'error' };
  }
  shipmentCache.set(id, result);
  return result;
}

function tileHtml(entry, shipment, animate) {
  const id = escapeHtml(entry.trackingId);
  const href = `track.html?id=${encodeURIComponent(entry.trackingId)}`;

  let body;
  if (shipment.status === 'ok') {
    const s = shipment.data;
    const place = formatPlace(s, { withPostcode: false });
    body = `
      <div>${statusBadge(s.currentStatus)}</div>
      <div>
        <div class="tile-dest">${escapeHtml(place || s.destination || 'Destination not set')}</div>
        ${s.destination ? `<p class="text-secondary" style="font-size: 0.8125rem; margin-top: 2px">via ${escapeHtml(s.destination)}</p>` : ''}
      </div>
      <div class="tile-meta">
        <span>Last updated</span>
        <span>${escapeHtml(formatDateTime(s.updatedAt) || 'Not available')}</span>
      </div>`;
  } else {
    const msg = shipment.status === 'missing'
      ? 'This shipment is no longer available.'
      : 'We couldn’t load the latest details. Open it to try again.';
    body = `<p class="tile-missing">${msg}</p>
      <div class="tile-meta"><span>Viewed</span><span>${escapeHtml(formatDateTime(entry.lastViewedAt) || '')}</span></div>`;
  }

  return `
    <li class="card shipment-tile${animate ? ' fade-in' : ''}" data-id="${id}">
      <div class="tile-top">
        <div>
          <span class="label">Tracking number</span>
          <a class="tile-link tracking-number" href="${href}">${id}</a>
        </div>
        <button type="button" class="btn-icon tile-remove" data-remove="${id}" aria-label="Remove ${id} from history">${icon('trash', 16)}</button>
      </div>
      ${body}
    </li>`;
}

function renderEmpty() {
  historyRoot.innerHTML = `
    <div class="card empty-state fade-in">
      <h2>No shipments yet</h2>
      <p>Track a shipment and it will appear here automatically, so you can check on it again later.</p>
    </div>`;
}

async function renderHistory(entries) {
  const token = ++renderToken;
  historyRoot.setAttribute('aria-busy', 'false');
  summaryEl.textContent = entries.length
    ? `You’ve tracked ${entries.length} shipment${entries.length === 1 ? '' : 's'}${entries.length >= HISTORY_LIMIT ? ' recently' : ''}.`
    : 'Track a shipment and we’ll keep it here for you.';

  if (!entries.length) {
    hasRendered = true;
    renderEmpty();
    return;
  }

  const shipments = await Promise.all(entries.map((e) => fetchShipment(e.trackingId)));
  if (token !== renderToken) return;
  const animate = !hasRendered;
  hasRendered = true;
  historyRoot.innerHTML = `<ul class="shipment-grid">${entries.map((e, i) => tileHtml(e, shipments[i], animate)).join('')}</ul>`;
}

/* ------------------------------------------------------------------
 * Remove from history (with undo)
 * ------------------------------------------------------------------ */
function bindRemove(uid, getEntries) {
  historyRoot.addEventListener('click', async (event) => {
    const btn = event.target.closest('[data-remove]');
    if (!btn) return;

    const id = btn.dataset.remove;
    const entry = getEntries().find((e) => e.trackingId === id);
    const tile = btn.closest('.shipment-tile');
    btn.disabled = true;
    tile.classList.add('is-removing');
    await wait(200);

    try {
      await deleteDoc(doc(db, 'users', uid, 'history', id));
      toast('Removed from My Shipments', {
        action: {
          label: 'Undo',
          onClick: () => {
            setDoc(doc(db, 'users', uid, 'history', id), {
              trackingId: id,
              lastViewedAt: entry?.lastViewedAt || new Date(),
            }).catch(() => toast('Could not restore that shipment.', { tone: 'error' }));
          },
        },
      });
    } catch {
      tile.classList.remove('is-removing');
      btn.disabled = false;
      toast('Could not remove that shipment. Please try again.', { tone: 'error' });
    }
  });
}

/* ------------------------------------------------------------------
 * Start
 * ------------------------------------------------------------------ */
async function init() {
  initSiteLayout();
  hydrateIcons();
  bindTrackForm(document.getElementById('dash-track-form'));

  const user = await authReady();
  if (!user) {
    window.location.replace('login.html?next=dashboard.html');
    return;
  }

  renderGreeting(user);

  let entries = [];
  bindRemove(user.uid, () => entries);

  const historyQuery = query(
    collection(db, 'users', user.uid, 'history'),
    orderBy('lastViewedAt', 'desc'),
    limit(HISTORY_LIMIT)
  );

  onSnapshot(
    historyQuery,
    (snap) => {
      entries = snap.docs.map((d) => ({ trackingId: d.id, ...d.data({ serverTimestamps: 'estimate' }) }));
      renderHistory(entries);
    },
    () => {
      historyRoot.setAttribute('aria-busy', 'false');
      historyRoot.innerHTML = `
        <div class="card empty-state">
          <h2>We couldn’t load your shipments</h2>
          <p>Check your connection and refresh the page.</p>
          <div class="actions"><button type="button" class="btn btn-secondary" id="history-retry">${icon('refresh', 16)}Refresh</button></div>
        </div>`;
      document.getElementById('history-retry').addEventListener('click', () => window.location.reload());
    }
  );
}

init();
