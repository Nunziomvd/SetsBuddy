'use strict';
/* SetsBuddy accounts: the welcome / sign-in screen, the Account tab and the header avatar.
 * Talks to Supabase only through Sync (sync.js). Loaded after app.js and sync.js. */

const GATE_KEY = 'setsbuddy-gate'; // 'skipped' once someone chooses to use the app without an account
const gate = { mode: 'signin', v: {}, err: '', busy: false, sentTo: '', sent: '', forced: false };
let lastIdentity = null;

const gateSkipped = () => { try { return localStorage.getItem(GATE_KEY) === 'skipped'; } catch (e) { return false; } };
const setSkipped = on => { try { on ? localStorage.setItem(GATE_KEY, 'skipped') : localStorage.removeItem(GATE_KEY); } catch (e) { /* private mode */ } };
const firstName = () => (Sync.name || '').split(/\s+/)[0];
const initial = () => ((Sync.name || Sync.user?.email || '?').trim()[0] || '?').toUpperCase();

function shouldGate() {
  if (!Sync.configured || !Sync.ready) return false;
  if (Sync.recovery) return true;
  if (Sync.status === 'offline' || Sync.user) return false;
  return gate.forced || !gateSkipped();
}

/* ---------- welcome / sign-in screen ---------- */
const field = (key, type, label, auto, extra = '') => `
  <label class="gate-field"><span>${label}</span>
    <input data-g="${key}" type="${type}" autocomplete="${auto}" value="${esc(gate.v[key] || '')}" ${extra}>
  </label>`;

function gateHTML() {
  const m = gate.mode;
  const copy = {
    signin: ['Welcome back', 'Sign in to pick up where you left off, on any device.', 'Sign in'],
    signup: ['Create your account', 'Your routines, workouts and progress, synced to every device.', 'Create account'],
    forgot: ['Reset password', "Enter your account email and we'll send you a reset link.", 'Send reset link'],
    recovery: ['Choose a new password', 'Set the password you will use from now on.', 'Save new password'],
    check: ['Check your inbox', '', '']
  }[m];
  let fields = '', links = '';
  if (m === 'signup') fields = field('name', 'text', 'Name', 'name', 'placeholder="What should we call you?" autocapitalize="words"')
    + field('email', 'email', 'Email', 'email', 'inputmode="email" autocapitalize="off"')
    + field('pass', 'password', 'Password', 'new-password', 'placeholder="At least 6 characters"');
  if (m === 'signin') fields = field('email', 'email', 'Email', 'email', 'inputmode="email" autocapitalize="off"')
    + field('pass', 'password', 'Password', 'current-password');
  if (m === 'forgot') fields = field('email', 'email', 'Email', 'email', 'inputmode="email" autocapitalize="off"');
  if (m === 'recovery') fields = field('pass', 'password', 'New password', 'new-password', 'placeholder="At least 6 characters"')
    + field('pass2', 'password', 'Repeat new password', 'new-password');

  if (m === 'signin') links = `<button type="button" class="link" data-act="gateMode" data-m="forgot">Forgot password?</button>
      <p class="gate-switch">New to SetsBuddy? <button type="button" class="link" data-act="gateMode" data-m="signup">Create an account</button></p>`;
  if (m === 'signup') links = `<p class="gate-switch">Already have an account? <button type="button" class="link" data-act="gateMode" data-m="signin">Sign in</button></p>`;
  if (m === 'forgot') links = `<p class="gate-switch"><button type="button" class="link" data-act="gateMode" data-m="signin">Back to sign in</button></p>`;

  const body = m === 'check' ? `
      <h3>${copy[0]}</h3>
      <p class="muted">${gate.sent === 'reset'
        ? `We sent a password reset link to <b>${esc(gate.sentTo)}</b>. Open it on this device to choose a new password.`
        : `We sent a confirmation link to <b>${esc(gate.sentTo)}</b>. Tap it, then come back here and sign in.`}</p>
      <button type="button" class="btn primary big" data-act="gateMode" data-m="signin">Back to sign in</button>
      <p class="muted small" style="margin:12px 0 0">No email after a minute? Check spam, or try again.</p>` : `
      <h3>${copy[0]}</h3>
      <p class="muted small" style="margin:4px 0 16px">${copy[1]}</p>
      ${gate.err ? `<div class="gate-err" role="alert">${esc(gate.err)}</div>` : ''}
      <form id="gateForm" novalidate>
        ${fields}
        <button type="submit" class="btn primary big" ${gate.busy ? 'disabled' : ''}>${gate.busy ? 'One moment…' : copy[2]}</button>
      </form>
      ${links}`;

  return `
    <div class="gate-inner">
      <div class="brand">
        <span class="brand-mark">${ic('dumbbell')}</span>
        <div class="brand-name">SetsBuddy</div>
        <div class="brand-tag">Plan it · Lift it · Track it</div>
      </div>
      <div class="gate-card">${body}</div>
      ${m === 'signin' || m === 'signup' ? `
        <button type="button" class="btn ghost" data-act="gateSkip">Continue without an account</button>
        <p class="muted small gate-note">Without an account your data stays on this device only.</p>` : ''}
      ${m === 'recovery' ? `<button type="button" class="btn ghost" data-act="gateCancelRecovery">Not now</button>` : ''}
    </div>`;
}

function renderGate(force) {
  const el = $('#gate');
  if (!shouldGate()) {
    if (!el.classList.contains('hidden')) { el.classList.add('hidden'); el.innerHTML = ''; document.body.classList.remove('gated'); }
    return;
  }
  if (Sync.recovery && gate.mode !== 'recovery') { gate.mode = 'recovery'; gate.err = ''; force = true; }
  if (!force && !el.classList.contains('hidden') && el.dataset.mode === gate.mode) return;
  el.dataset.mode = gate.mode;
  el.innerHTML = gateHTML();
  el.classList.remove('hidden');
  document.body.classList.add('gated');
}

async function gateSubmit() {
  if (gate.busy) return;
  const v = gate.v, email = (v.email || '').trim(), pass = v.pass || '';
  const need = msg => { gate.err = msg; renderGate(true); };
  if (['signin', 'signup', 'forgot'].includes(gate.mode) && !/^\S+@\S+\.\S+$/.test(email)) return need('Enter a valid email address.');
  if (['signin', 'signup', 'recovery'].includes(gate.mode) && pass.length < 6) return need('Passwords need at least 6 characters.');
  if (gate.mode === 'recovery' && pass !== v.pass2) return need("Those passwords don't match.");

  gate.busy = true; gate.err = ''; renderGate(true);
  try {
    if (gate.mode === 'signin') {
      await Sync.signIn(email, pass);
      afterAuth(`Welcome back${firstName() ? `, ${firstName()}` : ''}`);
    } else if (gate.mode === 'signup') {
      const signedIn = await Sync.signUp((v.name || '').trim(), email, pass);
      if (signedIn) afterAuth(`Welcome${firstName() ? `, ${firstName()}` : ''}! Account created`);
      else { gate.mode = 'check'; gate.sent = 'confirm'; gate.sentTo = email; gate.v.pass = ''; }
    } else if (gate.mode === 'forgot') {
      await Sync.sendReset(email);
      gate.mode = 'check'; gate.sent = 'reset'; gate.sentTo = email;
    } else if (gate.mode === 'recovery') {
      await Sync.setPassword(pass);
      afterAuth('Password updated');
    }
  } catch (e) {
    gate.err = e.message;
  } finally {
    gate.busy = false;
    renderGate(true);
  }
}

function afterAuth(message) {
  gate.v = {}; gate.forced = false; gate.mode = 'signin'; setSkipped(false);
  document.activeElement?.blur();
  toast(message);
}

/* ---------- header avatar ---------- */
function updateAvatar() {
  const b = $('#acctBtn');
  if (!b) return;
  b.classList.toggle('on', !!Sync.user);
  b.innerHTML = Sync.user ? `<span>${esc(initial())}</span>` : ic('user');
  b.setAttribute('aria-label', Sync.user ? `Account: ${Sync.user.email}` : 'Account');
}

/* ---------- sync status card (Account tab) ---------- */
function ago(t) {
  const s = Math.round((Date.now() - t) / 1000);
  if (s < 10) return 'just now';
  if (s < 60) return `${s}s ago`;
  if (s < 3600) return `${Math.round(s / 60)} min ago`;
  return new Date(t).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
}
function syncCardHTML() {
  const st = Sync.status;
  const label = st === 'syncing' ? 'Syncing…' : st === 'error' ? 'Sync problem' : Sync.lastSync ? `Synced ${ago(Sync.lastSync)}` : 'Connected';
  return `
    <div class="card" id="syncCard">
      <div class="between">
        <div><div class="hero-k">Cloud sync</div>
          <div style="margin-top:6px;font-weight:700"><span class="sync-dot ${st}"></span>${label}</div>
          <div class="muted small">Changes sync to every device you sign in on.</div></div>
        <button class="btn small" data-act="syncNow" ${st === 'syncing' ? 'disabled' : ''}>Sync now</button>
      </div>
      ${st === 'error' ? `<p class="small" style="color:var(--danger);margin:10px 0 0">${esc(Sync.error)}</p>` : ''}
    </div>`;
}

/* ---------- Account tab ---------- */
function viewAccount() {
  if (!Sync.configured) return `<section class="empty">${ic('user')}<p>Accounts aren't set up for this copy of SetsBuddy.</p></section>`;
  if (!Sync.ready) return `<section class="empty">${ic('user')}<p>Connecting…</p></section>`;
  if (!Sync.user) return `
    <div class="card today-card">
      <div class="hero-k">${Sync.status === 'offline' ? 'Offline' : 'No account'}</div>
      <div class="hero-t" style="font-size:34px">Keep your gains everywhere</div>
      <div class="hero-s">${Sync.status === 'offline' ? esc(Sync.error)
        : 'Right now your data lives only on this device. Sign in to back it up and sync it to your phone and computer.'}</div>
      ${Sync.status === 'offline' ? '' : `<button class="btn primary" data-act="acOpenGate">Sign in or create account</button>`}
    </div>`;

  const created = Sync.user.created_at ? new Date(Sync.user.created_at).toLocaleDateString(undefined, { month: 'short', year: 'numeric' }) : '';
  return `
    <div class="card profile">
      <div class="avatar-lg">${esc(initial())}</div>
      <div style="min-width:0">
        <div class="hero-t" style="font-size:32px;margin:0">${esc(Sync.name || 'Athlete')}</div>
        <div class="muted small ellipsis">${esc(Sync.user.email || '')}</div>
        ${created ? `<div class="hero-k" style="margin-top:6px">Member since ${created}</div>` : ''}
      </div>
    </div>
    ${syncCardHTML()}
    <h2>Profile</h2>
    <div class="card">
      <label class="gate-field"><span>Display name</span>
        <div class="tracker-log" style="margin:0"><input id="acName" value="${esc(Sync.name)}" placeholder="Your name" autocomplete="name" data-enter="acSaveName">
        <button class="btn" data-act="acSaveName">Save</button></div></label>
    </div>
    <h2>Security</h2>
    <div class="card">
      <label class="gate-field"><span>New password</span>
        <div class="tracker-log" style="margin:0"><input id="acPass" type="password" autocomplete="new-password" placeholder="At least 6 characters" data-enter="acSavePass">
        <button class="btn" data-act="acSavePass">Update</button></div></label>
    </div>
    <button class="btn big" data-act="acSignOut" style="margin-top:8px">Sign out</button>
    <button class="btn ghost danger" style="width:100%;margin-top:10px" data-act="acDelete">Delete account</button>
    <p class="muted small" style="text-align:center;margin:8px 0 0">Deleting removes your account and its cloud copy. Data on this device stays.</p>`;
}

function accountLinkHTML() {
  const signedIn = typeof Sync !== 'undefined' && Sync.user;
  return `
    <button class="card row-btn" data-act="tab" data-tab="account">
      <div class="between" style="width:100%">
        <div><strong>${signedIn ? esc(Sync.name || 'Your account') : 'Not signed in'}</strong>
          <div class="muted small">${signedIn ? esc(Sync.user.email) + ' · syncing' : 'Sign in to sync across devices'}</div></div>
        <span class="muted">›</span>
      </div>
    </button>`;
}

/* ---------- wiring ---------- */
VIEWS.account = viewAccount;
TITLES.account = 'Account';
ICONS.user = '<circle cx="12" cy="8.5" r="3.8"/><path d="M4.5 20c1.2-3.6 4.1-5.5 7.5-5.5s6.3 1.9 7.5 5.5"/>';

const runAccount = async (fn, ok) => {
  try { await fn(); if (ok) toast(ok); } catch (e) { toast(e.message); }
};

Object.assign(actions, {
  gateMode: el => { gate.mode = el.dataset.m; gate.err = ''; renderGate(true); },
  gateSkip: () => { setSkipped(true); gate.forced = false; renderGate(); toast('Using SetsBuddy on this device only'); },
  gateCancelRecovery: () => { Sync.dismissRecovery(); },
  acOpenGate: () => { gate.forced = true; gate.mode = 'signin'; gate.err = ''; renderGate(true); },
  acSaveName: () => {
    const name = $('#acName').value.trim();
    runAccount(() => Sync.setName(name), 'Name saved').then(() => { document.activeElement?.blur(); render(); });
  },
  acSavePass: () => {
    const p = $('#acPass').value;
    if (p.length < 6) { toast('Passwords need at least 6 characters'); return; }
    runAccount(() => Sync.setPassword(p), 'Password updated').then(() => { const i = $('#acPass'); if (i) i.value = ''; });
  },
  acSignOut: () => {
    if (!confirm('Sign out? Your data stays on this device.')) return;
    runAccount(() => Sync.signOut(), 'Signed out');
  },
  acDelete: () => {
    const typed = prompt('This permanently deletes your SetsBuddy account and its cloud copy.\n\nType DELETE to confirm.');
    if ((typed || '').trim().toUpperCase() !== 'DELETE') { if (typed !== null) toast('Not deleted'); return; }
    runAccount(() => Sync.deleteAccount(), 'Account deleted');
  }
});

document.addEventListener('input', e => {
  const k = e.target.dataset && e.target.dataset.g;
  if (k) gate.v[k] = e.target.value;
});
document.addEventListener('submit', e => {
  if (e.target.id === 'gateForm') { e.preventDefault(); gateSubmit(); }
});

Sync.onChange(() => {
  updateAvatar();
  renderGate();
  const identity = `${Sync.user?.id || ''}|${Sync.name}|${Sync.ready}|${Sync.status === 'offline'}`;
  const typing = document.activeElement && /INPUT|SELECT|TEXTAREA/.test(document.activeElement.tagName);
  if (identity !== lastIdentity) {
    lastIdentity = identity;
    if (!typing && (typeof picker === 'undefined' || !picker)) render();
  } else {
    const el = document.getElementById('syncCard');
    if (el && !el.contains(document.activeElement)) el.outerHTML = syncCardHTML();
  }
});

updateAvatar();
if (!(typeof DEMO !== 'undefined' && DEMO)) Sync.init();

/* ---------- moved-house notice on the old GitHub Pages address ---------- */
if (/github\.io$/.test(location.hostname)) {
  const NEW_HOME = 'https://setsbuddy.vercel.app/';
  const bar = document.createElement('a');
  bar.className = 'moved'; bar.href = NEW_HOME;
  bar.innerHTML = '<b>SetsBuddy has moved.</b> Sign in and sync here first, then tap to open the new address →';
  document.body.appendChild(bar);
}
