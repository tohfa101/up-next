(() => {
  "use strict";

  const CLIENT_ID = (window.UPNEXT_CONFIG && window.UPNEXT_CONFIG.clientId) || "";
  const CONFIGURED = /\.apps\.googleusercontent\.com$/.test(CLIENT_ID) && !CLIENT_ID.startsWith("YOUR_");
  const SCOPE = "https://www.googleapis.com/auth/calendar.events.readonly";
  const API = "https://www.googleapis.com/calendar/v3/calendars/primary/events";
  const REFRESH_MS = 5 * 60 * 1000;
  const DAYS = { day: 1, week: 7, month: 30 };
  const K = { range: "upnext-range", token: "upnext-token", events: "upnext-events" };

  const $ = id => document.getElementById(id);
  const store = {
    get(k) { try { return JSON.parse(localStorage.getItem(k)); } catch (e) { return null; } },
    set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} },
    del(k) { try { localStorage.removeItem(k); } catch (e) {} }
  };

  let range = store.get(K.range) || "week";
  if (!DAYS[range]) range = "week";
  let token = null, tokenExp = 0, tokenClient = null;
  let events = null, updatedAt = null, pollTimer = null, loading = false;

  // ---------- dates ----------
  const pad = n => String(n).padStart(2, "0");
  const parseDay = s => { const [y, m, d] = s.split("-").map(Number); return new Date(y, m - 1, d); };
  const sod = d => new Date(d.getFullYear(), d.getMonth(), d.getDate());
  const addDays = (d, n) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
  const fTime = new Intl.DateTimeFormat(undefined, { hour: "numeric", minute: "2-digit" });
  const fDay = new Intl.DateTimeFormat(undefined, { weekday: "long", day: "numeric", month: "long" });

  function norm(list) {
    return (list || []).filter(e => e && e.status !== "cancelled" && e.start).map(e => {
      const allDay = !e.start.dateTime;
      const s = allDay ? parseDay(e.start.date) : new Date(e.start.dateTime);
      let en;
      if (allDay) en = e.end && e.end.date ? parseDay(e.end.date) : addDays(s, 1);
      else en = e.end && e.end.dateTime ? new Date(e.end.dateTime) : s;
      return { title: e.summary || "(No title)", s: +s, en: +en, allDay };
    }).sort((a, b) => a.s - b.s);
  }
  const upcoming = days => {
    const now = Date.now(), lim = +addDays(sod(new Date()), days);
    return (events || []).filter(e => e.en > now && e.s < lim);
  };
  function rel(ms) {
    const m = Math.max(1, Math.round(ms / 6e4));
    if (m < 60) return `in ${m} min`;
    const h = Math.floor(m / 60);
    if (h < 24) return `in ${h}h ${pad(m % 60)}m`;
    const d = Math.round(h / 24);
    return `in ${d} day${d === 1 ? "" : "s"}`;
  }
  function dayLabel(d) {
    const diff = Math.round((sod(d) - sod(new Date())) / 864e5);
    return diff <= 0 ? "Today" : diff === 1 ? "Tomorrow" : fDay.format(d);
  }
  const esc = s => String(s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

  // ---------- rendering ----------
  function setNext({ mo = "", dd = "", wd = "", lab = "Next up", title = "", meta = "", big = "", bigNow = false, signIn = false }) {
    const n = $("next");
    n.querySelector(".mo").textContent = mo;
    n.querySelector(".dd").textContent = dd;
    n.querySelector(".wd").textContent = wd;
    n.querySelector(".lab").textContent = lab;
    n.querySelector(".title").textContent = title;
    n.querySelector(".meta").textContent = meta;
    const b = n.querySelector(".big");
    b.hidden = !big; b.textContent = big; b.className = "big" + (bigNow ? " now" : "");
    $("signin").hidden = !signIn;
  }

  function render() {
    document.querySelectorAll(".seg button").forEach(b => b.setAttribute("aria-pressed", String(b.dataset.r === range)));
    $("signout").hidden = !token && !events;
    $("refresh").hidden = !token;

    if (!CONFIGURED) {
      setNext({ mo: "Setup", dd: "⚙", lab: "Almost there", title: "Add your Google client ID", meta: "Put it in config.js, then reload. The README walks you through it." });
      $("list").innerHTML = "";
      return;
    }
    if (!events) {
      setNext({ mo: "Hello", dd: "👋", lab: "Welcome", title: "Connect your Google Calendar", meta: "Read-only. Your events stay in this browser.", signIn: true });
      $("list").innerHTML = "";
      for (const r in DAYS) $("c-" + r).textContent = "·";
      $("fresh").textContent = "";
      return;
    }

    for (const r in DAYS) $("c-" + r).textContent = upcoming(DAYS[r]).length;
    const now = Date.now(), nx = upcoming(30)[0];
    if (nx) {
      const d = new Date(nx.s), live = nx.s <= now;
      setNext({
        mo: d.toLocaleDateString(undefined, { month: "short" }),
        dd: String(d.getDate()),
        wd: d.toLocaleDateString(undefined, { weekday: "short" }),
        lab: live ? "Happening now" : "Next up",
        title: nx.title,
        meta: `${dayLabel(d)} · ${nx.allDay ? "all day" : fTime.format(d)}`,
        big: live ? "Right now" : rel(nx.s - now),
        bigNow: live
      });
    } else {
      setNext({ mo: "Free", dd: "☀", lab: "Next up", title: "Nothing in the next 30 days", meta: "Enjoy the quiet" });
    }

    const groups = [];
    for (const e of upcoming(DAYS[range])) {
      const k = +sod(new Date(Math.max(e.s, now)));
      let g = groups.find(x => x.k === k);
      if (!g) groups.push(g = { k, items: [] });
      g.items.push(e);
    }
    const label = { day: "left today", week: "in the next 7 days", month: "in the next 30 days" }[range];
    $("list").innerHTML = groups.length ? groups.map(g => `<section class="day"><h2>${esc(dayLabel(new Date(g.k)))}<span>${g.items.length} thing${g.items.length === 1 ? "" : "s"}</span></h2>${
      g.items.map(e => {
        const live = e.s <= now;
        const when = e.allDay ? "All day" : fTime.format(new Date(e.s));
        return `<div class="row${live ? " now" : ""}"><div class="when">${esc(when)}</div><div class="what">${esc(e.title)}${live ? '<span class="tag">now</span>' : ""}</div></div>`;
      }).join("")}</section>`).join("")
      : `<div class="empty"><div class="em">All clear</div>Nothing ${label}.</div>`;

    $("fresh").textContent = updatedAt ? `Updated ${fTime.format(new Date(updatedAt))}` : "";
  }

  function note(text, btnText, onClick) {
    const n = $("note");
    n.textContent = "";
    if (!text) return;
    const d = document.createElement("div");
    d.className = "msg";
    d.append(text);
    if (btnText) {
      const b = document.createElement("button");
      b.textContent = btnText;
      b.onclick = onClick;
      d.append(document.createElement("br"), b);
    }
    n.append(d);
  }

  // ---------- auth ----------
  function saveToken() { store.set(K.token, { t: token, exp: tokenExp }); }
  function clearToken() { token = null; tokenExp = 0; store.del(K.token); }
  function tokenValid() { return token && Date.now() < tokenExp - 60000; }

  function signIn() {
    if (!tokenClient) { note("Google sign-in is still loading. Try again in a moment."); return; }
    tokenClient.requestAccessToken({ prompt: "" });
  }

  function signOut() {
    if (token && window.google && google.accounts && google.accounts.oauth2) {
      try { google.accounts.oauth2.revoke(token, () => {}); } catch (e) {}
    }
    clearToken();
    events = null; updatedAt = null;
    store.del(K.events);
    clearInterval(pollTimer);
    note("");
    render();
  }

  window.upnextGisReady = () => {
    if (!CONFIGURED) return;
    tokenClient = google.accounts.oauth2.initTokenClient({
      client_id: CLIENT_ID,
      scope: SCOPE,
      callback: resp => {
        if (resp.error) { note(`Google sign-in didn't finish (${resp.error}).`); return; }
        if (!google.accounts.oauth2.hasGrantedAllScopes(resp, SCOPE)) {
          note("Up next needs permission to view your calendar events. Sign in again and tick the calendar box.");
          return;
        }
        token = resp.access_token;
        tokenExp = Date.now() + Number(resp.expires_in || 3600) * 1000;
        saveToken();
        note("");
        load();
      },
      error_callback: err => {
        if (err && err.type === "popup_closed") return;
        if (err && err.type === "popup_failed_to_open") note("Your browser blocked the Google sign-in window. Allow pop-ups for this site and try again.");
        else note("Google sign-in didn't finish. Try again.");
      }
    });
  };

  // ---------- calendar ----------
  async function load() {
    if (loading || !CONFIGURED) return;
    if (!tokenValid()) {
      clearToken();
      if (events) note("Your Google session timed out. Reconnect to keep the list up to date.", "Reconnect", signIn);
      render();
      return;
    }
    loading = true;
    try {
      const timeMin = new Date().toISOString();
      const timeMax = addDays(sod(new Date()), 31).toISOString();
      let all = [], pageToken = "";
      for (let i = 0; i < 5; i++) {
        const q = new URLSearchParams({ timeMin, timeMax, singleEvents: "true", orderBy: "startTime", maxResults: "250" });
        if (pageToken) q.set("pageToken", pageToken);
        const r = await fetch(`${API}?${q}`, { headers: { Authorization: `Bearer ${token}` } });
        if (r.status === 401) {
          clearToken();
          note("Your Google session ended. Reconnect to keep the list up to date.", "Reconnect", signIn);
          return;
        }
        if (!r.ok) {
          let msg = "";
          try { msg = (await r.json()).error.message; } catch (e) {}
          if (r.status === 403) note(`Google refused the request${msg ? `: ${msg}` : "."} Check that the Calendar API is enabled and your account is a test user (see README).`);
          else note(`Couldn't load your calendar (error ${r.status}). Showing the last list.`);
          return;
        }
        const data = await r.json();
        all = all.concat(data.items || []);
        pageToken = data.nextPageToken;
        if (!pageToken) break;
      }
      events = norm(all);
      updatedAt = Date.now();
      store.set(K.events, { events, updatedAt });
      note("");
    } catch (e) {
      note(events ? "You seem to be offline. Showing the last list." : "Couldn't reach Google Calendar. Check your connection.");
    } finally {
      loading = false;
      render();
    }
  }

  function startPolling() {
    clearInterval(pollTimer);
    pollTimer = setInterval(() => { if (document.visibilityState === "visible") load(); }, REFRESH_MS);
  }

  // ---------- wire up ----------
  document.querySelectorAll(".seg button").forEach(b => b.addEventListener("click", () => {
    range = b.dataset.r; store.set(K.range, range); render();
  }));
  $("signin").addEventListener("click", signIn);
  $("signout").addEventListener("click", signOut);
  $("refresh").addEventListener("click", load);
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible" && token && Date.now() - (updatedAt || 0) > 60000) load();
  });

  const saved = store.get(K.token);
  if (saved && saved.t && Date.now() < saved.exp - 60000) { token = saved.t; tokenExp = saved.exp; }
  const cached = store.get(K.events);
  if (cached && Array.isArray(cached.events)) { events = cached.events; updatedAt = cached.updatedAt; }

  render();
  if (token) load();
  else if (events && CONFIGURED) note("Reconnect to Google to refresh your list.", "Reconnect", signIn);
  startPolling();
  setInterval(render, 30000);

  if ("serviceWorker" in navigator && window.isSecureContext) {
    navigator.serviceWorker.register("sw.js").catch(() => {});
  }
})();
