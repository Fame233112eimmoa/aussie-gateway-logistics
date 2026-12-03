/**
 * Shared helpers: Sydney date and time formatting, tracking IDs,
 * Australian validation, status helpers and safe HTML output.
 */
import { TIME_ZONE, LOCALE, STATUS_STAGES, STATUS_ON_HOLD, HOME_COUNTRY } from './config.js';

/* ==================================================================
 * Dates and times (always displayed in Australia/Sydney)
 * ================================================================== */

const dateParts = new Intl.DateTimeFormat(LOCALE, {
  timeZone: TIME_ZONE,
  day: '2-digit',
  month: '2-digit',
  year: 'numeric',
});

const timeParts = new Intl.DateTimeFormat(LOCALE, {
  timeZone: TIME_ZONE,
  hour: 'numeric',
  minute: '2-digit',
  hour12: true,
});

const zoneParts = new Intl.DateTimeFormat(LOCALE, {
  timeZone: TIME_ZONE,
  timeZoneName: 'short',
});

const wallClockParts = new Intl.DateTimeFormat('en-GB', {
  timeZone: TIME_ZONE,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
});

/** Turn a Firestore Timestamp, Date, ISO string or number into a Date. */
export function toDate(value) {
  if (!value) return null;
  if (typeof value.toDate === 'function') return value.toDate();
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? null : value;
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? null : d;
}

function pick(parts, type) {
  const found = parts.find((p) => p.type === type);
  return found ? found.value : '';
}

/** DD/MM/YYYY in Sydney time. */
export function formatDate(value) {
  const d = toDate(value);
  if (!d) return '';
  const parts = dateParts.formatToParts(d);
  return `${pick(parts, 'day')}/${pick(parts, 'month')}/${pick(parts, 'year')}`;
}

/** 12-hour time with lowercase am/pm, e.g. "5:18 pm", in Sydney time. */
export function formatTime(value) {
  const d = toDate(value);
  if (!d) return '';
  const parts = timeParts.formatToParts(d);
  const period = pick(parts, 'dayPeriod').toLowerCase().replace(/\./g, '');
  return `${pick(parts, 'hour')}:${pick(parts, 'minute')} ${period}`;
}

/** "AEST" or "AEDT" for the given moment. */
export function sydneyZoneLabel(value = new Date()) {
  const d = toDate(value) || new Date();
  const name = pick(zoneParts.formatToParts(d), 'timeZoneName');
  if (/^AE[SD]T$/.test(name)) return name;

  // Fallback for browsers that return "GMT+11" style names:
  // compare Sydney wall-clock time with UTC to find the offset.
  const p = wallClockParts.formatToParts(d);
  const asUtc = Date.UTC(+pick(p, 'year'), +pick(p, 'month') - 1, +pick(p, 'day'), +pick(p, 'hour'), +pick(p, 'minute'));
  const offsetHours = Math.round((asUtc - d.getTime()) / 3600000);
  return offsetHours >= 11 ? 'AEDT' : 'AEST';
}

/** "03/12/2026, 5:18 pm AEDT" */
export function formatDateTime(value, { withZone = true } = {}) {
  const d = toDate(value);
  if (!d) return '';
  const base = `${formatDate(d)}, ${formatTime(d)}`;
  return withZone ? `${base} ${sydneyZoneLabel(d)}` : base;
}

/**
 * Format a date-only string ("YYYY-MM-DD", as stored for estimated
 * delivery) without any time zone shifting.
 * Returns e.g. "Tue 08/12/2026" (or "08/12/2026" without weekday).
 */
export function formatDateOnly(isoDate, { weekday = true } = {}) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(isoDate || '');
  if (!m) return '';
  const [, y, mo, d] = m;
  if (!weekday) return `${d}/${mo}/${y}`;
  const day = new Date(Date.UTC(+y, +mo - 1, +d)).toLocaleDateString(LOCALE, { weekday: 'short', timeZone: 'UTC' });
  return `${day} ${d}/${mo}/${y}`;
}

/** Today's date in Sydney as "YYYY-MM-DD" (for date inputs). */
export function sydneyTodayISO(offsetDays = 0) {
  const p = wallClockParts.formatToParts(new Date());
  const base = new Date(Date.UTC(+pick(p, 'year'), +pick(p, 'month') - 1, +pick(p, 'day')));
  base.setUTCDate(base.getUTCDate() + offsetDays);
  return base.toISOString().slice(0, 10);
}

/** Current hour (0-23) in Sydney, used for greetings. */
export function sydneyHour() {
  return +pick(wallClockParts.formatToParts(new Date()), 'hour');
}

/** "Good morning" / "Good afternoon" / "Good evening" in Sydney time. */
export function greeting() {
  const h = sydneyHour();
  if (h < 12) return 'Good morning';
  if (h < 18) return 'Good afternoon';
  return 'Good evening';
}

/* ==================================================================
 * Tracking IDs: AGL + 10 digits + AU, e.g. AGL4829301756AU
 * ================================================================== */

export const TRACKING_ID_PATTERN = /^AGL\d{10}AU$/;

/** Generate a random tracking ID using the browser's secure RNG. */
export function generateTrackingId() {
  const values = new Uint32Array(10);
  crypto.getRandomValues(values);
  const digits = Array.from(values, (v) => v % 10).join('');
  return `AGL${digits}AU`;
}

/** Uppercase and strip spaces or dashes a customer may have typed. */
export function normaliseTrackingId(raw) {
  return String(raw || '').toUpperCase().replace(/[\s-]/g, '');
}

export function isValidTrackingId(id) {
  return TRACKING_ID_PATTERN.test(id);
}

/* ==================================================================
 * Validation (Australian formats)
 * ================================================================== */

/** Strip spaces, dashes, dots and brackets from a phone number. */
export function normalisePhone(raw) {
  return String(raw || '').replace(/[\s\-().]/g, '');
}

/**
 * Accepts Australian mobiles and landlines:
 *   04XX XXX XXX, +61 4XX XXX XXX, 0X XXXX XXXX, +61 X XXXX XXXX
 */
export function isValidAuPhone(raw) {
  return /^(?:\+61|0)[23478]\d{8}$/.test(normalisePhone(raw));
}

/** Tidy a valid number into the standard spaced format. */
export function formatAuPhone(raw) {
  const n = normalisePhone(raw);
  if (!isValidAuPhone(n)) return String(raw || '').trim();
  const intl = n.startsWith('+61');
  const local = intl ? n.slice(3) : n.slice(1); // 9 digits, no leading 0
  const isMobile = local.startsWith('4');
  if (isMobile) {
    const grouped = `${local.slice(0, 3)} ${local.slice(3, 6)} ${local.slice(6)}`;
    return intl ? `+61 ${grouped}` : `0${grouped}`;
  }
  const grouped = `${local.slice(0, 1)} ${local.slice(1, 5)} ${local.slice(5)}`;
  return intl ? `+61 ${grouped}` : `0${grouped}`;
}

export function isValidPostcode(value) {
  return /^\d{4}$/.test(String(value || '').trim());
}

/** International numbers in +country format, e.g. +64 21 123 4567. */
export function isValidIntlPhone(raw) {
  return /^\+[1-9]\d{7,14}$/.test(normalisePhone(raw));
}

/** Australian numbers, or any international number starting with +. */
export function isValidPhone(raw) {
  return isValidAuPhone(raw) || isValidIntlPhone(raw);
}

/** Tidy a phone number: Australian ones get standard spacing. */
export function formatPhone(raw) {
  if (isValidAuPhone(raw)) return formatAuPhone(raw);
  return String(raw || '').trim().replace(/\s+/g, ' ');
}

/**
 * Postcode rules by country: Australia needs 4 digits, Germany 5;
 * elsewhere it's optional and may contain letters (e.g. NW1 9DP, 10115, 0600).
 */
export function isValidPostcodeFor(country, value) {
  const v = String(value || '').trim();
  if (isHomeCountry(country)) return isValidPostcode(v);
  if (country === 'Germany') return /^\d{5}$/.test(v); // PLZ: 5 digits, required
  return v === '' || /^[A-Za-z0-9][A-Za-z0-9 -]{1,9}$/.test(v);
}

/** Shipments created before countries existed are Australian. */
export function isHomeCountry(country) {
  return !country || country === HOME_COUNTRY;
}

/**
 * Short destination line, e.g. "Subiaco WA 6008" or
 * "London NW1 9DP, United Kingdom".
 */
export function formatPlace(s, { withPostcode = true } = {}) {
  const parts = [s.receiverSuburb, s.receiverState, withPostcode ? s.receiverPostcode : ''].filter(Boolean).join(' ');
  if (isHomeCountry(s.receiverCountry)) return parts;
  return [parts, s.receiverCountry].filter(Boolean).join(', ');
}

export function isValidEmail(value) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(String(value || '').trim());
}

/* ==================================================================
 * Status helpers
 * ================================================================== */

/** Index of a status in the main flow, or -1 (e.g. for On Hold). */
export function stageIndex(status) {
  return STATUS_STAGES.indexOf(status);
}

/** Visual tone used by badges and steppers. */
export function statusTone(status) {
  if (status === STATUS_ON_HOLD) return 'hold';
  if (status === 'Delivered') return 'success';
  if (status === 'Order Created') return 'neutral';
  return 'progress';
}

/** Status badge markup. */
export function statusBadge(status) {
  const safe = escapeHtml(status || 'Unknown');
  return `<span class="badge badge-${statusTone(status)}">${safe}</span>`;
}

/**
 * Work out which main stage a shipment has reached.
 * For On Hold shipments this is the most recent regular stage found in
 * the updates list (newest first). Returns 0 if nothing is known.
 */
export function reachedStageIndex(currentStatus, updatesNewestFirst = []) {
  const idx = stageIndex(currentStatus);
  if (idx >= 0) return idx;
  for (const u of updatesNewestFirst) {
    const i = stageIndex(u.status);
    if (i >= 0) return i;
  }
  return 0;
}

/* ==================================================================
 * Misc
 * ================================================================== */

/** Escape text for safe insertion into HTML. */
export function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/** Format a weight in kilograms, e.g. "4.2 kg". */
export function formatWeight(kg) {
  const n = Number(kg);
  if (!Number.isFinite(n)) return '';
  return `${n.toLocaleString(LOCALE, { maximumFractionDigits: 2 })} kg`;
}

/**
 * Add a Cloudinary transformation to a delivery URL so images are
 * resized and served in the best format, e.g. "f_auto,q_auto,w_800".
 */
export function cloudinaryUrl(url, transform = 'f_auto,q_auto,w_800') {
  if (!url || !url.includes('/upload/')) return url || '';
  return url.replace('/upload/', `/upload/${transform}/`);
}

/** Only allow same-site relative redirects such as "dashboard.html". */
export function safeNextPath(raw, fallback = 'dashboard.html') {
  if (raw && /^[a-z0-9-]+\.html(\?[a-zA-Z0-9=&%_-]*)?$/i.test(raw)) return raw;
  return fallback;
}

/** Whether the visitor prefers reduced motion. */
export function prefersReducedMotion() {
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

export const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
