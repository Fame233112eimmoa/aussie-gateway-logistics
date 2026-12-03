/**
 * Customer-site layout: header (with auth-aware navigation) and footer.
 * Brand details and contact information come from config.js.
 */
import { BRAND } from './config.js';
import { icon, logoMark, whatsappMark } from './icons.js';
import { escapeHtml } from './utils.js';
import { onUserChange, logOut } from './auth.js';
import { toast } from './ui.js';

/** The AGL logo: gateway mark plus wordmark. */
export function logoHtml(href = 'index.html') {
  return `
    <a class="logo" href="${href}" aria-label="${escapeHtml(BRAND.name)} home">
      ${logoMark(30)}
      <span class="logo-text">
        <span class="logo-name">${escapeHtml(BRAND.wordmark)}</span>
        <span class="logo-sub">${escapeHtml(BRAND.wordmarkSub)}</span>
      </span>
    </a>`;
}

function headerHtml() {
  // Bring visitors back to the shipment they were viewing after login.
  const here = window.location.pathname.split('/').pop() + window.location.search;
  const keepPlace = /^(track|dashboard)\.html/.test(here);
  const nextQuery = keepPlace ? `?next=${encodeURIComponent(here)}` : '';

  return `
    <div class="container header-inner">
      ${logoHtml()}
      <button type="button" class="nav-toggle" aria-expanded="false" aria-controls="site-nav" aria-label="Open menu">
        ${icon('menu', 22)}
      </button>
      <nav id="site-nav" class="site-nav" aria-label="Main">
        <a class="nav-link" href="index.html#track">Track</a>
        <div class="nav-group" data-when="guest">
          <a class="nav-link" href="login.html${nextQuery}">Log in</a>
          <a class="btn btn-primary btn-sm" href="signup.html${nextQuery}">Sign up</a>
        </div>
        <div class="nav-group" data-when="user">
          <a class="nav-link" href="dashboard.html">My Shipments</a>
          <button type="button" class="nav-link nav-button" data-action="logout">Log out</button>
        </div>
      </nav>
    </div>`;
}

function footerHtml() {
  const year = new Date().getFullYear();
  return `
    <div class="container">
      <div class="footer-grid">
        <div class="footer-brand">
          ${logoHtml()}
          <p class="footer-tagline">${escapeHtml(BRAND.tagline)}</p>
          <p class="footer-small">Australian-based parcel and freight delivery, with eight hubs nationally and branches around the world.</p>
        </div>
        <div>
          <h2 class="footer-heading">Tracking</h2>
          <ul class="footer-links">
            <li><a href="index.html#track">Track a shipment</a></li>
            <li><a href="dashboard.html">My Shipments</a></li>
            <li><a href="login.html">Log in</a></li>
            <li><a href="signup.html">Create an account</a></li>
          </ul>
        </div>
        <div>
          <h2 class="footer-heading">Contact</h2>
          <ul class="footer-contact">
            <li><a href="${escapeHtml(BRAND.whatsappUrl)}" target="_blank" rel="noopener" class="footer-wa">${whatsappMark(18)}WhatsApp ${escapeHtml(BRAND.phone)}</a></li>
            <li><a href="mailto:${escapeHtml(BRAND.supportEmail)}">${escapeHtml(BRAND.supportEmail)}</a></li>
            <li>${escapeHtml(BRAND.supportHours)}</li>
          </ul>
        </div>
      </div>
      <div class="footer-bottom">
        <span>&copy; ${year} ${escapeHtml(BRAND.legalName)}. ABN ${escapeHtml(BRAND.abn)}</span>
        <span>All times shown in Sydney time (AEST/AEDT).</span>
      </div>
    </div>`;
}

/** Mobile menu toggle. */
function bindNavToggle(header) {
  const toggle = header.querySelector('.nav-toggle');
  const nav = header.querySelector('.site-nav');

  const setOpen = (open) => {
    header.classList.toggle('is-menu-open', open);
    toggle.setAttribute('aria-expanded', String(open));
    toggle.setAttribute('aria-label', open ? 'Close menu' : 'Open menu');
    toggle.innerHTML = icon(open ? 'x' : 'menu', 22);
  };

  toggle.addEventListener('click', () => setOpen(!header.classList.contains('is-menu-open')));
  nav.addEventListener('click', (event) => {
    if (event.target.closest('a, button')) setOpen(false);
  });
  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') setOpen(false);
  });
}

/** Add a hairline under the header once the page scrolls. */
function bindHeaderScroll(header) {
  const update = () => header.classList.toggle('is-scrolled', window.scrollY > 4);
  update();
  window.addEventListener('scroll', update, { passive: true });
}

/**
 * Render the header and footer and keep navigation in sync with the
 * signed-in state. Pages can pass onUser to react to auth changes.
 */
export function initSiteLayout({ onUser } = {}) {
  const header = document.getElementById('site-header');
  const footer = document.getElementById('site-footer');

  if (header) {
    header.innerHTML = headerHtml();
    bindNavToggle(header);
    bindHeaderScroll(header);

    header.querySelector('[data-action="logout"]').addEventListener('click', async () => {
      try {
        await logOut();
        if (document.body.dataset.page === 'dashboard') {
          window.location.replace('index.html');
        } else {
          toast('You have been logged out.');
        }
      } catch {
        toast('Could not log out. Please try again.', { tone: 'error' });
      }
    });
  }

  if (footer) footer.innerHTML = footerHtml();

  onUserChange((user) => {
    const root = document.documentElement;
    root.classList.toggle('auth-user', Boolean(user));
    root.classList.toggle('auth-guest', !user);
    if (onUser) onUser(user);
  });
}
