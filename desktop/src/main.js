// Up next: a floating Google Calendar widget.
// Main process: the window, tray menu, Google sign-in (in the system browser) and calendar refresh.
"use strict";

const { app, BrowserWindow, Tray, Menu, ipcMain, shell, dialog, screen, safeStorage, nativeImage } = require("electron");
const http = require("http");
const crypto = require("crypto");
const fs = require("fs");
const path = require("path");

const SCOPE = "https://www.googleapis.com/auth/calendar.events.readonly";
const API = "https://www.googleapis.com/calendar/v3/calendars/primary/events";
const REFRESH_MS = 5 * 60 * 1000;
const SIGN_IN_TIMEOUT_MS = 5 * 60 * 1000;

let win = null, tray = null, refreshTimer = null, cancelSignIn = null;
let access = { token: null, exp: 0 };
let view = { status: "loading", events: null, updatedAt: null, message: "" };

// ---------- storage (in the app's own folder under AppData) ----------
const dataDir = () => app.getPath("userData");
const file = name => path.join(dataDir(), name);

function readJson(name, fallback) {
  try { return JSON.parse(fs.readFileSync(file(name), "utf8")); } catch (e) { return fallback; }
}
function writeJson(name, value) {
  fs.mkdirSync(dataDir(), { recursive: true });
  fs.writeFileSync(file(name), JSON.stringify(value, null, 2));
}
// Secrets (client secret, refresh token) are encrypted with Windows' own per-user protection when available.
function writeSecret(name, value) {
  fs.mkdirSync(dataDir(), { recursive: true });
  const text = JSON.stringify(value);
  const data = safeStorage.isEncryptionAvailable()
    ? Buffer.concat([Buffer.from("ENC1"), safeStorage.encryptString(text)])
    : Buffer.from("RAW1" + text, "utf8");
  fs.writeFileSync(file(name), data);
}
function readSecret(name) {
  try {
    const data = fs.readFileSync(file(name));
    const tag = data.subarray(0, 4).toString();
    const body = data.subarray(4);
    if (tag === "ENC1") return JSON.parse(safeStorage.decryptString(body));
    if (tag === "RAW1") return JSON.parse(body.toString("utf8"));
  } catch (e) {}
  return null;
}
function removeFile(name) { try { fs.unlinkSync(file(name)); } catch (e) {} }

const settings = Object.assign({ onTop: true, bounds: null }, readJson("settings.json", {}));
const saveSettings = () => writeJson("settings.json", settings);

// ---------- window ----------
function defaultBounds() {
  const wa = screen.getPrimaryDisplay().workArea;
  const width = 340, height = 480;
  return { width, height, x: wa.x + wa.width - width - 16, y: wa.y + wa.height - height - 16 };
}
function onScreen(b) {
  return b && screen.getAllDisplays().some(d => {
    const a = d.workArea;
    return b.x + 60 > a.x && b.x < a.x + a.width - 60 && b.y >= a.y - 10 && b.y < a.y + a.height - 40;
  });
}

function createWindow() {
  const b = onScreen(settings.bounds) ? settings.bounds : defaultBounds();
  win = new BrowserWindow({
    ...b,
    minWidth: 280,
    minHeight: 230,
    frame: false,
    transparent: true,
    resizable: true,
    maximizable: false,
    fullscreenable: false,
    skipTaskbar: true,
    alwaysOnTop: settings.onTop,
    show: false,
    title: "Up next",
    icon: path.join(__dirname, "..", "build", "icon.png"),
    webPreferences: {
      preload: path.join(__dirname, "preload.js"),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false
    }
  });
  if (settings.onTop) win.setAlwaysOnTop(true, "floating");
  win.loadFile(path.join(__dirname, "widget.html"));
  win.once("ready-to-show", () => win.showInactive());

  let saveTimer = null;
  const remember = () => {
    clearTimeout(saveTimer);
    saveTimer = setTimeout(() => { if (win && !win.isDestroyed()) { settings.bounds = win.getBounds(); saveSettings(); } }, 400);
  };
  win.on("move", remember);
  win.on("resize", remember);
  win.on("close", e => { if (!app.isQuitting) { e.preventDefault(); win.hide(); } });

  // Links in the widget open in the normal browser, never inside the app.
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https:\/\//.test(url)) shell.openExternal(url);
    return { action: "deny" };
  });
  win.webContents.on("will-navigate", e => e.preventDefault());
}

function toggleWindow() {
  if (!win) return;
  if (win.isVisible()) win.hide(); else { win.show(); win.focus(); }
}

// ---------- tray ----------
function buildMenu() {
  const login = app.getLoginItemSettings();
  const signedIn = !!readSecret("token.bin");
  return Menu.buildFromTemplate([
    { label: win && win.isVisible() ? "Hide Up next" : "Show Up next", click: toggleWindow },
    { type: "separator" },
    { label: "Refresh now", enabled: signedIn, click: () => refresh(true) },
    { label: "Keep on top of other windows", type: "checkbox", checked: settings.onTop, click: item => setOnTop(item.checked) },
    { label: "Start with Windows", type: "checkbox", checked: login.openAtLogin, click: item => app.setLoginItemSettings({ openAtLogin: item.checked }) },
    { label: "Move back to corner", click: () => { if (win) { win.setBounds(defaultBounds()); win.show(); } } },
    { type: "separator" },
    signedIn
      ? { label: "Sign out of Google", click: signOut }
      : { label: "Sign in with Google", click: signIn },
    { label: "Forget Google client file", click: forgetClient },
    { type: "separator" },
    { label: "Quit Up next", click: () => { app.isQuitting = true; app.quit(); } }
  ]);
}
function createTray() {
  const img = nativeImage.createFromPath(path.join(__dirname, "..", "build", "tray.png"));
  tray = new Tray(img);
  tray.setToolTip("Up next");
  tray.on("click", toggleWindow);
  tray.on("right-click", () => tray.popUpContextMenu(buildMenu()));
}
function setOnTop(on) {
  settings.onTop = on; saveSettings();
  if (win) { win.setAlwaysOnTop(on, "floating"); }
}

// ---------- state to the widget ----------
function push(patch) {
  Object.assign(view, patch);
  if (win && !win.isDestroyed()) win.webContents.send("state", view);
}

// ---------- Google client file ----------
function loadClient() { return readSecret("client.bin"); }

async function pickClient() {
  const res = await dialog.showOpenDialog(win, {
    title: "Choose your Google client file (client_secret_….json)",
    defaultPath: app.getPath("downloads"),
    properties: ["openFile"],
    filters: [{ name: "Google client file", extensions: ["json"] }]
  });
  if (res.canceled || !res.filePaths[0]) return null;
  let parsed;
  try { parsed = JSON.parse(fs.readFileSync(res.filePaths[0], "utf8")); } catch (e) { parsed = null; }
  const c = parsed && (parsed.installed || parsed.web);
  if (!c || !/\.apps\.googleusercontent\.com$/.test(c.client_id || "") || !c.client_secret) {
    push({ status: "needs-client", message: "That file isn't a Google client file. Pick the client_secret_….json you downloaded for \"Up next desktop\"." });
    return null;
  }
  if (!parsed.installed) {
    push({ status: "needs-client", message: "That's a web client file. Up next needs the \"Desktop app\" client file." });
    return null;
  }
  const client = { id: c.client_id, secret: c.client_secret };
  writeSecret("client.bin", client);
  return client;
}

function forgetClient() {
  removeFile("client.bin");
  removeFile("token.bin");
  access = { token: null, exp: 0 };
  clearInterval(refreshTimer);
  push({ status: "needs-client", events: null, updatedAt: null, message: "" });
}

// ---------- sign-in: system browser + loopback (Google's recommended flow for desktop apps) ----------
const b64url = buf => buf.toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");

function donePage(ok, text) {
  return `<!doctype html><meta charset="utf-8"><title>Up next</title>
<body style="margin:0;display:grid;place-items:center;height:100vh;background:#ffd9cc;font:18px/1.5 system-ui,sans-serif;color:#2a2333">
<div style="background:#fff;border-radius:20px;padding:28px 32px;max-width:420px;text-align:center;box-shadow:0 6px 0 rgba(42,35,51,.1)">
<div style="font-size:44px">${ok ? "🎉" : "😕"}</div><h1 style="margin:8px 0 4px;font-size:24px">${ok ? "You're signed in" : "Sign-in didn't finish"}</h1>
<p style="margin:0;color:#6f6579">${text}</p></div></body>`;
}

async function signIn() {
  if (cancelSignIn) cancelSignIn();
  let client = loadClient();
  if (!client) client = await pickClient();
  if (!client) { if (view.status !== "needs-client") push({ status: "needs-client", message: "" }); return; }

  const verifier = b64url(crypto.randomBytes(48));
  const challenge = b64url(crypto.createHash("sha256").update(verifier).digest());
  const state = b64url(crypto.randomBytes(16));

  const server = http.createServer();
  await new Promise(r => server.listen(0, "127.0.0.1", r));
  const redirectUri = `http://127.0.0.1:${server.address().port}`;

  const code = await new Promise(resolve => {
    const timer = setTimeout(() => finish(null), SIGN_IN_TIMEOUT_MS);
    function finish(value) { clearTimeout(timer); cancelSignIn = null; server.close(); resolve(value); }
    cancelSignIn = () => finish(null);
    server.on("request", (req, res) => {
      const u = new URL(req.url, redirectUri);
      if (u.pathname !== "/") { res.writeHead(404); res.end(); return; }
      const ok = u.searchParams.get("state") === state && u.searchParams.get("code");
      res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
      res.end(ok ? donePage(true, "You can close this tab and go back to Up next.")
                 : donePage(false, "Go back to Up next and try again."));
      finish(ok ? u.searchParams.get("code") : null);
    });
    const q = new URLSearchParams({
      client_id: client.id, redirect_uri: redirectUri, response_type: "code", scope: SCOPE,
      code_challenge: challenge, code_challenge_method: "S256", access_type: "offline", prompt: "consent", state
    });
    push({ status: "signing-in", message: "" });
    shell.openExternal(`https://accounts.google.com/o/oauth2/v2/auth?${q}`);
  });

  if (!code) { push({ status: view.events ? "signed-out-cached" : "signed-out", message: "Sign-in was cancelled or timed out." }); return; }

  try {
    const r = await fetch("https://oauth2.googleapis.com/token", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        code, client_id: client.id, client_secret: client.secret, code_verifier: verifier,
        grant_type: "authorization_code", redirect_uri: redirectUri
      })
    });
    const t = await r.json();
    if (!r.ok || !t.refresh_token) throw new Error(t.error_description || t.error || `HTTP ${r.status}`);
    if (!String(t.scope || "").includes("calendar")) throw new Error("Calendar access wasn't allowed. Sign in again and tick the calendar box.");
    writeSecret("token.bin", { refresh: t.refresh_token });
    access = { token: t.access_token, exp: Date.now() + (t.expires_in || 3600) * 1000 };
    startRefreshing();
  } catch (e) {
    push({ status: "signed-out", message: `Google sign-in failed: ${e.message}` });
  }
}

async function accessToken() {
  if (access.token && Date.now() < access.exp - 60000) return access.token;
  const client = loadClient(), tok = readSecret("token.bin");
  if (!client || !tok) return null;
  const r = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ client_id: client.id, client_secret: client.secret, refresh_token: tok.refresh, grant_type: "refresh_token" })
  });
  const t = await r.json().catch(() => ({}));
  if (r.status === 400 || r.status === 401) {
    // invalid_grant: access was revoked, or the 7-day limit of Google's Testing mode ran out.
    removeFile("token.bin");
    access = { token: null, exp: 0 };
    const err = new Error("signed-out"); err.signedOut = true; err.reason = t.error; throw err;
  }
  if (!r.ok) throw new Error(t.error_description || `HTTP ${r.status}`);
  access = { token: t.access_token, exp: Date.now() + (t.expires_in || 3600) * 1000 };
  return access.token;
}

async function signOut() {
  const tok = readSecret("token.bin");
  if (tok) fetch(`https://oauth2.googleapis.com/revoke?token=${encodeURIComponent(tok.refresh)}`, { method: "POST" }).catch(() => {});
  removeFile("token.bin");
  removeFile("events.json");
  access = { token: null, exp: 0 };
  clearInterval(refreshTimer);
  push({ status: "signed-out", events: null, updatedAt: null, message: "" });
}

// ---------- calendar ----------
let busy = false;
async function refresh(manual) {
  if (busy) return;
  busy = true;
  try {
    const token = await accessToken();
    if (!token) { push({ status: view.events ? "signed-out-cached" : "signed-out" }); return; }
    const now = new Date();
    const end = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 31);
    let items = [], pageToken = "";
    for (let i = 0; i < 5; i++) {
      const q = new URLSearchParams({ timeMin: now.toISOString(), timeMax: end.toISOString(), singleEvents: "true", orderBy: "startTime", maxResults: "250" });
      if (pageToken) q.set("pageToken", pageToken);
      const r = await fetch(`${API}?${q}`, { headers: { Authorization: `Bearer ${token}` } });
      if (r.status === 401) { access = { token: null, exp: 0 }; throw new Error("Google needs you to sign in again."); }
      if (!r.ok) {
        const body = await r.json().catch(() => ({}));
        throw new Error((body.error && body.error.message) || `Google answered ${r.status}`);
      }
      const data = await r.json();
      items = items.concat(data.items || []);
      pageToken = data.nextPageToken;
      if (!pageToken) break;
    }
    const events = items.filter(e => e && e.status !== "cancelled" && e.start).map(e => ({
      title: e.summary || "(No title)",
      start: e.start.dateTime || e.start.date,
      end: (e.end && (e.end.dateTime || e.end.date)) || null,
      allDay: !e.start.dateTime
    }));
    const updatedAt = Date.now();
    writeJson("events.json", { events, updatedAt });
    push({ status: "ready", events, updatedAt, message: "" });
  } catch (e) {
    if (e.signedOut) {
      const why = e.reason === "invalid_grant"
        ? "Google ended the sign-in (while the app is in Testing mode Google does this every 7 days). Sign in again to keep going."
        : "Your Google sign-in ended. Sign in again to keep going.";
      push({ status: view.events ? "signed-out-cached" : "signed-out", message: why });
      clearInterval(refreshTimer);
    } else {
      push({ status: view.events ? "ready" : "error", message: view.events ? "Couldn't refresh just now. Showing the last list." : `Couldn't load your calendar: ${e.message}` });
    }
  } finally {
    busy = false;
  }
}

function startRefreshing() {
  clearInterval(refreshTimer);
  refresh();
  refreshTimer = setInterval(refresh, REFRESH_MS);
}

// ---------- IPC from the widget ----------
ipcMain.handle("get-state", () => view);
ipcMain.on("sign-in", () => signIn());
ipcMain.on("pick-client", async () => { if (await pickClient()) signIn(); });
ipcMain.on("cancel-sign-in", () => { if (cancelSignIn) cancelSignIn(); });
ipcMain.on("refresh", () => refresh(true));
ipcMain.on("hide", () => win && win.hide());
ipcMain.on("menu", () => { if (win) buildMenu().popup({ window: win }); });
ipcMain.on("open-help", () => shell.openExternal("https://github.com/tohfa101/up-next#desktop-widget"));

// ---------- app lifecycle ----------
if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on("second-instance", () => { if (win) { win.show(); win.focus(); } });
  app.setAppUserModelId("io.github.tohfa101.upnext");

  app.whenReady().then(() => {
    const cached = readJson("events.json", null);
    if (cached && Array.isArray(cached.events)) Object.assign(view, { events: cached.events, updatedAt: cached.updatedAt });

    if (!loadClient()) view.status = "needs-client";
    else if (!readSecret("token.bin")) view.status = view.events ? "signed-out-cached" : "signed-out";
    else view.status = view.events ? "ready" : "loading";

    createWindow();
    createTray();
    if (view.status === "ready" || view.status === "loading") startRefreshing();

    // Refresh when the computer wakes up.
    require("electron").powerMonitor.on("resume", () => setTimeout(() => refresh(), 5000));
  });

  app.on("window-all-closed", e => e.preventDefault());
}
