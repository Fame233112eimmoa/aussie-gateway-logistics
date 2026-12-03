/**
 * Homepage: layout, hero tracking form and service contact buttons.
 */
import { initSiteLayout } from './layout.js';
import { bindTrackForm, hydrateIcons } from './ui.js';
import { BRAND } from './config.js';

/** Point the call button at the phone number in config.js. */
function bindServiceActions() {
  const call = document.getElementById('call-cta');
  call.href = `tel:${BRAND.phone.replace(/\s/g, '')}`;
  call.textContent = `Call ${BRAND.phone}`;
}

initSiteLayout();
hydrateIcons();
bindServiceActions();
bindTrackForm(document.getElementById('hero-track-form'));

// Arriving via the "Track" nav link: put the cursor in the input.
if (window.location.hash === '#track') {
  document.getElementById('hero-tracking-input').focus({ preventScroll: true });
}
window.addEventListener('hashchange', () => {
  if (window.location.hash === '#track') document.getElementById('hero-tracking-input').focus({ preventScroll: true });
});
