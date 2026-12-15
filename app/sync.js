'use strict';
/* SetsBuddy cloud sync (Supabase). One JSON snapshot per user; devices merge it with their local data.
 *
 * Merge rules (deterministic, so every device converges on the same result):
 *  - Anything deleted on any device is remembered in `deleted` (id -> time) and stays deleted everywhere.
 *  - Workouts, routines, trackers and tracker entries are combined by id. When both sides have the same
 *    routine/tracker, the more recently edited one wins (updatedAt); entries keep the latest value (t).
 *  - Settings (unit, default rest, weekly plan) come from whichever device changed them last (settingsAt).
 *  - Custom exercise names are combined.
 *  - Identical routines/trackers created separately on two devices (e.g. the starter Push/Pull/Legs and
 *    Body weight) are collapsed into one, keeping the smaller id; the other id is recorded in `aliases`.
 *  - The workout in progress (`active`) never leaves the device.
 */

function sbMergeStates(local, remote) {
  const maxMap = (x = {}, y = {}) => {
    const out = { ...x };
    for (const [k, v] of Object.entries(y)) out[k] = Math.max(out[k] || 0, v || 0);
    return out;
  };
  const deleted = maxMap(local.deleted, remote.deleted);
  const aliases = { ...(remote.aliases || {}), ...(local.aliases || {}) };
  const alive = x => x && !deleted[x.id];

  const byId = (a = [], b = [], pick = (x) => x) => {
    const map = new Map(), order = [];
    for (const x of a) { if (!map.has(x.id)) order.push(x.id); map.set(x.id, x); }
    for (const y of b) {
      if (map.has(y.id)) map.set(y.id, pick(map.get(y.id), y));
      else { order.push(y.id); map.set(y.id, y); }
    }
    return order.map(id => map.get(id));
  };
  const newer = (x, y) => ((y.updatedAt || 0) > (x.updatedAt || 0) ? y : x);

  // workouts: finished sessions, combined and newest first
  const workouts = byId(local.workouts, remote.workouts, (x, y) => (y.routineId && !x.routineId ? y : x))
    .filter(alive).sort((p, q) => q.start - p.start);

  // routines
  let routines = byId(local.routines, remote.routines, newer).filter(alive);

  // trackers (entries merged inside)
  let trackers = byId(local.trackers, remote.trackers, (x, y) => {
    const meta = newer(x, y);
    const entries = byId(x.entries, y.entries, (e, f) => ((f.t || 0) > (e.t || 0) ? f : e));
    return { ...meta, entries };
  }).filter(alive).map(t => ({ ...t, entries: (t.entries || []).filter(alive) }));

  // collapse duplicates created independently on two devices
  const collapse = (list, sig, combine) => {
    const keep = new Map();
    for (const item of list) {
      const s = sig(item), other = keep.get(s);
      if (!other) { keep.set(s, item); continue; }
      const [winner, loser] = other.id < item.id ? [other, item] : [item, other];
      keep.set(s, combine ? combine(winner, loser) : winner);
      deleted[loser.id] = Math.max(deleted[loser.id] || 0, 1); // tombstone (time 1 = merge artifact)
      aliases[loser.id] = winner.id;
    }
    return list.filter(x => !deleted[x.id]).map(x => keep.get(sig(x)).id === x.id ? keep.get(sig(x)) : x);
  };
  routines = collapse(routines, r => `${r.name.trim().toLowerCase()}|${JSON.stringify(r.exercises.map(e => [e.name, e.sets, e.reps, e.rest]))}`);
  trackers = collapse(trackers, t => `${t.name.trim().toLowerCase()}|${(t.unit || '').trim().toLowerCase()}`,
    (w, l) => ({ ...w, entries: byId(w.entries, l.entries) }));

  const resolve = id => { let seen = 0; while (id && aliases[id] && seen++ < 20) id = aliases[id]; return id; };

  // settings: last writer wins
  const S = (remote.settingsAt || 0) > (local.settingsAt || 0) ? remote : local;
  const plan = (S.plan || local.plan || []).map(p => (p && p !== 'rest' ? resolve(p) : p));
  workouts.forEach(w => { if (w.routineId) w.routineId = resolve(w.routineId); });

  const custom = [];
  for (const n of [...(local.customExercises || []), ...(remote.customExercises || [])]) {
    if (!custom.some(c => c.toLowerCase() === n.toLowerCase())) custom.push(n);
  }

  return {
    ...local,
    unit: S.unit ?? local.unit,
    restDefault: S.restDefault ?? local.restDefault,
    plan,
    settingsAt: Math.max(local.settingsAt || 0, remote.settingsAt || 0),
    customExercises: custom,
    routines, workouts, trackers, deleted, aliases,
    active: local.active
  };
}

// What travels to the cloud: everything except the live workout and which account this device last synced with.
const sbShareable = s => { const { active, owner, ...rest } = s; return rest; };

/* ---------- auth + sync client ---------- */
const Sync = (() => {
  const cfg = window.SETSBUDDY_CONFIG || {};
  const configured = !!(cfg.supabaseUrl && cfg.supabaseKey);
  const LIB = 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.45.4/dist/umd/supabase.js';
  let client = null, user = null, status = configured ? 'starting' : 'off', lastSync = 0, error = '';
  let timer = null, busy = false, again = false, recovery = false;
  const listeners = [];
  const emit = () => listeners.forEach(fn => { try { fn(); } catch (e) { console.error(e); } });

  const loadLib = () => new Promise((resolve, reject) => {
    if (window.supabase) return resolve();
    const s = document.createElement('script');
    s.src = LIB; s.onload = resolve; s.onerror = () => reject(new Error('offline'));
    document.head.appendChild(s);
  });

  // The address emails (confirm, reset) send people back to: this app, wherever it is hosted.
  const appUrl = () => location.origin + location.pathname;

  async function init() {
    if (!configured) { emit(); return; }
    try {
      await loadLib();
      client = window.supabase.createClient(cfg.supabaseUrl, cfg.supabaseKey, {
        auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true, storageKey: 'setsbuddy-auth' }
      });
      client.auth.onAuthStateChange((event, session) => {
        const before = user?.id;
        user = session?.user || null;
        if (event === 'PASSWORD_RECOVERY') recovery = true;
        if (!user) status = 'signedout';
        else if (status === 'signedout' || status === 'starting') status = 'idle';
        if (user && user.id !== before) now();
        emit();
      });
      const { data } = await client.auth.getSession();
      user = data.session?.user || null;
      status = user ? 'idle' : 'signedout';
      // tidy tokens out of the address bar after an email link
      if (/access_token|type=recovery|type=signup|error_description/.test(location.hash)) {
        if (/type=recovery/.test(location.hash)) recovery = true;
        history.replaceState(null, '', location.pathname + location.search);
      }
      emit();
      if (user) now();
    } catch (e) {
      status = 'offline'; error = e.message === 'offline' ? 'Offline. Account features return when you are back online.' : e.message;
      emit();
    }
  }

  async function now() {
    if (!client || !user) return;
    if (busy) { again = true; return; }
    busy = true; status = 'syncing'; emit();
    try {
      const { data, error: e1 } = await client.from('snapshots').select('data').eq('user_id', user.id).maybeSingle();
      if (e1) throw e1;
      const remote = data?.data || null;
      // A different account signing in on this device starts from that account's data, not a mix of two people.
      let local = state;
      if (state.owner && state.owner !== user.id) {
        local = Object.assign(defaultState(), { active: null, unit: state.unit });
        local.routines = remote ? [] : local.routines;
        local.trackers = remote ? [] : local.trackers;
      }
      const merged = remote ? sbMergeStates(local, remote) : local;
      merged.owner = user.id;
      const localChanged = JSON.stringify(merged) !== JSON.stringify(state);
      if (localChanged) {
        state = merged;
        persist();
        const typing = document.activeElement && /INPUT|SELECT|TEXTAREA/.test(document.activeElement.tagName);
        if (!typing && typeof picker !== 'undefined' && !picker) render();
      }
      if (!remote || JSON.stringify(sbShareable(merged)) !== JSON.stringify(remote)) {
        const { error: e2 } = await client.from('snapshots')
          .upsert({ user_id: user.id, data: sbShareable(merged), updated_at: new Date().toISOString() });
        if (e2) throw e2;
      }
      status = 'synced'; lastSync = Date.now(); error = '';
    } catch (e) {
      status = 'error'; error = friendly(e);
    } finally {
      busy = false; emit();
      if (again) { again = false; schedule(500); }
    }
  }

  function schedule(ms = 2000) {
    if (!client || !user) return;
    clearTimeout(timer); timer = setTimeout(now, ms);
  }

  function friendly(e) {
    const m = (e && (e.message || e.error_description)) || String(e);
    if (/fetch|network|offline/i.test(m)) return "Can't reach the server. Check your connection.";
    if (/invalid login credentials/i.test(m)) return 'Wrong email or password.';
    if (/email not confirmed/i.test(m)) return 'Confirm your email first. Check your inbox for the link.';
    if (/already registered|already been registered|user already exists/i.test(m)) return 'That email already has an account. Sign in instead.';
    if (/password should be at least|weak password/i.test(m)) return 'Use a password of at least 6 characters.';
    if (/rate limit|too many/i.test(m)) return 'Too many tries. Wait a minute and try again.';
    if (/same.*password|different from the old/i.test(m)) return 'Pick a password different from your current one.';
    return m;
  }
  const guard = async fn => { if (!client) throw new Error("Can't reach the server. Check your connection."); try { return await fn(); } catch (e) { throw new Error(friendly(e)); } };

  const api = {
    init, now, schedule, configured,
    get user() { return user; },
    get status() { return status; },
    get error() { return error; },
    get lastSync() { return lastSync; },
    get ready() { return status !== 'starting'; },
    get recovery() { return recovery; },
    get name() { return (user?.user_metadata?.name || '').trim(); },
    onChange(fn) { listeners.push(fn); },

    signIn: (email, password) => guard(async () => {
      const { error: e } = await client.auth.signInWithPassword({ email, password }); if (e) throw e;
    }),
    signUp: (name, email, password) => guard(async () => {
      const { data, error: e } = await client.auth.signUp({
        email, password, options: { data: { name }, emailRedirectTo: appUrl() }
      });
      if (e) throw e;
      // Supabase hides "already registered" behind an empty identities list when confirmation is on
      if (data.user && Array.isArray(data.user.identities) && !data.user.identities.length) throw new Error('already registered');
      return !!data.session; // false = must confirm email first
    }),
    sendReset: email => guard(async () => {
      const { error: e } = await client.auth.resetPasswordForEmail(email, { redirectTo: appUrl() }); if (e) throw e;
    }),
    setPassword: password => guard(async () => {
      const { error: e } = await client.auth.updateUser({ password }); if (e) throw e;
      recovery = false; emit();
    }),
    setName: name => guard(async () => {
      const { data, error: e } = await client.auth.updateUser({ data: { name } }); if (e) throw e;
      user = data.user; emit();
    }),
    signOut: () => guard(async () => {
      if (user) await now();                  // last sync so nothing is left behind
      await client.auth.signOut();
      user = null; status = 'signedout'; recovery = false; emit();
    }),
    deleteAccount: () => guard(async () => {
      const { error: e } = await client.rpc('delete_my_account'); if (e) throw e;
      await client.auth.signOut().catch(() => {});
      delete state.owner; persist();
      user = null; status = 'signedout'; emit();
    }),
    dismissRecovery() { recovery = false; emit(); }
  };

  // keep devices fresh
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') schedule(300); });
  window.addEventListener('online', () => { if (!client) init(); else schedule(300); });
  setInterval(() => { if (document.visibilityState === 'visible') schedule(0); }, 60000);
  setInterval(() => { if (lastSync) emit(); }, 30000);

  return api;
})();
