/**
 * Firebase initialisation.
 *
 * Uses the modular Firebase Web SDK 10.12.2 from the gstatic CDN.
 * Every file in this project imports the SDK from this same version.
 *
 * Exports:
 *   app  - the initialised Firebase app
 *   auth - Firebase Authentication instance
 *   db   - Cloud Firestore instance
 */
import { initializeApp } from 'https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js';
import { getAuth } from 'https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js';
import { getFirestore } from 'https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js';

// Google sign-in runs on our own domain on the live site, so browsers
// that block cross-site storage (Safari, iOS, Brave) don't hang the
// popup. vercel.json forwards /__/auth/* to Firebase. Everywhere else
// (localhost, previews) uses the default Firebase domain.
const LIVE_HOST = 'www.aussiegatewaylogistics.com';
const authDomain = window.location.hostname === LIVE_HOST
  ? LIVE_HOST
  : 'aussie-gateway-logistics.firebaseapp.com';

// Web app config from the Firebase console. These values are safe to
// ship to the browser: access is controlled by firestore.rules.
const firebaseConfig = {
  apiKey: 'AIzaSyCCmrnl9rjPFOhc2EH_yN6z7G9ax0lkRQA',
  authDomain,
  projectId: 'aussie-gateway-logistics',
  storageBucket: 'aussie-gateway-logistics.firebasestorage.app',
  messagingSenderId: '537373092686',
  appId: '1:537373092686:web:47bf40fec69aadfa174c1f',
};

export const app = initializeApp(firebaseConfig);
export const auth = getAuth(app);
export const db = getFirestore(app);
