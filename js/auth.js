/**
 * Customer authentication.
 *
 * - Shared helpers: auth state, sign out, users/{uid} profile creation
 *   and friendly error messages.
 * - Page logic for login.html and signup.html (started from
 *   js/auth-page.js).
 */
import { auth, db } from './firebase-config.js';
import {
  onAuthStateChanged,
  signOut,
  signInWithEmailAndPassword,
  createUserWithEmailAndPassword,
  sendPasswordResetEmail,
  updateProfile,
  GoogleAuthProvider,
  signInWithPopup,
} from 'https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js';
import {
  doc,
  getDoc,
  setDoc,
  serverTimestamp,
} from 'https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js';
import { isValidEmail, safeNextPath } from './utils.js';
import { setButtonLoading, setFieldError, clearFormErrors, setFormAlert } from './ui.js';
import { icon } from './icons.js';

/* ==================================================================
 * Auth state helpers
 * ================================================================== */

/** Subscribe to sign-in changes. Returns an unsubscribe function. */
export function onUserChange(callback) {
  return onAuthStateChanged(auth, callback);
}

/** Resolves once Firebase knows whether someone is signed in. */
export function authReady() {
  return new Promise((resolve) => {
    const unsubscribe = onAuthStateChanged(auth, (user) => {
      unsubscribe();
      resolve(user);
    });
  });
}

export async function logOut() {
  await signOut(auth);
}

/**
 * Make sure users/{uid} exists. Called after Google sign-in (first
 * time only) and after email sign-up.
 */
export async function ensureUserDoc(user, fullName) {
  const ref = doc(db, 'users', user.uid);
  const snap = await getDoc(ref);
  if (snap.exists()) return snap.data();
  const data = {
    fullName: (fullName || user.displayName || '').trim(),
    email: user.email || '',
    createdAt: serverTimestamp(),
  };
  await setDoc(ref, data);
  return data;
}

/** Convert Firebase error codes into plain-English messages. */
export function friendlyAuthError(error) {
  const code = error?.code || '';
  const messages = {
    'auth/invalid-credential': 'That email and password combination is incorrect.',
    'auth/invalid-login-credentials': 'That email and password combination is incorrect.',
    'auth/wrong-password': 'That email and password combination is incorrect.',
    'auth/user-not-found': 'That email and password combination is incorrect.',
    'auth/invalid-email': 'Enter a valid email address.',
    'auth/email-already-in-use': 'An account already exists for this email. Try logging in instead.',
    'auth/weak-password': 'Choose a stronger password of at least 8 characters.',
    'auth/too-many-requests': 'Too many attempts. Wait a few minutes and try again.',
    'auth/network-request-failed': 'We could not reach the server. Check your connection and try again.',
    'auth/user-disabled': 'This account has been disabled. Contact support for help.',
    'auth/popup-blocked': 'Your browser blocked the sign-in window. Allow pop-ups for this site and try again.',
    'auth/unauthorized-domain': 'Google sign-in is not enabled for this web address yet. Use email and password, or add this domain in Firebase Authentication settings.',
    'auth/account-exists-with-different-credential': 'This email is already registered with a different sign-in method.',
    'auth/operation-not-allowed': 'This sign-in method is not available right now.',
    'permission-denied': 'Your account was created, but your profile could not be saved. Try again shortly.',
  };
  return messages[code] || 'Something went wrong. Please try again.';
}

/** Errors that mean the user simply closed the Google window. */
function isPopupDismissed(error) {
  return ['auth/popup-closed-by-user', 'auth/cancelled-popup-request', 'auth/user-cancelled'].includes(error?.code);
}

/* ==================================================================
 * Shared form helpers
 * ================================================================== */

function getNextPath() {
  return safeNextPath(new URLSearchParams(window.location.search).get('next'));
}

/** Show/hide password toggle buttons inside .password-field wrappers. */
export function bindPasswordToggles(root) {
  root.querySelectorAll('.password-toggle').forEach((btn) => {
    const input = btn.parentElement.querySelector('input');
    btn.innerHTML = icon('eye', 18);
    btn.addEventListener('click', () => {
      const show = input.type === 'password';
      input.type = show ? 'text' : 'password';
      btn.innerHTML = icon(show ? 'eyeOff' : 'eye', 18);
      btn.setAttribute('aria-label', show ? 'Hide password' : 'Show password');
    });
  });
}

/** Wire the "Continue with Google" button on login and sign-up. */
function bindGoogleButton(button, alertEl) {
  button.addEventListener('click', async () => {
    setFormAlert(alertEl, '');
    setButtonLoading(button, true, 'Connecting to Google');
    try {
      const provider = new GoogleAuthProvider();
      provider.setCustomParameters({ prompt: 'select_account' });
      const result = await signInWithPopup(auth, provider);
      await ensureUserDoc(result.user);
      window.location.replace(getNextPath());
    } catch (error) {
      setButtonLoading(button, false);
      if (!isPopupDismissed(error)) setFormAlert(alertEl, friendlyAuthError(error));
    }
  });
}

/** Redirect away from login/sign-up if already signed in. */
async function redirectIfSignedIn() {
  const user = await authReady();
  if (user) window.location.replace(getNextPath());
}

/* ==================================================================
 * login.html
 * ================================================================== */

export function initLoginPage() {
  redirectIfSignedIn();

  const form = document.getElementById('login-form');
  const resetForm = document.getElementById('reset-form');
  const alertEl = document.getElementById('auth-alert');
  const submit = form.querySelector('button[type="submit"]');
  const email = form.elements.email;
  const password = form.elements.password;

  bindPasswordToggles(form);
  bindGoogleButton(document.getElementById('google-btn'), alertEl);

  // Keep the "next" parameter when switching to sign-up.
  const next = new URLSearchParams(window.location.search).get('next');
  if (next) document.getElementById('signup-link').href = `signup.html?next=${encodeURIComponent(next)}`;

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

    setButtonLoading(submit, true, 'Logging in');
    try {
      await signInWithEmailAndPassword(auth, email.value.trim(), password.value);
      window.location.replace(getNextPath());
    } catch (error) {
      setButtonLoading(submit, false);
      setFormAlert(alertEl, friendlyAuthError(error));
    }
  });

  /* ---- Password reset view ---- */
  const loginView = document.getElementById('login-view');
  const resetView = document.getElementById('reset-view');
  const resetAlert = document.getElementById('reset-alert');
  const resetEmail = resetForm.elements.email;
  const resetSubmit = resetForm.querySelector('button[type="submit"]');

  document.getElementById('forgot-link').addEventListener('click', (event) => {
    event.preventDefault();
    resetEmail.value = email.value;
    setFormAlert(resetAlert, '');
    loginView.hidden = true;
    resetView.hidden = false;
    resetEmail.focus();
  });

  document.getElementById('back-to-login').addEventListener('click', () => {
    resetView.hidden = true;
    loginView.hidden = false;
    email.focus();
  });

  resetForm.addEventListener('submit', async (event) => {
    event.preventDefault();
    clearFormErrors(resetForm);
    setFormAlert(resetAlert, '');
    if (!isValidEmail(resetEmail.value)) {
      setFieldError(resetEmail, 'Enter a valid email address.');
      return;
    }
    setButtonLoading(resetSubmit, true, 'Sending');
    try {
      await sendPasswordResetEmail(auth, resetEmail.value.trim());
      setFormAlert(resetAlert, 'If an account exists for that email, a reset link is on its way. Check your inbox and junk folder.', 'success');
    } catch (error) {
      // Do not reveal whether an account exists for this email.
      if (error?.code === 'auth/user-not-found') {
        setFormAlert(resetAlert, 'If an account exists for that email, a reset link is on its way. Check your inbox and junk folder.', 'success');
      } else {
        setFormAlert(resetAlert, friendlyAuthError(error));
      }
    } finally {
      setButtonLoading(resetSubmit, false);
    }
  });
}

/* ==================================================================
 * signup.html
 * ================================================================== */

export function initSignupPage() {
  redirectIfSignedIn();

  const form = document.getElementById('signup-form');
  const alertEl = document.getElementById('auth-alert');
  const submit = form.querySelector('button[type="submit"]');
  const { fullName, email, password, confirmPassword } = form.elements;

  bindPasswordToggles(form);
  bindGoogleButton(document.getElementById('google-btn'), alertEl);

  const next = new URLSearchParams(window.location.search).get('next');
  if (next) document.getElementById('login-link').href = `login.html?next=${encodeURIComponent(next)}`;

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    clearFormErrors(form);
    setFormAlert(alertEl, '');

    let valid = true;
    if (fullName.value.trim().length < 2) {
      setFieldError(fullName, 'Enter your full name.');
      valid = false;
    }
    if (!isValidEmail(email.value)) {
      setFieldError(email, 'Enter a valid email address.');
      valid = false;
    }
    if (password.value.length < 8) {
      setFieldError(password, 'Use at least 8 characters.');
      valid = false;
    }
    if (confirmPassword.value !== password.value) {
      setFieldError(confirmPassword, 'Passwords do not match.');
      valid = false;
    }
    if (!valid) {
      form.querySelector('.is-invalid')?.focus();
      return;
    }

    setButtonLoading(submit, true, 'Creating account');
    try {
      const { user } = await createUserWithEmailAndPassword(auth, email.value.trim(), password.value);
      const name = fullName.value.trim();
      await updateProfile(user, { displayName: name });
      await setDoc(doc(db, 'users', user.uid), {
        fullName: name,
        email: user.email,
        createdAt: serverTimestamp(),
      });
      window.location.replace(getNextPath());
    } catch (error) {
      setButtonLoading(submit, false);
      setFormAlert(alertEl, friendlyAuthError(error));
    }
  });
}
