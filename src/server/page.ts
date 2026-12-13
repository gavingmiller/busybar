/**
 * The control page served at `/`. Self-contained (inline CSS + JS, no
 * external assets) so it works inside Pantheon's embedded view and in a
 * plain browser alike.
 *
 * Theming: Light / Dark / System three-way toggle, default System, stored in
 * localStorage. Inside Pantheon (UA carries `Pantheon/<version>`) the toggle
 * is hidden and the page follows `prefers-color-scheme` live, per Pantheon's
 * embedding contract.
 */
/** How often the page re-reads the app list, ms: Shuffle changes the bar behind its back. */
export const PAGE_POLL_MS = 10_000;

/**
 * "in 1 hr 10 min" until `targetIso`, from `nowMs`. Written in ES5 style
 * because its source is shipped verbatim into the page script below.
 */
export function relativeUntil(targetIso: string, nowMs: number): string {
  if (!targetIso) return "";
  var target = Date.parse(targetIso);
  if (isNaN(target)) return "";
  var minutes = Math.round((target - nowMs) / 60000);
  if (target - nowMs < 0) return "any moment now";
  if (minutes < 1) return "in under a minute";
  var hours = Math.floor(minutes / 60);
  var rest = minutes % 60;
  var parts = [];
  if (hours > 0) parts.push(hours + " hr");
  if (rest > 0) parts.push(rest + " min");
  return "in " + parts.join(" ");
}

export const CONTROL_PAGE_HTML = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>BUSY Bar</title>
<style>
  :root {
    --bg: #f8fafc;
    --panel: #ffffff;
    --text: #0f172a;
    --muted: #64748b;
    --border: #e2e8f0;
    --accent: #2563eb;
    --accent-text: #ffffff;
    --on: #16a34a;
    --off: #94a3b8;
    --error: #dc2626;
  }
  :root[data-theme="dark"] {
    --bg: #0f172a;
    --panel: #1e293b;
    --text: #f1f5f9;
    --muted: #94a3b8;
    --border: #334155;
    --accent: #3b82f6;
    --on: #22c55e;
    --off: #475569;
    --error: #f87171;
  }
  * { box-sizing: border-box; }
  html, body { margin: 0; min-height: 100%; }
  body {
    background: var(--bg);
    color: var(--text);
    font: 16px/1.5 -apple-system, BlinkMacSystemFont, "Segoe UI", Helvetica, Arial, sans-serif;
    padding: 24px 16px;
  }
  main { max-width: 520px; margin: 0 auto; }
  h1 { font-size: 24px; margin: 0 0 16px; }
  .card {
    background: var(--panel);
    border: 1px solid var(--border);
    border-radius: 12px;
    padding: 4px 20px;
    margin-bottom: 16px;
  }
  .row { display: flex; align-items: center; justify-content: space-between; gap: 16px; padding: 14px 0; }
  .row + .row { border-top: 1px solid var(--border); }
  .label { font-size: 18px; font-weight: 600; }
  .kind { color: var(--muted); font-size: 13px; font-weight: 400; margin-left: 8px; }
  .note { color: var(--muted); font-size: 14px; margin: 0 0 16px; }
  .seg { display: inline-flex; border: 1px solid var(--border); border-radius: 8px; overflow: hidden; }
  .seg button {
    font: inherit; font-size: 16px; padding: 8px 16px; border: 0; cursor: pointer;
    background: transparent; color: var(--text);
  }
  .seg button + button { border-left: 1px solid var(--border); }
  .seg button[aria-pressed="true"] { background: var(--accent); color: var(--accent-text); }
  .seg button:disabled { cursor: progress; opacity: .7; }
  .seg button.unavailable:disabled { cursor: not-allowed; opacity: .45; }
  .actions { display: flex; flex-wrap: nowrap; flex-shrink: 0; gap: 8px; }
  #shuffle .row { flex-wrap: wrap; }
  #shuffle .label { flex: 1 1 160px; min-width: 0; }
  .status { margin: 0 0 16px; font-size: 14px; min-height: 1.5em; }
  .status.busy { animation: busy-pulse 1.3s ease-in-out infinite; color: var(--muted); }
  .status.error { color: var(--error); }
  #offline { text-align: center; padding: 40px 24px; }
  #offline h2 { margin: 18px 0 8px; font-size: 21px; }
  #offline p { max-width: 340px; margin: 0 auto 22px; }
  #offline svg { color: var(--muted); }
  #retry { font: inherit; font-weight: 600; color: white; background: #2563eb; border: 0; border-radius: 9px; padding: 10px 20px; cursor: pointer; }
  #retry:disabled { cursor: progress; }
  #offline .status { margin: 12px 0 0; color: var(--muted); }
  .dot { display: inline-block; width: 10px; height: 10px; border-radius: 50%; background: var(--off); margin-right: 8px; vertical-align: middle; }
  .dot.on { background: var(--on); }
  .theme { display: flex; justify-content: flex-end; }
  .theme[hidden] { display: none !important; }
  .theme .seg button { font-size: 14px; padding: 6px 12px; }
  @keyframes busy-pulse { 0%, 100% { opacity: 1; } 50% { opacity: .35; } }
  @media (prefers-reduced-motion: reduce) { .status.busy { animation: none; } }
</style>
</head>
<body>
<main>
  <h1>BUSY Bar</h1>
  <section class="card" id="offline" hidden aria-labelledby="offline-title">
    <svg width="88" height="36" viewBox="0 0 88 36" fill="none" stroke="currentColor" stroke-width="2.5" aria-hidden="true">
      <rect x="2" y="3" width="84" height="30" rx="8"/>
      <path stroke-linecap="round" stroke-dasharray="1 6" d="M16 18h56"/>
    </svg>
    <h2 id="offline-title">BUSY Bar disconnected</h2>
    <p class="note">Check the USB cable and make sure the bar is powered on. Controls will return automatically when it reconnects.</p>
    <button id="retry" type="button">Retry now</button>
    <div id="retry-status" class="status" role="status"></div>
  </section>
  <p class="note" id="help" hidden>One app shows at a time. This is the last command sent from here; once a minute the server checks the bar's boot time and puts the app back if the bar has rebooted.</p>
  <div class="status" id="status" aria-live="polite"></div>

  <section class="card" id="shuffle" hidden></section>
  <section class="card" id="apps" hidden></section>

  <div class="theme" id="theme">
    <div class="seg" role="group" aria-label="Theme">
      <button type="button" data-theme="light">Light</button>
      <button type="button" data-theme="dark">Dark</button>
      <button type="button" data-theme="system">System</button>
    </div>
  </div>
</main>

<script>
(function () {
  var root = document.documentElement;
  var framed = /\\bPantheon\\//.test(navigator.userAgent);
  var media = window.matchMedia('(prefers-color-scheme: dark)');
  var KEY = 'busybar-theme';

  function stored() {
    if (framed) return 'system';
    try { return localStorage.getItem(KEY) || 'system'; } catch (e) { return 'system'; }
  }
  function apply(pref) {
    var dark = pref === 'dark' || (pref === 'system' && media.matches);
    root.setAttribute('data-theme', dark ? 'dark' : 'light');
    var buttons = document.querySelectorAll('#theme button');
    for (var i = 0; i < buttons.length; i++) {
      buttons[i].setAttribute('aria-pressed', String(buttons[i].getAttribute('data-theme') === pref));
    }
  }
  apply(stored());
  media.addEventListener('change', function () { if (stored() === 'system') apply('system'); });
  var themeEl = document.getElementById('theme');
  if (framed) {
    themeEl.hidden = true;
  } else {
    themeEl.addEventListener('click', function (e) {
      var pref = e.target && e.target.getAttribute && e.target.getAttribute('data-theme');
      if (!pref) return;
      try { localStorage.setItem(KEY, pref); } catch (err) {}
      apply(pref);
    });
  }

  var appsEl = document.getElementById('apps');
  var shuffleEl = document.getElementById('shuffle');
  var statusEl = document.getElementById('status');
  var offline = document.getElementById('offline');
  var help = document.getElementById('help');
  var retry = document.getElementById('retry');
  var retryStatus = document.getElementById('retry-status');
  retry.onclick = function () { load(false); };

  ${relativeUntil.toString()}
  function fmt(iso) {
    if (!iso) return '';
    var d = new Date(iso);
    // America/Regina, not Edmonton: Alberta is permanent UTC-6 since
    // 2026-11-01 (tzdata 2026f) but Electron's bundled ICU still has
    // Edmonton falling back to UTC-7, which showed an hour early inside
    // Pantheon. Regina is fixed UTC-6, the same zone the bar itself runs on.
    return d.toLocaleString('en-CA', { timeZone: 'America/Regina', month: 'short', day: '2-digit', year: 'numeric', hour: 'numeric', minute: '2-digit' });
  }
  function renderShuffle(data) {
    shuffleEl.textContent = '';
    var on = !!(data.shuffle && data.shuffle.on);
    var row = document.createElement('div');
    row.className = 'row';
    var label = document.createElement('div');
    label.className = 'label';
    var dot = document.createElement('span');
    dot.className = 'dot' + (on ? ' on' : '');
    label.appendChild(dot);
    label.appendChild(document.createTextNode('Shuffle'));
    var note = document.createElement('span');
    note.className = 'kind';
    note.textContent = on && data.shuffle.nextChangeAt ? 'next change ' + relativeUntil(data.shuffle.nextChangeAt, Date.now()) : 'a different app every hour';
    label.appendChild(note);
    var seg = document.createElement('div');
    seg.className = 'seg';
    seg.setAttribute('role', 'group');
    seg.setAttribute('aria-label', 'Shuffle');
    ['On', 'Off'].forEach(function (text) {
      var b = document.createElement('button');
      b.type = 'button';
      b.textContent = text;
      var want = text === 'On';
      b.setAttribute('aria-pressed', String(on === want));
      b.addEventListener('click', function () { sendShuffle(want); });
      seg.appendChild(b);
    });
    // Shuffle Now: deal the next card at once (Gavin 2026-11-16). Shown
    // always so it is findable, usable only while Shuffle is on.
    shuffleOn = on;
    var nowSeg = document.createElement('div');
    nowSeg.className = 'seg';
    var now = document.createElement('button');
    now.type = 'button';
    now.textContent = 'Shuffle Now';
    now.setAttribute('data-needs-shuffle', 'true');
    now.title = on ? 'Show the next app now; the hour restarts' : 'Turn Shuffle on first';
    now.disabled = !on;
    if (!on) now.className = 'unavailable';
    now.addEventListener('click', function () { shuffleNow(); });
    nowSeg.appendChild(now);
    var actions = document.createElement('div');
    actions.className = 'actions';
    actions.appendChild(nowSeg);
    actions.appendChild(seg);
    row.appendChild(label);
    row.appendChild(actions);
    shuffleEl.appendChild(row);
  }
  function render(data) {
    inflight = false;
    offline.hidden = true;
    help.hidden = statusEl.hidden = shuffleEl.hidden = appsEl.hidden = false;
    renderShuffle(data);
    appsEl.textContent = '';
    var active = null;
    data.apps.forEach(function (app) {
      if (app.state === 'on') active = app;
      var row = document.createElement('div');
      row.className = 'row';
      var label = document.createElement('div');
      label.className = 'label';
      var dot = document.createElement('span');
      dot.className = 'dot' + (app.state === 'on' ? ' on' : '');
      label.appendChild(dot);
      label.appendChild(document.createTextNode(app.name));
      if (app.kind === 'js') {
        var kind = document.createElement('span');
        kind.className = 'kind';
        kind.textContent = 'JS app';
        label.appendChild(kind);
      }
      var seg = document.createElement('div');
      seg.className = 'seg';
      seg.setAttribute('role', 'group');
      seg.setAttribute('aria-label', app.name);
      ['On', 'Off'].forEach(function (text) {
        var b = document.createElement('button');
        b.type = 'button';
        b.textContent = text;
        var on = text === 'On';
        b.setAttribute('aria-pressed', String(app.state === (on ? 'on' : 'off')));
        b.setAttribute('data-app', app.id);
        b.setAttribute('data-on', String(on));
        b.addEventListener('click', function () { send(app, on); });
        seg.appendChild(b);
      });
      row.appendChild(label);
      row.appendChild(seg);
      appsEl.appendChild(row);
    });
    statusEl.className = 'status';
    if (!data.changedAt) statusEl.textContent = 'No command sent yet.';
    else if (active) statusEl.textContent = active.name + ' turned on ' + fmt(data.changedAt);
    else statusEl.textContent = 'Turned off ' + fmt(data.changedAt);
  }
  var inflight = false;
  var shuffleOn = false;
  function setBusy(text) {
    inflight = true;
    var buttons = document.querySelectorAll('#apps button, #shuffle button');
    for (var i = 0; i < buttons.length; i++) buttons[i].disabled = true;
    statusEl.className = 'status busy';
    statusEl.textContent = text;
  }
  function setError(text) {
    inflight = false;
    var buttons = document.querySelectorAll('#apps button, #shuffle button');
    for (var i = 0; i < buttons.length; i++) {
      buttons[i].disabled = !shuffleOn && buttons[i].hasAttribute('data-needs-shuffle');
    }
    statusEl.className = 'status error';
    statusEl.textContent = text;
  }
  // The bar could not be read (unplugged, rebooting for a firmware update,
  // Wi-Fi gone): whatever this page last drew is stale, so nothing may claim
  // to be on. Dots go grey, no toggle stays pressed, and the banner says why.
  // Gavin 2026-11-13: the bar rebooted for 1.4.1 and Pantheon kept showing
  // Fog Canyon on for hours.
  function markUnreachable() {
    inflight = false;
    help.hidden = statusEl.hidden = shuffleEl.hidden = appsEl.hidden = true;
    offline.hidden = false;
    retryStatus.className = 'status';
    retryStatus.textContent = 'Checking every ${PAGE_POLL_MS / 1000} seconds';
    var dots = document.querySelectorAll('#apps .dot, #shuffle .dot');
    for (var i = 0; i < dots.length; i++) dots[i].classList.remove('on');
    var buttons = document.querySelectorAll('#apps button, #shuffle button');
    for (var j = 0; j < buttons.length; j++) buttons[j].setAttribute('aria-pressed', 'false');
  }

  function send(app, on) {
    setBusy(on ? 'Starting ' + app.name + ' on the bar\\u2026' : 'Stopping ' + app.name + '\\u2026');
    fetch('/api/apps/' + encodeURIComponent(app.id), { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ on: on }) })
      .then(function (r) { return r.json().then(function (b) { return { ok: r.ok, body: b }; }); })
      .then(function (r) {
        if (!r.ok) throw new Error(r.body && r.body.error ? r.body.error : 'Request failed');
        render(r.body);
      })
      .catch(function (err) { setError('Failed: ' + err.message); });
  }

  function sendShuffle(on) {
    setBusy(on ? 'Starting the shuffle\\u2026' : 'Stopping the shuffle\\u2026');
    fetch('/api/shuffle', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ on: on }) })
      .then(function (r) { return r.json().then(function (b) { return { ok: r.ok, body: b }; }); })
      .then(function (r) {
        if (!r.ok) throw new Error(r.body && r.body.error ? r.body.error : 'Request failed');
        render(r.body);
      })
      .catch(function (err) { setError('Failed: ' + err.message); });
  }

  function shuffleNow() {
    setBusy('Dealing the next app\\u2026');
    fetch('/api/shuffle/next', { method: 'POST' })
      .then(function (r) { return r.json().then(function (b) { return { ok: r.ok, body: b }; }); })
      .then(function (r) {
        if (!r.ok) throw new Error(r.body && r.body.error ? r.body.error : 'Request failed');
        render(r.body);
      })
      .catch(function (err) { setError('Failed: ' + err.message); });
  }

  // Shuffle (and anything else) changes the bar behind the page's back, and
  // Pantheon keeps this tab open for hours: re-read the list on a timer and
  // whenever the tab comes back into view. A quiet poll never disturbs a
  // command in flight, but a failed one is never swallowed: the page marks
  // the bar unreachable rather than keep showing the last known state.
  var reading = false;
  function load(quiet) {
    if (reading || inflight) return;
    reading = retry.disabled = true;
    if (!offline.hidden) {
      retryStatus.className = 'status busy';
      retryStatus.textContent = 'Checking connection…';
    } else if (!quiet) setBusy('Connecting to BUSY Bar…');
    fetch('/api/apps', { signal: AbortSignal.timeout(5000) })
      .then(function (r) { return r.json().then(function (b) { return { ok: r.ok, body: b }; }); })
      .then(function (r) {
        if (!r.ok) throw new Error(r.body && r.body.error ? r.body.error : 'Request failed');
        if (quiet && inflight) return;
        render(r.body);
      })
      .catch(function () { if (quiet && inflight) return; markUnreachable(); })
      .finally(function () { reading = retry.disabled = false; });
  }
  load(false);
  setInterval(function () { if (!document.hidden) load(true); }, ${PAGE_POLL_MS});
  document.addEventListener('visibilitychange', function () { if (!document.hidden) load(true); });
})();
</script>
</body>
</html>
`;
