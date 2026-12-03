# Aussie Gateway Logistics: package tracking website

A package tracking website for Aussie Gateway Logistics (AGL), an Australian-owned, Sydney-based company that ships across Australia and worldwide. It's built with plain HTML, CSS and vanilla JavaScript (ES modules). Firebase provides authentication, the database and hosting. Package photos are stored on Cloudinary.

- **Customer side:** track a shipment without an account, see live progress, sign up or log in (email or Google), and keep a list of tracked shipments.
- **Admin side (`/admin`):** create shipments, update their status with one click, edit or delete them, and see an overview.

Firebase is already set up in the console: Email/Password and Google sign-in are enabled, Firestore exists in `australia-southeast1`, and Hosting is available. You don't need to change anything there except the steps below.

---

## Project structure

```
index.html            Homepage with the tracking search
track.html            Tracking result page (track.html?id=AGL...AU)
login.html            Customer log in (email or Google) and password reset
signup.html           Customer sign-up (email or Google)
dashboard.html        My Shipments (signed-in customers)
404.html              Not-found page used by Firebase Hosting
favicon.svg           Site icon (the AGL arch mark)

admin/login.html      Staff sign in
admin/index.html      Admin dashboard (Overview, Create, All Shipments)

css/styles.css        Design tokens (CSS variables) and all customer styles
css/admin.css         Admin-only styles

js/config.js          Brand name, contact details, Cloudinary, states, hubs, statuses
js/firebase-config.js Firebase setup (exports app, auth, db)
js/utils.js           Sydney date/time formatting, tracking IDs, validation
js/ui.js              Toasts, dialogs, copy button, form helpers
js/icons.js           Inline SVG line icons and the logo mark
js/layout.js          Customer header and footer
js/auth.js            Sign-in helpers, login and sign-up logic
js/auth-page.js       Entry script for login.html and signup.html
js/home.js            Homepage script
js/track.js           Tracking page (live updates and the animated stepper)
js/dashboard.js       My Shipments page
js/uploader.js        Cloudinary photo uploader (preview and progress)
js/admin.js           Admin login and admin dashboard

firestore.rules       Database security rules
firestore.indexes.json Database indexes (none needed)
firebase.json         Firebase Hosting and Firestore settings
```

To change the company name, phone number, email or ABN, edit **`js/config.js`**. Every page reads these values from there.

---

## 1. Run the site on your computer (VS Code Live Server)

The site uses JavaScript modules, which browsers only load from a web server. Opening `index.html` by double-clicking it won't work.

1. Install [Visual Studio Code](https://code.visualstudio.com/).
2. In VS Code, open the **Extensions** panel (the four-squares icon on the left). Search for **Live Server** by Ritwick Dey and click **Install**.
3. Choose **File > Open Folder** and open this project folder.
4. Right-click `index.html` in the file list and choose **Open with Live Server**. Your browser opens the site, usually at `http://127.0.0.1:5500`.
5. The admin panel is at `http://127.0.0.1:5500/admin/login.html`.

**Google sign-in when running locally.** Firebase only allows Google sign-in from approved web addresses, and `localhost` is approved by default. Do one of the following:

- Open the site at `http://localhost:5500` instead of `http://127.0.0.1:5500`, **or**
- In the Firebase console go to **Authentication > Settings > Authorised domains > Add domain** and add `127.0.0.1`.

Email and password sign-in works on any address.

---

## 2. Publish the security rules (do this first)

The rules decide who can read and change data. Without them, tracking and the admin panel will show "Permission denied" errors.

1. Open the [Firebase console](https://console.firebase.google.com/) and select **aussie-gateway-logistics**.
2. In the left menu, go to **Build > Firestore Database** and open the **Rules** tab.
3. Delete everything in the editor.
4. Open `firestore.rules` from this project, copy all of it and paste it into the editor.
5. Click **Publish**. The rules take effect within a minute.

What the rules allow:

- Anyone can view a single shipment and its updates if they know the tracking number. Nobody but an admin can list all shipments.
- Only admins can create, update or delete shipments and updates.
- Signed-in customers can only read and write their own profile (`users/{uid}`) and tracking history.
- Nobody can change the `admins` collection from the website. A signed-in user can read only their own `admins/{uid}` document, which is how the admin login check works.

---

## 3. Add another admin

Admins are managed only in the Firebase console, never from the website.

1. The new admin creates an account first: either sign up on the customer site, or in the console go to **Authentication > Users > Add user** and enter their email and a password.
2. In **Authentication > Users**, find their row and copy the **User UID** (hover over it and click the copy icon).
3. Go to **Firestore Database > Data** and click the **admins** collection.
4. Click **Add document**.
   - **Document ID:** paste the UID you copied.
   - Add a field: **Field** `role`, **Type** `string`, **Value** `admin`.
5. Click **Save**. That person can now sign in at `/admin/login.html`.

To remove an admin, delete their document from the `admins` collection.

---

## 4. Try it out

1. Sign in at `/admin/login.html` with your admin account.
2. Click **Create shipment** in the top bar. Fill in the package, sender, receiver and route details, then click **Create shipment** at the bottom. The tracking number is generated only after the details are saved. Copy it from the dialog.
3. Click **View tracking page** to open the public tracking page in a new tab.
4. Back in the admin tab, click **Open shipment** (or find it under **All Shipments**). Click the orange **Next step** button. The tracking page updates live and animates to the new stage.
5. Try **Mark On Hold** with a note. The tracking page shows the hold notice.
6. Sign up as a customer on the main site, track the shipment, and open **My Shipments** to see it saved.

---

## 5. Deploy with Firebase Hosting

You need [Node.js](https://nodejs.org/) installed (the LTS version is fine). Run these commands in a terminal from inside the project folder. In VS Code, choose **Terminal > New Terminal**.

1. Install the Firebase command-line tools (once per computer):

   ```bash
   npm install -g firebase-tools
   ```

   On a Mac, if you see a permissions error, run `sudo npm install -g firebase-tools` and enter your computer password.

2. Log in to your Google account:

   ```bash
   firebase login
   ```

3. Connect this folder to your Firebase project:

   ```bash
   firebase init
   ```

   Answer the questions like this:

   | Question | Answer |
   | --- | --- |
   | Which features? | Use the space bar to select **Firestore** and **Hosting**, then press Enter |
   | Project setup | **Use an existing project**, then choose **aussie-gateway-logistics** |
   | Firestore rules file | Press Enter to keep `firestore.rules`. If asked to overwrite it, choose **No** |
   | Firestore indexes file | Press Enter to keep `firestore.indexes.json`. If asked to overwrite it, choose **No** |
   | Public directory | Type **`.`** (a single full stop) and press Enter |
   | Configure as a single-page app? | **No** |
   | Set up automatic builds with GitHub? | **No** |
   | File `./404.html` or `./index.html` already exists. Overwrite? | **No** |

   After `init`, open `firebase.json` and check that `"public"` is still `"."`. If `init` replaced the file, you can paste back the version from this project (it adds caching and security headers).

4. Publish the site and the security rules:

   ```bash
   firebase deploy
   ```

   When it finishes, the terminal shows your live address, for example `https://aussie-gateway-logistics.web.app`. The admin panel is at `/admin/`.

To publish changes later, just run `firebase deploy` again.

**Custom domain:** in the Firebase console, go to **Hosting > Add custom domain**. Then add the same domain under **Authentication > Settings > Authorised domains** so Google sign-in works there.

---

## 6. Get found on Google

The site already includes what Google needs:

- a title and description on each public page
- `robots.txt`, which keeps the admin, account, login, sign-up and tracking-result pages out of search
- `sitemap.xml`, listing the homepage
- business details (name, logo, phone, email, Sydney location) as structured data on the homepage
- share previews (`images/og-image.jpg`) and app icons
- `noindex` on private pages (tracking results, My Shipments, login, sign-up, admin, 404)

After you deploy:

1. Open [Google Search Console](https://search.google.com/search-console) and add the property `https://www.aussiegatewaylogistics.com` using the **URL prefix** option (or a **Domain** property for `aussiegatewaylogistics.com`, verified with a DNS record).
2. To verify ownership, choose the **HTML tag** method. Paste the `<meta name="google-site-verification" ...>` tag into the `<head>` of `index.html`, then deploy again.
3. Under **Sitemaps**, submit `sitemap.xml`.
4. Under **URL inspection**, enter the homepage address and click **Request indexing**.

New sites usually start appearing in search results within a few days to a few weeks.

**Domain.** The site is hosted on Vercel at `https://www.aussiegatewaylogistics.com`. That address is used in `index.html`, `login.html` and `signup.html` (canonical, `og:` and structured-data tags), and in `robots.txt` and `sitemap.xml`. If the domain changes, update it in all of those. Leave `authDomain` in `js/firebase-config.js` as `aussie-gateway-logistics.firebaseapp.com`.

**Google sign-in on the live site.** Add `www.aussiegatewaylogistics.com` and `aussiegatewaylogistics.com` under Firebase Console > Authentication > Settings > Authorised domains.

On `www.aussiegatewaylogistics.com` the site uses its own domain as Firebase's `authDomain` (see `js/firebase-config.js`). `vercel.json` forwards `/__/auth/*` to `aussie-gateway-logistics.firebaseapp.com`. This stops the Google popup from hanging in Safari, iOS and Brave. It relies on `https://www.aussiegatewaylogistics.com/__/auth/handler` being listed under **Authorised redirect URIs** on the OAuth web client in Google Cloud Console > APIs & Services > Credentials. Other hosts, including localhost, use the default Firebase domain.

## Troubleshooting

| What you see | What to do |
| --- | --- |
| "Tracking is unavailable right now" for every tracking number, or "Permission denied" in the admin panel | The security rules haven't been published. Follow step 2. |
| The page is blank, or the browser console mentions modules or CORS | You opened the file directly. Use Live Server (step 1). |
| Google sign-in says it isn't enabled for this web address | Add the address under **Authentication > Settings > Authorised domains**, or use `http://localhost:5500`. |
| "Access denied" on the admin login | That account has no document in the `admins` collection, or its `role` isn't exactly `admin`. See step 3. |
| Photo upload fails | Check that the Cloudinary preset `agl_packages` is still set to **Unsigned** in Cloudinary under **Settings > Upload**. |

---

## Notes

- **Firebase SDK:** every file imports the modular Web SDK **10.12.2** from the gstatic CDN. If you upgrade, change the version number in every import (search the project for `10.12.2`).
- **Photos:** images upload straight from the browser to Cloudinary (cloud `q0vkwsnh`) using the unsigned preset `agl_packages`. The returned `secure_url` is saved on the shipment as `imageUrl`. Firebase Storage isn't used.
- **Dates and times** are always shown in Sydney time (AEST/AEDT), as DD/MM/YYYY with 12-hour times. The estimated delivery date is stored as a plain `YYYY-MM-DD` string so it never shifts between time zones.
- **Tracking numbers** follow the format `AGL` + 10 digits + `AU` (for example `AGL4829301756AU`). They're generated randomly and checked against Firestore before saving.
- **Homepage photo:** `images/hero-ship-1800.jpg` and `images/hero-ship-900.jpg` are a container ship photo by Bent Van Aeken from Unsplash (https://unsplash.com/photos/0A7YwYhZhWw), free for commercial use under the Unsplash License. To change it, replace both files and keep the same names.
- **Worldwide shipping:** shipments have a `receiverCountry` field (default Australia). For Australian addresses the admin form uses the state dropdown and checks for a 4-digit postcode. For other countries it takes a free-text region and an optional postal code. Phone numbers can be Australian or international in `+` format. Origin and destination can be any of the eight Australian hubs or the international gateways listed in `js/config.js` (`GATEWAYS`). Shipments created before this change are treated as Australian.
- **Germany is the main route:** new shipments default to Germany as the receiver country and Frankfurt Gateway as the destination. German gateways (Frankfurt, Hamburg, Munich, Berlin) are listed first in the destination dropdown, German postal codes must be 5 digits, and All Shipments has a Germany filter. Change the defaults in `js/config.js` (`DEFAULT_DESTINATION_COUNTRY`, `DEFAULT_DESTINATION`).
- **Placeholders:** the ABN in `js/config.js` is still a placeholder. Replace it before going live. The support phone and email are set.
