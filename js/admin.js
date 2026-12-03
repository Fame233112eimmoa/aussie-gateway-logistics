/**
 * Admin panel for Aussie Gateway Logistics.
 *
 * Pages:
 *   admin/login.html  (body data-page="admin-login")
 *   admin/index.html  (body data-page="admin")
 *
 * Access is granted only when admins/{uid} exists with role "admin".
 * Firestore rules enforce the same check on the server.
 */
import { auth, db } from './firebase-config.js';
import {
  signInWithEmailAndPassword,
  signOut,
  onAuthStateChanged,
} from 'https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js';
import {
  doc,
  getDoc,
  getDocs,
  collection,
  query,
  orderBy,
  onSnapshot,
  runTransaction,
  writeBatch,
  updateDoc,
  serverTimestamp,
} from 'https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js';
import {
  AU_STATES,
  HUBS,
  GATEWAYS,
  GERMANY_GATEWAYS,
  DEFAULT_DESTINATION_COUNTRY,
  DEFAULT_DESTINATION,
  NETWORK_NAMES,
  COUNTRIES,
  HOME_COUNTRY,
  STATUS_STAGES,
  STATUS_ON_HOLD,
  ALL_STATUSES,
} from './config.js';
import { icon, STATUS_ICONS } from './icons.js';
import { logoHtml } from './layout.js';
import { authReady, friendlyAuthError, bindPasswordToggles } from './auth.js';
import {
  hydrateIcons,
  toast,
  bindCopyButton,
  openDialog,
  closeDialog,
  enableBackdropClose,
  confirmDialog,
  setButtonLoading,
  setFieldError,
  clearFormErrors,
  setFormAlert,
} from './ui.js';
import {
  escapeHtml,
  formatDateTime,
  formatDateOnly,
  formatWeight,
  formatPhone,
  formatPlace,
  isValidPhone,
  isValidPostcodeFor,
  isHomeCountry,
  isValidEmail,
  generateTrackingId,
  sydneyTodayISO,
  stageIndex,
  reachedStageIndex,
  statusBadge,
  wait,
} from './utils.js';

const $ = (selector, root = document) => root.querySelector(selector);

/* ==================================================================
 * Shared helpers
 * ================================================================== */

/** True when admins/{uid} exists with role "admin". */
async function checkIsAdmin(uid) {
  try {
    const snap = await getDoc(doc(db, 'admins', uid));
    return snap.exists() && snap.data().role === 'admin';
  } catch {
    return false;
  }
}

/** Plain-English messages for Firestore errors. */
function firestoreError(error) {
  switch (error?.code) {
    case 'permission-denied':
      return 'Permission denied. Check that your account is an admin and that the Firestore rules have been published.';
    case 'unavailable':
      return 'We can’t reach the database. Check your connection and try again.';
    case 'not-found':
      return 'That shipment no longer exists.';
    default:
      return 'Something went wrong. Please try again.';
  }
}

/* ==================================================================
 * Admin login page
 * ================================================================== */

async function initAdminLogin() {
  document.querySelectorAll('[data-logo]').forEach((el) => {
    el.innerHTML = logoHtml('../index.html');
  });
  hydrateIcons();

  const form = $('#admin-login-form');
  const alertEl = $('#auth-alert');
  const submit = form.querySelector('button[type="submit"]');
  const { email, password } = form.elements;
  bindPasswordToggles(form);

  if (new URLSearchParams(window.location.search).get('denied')) {
    setFormAlert(alertEl, 'Access denied. The account you signed in with does not have admin access.');
  }

  // Already signed in as an admin? Go straight to the dashboard.
  const user = await authReady();
  if (user && (await checkIsAdmin(user.uid))) {
    window.location.replace('index.html');
    return;
  }

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    clearFormErrors(form);
    setFormAlert(alertEl, '');

    let valid = true;
    if (!isValidEmail(email.value)) {
      setFieldError(email, 'Enter a valid email address.');
      valid = false;
    }
    if (!password.value) {
      setFieldError(password, 'Enter your password.');
      valid = false;
    }
    if (!valid) return;

    setButtonLoading(submit, true, 'Signing in');
    try {
      const cred = await signInWithEmailAndPassword(auth, email.value.trim(), password.value);
      if (await checkIsAdmin(cred.user.uid)) {
        window.location.replace('index.html');
        return;
      }
      await signOut(auth);
      setFormAlert(alertEl, 'Access denied. This account does not have admin access.');
    } catch (error) {
      setFormAlert(alertEl, friendlyAuthError(error));
    }
    setButtonLoading(submit, false);
  });
}

/* ==================================================================
 * Admin app state
 * ================================================================== */

const state = {
  shipments: [], // newest updatedAt first
  byId: new Map(),
  loaded: false,
  loadError: null,
};

const drawerState = {
  id: null,
  updates: [],
  updatesLoaded: false,
  unsubscribe: null,
  busy: false,
  deleting: false,
};

let editingId = null;

/* ==================================================================
 * Shipment form (shared by Create and Edit)
 * ================================================================== */

function stateOptions() {
  return `<option value="">Select</option>${AU_STATES.map((s) => `<option value="${s.code}">${s.code}</option>`).join('')}`;
}

function countryOptions() {
  return COUNTRIES.map((c) => `<option value="${escapeHtml(c)}">${escapeHtml(c)}</option>`).join('');
}

/**
 * Origin lists Australian hubs first; destination lists the German
 * gateways first, since that is where most shipments go.
 */
function hubOptions(kind = 'origin') {
  const opt = (n) => `<option value="${escapeHtml(n.name)}">${escapeHtml(n.name)}</option>`;
  const others = GATEWAYS.filter((g) => !GERMANY_GATEWAYS.includes(g));
  const groups = {
    au: `<optgroup label="Australian hubs">${HUBS.map(opt).join('')}</optgroup>`,
    de: `<optgroup label="Germany">${GERMANY_GATEWAYS.map(opt).join('')}</optgroup>`,
    intl: `<optgroup label="Other international gateways">${others.map(opt).join('')}</optgroup>`,
  };
  const order = kind === 'destination' ? ['de', 'au', 'intl'] : ['au', 'de', 'intl'];
  return `<option value="">Choose a hub or gateway</option>${order.map((k) => groups[k]).join('')}`;
}

function shipmentFieldsHtml(p) {
  return `
    <div class="form-section">
      <div class="form-section-title"><h2>Package</h2><p>What&rsquo;s being sent.</p></div>
      <div class="form-grid">
        <div class="field span-2">
          <label class="field-label" for="${p}-description">Description</label>
          <input class="input" id="${p}-description" name="description" maxlength="200" placeholder="e.g. 2 cartons of office stationery">
        </div>
        <div class="field">
          <label class="field-label" for="${p}-weight">Weight</label>
          <div class="input-suffix">
            <input class="input" id="${p}-weight" name="weight" type="number" inputmode="decimal" min="0.01" max="5000" step="0.01" placeholder="0.00">
            <span>kg</span>
          </div>
        </div>
      </div>
    </div>

    <div class="form-section">
      <div class="form-section-title"><h2>Sender</h2><p>Who is sending it.</p></div>
      <div class="form-grid">
        <div class="field">
          <label class="field-label" for="${p}-senderName">Full name or business</label>
          <input class="input" id="${p}-senderName" name="senderName" maxlength="100" autocomplete="off">
        </div>
        <div class="field">
          <label class="field-label" for="${p}-senderPhone">Phone</label>
          <input class="input" id="${p}-senderPhone" name="senderPhone" type="tel" inputmode="tel" maxlength="20" placeholder="+49 151 23456789 or 0412 345 678" autocomplete="off">
        </div>
      </div>
    </div>

    <div class="form-section">
      <div class="form-section-title"><h2>Receiver</h2><p>Who it&rsquo;s going to and where.</p></div>
      <div class="form-grid">
        <div class="field">
          <label class="field-label" for="${p}-receiverName">Full name</label>
          <input class="input" id="${p}-receiverName" name="receiverName" maxlength="100" autocomplete="off">
        </div>
        <div class="field">
          <label class="field-label" for="${p}-receiverPhone">Phone</label>
          <input class="input" id="${p}-receiverPhone" name="receiverPhone" type="tel" inputmode="tel" maxlength="20" placeholder="+49 151 23456789 or 0412 345 678" autocomplete="off">
        </div>
        <div class="field">
          <label class="field-label" for="${p}-receiverCountry">Country</label>
          <select class="select" id="${p}-receiverCountry" name="receiverCountry">${countryOptions()}</select>
        </div>
        <div class="field span-2">
          <label class="field-label" for="${p}-receiverStreet">Street address</label>
          <input class="input" id="${p}-receiverStreet" name="receiverStreet" maxlength="150" placeholder="e.g. Unit 4, 120 Example Street" autocomplete="off">
        </div>
        <div class="span-2 form-grid-3">
          <div class="field">
            <label class="field-label" for="${p}-receiverSuburb" data-label-au="Suburb" data-label-intl="City or town">Suburb</label>
            <input class="input" id="${p}-receiverSuburb" name="receiverSuburb" maxlength="60" autocomplete="off">
          </div>
          <div class="field" data-when-country="au">
            <label class="field-label" for="${p}-receiverState">State</label>
            <select class="select" id="${p}-receiverState" name="receiverState">${stateOptions()}</select>
          </div>
          <div class="field" data-when-country="intl" hidden>
            <label class="field-label" for="${p}-receiverRegion">Region <span class="optional">(optional)</span></label>
            <input class="input" id="${p}-receiverRegion" name="receiverRegion" maxlength="60" autocomplete="off">
          </div>
          <div class="field">
            <label class="field-label" for="${p}-receiverPostcode" data-label-au="Postcode" data-label-intl="Postal code">Postcode</label>
            <input class="input" id="${p}-receiverPostcode" name="receiverPostcode" maxlength="10" autocomplete="off">
          </div>
        </div>
      </div>
    </div>

    <div class="form-section">
      <div class="form-section-title"><h2>Route</h2><p>Hubs or overseas gateways, and the delivery date you&rsquo;re promising.</p></div>
      <div class="form-grid">
        <div class="field">
          <label class="field-label" for="${p}-origin">Origin hub</label>
          <select class="select" id="${p}-origin" name="origin">${hubOptions()}</select>
        </div>
        <div class="field">
          <label class="field-label" for="${p}-destination">Destination hub</label>
          <select class="select" id="${p}-destination" name="destination">${hubOptions('destination')}</select>
        </div>
        <div class="field">
          <label class="field-label" for="${p}-estimatedDelivery">Estimated delivery</label>
          <input class="input" id="${p}-estimatedDelivery" name="estimatedDelivery" type="date">
          <p class="field-hint">Shown to customers as DD/MM/YYYY.</p>
        </div>
      </div>
    </div>`;
}

/**
 * Switch the address fields between Australian (state dropdown,
 * 4-digit postcode) and international (free-text region and postal code).
 */
function syncCountryFields(form) {
  const au = isHomeCountry(form.elements.receiverCountry.value);
  form.querySelector('[data-when-country="au"]').hidden = !au;
  form.querySelector('[data-when-country="intl"]').hidden = au;
  form.querySelectorAll('[data-label-au]').forEach((label) => {
    label.textContent = au ? label.dataset.labelAu : label.dataset.labelIntl;
  });
  const postcode = form.elements.receiverPostcode;
  postcode.inputMode = au ? 'numeric' : 'text';
  const germany = form.elements.receiverCountry.value === 'Germany';
  postcode.maxLength = au ? 4 : germany ? 5 : 10;
  postcode.placeholder = au ? '0000' : germany ? '00000' : '';
  if (germany) postcode.inputMode = 'numeric';
  form.elements.receiverStreet.placeholder = germany ? 'e.g. Hauptstraße 12' : 'e.g. Unit 4, 120 Example Street';
  setFieldError(form.elements.receiverState, '');
  setFieldError(postcode, '');
}

function bindCountryField(form) {
  form.elements.receiverCountry.addEventListener('change', () => syncCountryFields(form));
  syncCountryFields(form);
}

/**
 * Validate a shipment form. Shows inline errors and returns cleaned
 * values, or null if anything is wrong.
 */
function validateShipmentForm(form, { isNew }) {
  clearFormErrors(form);
  const f = form.elements;
  const v = (name) => f[name].value.trim();
  const country = v('receiverCountry') || HOME_COUNTRY;
  const au = isHomeCountry(country);
  const phoneMessage = 'Enter a valid number, e.g. +49 151 23456789 for Germany or 0412 345 678 for Australia.';

  const checks = {
    description: (x) => (x.length >= 2 ? '' : 'Describe the package.'),
    weight: (x) => {
      const n = Number(x);
      return x !== '' && n > 0 && n <= 5000 ? '' : 'Enter a weight between 0.01 and 5000 kg.';
    },
    senderName: (x) => (x.length >= 2 ? '' : 'Enter the sender’s name.'),
    senderPhone: (x) => (isValidPhone(x) ? '' : phoneMessage),
    receiverName: (x) => (x.length >= 2 ? '' : 'Enter the receiver’s name.'),
    receiverPhone: (x) => (isValidPhone(x) ? '' : phoneMessage),
    receiverCountry: (x) => (COUNTRIES.includes(x) ? '' : 'Choose a country.'),
    receiverStreet: (x) => (x.length >= 3 ? '' : 'Enter the street address.'),
    receiverSuburb: (x) => (x.length >= 2 ? '' : au ? 'Enter the suburb.' : 'Enter the city or town.'),
    receiverState: (x) => (!au || AU_STATES.some((s) => s.code === x) ? '' : 'Choose a state.'),
    receiverPostcode: (x) => {
      if (isValidPostcodeFor(country, x)) return '';
      if (au) return 'Enter a 4-digit postcode.';
      if (country === 'Germany') return 'Enter the 5-digit postal code (PLZ).';
      return 'Enter a valid postal code, or leave it blank.';
    },
    origin: (x) => (NETWORK_NAMES.includes(x) ? '' : 'Choose the origin hub or gateway.'),
    destination: (x) => (NETWORK_NAMES.includes(x) ? '' : 'Choose the destination hub or gateway.'),
    estimatedDelivery: (x) => {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(x)) return 'Choose an estimated delivery date.';
      if (isNew && x < sydneyTodayISO()) return 'The delivery date can’t be in the past.';
      return '';
    },
  };

  let firstInvalid = null;
  Object.entries(checks).forEach(([name, check]) => {
    const message = check(v(name));
    if (message) {
      setFieldError(f[name], message);
      if (!firstInvalid) firstInvalid = f[name];
    }
  });

  if (firstInvalid) {
    firstInvalid.focus({ preventScroll: true });
    firstInvalid.scrollIntoView({ behavior: 'smooth', block: 'center' });
    return null;
  }

  return {
    description: v('description'),
    weight: Math.round(Number(v('weight')) * 100) / 100,
    senderName: v('senderName'),
    senderPhone: formatPhone(v('senderPhone')),
    receiverName: v('receiverName'),
    receiverPhone: formatPhone(v('receiverPhone')),
    receiverStreet: v('receiverStreet'),
    receiverSuburb: v('receiverSuburb'),
    receiverState: au ? v('receiverState') : v('receiverRegion'),
    receiverPostcode: au ? v('receiverPostcode') : v('receiverPostcode').toUpperCase(),
    receiverCountry: country,
    origin: v('origin'),
    destination: v('destination'),
    estimatedDelivery: v('estimatedDelivery'),
  };
}

/** Clear a field's error as soon as the admin edits it. */
function clearErrorsOnInput(form) {
  const handler = (event) => {
    if (event.target.classList?.contains('is-invalid')) setFieldError(event.target, '');
  };
  form.addEventListener('input', handler);
  form.addEventListener('change', handler);
}

/* ==================================================================
 * Creating shipments
 * ================================================================== */

/**
 * Create a shipment with a unique tracking ID. A transaction checks the
 * ID is unused and writes the shipment plus its first update together.
 */
async function createShipment(values) {
  for (let attempt = 0; attempt < 5; attempt += 1) {
    const trackingId = generateTrackingId();
    const ref = doc(db, 'shipments', trackingId);
    try {
      await runTransaction(db, async (tx) => {
        const existing = await tx.get(ref);
        if (existing.exists()) throw new Error('ID_TAKEN');
        const now = serverTimestamp();
        tx.set(ref, {
          trackingId,
          ...values,
          currentStatus: STATUS_STAGES[0],
          currentLocation: values.origin,
          createdAt: now,
          updatedAt: now,
        });
        tx.set(doc(collection(ref, 'updates')), {
          status: STATUS_STAGES[0],
          location: values.origin,
          note: 'Shipment details received.',
          timestamp: now,
        });
      });
      return trackingId;
    } catch (error) {
      if (error.message !== 'ID_TAKEN') throw error;
    }
  }
  throw new Error('Could not generate a unique tracking number. Please try again.');
}

function initCreateForm() {
  const form = $('#create-form');
  const alertEl = $('#create-alert');
  const submit = form.querySelector('button[type="submit"]');

  $('#create-fields').innerHTML = shipmentFieldsHtml('create');
  clearErrorsOnInput(form);

  const eta = form.elements.estimatedDelivery;
  const setDefaults = () => {
    eta.min = sydneyTodayISO();
    eta.value = sydneyTodayISO(7);
    // Most shipments go to Germany, so start there. Change if needed.
    form.elements.receiverCountry.value = DEFAULT_DESTINATION_COUNTRY;
    form.elements.destination.value = DEFAULT_DESTINATION;
  };
  setDefaults();
  bindCountryField(form);

  form.addEventListener('reset', () => {
    // Let the browser reset native fields first.
    setTimeout(() => {
      clearFormErrors(form);
      setFormAlert(alertEl, '');
      setDefaults();
      syncCountryFields(form);
    }, 0);
  });

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    setFormAlert(alertEl, '');
    const values = validateShipmentForm(form, { isNew: true });
    if (!values) return;

    try {
      setButtonLoading(submit, true, 'Creating shipment');
      const id = await createShipment(values);
      form.reset();
      showSuccess(id);
    } catch (error) {
      setFormAlert(alertEl, error.code ? firestoreError(error) : error.message);
    } finally {
      setButtonLoading(submit, false);
    }
  });
}

/* ---- Success dialog ---- */
function initSuccessDialog() {
  const dialog = $('#success-dialog');
  enableBackdropClose(dialog);
  const copyBtn = $('#success-copy');
  copyBtn.innerHTML = icon('copy', 16);
  bindCopyButton(copyBtn, () => dialog.dataset.id);

  $('#success-open').addEventListener('click', async () => {
    const id = dialog.dataset.id;
    closeDialog(dialog);
    await openDrawerWhenReady(id);
  });
}

function showSuccess(id) {
  const dialog = $('#success-dialog');
  dialog.dataset.id = id;
  $('#success-id').textContent = id;
  $('#success-track-link').href = `../track.html?id=${encodeURIComponent(id)}`;
  openDialog(dialog);
}

/* ==================================================================
 * Overview
 * ================================================================== */

function renderOverview() {
  const statEls = {
    total: $('[data-stat="total"]'),
    transit: $('[data-stat="transit"]'),
    out: $('[data-stat="out"]'),
    delivered: $('[data-stat="delivered"]'),
  };
  const recent = $('#recent-list');

  if (state.loadError) {
    Object.values(statEls).forEach((el) => {
      el.textContent = '-';
    });
    recent.innerHTML = `<li class="list-empty">${escapeHtml(firestoreError(state.loadError))}</li>`;
    return;
  }

  const list = state.shipments;
  const count = (statuses) => list.filter((s) => statuses.includes(s.currentStatus)).length;
  const onHold = count([STATUS_ON_HOLD]);

  statEls.total.textContent = list.length.toLocaleString('en-AU');
  statEls.transit.textContent = count(['Picked Up', 'In Transit', 'Arrived at Facility']).toLocaleString('en-AU');
  statEls.out.textContent = count(['Out for Delivery']).toLocaleString('en-AU');
  statEls.delivered.textContent = count(['Delivered']).toLocaleString('en-AU');
  $('[data-stat-sub="total"]').textContent = onHold ? `${onHold} on hold` : 'None on hold';

  if (!list.length) {
    recent.innerHTML = `
      <li class="list-empty">
        No shipments yet. Use <a class="text-link" href="#create">Create shipment</a> to add the first one.
      </li>`;
    return;
  }

  recent.innerHTML = list
    .slice(0, 6)
    .map((s) => {
      const place = formatPlace(s, { withPostcode: false });
      return `
        <li class="recent-row has-button">
          <button type="button" class="recent-button" data-open="${escapeHtml(s.id)}">
            <span class="recent-main">
              <span class="tracking-number">${escapeHtml(s.id)}</span>
              <span class="recent-sub">${escapeHtml(s.receiverName || 'No receiver')}${place ? ` · ${escapeHtml(place)}` : ''}</span>
            </span>
            <span class="recent-side">
              ${statusBadge(s.currentStatus)}
              <span>${escapeHtml(formatDateTime(s.updatedAt))}</span>
            </span>
          </button>
        </li>`;
    })
    .join('');
}

/* ==================================================================
 * All shipments table
 * ================================================================== */

function initFilters() {
  $('#filter-status').insertAdjacentHTML(
    'beforeend',
    ALL_STATUSES.map((s) => `<option value="${escapeHtml(s)}">${escapeHtml(s)}</option>`).join('')
  );
  $('#filter-state').insertAdjacentHTML(
    'beforeend',
    `<optgroup label="Australia">${AU_STATES.map((s) => `<option value="${s.code}">${s.code} – ${escapeHtml(s.name)}</option>`).join('')}</optgroup>
     <option value="DE">Germany</option>
     <option value="INTL">Other international</option>`
  );
  ['#filter-search', '#filter-status', '#filter-state'].forEach((sel) => {
    $(sel).addEventListener('input', renderTable);
  });
}

function rowHtml(s) {
  const id = escapeHtml(s.id);
  const place = formatPlace(s);
  return `
    <tr data-open="${id}">
      <td data-cell="id"><button type="button" class="row-link" data-open="${id}">${id}</button></td>
      <td data-cell="receiver">${escapeHtml(s.receiverName || '')}<span class="cell-sub">${escapeHtml(s.receiverPhone || '')}</span></td>
      <td data-cell="destination">${escapeHtml(place)}<span class="cell-sub">via ${escapeHtml(s.destination || 'hub not set')}</span></td>
      <td data-cell="status">${statusBadge(s.currentStatus)}</td>
      <td data-cell="updated">${escapeHtml(formatDateTime(s.updatedAt))}</td>
      <td data-cell="chevron" class="cell-chevron">${icon('chevronRight', 18)}</td>
    </tr>`;
}

function renderTable() {
  const body = $('#shipments-body');
  const empty = $('#table-empty');
  const countEl = $('#table-count');

  if (state.loadError) {
    body.innerHTML = '';
    countEl.textContent = '';
    empty.hidden = false;
    empty.textContent = firestoreError(state.loadError);
    return;
  }
  if (!state.loaded) {
    body.innerHTML = Array.from({ length: 4 }, () => `<tr><td colspan="6"><span class="skeleton sk-line" style="width: ${50 + Math.round(Math.random() * 40)}%"></span></td></tr>`).join('');
    return;
  }

  const q = $('#filter-search').value.trim().toLowerCase();
  const status = $('#filter-status').value;
  const st = $('#filter-state').value;

  const rows = state.shipments.filter((s) => {
    if (status && s.currentStatus !== status) return false;
    if (st === 'DE' && s.receiverCountry !== 'Germany') return false;
    if (st === 'INTL' && (isHomeCountry(s.receiverCountry) || s.receiverCountry === 'Germany')) return false;
    if (st && !['DE', 'INTL'].includes(st) && (s.receiverState !== st || !isHomeCountry(s.receiverCountry))) return false;
    if (!q) return true;
    return [s.id, s.receiverName, s.senderName, s.receiverSuburb, s.receiverPostcode, s.receiverCountry, s.description, s.destination, s.origin]
      .filter(Boolean)
      .some((value) => String(value).toLowerCase().includes(q));
  });

  body.innerHTML = rows.map(rowHtml).join('');
  const total = state.shipments.length;
  countEl.textContent = total ? `Showing ${rows.length} of ${total} shipment${total === 1 ? '' : 's'}` : '';

  if (!total) {
    empty.hidden = false;
    empty.innerHTML = 'No shipments yet. <a class="text-link" href="#create">Create your first shipment</a>.';
  } else if (!rows.length) {
    empty.hidden = false;
    empty.innerHTML = 'No shipments match these filters. <button type="button" class="text-link" id="clear-filters" style="border: 0; background: none; padding: 0">Clear filters</button>';
    $('#clear-filters').addEventListener('click', () => {
      $('#filter-search').value = '';
      $('#filter-status').value = '';
      $('#filter-state').value = '';
      renderTable();
    });
  } else {
    empty.hidden = true;
  }
}

/* ==================================================================
 * Detail drawer
 * ================================================================== */

const drawer = () => $('#detail-drawer');

function currentShipment() {
  return drawerState.id ? state.byId.get(drawerState.id) : null;
}

async function openDrawerWhenReady(id) {
  // A freshly created shipment can take a moment to arrive in the listener.
  for (let i = 0; i < 20 && !state.byId.has(id); i += 1) await wait(150);
  openDrawer(id);
}

function openDrawer(id) {
  const s = state.byId.get(id);
  if (!s) {
    toast('That shipment could not be found.', { tone: 'error' });
    return;
  }

  if (drawerState.unsubscribe) drawerState.unsubscribe();
  Object.assign(drawerState, { id, updates: [], updatesLoaded: false, busy: false, deleting: false });

  buildDrawer(s);
  openDialog(drawer());
  updateDrawer();

  drawerState.unsubscribe = onSnapshot(
    query(collection(db, 'shipments', id, 'updates'), orderBy('timestamp', 'desc')),
    (snap) => {
      if (drawerState.id !== id) return;
      drawerState.updates = snap.docs.map((d) => ({ id: d.id, ...d.data({ serverTimestamps: 'estimate' }) }));
      drawerState.updatesLoaded = true;
      updateDrawer();
    },
    (error) => {
      if (drawerState.id !== id || drawerState.deleting) return;
      const history = $('[data-ref="history"]', drawer());
      if (history) history.innerHTML = `<p class="text-secondary">${escapeHtml(firestoreError(error))}</p>`;
    }
  );
}

function buildDrawer(s) {
  const el = drawer();
  const id = escapeHtml(s.id);
  el.innerHTML = `
    <div class="drawer-head">
      <div>
        <span class="label">Tracking number</span>
        <div class="id-row">
          <span class="tracking-number" id="drawer-id">${id}</span>
          <button type="button" class="btn-icon" data-action="copy" aria-label="Copy tracking number">${icon('copy', 16)}</button>
        </div>
      </div>
      <button type="button" class="btn-icon" data-action="close" aria-label="Close panel">${icon('x', 20)}</button>
    </div>

    <div class="drawer-body">
      <div class="drawer-status" data-ref="status"></div>

      <section class="panel-section" aria-labelledby="update-title">
        <h3 id="update-title">Update status</h3>
        <div class="panel-fields">
          <div class="field">
            <label class="field-label" for="upd-location">Location</label>
            <input class="input" id="upd-location" maxlength="120" value="${escapeHtml(s.currentLocation || '')}" placeholder="Hub, depot or suburb">
            <div class="chips" data-ref="chips">
              ${[...new Set([formatPlace(s, { withPostcode: false }), ...NETWORK_NAMES].filter(Boolean))]
                .map((n) => `<button type="button" class="chip" data-hub="${escapeHtml(n)}">${escapeHtml(n)}</button>`)
                .join('')}
            </div>
          </div>
          <div class="field">
            <label class="field-label" for="upd-note">Note <span class="optional">(shown to customers; required for On Hold)</span></label>
            <textarea class="textarea" id="upd-note" rows="2" maxlength="500" placeholder="e.g. Left at front door, or Delayed by weather"></textarea>
          </div>
        </div>
        <div class="stage-grid" data-ref="stages" role="group" aria-label="Set status"></div>
        <div data-ref="hold"></div>
      </section>

      <section class="panel-section" aria-labelledby="details-title">
        <h3 id="details-title">Shipment details</h3>
        <div data-ref="details"></div>
      </section>

      <section class="panel-section" aria-labelledby="history-title">
        <h3 id="history-title">Tracking history</h3>
        <div data-ref="history"><span class="skeleton sk-line" style="width: 60%"></span></div>
      </section>
    </div>

    <div class="drawer-foot">
      <button type="button" class="btn btn-secondary btn-sm" data-action="edit">${icon('pencil', 16)}Edit details</button>
      <a class="btn btn-secondary btn-sm" href="../track.html?id=${encodeURIComponent(s.id)}" target="_blank" rel="noopener">${icon('externalLink', 16)}Tracking page</a>
      <span class="spacer"></span>
      <button type="button" class="btn btn-danger-outline btn-sm" data-action="delete">${icon('trash', 16)}Delete</button>
    </div>`;

  const location = $('#upd-location', el);
  const syncChips = () => {
    el.querySelectorAll('.chip').forEach((chip) => {
      chip.classList.toggle('is-selected', chip.dataset.hub === location.value.trim());
    });
  };
  syncChips();

  location.addEventListener('input', () => {
    setFieldError(location, '');
    syncChips();
  });
  $('#upd-note', el).addEventListener('input', (event) => setFieldError(event.target, ''));

  $('[data-ref="chips"]', el).addEventListener('click', (event) => {
    const chip = event.target.closest('.chip');
    if (!chip) return;
    location.value = chip.dataset.hub;
    setFieldError(location, '');
    syncChips();
  });

  $('[data-ref="stages"]', el).addEventListener('click', (event) => {
    const btn = event.target.closest('[data-status]');
    if (btn) applyStatus(btn.dataset.status, btn);
  });

  $('[data-ref="hold"]', el).addEventListener('click', (event) => {
    const btn = event.target.closest('[data-status]');
    if (btn) applyStatus(btn.dataset.status, btn);
  });

  bindCopyButton($('[data-action="copy"]', el), () => drawerState.id);
  $('[data-action="close"]', el).addEventListener('click', () => closeDialog(el));
  $('[data-action="edit"]', el).addEventListener('click', () => openEdit(drawerState.id));
  $('[data-action="delete"]', el).addEventListener('click', (event) => deleteShipment(drawerState.id, event.currentTarget));
}

function renderStageButtons(s) {
  const status = s.currentStatus;
  const isHold = status === STATUS_ON_HOLD;
  const reached = reachedStageIndex(status, drawerState.updates);
  const currentIdx = isHold ? -1 : stageIndex(status);
  const nextIdx = isHold ? reached + 1 : currentIdx + 1;
  const disabled = drawerState.busy || !drawerState.updatesLoaded ? 'disabled' : '';

  return STATUS_STAGES.map((stage, i) => {
    let cls = '';
    let tag = '';
    if (i === currentIdx) {
      cls = 'is-current';
      tag = 'Current';
    } else if (i === nextIdx && nextIdx < STATUS_STAGES.length) {
      cls = 'is-next';
      tag = isHold ? 'Resume here' : 'Next step';
    } else if (isHold && i === reached) {
      cls = 'is-done';
      tag = 'Before hold';
    } else if (i < (isHold ? reached : currentIdx)) {
      cls = 'is-done';
      tag = 'Done';
    }
    return `
      <button type="button" class="stage-btn ${cls}" data-status="${escapeHtml(stage)}" ${disabled}>
        <span class="stage-icon">${icon(cls === 'is-done' ? 'check' : STATUS_ICONS[stage], 16)}</span>
        <span class="stage-name">${escapeHtml(stage)}</span>
        <span class="stage-tag">${tag || '&nbsp;'}</span>
      </button>`;
  }).join('');
}

function updateDrawer() {
  const el = drawer();
  if (!drawerState.id || !el.open) return;
  const s = currentShipment();
  if (!s) {
    if (!drawerState.deleting) {
      closeDialog(el);
      toast('This shipment was deleted.', { tone: 'error' });
    }
    return;
  }

  // Status strip
  $('[data-ref="status"]', el).innerHTML = `
    ${statusBadge(s.currentStatus)}
    <span>${escapeHtml(s.currentLocation || 'No location')}</span>
    <span>Updated ${escapeHtml(formatDateTime(s.updatedAt))}</span>`;

  // Stage buttons and hold control
  $('[data-ref="stages"]', el).innerHTML = renderStageButtons(s);
  const isHold = s.currentStatus === STATUS_ON_HOLD;
  $('[data-ref="hold"]', el).innerHTML = isHold
    ? `<div class="hold-row"><span>This shipment is on hold. Choose a stage above to resume it.</span></div>`
    : `<div class="hold-row">
         <span>Problem with this shipment? Pause it and tell the customer why in the note.</span>
         <button type="button" class="btn btn-secondary btn-sm" data-status="${STATUS_ON_HOLD}" ${drawerState.busy || !drawerState.updatesLoaded ? 'disabled' : ''}>${icon('pause', 16)}Mark On Hold</button>
       </div>`;

  // Details
  const place = formatPlace(s);
  $('[data-ref="details"]', el).innerHTML = `
    <dl class="detail-list">
      <div class="span-2"><dt>Description</dt><dd>${escapeHtml(s.description || '')}</dd></div>
      <div><dt>Weight</dt><dd>${escapeHtml(formatWeight(s.weight))}</dd></div>
      <div><dt>Estimated delivery</dt><dd>${escapeHtml(formatDateOnly(s.estimatedDelivery) || 'Not set')}</dd></div>
      <div><dt>Origin</dt><dd>${escapeHtml(s.origin || '')}</dd></div>
      <div><dt>Destination</dt><dd>${escapeHtml(s.destination || '')}</dd></div>
      <div><dt>Sender</dt><dd>${escapeHtml(s.senderName || '')}<br><span class="text-secondary">${escapeHtml(s.senderPhone || '')}</span></dd></div>
      <div><dt>Receiver</dt><dd>${escapeHtml(s.receiverName || '')}<br><span class="text-secondary">${escapeHtml(s.receiverPhone || '')}</span></dd></div>
      <div class="span-2"><dt>Delivery address</dt><dd>${escapeHtml(s.receiverStreet || '')}<br>${escapeHtml(place)}</dd></div>
      <div><dt>Created</dt><dd>${escapeHtml(formatDateTime(s.createdAt))}</dd></div>
      <div><dt>Last updated</dt><dd>${escapeHtml(formatDateTime(s.updatedAt))}</dd></div>
    </dl>`;

  // History
  const history = $('[data-ref="history"]', el);
  if (!drawerState.updatesLoaded) return;
  if (!drawerState.updates.length) {
    history.innerHTML = '<p class="text-secondary">No updates yet.</p>';
    return;
  }
  history.innerHTML = `
    <ol class="timeline timeline-compact">
      ${drawerState.updates
        .map(
          (u, i) => `
        <li class="timeline-item${i === 0 ? ' is-latest' : ''}${u.status === STATUS_ON_HOLD ? ' is-hold' : ''}">
          <span class="timeline-marker" aria-hidden="true"></span>
          <div>
            <div class="timeline-top">
              <span class="timeline-status">${escapeHtml(u.status)}</span>
              <time class="timeline-time">${escapeHtml(formatDateTime(u.timestamp))}</time>
            </div>
            ${u.location ? `<div class="timeline-location">${escapeHtml(u.location)}</div>` : ''}
            ${u.note ? `<p class="timeline-note">${escapeHtml(u.note)}</p>` : ''}
          </div>
        </li>`
        )
        .join('')}
    </ol>`;
}

/** One-click status update: shipment fields plus a new updates entry. */
async function applyStatus(status, button) {
  if (drawerState.busy || !drawerState.updatesLoaded) return;
  let s = currentShipment();
  if (!s) return;

  const el = drawer();
  const locationInput = $('#upd-location', el);
  const noteInput = $('#upd-note', el);
  const location = locationInput.value.trim().replace(/\s+/g, ' ');
  const note = noteInput.value.trim();

  if (!location) {
    setFieldError(locationInput, 'Enter a location or pick one below.');
    locationInput.focus();
    return;
  }

  // Customers need to know why a shipment is paused.
  if (status === STATUS_ON_HOLD && !note) {
    setFieldError(noteInput, 'Add a short reason. Customers see this note.');
    noteInput.focus();
    return;
  }

  // Same status, same place and nothing new to say: nothing to record.
  if (status === s.currentStatus && location === (s.currentLocation || '') && !note) {
    toast(`Already ${status} at ${location}. Change the location or add a note to log a new scan.`);
    return;
  }

  // Where the shipment really is in the flow, even while On Hold.
  const fromIdx = reachedStageIndex(s.currentStatus, drawerState.updates);
  const toIdx = stageIndex(status);

  if (s.currentStatus === 'Delivered' && status !== 'Delivered') {
    const ok = await confirmDialog({
      title: 'This shipment is already delivered',
      message: `Change its status to ${status}? The customer will see this change straight away.`,
      confirmLabel: `Set to ${status}`,
    });
    if (!ok) return;
  } else if (toIdx >= 0 && toIdx < fromIdx) {
    const ok = await confirmDialog({
      title: 'Move back a stage?',
      message: `This shipment has reached ${STATUS_STAGES[fromIdx]}. Set it back to ${status}?`,
      confirmLabel: `Set to ${status}`,
    });
    if (!ok) return;
  } else if (toIdx > fromIdx + 1) {
    const skipped = STATUS_STAGES.slice(fromIdx + 1, toIdx).join(', ');
    const ok = await confirmDialog({
      title: `Skip ahead to ${status}?`,
      message: `This skips ${skipped}. The customer's tracking page will jump straight to ${status}.`,
      confirmLabel: `Set to ${status}`,
    });
    if (!ok) return;
  }

  // The shipment may have changed or been deleted while the dialog was open.
  s = currentShipment();
  if (!s || drawerState.busy) return;

  drawerState.busy = true;
  el.querySelectorAll('[data-status]').forEach((b) => {
    b.disabled = true;
  });
  const tag = button.querySelector('.stage-tag');
  if (tag) tag.textContent = 'Saving';
  button.classList.add('is-busy');

  try {
    const ref = doc(db, 'shipments', s.id);
    const batch = writeBatch(db);
    batch.update(ref, {
      currentStatus: status,
      currentLocation: location,
      updatedAt: serverTimestamp(),
    });
    batch.set(doc(collection(ref, 'updates')), {
      status,
      location,
      note,
      timestamp: serverTimestamp(),
    });
    await batch.commit();
    locationInput.value = location;
    noteInput.value = '';
    toast(`${s.id} set to ${status} at ${location}`, { tone: 'success' });
  } catch (error) {
    toast(firestoreError(error), { tone: 'error' });
  } finally {
    drawerState.busy = false;
    button.classList.remove('is-busy');
    updateDrawer();
  }
}

/* ---- Delete ---- */
async function deleteShipment(id, button) {
  const ok = await confirmDialog({
    title: `Delete ${id}?`,
    message: 'This permanently removes the shipment and its tracking history. Customers will no longer be able to track it. This can’t be undone.',
    confirmLabel: 'Delete shipment',
    danger: true,
  });
  if (!ok) return;

  setButtonLoading(button, true, 'Deleting');
  drawerState.deleting = true;
  try {
    const ref = doc(db, 'shipments', id);
    const updates = await getDocs(collection(ref, 'updates'));
    const refs = updates.docs.map((d) => d.ref);

    // Batches hold up to 500 writes. Delete updates first, then the shipment.
    const CHUNK = 450;
    for (let i = 0; i < refs.length; i += CHUNK) {
      const batch = writeBatch(db);
      refs.slice(i, i + CHUNK).forEach((r) => batch.delete(r));
      await batch.commit();
    }
    const finalBatch = writeBatch(db);
    finalBatch.delete(ref);
    await finalBatch.commit();

    closeDialog(drawer());
    toast(`${id} deleted`, { tone: 'success' });
  } catch (error) {
    drawerState.deleting = false;
    setButtonLoading(button, false);
    toast(firestoreError(error), { tone: 'error' });
  }
}

/* ==================================================================
 * Edit dialog
 * ================================================================== */

const EDIT_FIELDS = [
  'description', 'weight', 'senderName', 'senderPhone', 'receiverName', 'receiverPhone',
  'receiverStreet', 'receiverSuburb', 'receiverPostcode', 'origin',
  'destination', 'estimatedDelivery',
];

function initEditDialog() {
  const dialog = $('#edit-dialog');
  const form = $('#edit-form');
  const alertEl = $('#edit-alert');
  const submit = form.querySelector('button[type="submit"]');

  $('#edit-fields').innerHTML = shipmentFieldsHtml('edit');
  clearErrorsOnInput(form);
  bindCountryField(form);
  hydrateIcons(dialog);

  dialog.querySelectorAll('[data-close-dialog]').forEach((btn) => btn.addEventListener('click', () => closeDialog(dialog)));
  dialog.addEventListener('close', () => {
    editingId = null;
  });

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    setFormAlert(alertEl, '');
    const id = editingId;
    const values = validateShipmentForm(form, { isNew: false });
    if (!values || !id) return;

    try {
      setButtonLoading(submit, true, 'Saving');
      await updateDoc(doc(db, 'shipments', id), {
        ...values,
        updatedAt: serverTimestamp(),
      });
      closeDialog(dialog);
      toast('Shipment details saved', { tone: 'success' });
    } catch (error) {
      setFormAlert(alertEl, firestoreError(error));
    } finally {
      setButtonLoading(submit, false);
    }
  });
}

function openEdit(id) {
  const s = state.byId.get(id);
  if (!s) return;
  const form = $('#edit-form');
  editingId = id;
  clearFormErrors(form);
  setFormAlert($('#edit-alert'), '');
  $('#edit-title').textContent = `Edit ${id}`;
  EDIT_FIELDS.forEach((name) => {
    form.elements[name].value = s[name] ?? '';
  });
  // Country decides whether the state goes in the dropdown or free text.
  const country = s.receiverCountry || HOME_COUNTRY;
  form.elements.receiverCountry.value = country;
  syncCountryFields(form);
  form.elements.receiverState.value = isHomeCountry(country) ? s.receiverState || '' : '';
  form.elements.receiverRegion.value = isHomeCountry(country) ? '' : s.receiverState || '';
  openDialog($('#edit-dialog'));
  form.elements.description.focus();
}

/* ==================================================================
 * Navigation (hash routes) and sidebar
 * ================================================================== */

const VIEWS = {
  overview: 'Overview',
  create: 'Create Shipment',
  shipments: 'All Shipments',
};

function setSidebar(open) {
  $('#sidebar').classList.toggle('is-open', open);
  $('#sidebar-overlay').classList.toggle('is-visible', open);
  $('#menu-btn').setAttribute('aria-expanded', String(open));
}

function showView() {
  const requested = window.location.hash.replace('#', '');
  const view = VIEWS[requested] ? requested : 'overview';

  document.querySelectorAll('[data-view]').forEach((section) => {
    section.hidden = section.dataset.view !== view;
  });
  document.querySelectorAll('[data-nav]').forEach((link) => {
    const active = link.dataset.nav === view;
    link.classList.toggle('is-active', active);
    if (active) link.setAttribute('aria-current', 'page');
    else link.removeAttribute('aria-current');
  });

  $('#view-title').textContent = VIEWS[view];
  $('#create-btn').hidden = view === 'create';
  document.title = `${VIEWS[view]} | AGL Admin`;
  setSidebar(false);
  window.scrollTo(0, 0);
}

function initShell(user) {
  document.querySelectorAll('[data-logo]').forEach((el) => {
    el.innerHTML = logoHtml('#overview');
  });
  hydrateIcons();

  $('#admin-email').textContent = user.email || '';
  $('#admin-avatar').textContent = (user.email || 'A').charAt(0);

  $('#menu-btn').addEventListener('click', () => setSidebar(true));
  $('#sidebar-close').addEventListener('click', () => setSidebar(false));
  $('#sidebar-overlay').addEventListener('click', () => setSidebar(false));
  $('.sidebar-nav').addEventListener('click', () => setSidebar(false));
  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') setSidebar(false);
  });

  $('#logout-btn').addEventListener('click', async () => {
    try {
      await signOut(auth);
      window.location.replace('login.html');
    } catch {
      toast('Could not log out. Please try again.', { tone: 'error' });
    }
  });


  // Any element with data-open="AGL..." opens the detail drawer.
  document.addEventListener('click', (event) => {
    const target = event.target.closest('[data-open]');
    if (target && !event.target.closest('dialog')) openDrawer(target.dataset.open);
  });

  // Clean up the updates listener whenever the drawer closes.
  drawer().addEventListener('close', () => {
    if (drawerState.unsubscribe) drawerState.unsubscribe();
    drawerState.unsubscribe = null;
    drawerState.id = null;
  });
  drawer().addEventListener('click', (event) => {
    if (event.target === drawer()) closeDialog(drawer());
  });

  window.addEventListener('hashchange', showView);
  showView();
}

/* ==================================================================
 * Live shipments listener
 * ================================================================== */

function listenToShipments() {
  renderTable(); // skeleton rows
  onSnapshot(
    query(collection(db, 'shipments'), orderBy('updatedAt', 'desc')),
    (snap) => {
      state.loadError = null;
      state.loaded = true;
      state.shipments = snap.docs.map((d) => ({ id: d.id, ...d.data({ serverTimestamps: 'estimate' }) }));
      state.byId = new Map(state.shipments.map((s) => [s.id, s]));
      renderOverview();
      renderTable();
      updateDrawer();
    },
    (error) => {
      state.loadError = error;
      state.loaded = true;
      renderOverview();
      renderTable();
    }
  );
}

/* ==================================================================
 * Admin app start (with access check)
 * ================================================================== */

async function initAdminApp() {
  document.querySelectorAll('#admin-gate [data-logo]').forEach((el) => {
    el.innerHTML = logoHtml('../index.html');
  });

  const user = await authReady();
  if (!user) {
    window.location.replace('login.html');
    return;
  }
  if (!(await checkIsAdmin(user.uid))) {
    window.location.replace('login.html?denied=1');
    return;
  }

  $('#admin-gate').hidden = true;
  $('#admin-shell').hidden = false;

  // If the admin signs out in another tab, leave this page too.
  onAuthStateChanged(auth, (u) => {
    if (!u) window.location.replace('login.html');
  });

  initShell(user);
  initFilters();
  initCreateForm();
  initEditDialog();
  initSuccessDialog();
  listenToShipments();
}

/* ==================================================================
 * Entry
 * ================================================================== */

const page = document.body.dataset.page;
if (page === 'admin-login') initAdminLogin();
if (page === 'admin') initAdminApp();
