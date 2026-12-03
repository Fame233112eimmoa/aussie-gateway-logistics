/**
 * Entry point for login.html and signup.html.
 * Renders the site layout and starts the matching form logic.
 */
import { initSiteLayout } from './layout.js';
import { initLoginPage, initSignupPage } from './auth.js';
import { GOOGLE_G } from './icons.js';

initSiteLayout();

// Official Google "G" mark inside the "Continue with Google" button.
document.querySelectorAll('[data-google-mark]').forEach((el) => {
  el.outerHTML = GOOGLE_G;
});

const page = document.body.dataset.page;
if (page === 'login') initLoginPage();
if (page === 'signup') initSignupPage();
