"use strict";
{
  const $ = id => document.getElementById(id);
  const DAYS = { day: 1, week: 7, month: 30 };
  let range = "week", state = { status: "loading", events: null };
  try { const r = localStorage.getItem("range"); if (DAYS[r]) range = r; } catch (e) {}

  const pad = n => String(n).padStart(2, "0");
  const parseDay = s => { const [y, m, d] = s.split("-").map(Number); return new Date(y, m - 1, d); };
  const sod = d => new Date(d.getFullYear(), d.getMonth(), d.getDate());
  const addDays = (d, n) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
  const fTime = new Intl.DateTimeFormat(undefined, { hour: "numeric", minute: "2-digit" });
  const fDay = new Intl.DateTimeFormat(undefined, { weekday: "long", day: "numeric", month: "short" });
  const esc = s => String(s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

  function norm(list) {
    return (list || []).map(e => {
      const s = e.allDay ? parseDay(e.start) : new Date(e.start);
      let en;
      if (e.allDay) en = e.end ? parseDay(e.end) : addDays(s, 1);
      else en = e.end ? new Date(e.end) : s;
      return { title: e.title, s: +s, en: +en, allDay: e.allDay };
    }).sort((a, b) => a.s - b.s);
  }
  let events = [];
  const upcoming = days => {
    const now = Date.now(), lim = +addDays(sod(new Date()), days);
    return events.filter(e => e.en > now && e.s < lim);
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

  const G = '<svg viewBox="0 0 48 48" aria-hidden="true"><path fill="#EA4335" d="M24 9.5c3.5 0 6.6 1.2 9.1 3.6l6.8-6.8C35.8 2.4 30.3 0 24 0 14.6 0 6.6 5.4 2.7 13.2l7.9 6.2C12.5 13.6 17.8 9.5 24 9.5z"/><path fill="#4285F4" d="M46.1 24.5c0-1.6-.1-3.1-.4-4.5H24v9h12.4c-.5 2.9-2.2 5.3-4.6 7l7.4 5.7c4.3-4 6.9-9.9 6.9-17.2z"/><path fill="#FBBC05" d="M10.6 28.6c-.5-1.4-.8-3-.8-4.6s.3-3.2.8-4.6l-7.9-6.2C1 16.6 0 20.2 0 24s1 7.4 2.7 10.8l7.9-6.2z"/><path fill="#34A853" d="M24 48c6.5 0 11.9-2.1 15.9-5.8l-7.4-5.7c-2.1 1.4-4.8 2.3-8.5 2.3-6.2 0-11.5-4.1-13.4-9.9l-7.9 6.2C6.6 42.6 14.6 48 24 48z"/></svg>';

  function setNext({ mo = "", dd = "", wd = "", lab = "Next up", title = "", meta = "", big = "", bigNow = false, actions = "" }) {
    $("n-mo").textContent = mo; $("n-dd").textContent = dd; $("n-wd").textContent = wd;
    $("n-lab").textContent = lab; $("n-title").textContent = title; $("n-meta").textContent = meta;
    const b = $("n-big"); b.hidden = !big; b.textContent = big; b.className = "big" + (bigNow ? " now" : "");
    $("n-actions").innerHTML = actions;
    const a = $("n-actions");
    a.querySelectorAll("[data-act]").forEach(el => el.addEventListener("click", () => {
      const act = el.dataset.act;
      if (act === "signin") window.upnext.signIn();
      if (act === "pick") window.upnext.pickClient();
      if (act === "cancel") window.upnext.cancelSignIn();
      if (act === "help") window.upnext.help();
    }));
  }
  function note(text) { const n = $("note"); n.hidden = !text; n.textContent = text || ""; }

  function render() {
    document.querySelectorAll(".seg button").forEach(b => b.setAttribute("aria-pressed", String(b.dataset.r === range)));
    const st = state.status;
    const dot = $("dot");
    dot.className = "dot" + (st === "ready" ? " on" : st === "signed-out-cached" || st === "error" ? " warn" : "");
    dot.title = st === "ready" ? "Connected to Google Calendar" : st === "signed-out-cached" ? "Signed out: showing your last list" : "";
    $("b-refresh").hidden = !(st === "ready" || st === "error");
    note(state.message);

    if (st === "needs-client") {
      setNext({ mo: "Setup", dd: "🗝", lab: "One-time setup", title: "Choose your Google client file",
        meta: "The client_secret_….json you downloaded for \"Up next desktop\". It stays on this PC.",
        actions: '<button class="btn" data-act="pick">Choose file…</button><button class="btn ghost" data-act="help">How?</button>' });
      return clearList();
    }
    if (st === "signing-in") {
      setNext({ mo: "Hello", dd: "👋", lab: "Almost there", title: "Finish signing in in your browser",
        meta: "A Google page just opened. Choose your account and allow calendar access.",
        actions: '<button class="btn ghost" data-act="cancel">Cancel</button>' });
      return clearList();
    }
    if (st === "signed-out" || (st === "loading" && !state.events)) {
      if (st === "loading") { setNext({ mo: "", dd: "·", title: "Loading your calendar…" }); return clearList(); }
      setNext({ mo: "Hello", dd: "👋", lab: "Welcome", title: "Connect your Google Calendar",
        meta: "Read-only. Opens your browser once, then stays signed in.",
        actions: `<button class="btn g" data-act="signin">${G}<span>Sign in with Google</span></button>` });
      return clearList();
    }
    if (st === "error" && !state.events) {
      setNext({ mo: "Oops", dd: "☁", lab: "Can't reach Google", title: "Calendar didn't load", meta: "Check your connection. It will retry automatically." });
      return clearList();
    }

    events = norm(state.events);
    for (const r in DAYS) $("c-" + r).textContent = upcoming(DAYS[r]).length;
    const now = Date.now(), nx = upcoming(30)[0];
    const reconnect = st === "signed-out-cached" ? `<button class="btn g" data-act="signin">${G}<span>Sign in again</span></button>` : "";
    if (nx) {
      const d = new Date(nx.s), live = nx.s <= now;
      setNext({
        mo: d.toLocaleDateString(undefined, { month: "short" }), dd: String(d.getDate()),
        wd: d.toLocaleDateString(undefined, { weekday: "short" }),
        lab: live ? "Happening now" : "Next up", title: nx.title,
        meta: `${dayLabel(d)} · ${nx.allDay ? "all day" : fTime.format(d)}`,
        big: live ? "Right now" : rel(nx.s - now), bigNow: live, actions: reconnect
      });
    } else {
      setNext({ mo: "Free", dd: "☀", title: "Nothing in the next 30 days", meta: "Enjoy the quiet", actions: reconnect });
    }

    const groups = [];
    for (const e of upcoming(DAYS[range])) {
      const k = +sod(new Date(Math.max(e.s, now)));
      let g = groups.find(x => x.k === k);
      if (!g) groups.push(g = { k, items: [] });
      g.items.push(e);
    }
    const label = { day: "left today", week: "in the next 7 days", month: "in the next 30 days" }[range];
    $("list").innerHTML = groups.length ? groups.map(g => `<section class="day"><h2>${esc(dayLabel(new Date(g.k)))}<span>${g.items.length}</span></h2>${
      g.items.map(e => {
        const live = e.s <= now;
        const when = e.allDay ? "All day" : fTime.format(new Date(e.s));
        return `<div class="row${live ? " now" : ""}"><div class="when">${esc(when)}</div><div class="what">${esc(e.title)}${live ? '<span class="tag">now</span>' : ""}</div></div>`;
      }).join("")}</section>`).join("")
      : `<div class="empty"><div class="em">All clear</div>Nothing ${label}.</div>`;
    $("fresh").textContent = state.updatedAt ? `Updated ${fTime.format(new Date(state.updatedAt))} · refreshes every 5 min` : "";
  }
  function clearList() {
    $("list").innerHTML = "";
    $("fresh").textContent = "";
    for (const r in DAYS) $("c-" + r).textContent = "·";
  }

  document.querySelectorAll(".seg button").forEach(b => b.addEventListener("click", () => {
    range = b.dataset.r; try { localStorage.setItem("range", range); } catch (e) {} render();
  }));
  $("b-refresh").addEventListener("click", () => {
    const b = $("b-refresh"); b.classList.add("spin"); setTimeout(() => b.classList.remove("spin"), 1200);
    window.upnext.refresh();
  });
  $("b-menu").addEventListener("click", () => window.upnext.menu());
  $("b-hide").addEventListener("click", () => window.upnext.hide());

  window.upnext.onState(s => { state = s; render(); });
  window.upnext.getState().then(s => { state = s; render(); });
  setInterval(render, 30000);
}
