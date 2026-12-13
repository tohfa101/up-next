# Up next

A tiny, pastel desktop agenda for your Google Calendar. Sign in with Google and it lists your upcoming events soonest-first: just the activity, the date and the time. Switch between **Today**, the **next 7 days** and the **next 30 days**. A big card at the top counts down to whatever is next, and each event disappears from the list once it's over.

It comes in two forms:

- **Web app**: a plain website (no build step, no server) at [tohfa101.github.io/up-next](https://tohfa101.github.io/up-next/) that you can install from Chrome or Edge.
- **Desktop widget** (Windows): a small floating card that stays on top of your windows, lives in the system tray and stays signed in. See [Desktop widget](#desktop-widget).

## Use it

1. Open the app's link (for example `https://tohfa101.github.io/up-next/`).
2. Click **Sign in with Google** and allow Up next to view your calendar events.
3. **Install it on your desktop:**
   - **Chrome:** click the install icon at the right end of the address bar, or ⋮ menu → **Cast, save and share → Install page as app**.
   - **Edge:** ⋯ menu → **Apps → Install this site as an app**.
   - **Safari (macOS Sonoma or later):** **File → Add to Dock**.

   Up next then opens in its own window with its own icon, like any other app.

The list refreshes every 5 minutes while the app is open. Google sign-in in a browser-only app lasts about an hour, so after that you'll see a **Reconnect** button. One click (no password, if you're still signed in to Google) and it keeps going. Your last list stays visible in the meantime, and events still drop off as they finish.

## Desktop widget

A floating version of Up next for Windows, in the `desktop/` folder. It's a frameless pastel card that sits in the corner of your screen above other windows, with a tray icon to show or hide it. Unlike the web app it **stays signed in**: you sign in once in your normal browser, and it refreshes every 5 minutes from then on.

### Install

1. Download `Up-next-1.0.0-win-x64.zip` (from the repo's Releases, or build it yourself, below) and unzip it somewhere permanent, such as `Documents\Up next`.
2. Run **Up next.exe**. Windows SmartScreen may warn about an unknown publisher because the app isn't code-signed; click **More info → Run anyway**.
3. **First launch only:** the widget asks for your Google **client file**. This is the `client_secret_….json` downloaded from Google Cloud for the "Desktop app" client (see [Set up Google sign-in](#2-set-up-google-sign-in-once-about-10-minutes), but choose **Desktop app** as the type). Up next copies it into its own settings, encrypted with your Windows account, so you can delete the download afterwards.
4. Click **Sign in with Google**. Your browser opens, you pick your account and allow calendar access, and you're done.

### Using it

- **Drag** the pink header to move it. Resize from the edges. It remembers where you left it.
- **✕** hides it. Click the **tray icon** (near the clock) to bring it back.
- **⋯** or right-clicking the tray icon gives **Keep on top of other windows**, **Start with Windows**, **Refresh now**, **Move back to corner** and **Sign out**.

### Good to know

- While the Google project is in **Testing** mode, Google ends desktop sign-ins after **7 days**. The widget keeps showing your last list and asks you to sign in again. Publishing the app in Google Cloud (Audience → Publish app) removes this limit.
- The client file and your sign-in are stored only on your PC (`%APPDATA%\Up next`), encrypted with Windows' own per-user protection. Nothing secret is in the app or this repo.

### Build it

On Windows with [Node.js](https://nodejs.org) installed:

```sh
cd desktop
npm install
npm start          # run it
npm run dist       # make Up next Setup 1.0.0.exe and a portable .exe in desktop/dist
```

On Linux or macOS, `npm run dist:linux-zip` builds the Windows app folder in `desktop/dist/win-unpacked` without Wine.

## Run your own copy

### 1. Put it on GitHub Pages

1. Fork or upload this repo to your GitHub account.
2. In the repo, go to **Settings → Pages**, set **Source** to **Deploy from a branch**, pick `main` and `/ (root)`, and save.
3. After a minute your app is live at `https://YOUR-USERNAME.github.io/REPO-NAME/`.

### 2. Set up Google sign-in (once, about 10 minutes)

1. Go to [console.cloud.google.com](https://console.cloud.google.com) and create a new project (for example "Up next").
2. **APIs & Services → Library**: search for **Google Calendar API** and click **Enable**.
3. **Google Auth Platform → Branding** (or **OAuth consent screen**): fill in the app name, your support email and developer email. Choose **External** as the audience.
4. **Data Access → Add or remove scopes**: add `.../auth/calendar.events.readonly` ("View events on all your calendars").
5. **Audience → Test users**: add the Google account email of everyone who will use the app, yourself included (up to 100).
6. **Clients → Create client** (or **Credentials → Create credentials → OAuth client ID**):
   - Application type: **Web application**
   - Authorized JavaScript origins: `https://YOUR-USERNAME.github.io` (and `http://localhost:8000` if you want to test locally)
   - Leave redirect URIs empty.
7. Copy the **Client ID** and paste it into `config.js`:

   ```js
   window.UPNEXT_CONFIG = {
     clientId: "1234567890-abc123.apps.googleusercontent.com"
   };
   ```

   Commit and push. The client ID isn't a secret, so it's fine in a public repo.

### Letting anyone use it

While your Google project is in **Testing** mode, only the test users you added can sign in, and they'll see a "Google hasn't verified this app" screen (click **Continue**). To open it to everyone, go to **Audience → Publish app** and submit it for Google's verification. Calendar access is a "sensitive" scope, so Google asks for a privacy policy page and a short demo video. Review usually takes a few weeks.

### Test locally

```sh
python3 -m http.server 8000
```

Then open `http://localhost:8000` (make sure that origin is listed in your OAuth client).

## Privacy

- Up next only asks for **read-only** access to calendar events.
- Everything runs in your browser. Events go straight from Google to the page and are cached only in that browser's local storage so the app opens instantly. There's no server and no analytics.
- **Sign out** revokes the app's access and clears the cached list.

## What it shows

- Your **primary** calendar, up to 30 days ahead, grouped by day.
- All-day events are labelled "All day".
- Events in progress stay in the list, marked "now", until they end.
- **Week** and **Month** are rolling (the next 7 and 30 days from today), not calendar weeks or months.

## Files

| File | What it does |
|---|---|
| `index.html` | The page |
| `style.css` | The pastel look, light and dark |
| `app.js` | Google sign-in, fetching events, the list |
| `config.js` | Your Google OAuth client ID |
| `manifest.webmanifest`, `sw.js`, `icons/` | Make it installable as a desktop app and open offline |
| `desktop/` | The floating Windows widget (Electron) |
