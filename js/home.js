/**
 * Homepage: layout, hero tracking form and service contact buttons.
 */
import { initSiteLayout } from './layout.js';
import { bindTrackForm, hydrateIcons } from './ui.js';
import { BRAND } from './config.js';
import { whatsappMark } from './icons.js';

/** Point the contact button at our WhatsApp chat (config.js). */
function bindServiceActions() {
  const chat = document.getElementById('call-cta');
  chat.href = BRAND.whatsappUrl;
  chat.target = '_blank';
  chat.rel = 'noopener';
  chat.innerHTML = `${whatsappMark(20)}Message us on WhatsApp`;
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
