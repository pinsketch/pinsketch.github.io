/* PinSketch accounts (Phase 3): sign in with Google or email and password,
 * progress synced to the account, circuits saved to the account.
 * Tables and access rules: supabase/phase3.sql. Setup steps: supabase/SETUP-AUTH.md.
 *
 * The Supabase library (js/vendor/supabase.js, ~220 KB) loads only when it is needed:
 * when someone opens the sign-in dialog, already has a session in this browser,
 * or comes back from a sign-in or email link. Visitors without an account never load it.
 *
 * Progress: the browser copy (localStorage 'pinsketch-goals') stays the one the app uses.
 * After sign-in it is merged with the account copy, and every new goal is pushed up.
 * 'pinsketch-goals-owner' remembers whose progress the browser copy is, so on a shared
 * lab computer one student's progress never lands in the next student's account.
 * Signing out removes the browser copy (it is safe in the account).
 */
'use strict';

const ACCOUNT_KEY = 'pinsketch-auth';
const GOALS_OWNER_KEY = 'pinsketch-goals-owner';

/* Which progress to keep when syncing (pure, tested).
 * local: this browser's goals; owner: the account they belong to ('' = made without an account);
 * remote: the account copy; opts.reset: a lesson the student just reset; opts.replace: use local as is. */
function planProgressSync(local, owner, uid, remote, opts) {
  const o = opts || {};
  const mine = !owner || owner === uid; // someone else's leftovers on a shared computer are dropped
  const loc = mine ? cleanStore(local) : {};
  let store;
  if (o.replace) store = loc;
  else {
    store = mergeStores(remote || {}, loc);
    for (const id of o.reset || []) { if (loc[id]) store[id] = loc[id]; else delete store[id]; }
  }
  const upload = JSON.stringify(store) !== JSON.stringify(cleanStore(remote || {}));
  return { store, upload };
}

// Supabase error messages in plain words
function accountErrorText(e) {
  const m = String((e && (e.message || e.error_description)) || e || '');
  if (/invalid login credentials/i.test(m)) return 'Wrong email or password.';
  if (/email not confirmed/i.test(m)) return 'Confirm your email first: open the link we sent you, then sign in.';
  if (/already registered|already exists/i.test(m)) return 'An account with this email already exists. Sign in instead.';
  if (/password should be at least|weak password/i.test(m)) return 'Use a longer password: at least 8 characters.';
  if (/rate limit|too many|security purposes/i.test(m)) return 'Too many attempts. Wait a few minutes and try again.';
  if (/failed to fetch|networkerror|load failed|could not reach/i.test(m)) return 'No connection to the sign-in service. Check your internet connection.';
  if (/jwt|token.*(expired|invalid)|refresh token/i.test(m)) return 'Your sign-in has run out. Sign out, then sign in again.';
  if (/could not find the (table|function)|schema cache/i.test(m)) return 'This part of PinSketch is not switched on yet.';
  if (/provider is not enabled/i.test(m)) return 'This sign-in method is not switched on yet.';
  if (/invalid.*email|unable to validate email/i.test(m)) return 'That email address does not look right.';
  return m || 'Something went wrong. Please try again.';
}

const Account = (() => {
  if (typeof window === 'undefined' || typeof document === 'undefined') return null;
  const CFG = typeof ANALYTICS !== 'undefined' ? ANALYTICS : null;
  const LIB = (document.currentScript && document.currentScript.src || 'js/account.js').replace(/account\.js(\?.*)?$/, 'vendor/supabase.js');
  const GOALS = typeof PROGRESS_KEY !== 'undefined' ? PROGRESS_KEY : 'pinsketch-goals';
  const canSync = () => typeof mergeStores === 'function' && typeof DEMOS !== 'undefined';
  const ls = {
    get(k) { try { return localStorage.getItem(k); } catch (e) { return null; } },
    set(k, v) { try { localStorage.setItem(k, v); } catch (e) { /* storage blocked */ } },
    del(k) { try { localStorage.removeItem(k); } catch (e) { /* storage blocked */ } },
  };
  const I = (n, c) => typeof icon === 'function' ? icon(n, c) : '';
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  const subs = new Set();
  const emit = what => subs.forEach(f => { try { f(what); } catch (e) { console.error(e); } });

  let sb = null, loading = null, user = null, profile = null, startedFor = null;
  let syncState = 'idle', syncErr = '', lastSync = 0, syncing = null, pushT = 0, pending = { reset: new Set(), replace: false };

  // the session the library saved: shows the name on the button before the library loads
  function storedUser() {
    try { const s = JSON.parse(ls.get(ACCOUNT_KEY) || 'null'); return s && s.user && s.user.id ? s.user : null; } catch (e) { return null; }
  }
  const qs = new URLSearchParams(location.search);
  const fromLink = qs.has('code') || qs.has('error_description');
  const linkError = qs.get('error_description');
  const here = () => location.origin + location.pathname;

  function cleanUrl() {
    if (!fromLink) return;
    const p = new URLSearchParams(location.search);
    ['code', 'error', 'error_code', 'error_description'].forEach(k => p.delete(k));
    const q = p.toString();
    try { history.replaceState(history.state, '', location.pathname + (q ? '?' + q : '') + location.hash); } catch (e) { /* ignore */ }
  }

  function load() {
    if (loading) return loading;
    if (!CFG || !CFG.key) return Promise.reject(new Error('Accounts are not set up on this copy of PinSketch.'));
    loading = new Promise((resolve, reject) => {
      if (window.supabase && window.supabase.createClient) return resolve();
      const s = document.createElement('script');
      s.src = LIB; s.async = true;
      s.onload = () => resolve();
      s.onerror = () => reject(new Error('Could not reach the sign-in service.'));
      document.head.appendChild(s);
    }).then(() => {
      sb = window.supabase.createClient(CFG.url, CFG.key, {
        auth: { storageKey: ACCOUNT_KEY, flowType: 'pkce', detectSessionInUrl: true, persistSession: true, autoRefreshToken: true },
      });
      // the library asks not to call it from inside this callback, so react on the next tick
      sb.auth.onAuthStateChange((ev, session) => setTimeout(() => onAuth(ev, session), 0));
      return sb;
    });
    loading.catch(() => { loading = null; });
    return loading;
  }

  function onAuth(ev, session) {
    const u = session && session.user || null;
    if (u) {
      user = u;
      if (startedFor !== u.id) { startedFor = u.id; loadProfile(); syncProgress(); }
      if (ev === 'PASSWORD_RECOVERY') open('recovery');
      if (ev === 'SIGNED_IN' && fromLink) track('account_signin', { how: 'link' }, { once: true });
    } else {
      if (user || ls.get(GOALS_OWNER_KEY)) dropLocal();
      user = null; profile = null; startedFor = null;
      if (ev === 'INITIAL_SESSION' && fromLink) open('signin', linkError ? accountErrorText(linkError) : 'If you just confirmed your email, sign in below.');
    }
    if (ev === 'INITIAL_SESSION' || ev === 'SIGNED_IN') cleanUrl();
    emit('auth');
  }

  // this browser's copy of the progress goes when its owner signs out
  function dropLocal() {
    if (!ls.get(GOALS_OWNER_KEY)) return;
    ls.del(GOALS); ls.del(GOALS_OWNER_KEY);
    emit('progress');
  }

  async function loadProfile() {
    if (!sb || !user) return;
    const uid = user.id;
    const { data } = await sb.from('profiles').select('display_name, role').eq('id', uid).maybeSingle();
    if (user && user.id === uid) { profile = data || null; emit('auth'); }
  }

  function readGoals() { try { return JSON.parse(ls.get(GOALS) || '{}') || {}; } catch (e) { return {}; } }

  async function syncProgress(opts) {
    if (!sb || !user || !canSync()) return;
    while (syncing) await syncing.catch(() => { /* handled below */ });
    const uid = user.id;
    syncState = 'busy'; emit('sync');
    const run = (async () => {
      const { data, error } = await sb.from('progress').select('goals').eq('user_id', uid).maybeSingle();
      if (error) throw error;
      if (!user || user.id !== uid) return;
      const before = ls.get(GOALS) || '{}';
      const plan = planProgressSync(readGoals(), ls.get(GOALS_OWNER_KEY) || '', uid, data && data.goals, opts);
      const after = JSON.stringify(plan.store);
      ls.set(GOALS, after); ls.set(GOALS_OWNER_KEY, uid);
      if (after !== before) emit('progress');
      if (plan.upload) {
        const r = await sb.from('progress').upsert({ user_id: uid, goals: plan.store }, { onConflict: 'user_id' });
        if (r.error) throw r.error;
      }
    })();
    syncing = run;
    try { await run; syncState = 'ok'; syncErr = ''; lastSync = Date.now(); } catch (e) { syncState = 'error'; syncErr = accountErrorText(e); } finally { if (syncing === run) syncing = null; }
    emit('sync');
  }

  // called by the editor after each goal; batched so a burst of ticks is one request
  function pushProgress(opts) {
    if (!user) return;
    if (opts && opts.reset) pending.reset.add(opts.reset);
    if (opts && opts.replace) pending.replace = true;
    clearTimeout(pushT);
    pushT = setTimeout(() => {
      const o = { reset: [...pending.reset], replace: pending.replace };
      pending = { reset: new Set(), replace: false };
      syncProgress(o);
    }, 1200);
  }

  async function signOut() {
    try { if (sb) await sb.auth.signOut({ scope: 'local' }); } catch (e) { /* offline: still sign out here */ }
    ls.del(ACCOUNT_KEY);
    dropLocal();
    user = null; profile = null; startedFor = null;
    emit('auth');
  }

  const api = {
    get user() { return user; },
    get profile() { return profile; },
    get signedIn() { return !!user; },
    get sync() { return { state: syncState, error: syncErr, at: lastSync }; },
    name() {
      if (!user) return '';
      const m = user.user_metadata || {};
      return (profile && profile.display_name) || m.display_name || m.full_name || m.name || (user.email || '').split('@')[0];
    },
    isTeacher() { return !!(profile ? profile.role === 'teacher' : user && (user.user_metadata || {}).role === 'teacher'); },
    on(f) { subs.add(f); return () => subs.delete(f); },
    load, pushProgress, syncProgress, signOut,

    async google() {
      await load();
      track('account_start', { how: 'google' });
      const { error } = await sb.auth.signInWithOAuth({ provider: 'google', options: { redirectTo: here() } });
      if (error) throw error;
    },
    async signUp(email, password, name, teacher) {
      await load();
      const { data, error } = await sb.auth.signUp({
        email, password,
        options: { emailRedirectTo: here(), data: { display_name: String(name || '').trim().slice(0, 60), role: teacher ? 'teacher' : 'student' } },
      });
      if (error) throw error;
      track('account_start', { how: 'email', teacher: !!teacher });
      if (data.session) return 'in';
      if (data.user && Array.isArray(data.user.identities) && !data.user.identities.length) return 'exists';
      return 'confirm';
    },
    async signIn(email, password) {
      await load();
      const { error } = await sb.auth.signInWithPassword({ email, password });
      if (error) throw error;
      track('account_signin', { how: 'email' });
    },
    async resendConfirm(email) {
      await load();
      const { error } = await sb.auth.resend({ type: 'signup', email, options: { emailRedirectTo: here() } });
      if (error) throw error;
    },
    async sendReset(email) {
      await load();
      const { error } = await sb.auth.resetPasswordForEmail(email, { redirectTo: here() });
      if (error) throw error;
    },
    async setPassword(password) {
      await load();
      const { error } = await sb.auth.updateUser({ password });
      if (error) throw error;
    },
    async saveProfile(changes) {
      await load();
      const row = {};
      if (typeof changes.display_name === 'string') row.display_name = changes.display_name.trim().slice(0, 60);
      if (changes.role === 'student' || changes.role === 'teacher') row.role = changes.role;
      const { data, error } = await sb.from('profiles').update(row).eq('id', user.id).select('display_name, role').maybeSingle();
      if (error) throw error;
      profile = data || profile; emit('auth');
    },
    async deleteAccount() {
      await load();
      const { error } = await sb.rpc('delete_my_account');
      if (error) throw error;
      await signOut();
    },

    /* circuits saved to the account */
    circuits: {
      async list(level) {
        await load();
        let q = sb.from('circuits').select('id, title, level, lesson, updated_at').order('updated_at', { ascending: false }).limit(200);
        if (level) q = q.eq('level', level);
        const { data, error } = await q; if (error) throw error;
        return data || [];
      },
      async get(id) {
        await load();
        const { data, error } = await sb.from('circuits').select('id, title, level, lesson, data').eq('id', id).maybeSingle();
        if (error) throw error;
        if (!data) throw new Error('This circuit was deleted.');
        return data;
      },
      async save(c) {
        await load();
        const row = { title: String(c.title || '').trim().slice(0, 80) || 'Untitled circuit', data: c.data };
        const q = c.id
          ? sb.from('circuits').update(row).eq('id', c.id)
          : sb.from('circuits').insert(Object.assign(row, { level: c.level, lesson: c.lesson || null }));
        const { data, error } = await q.select('id, title').single();
        if (error) throw error;
        return data;
      },
      async remove(id) {
        await load();
        const { error } = await sb.from('circuits').delete().eq('id', id);
        if (error) throw error;
      },
    },
  };

  /* ---------------- the account button and dialog ---------------- */
  const GOOGLE_G = '<svg class="g" viewBox="0 0 48 48" aria-hidden="true"><path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"/><path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"/><path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"/><path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"/></svg>';
  let box = null, view = 'signin', note = '', pendingEmail = '';

  function renderButtons() {
    document.querySelectorAll('[data-account]').forEach(b => {
      const n = api.name();
      b.classList.toggle('in', !!user);
      b.title = user ? 'Your account' : 'Sign in to save your progress to an account';
      b.innerHTML = user
        ? `<span class="avatar" aria-hidden="true">${esc((n[0] || '?').toUpperCase())}</span><span class="tl">${esc(n.split(/\s+/)[0].slice(0, 16))}</span>`
        : `${I('log-in')}<span class="tl">Sign in</span>`;
    });
  }

  function ensureBox() {
    if (box) return box;
    box = document.createElement('div');
    box.className = 'modal'; box.id = 'acctBox';
    box.setAttribute('role', 'dialog'); box.setAttribute('aria-modal', 'true'); box.setAttribute('aria-labelledby', 'acctTitle');
    box.innerHTML = `<div class="modalbox acctbox"><button class="tbtn icon close" data-acct-close aria-label="Close">${I('x')}</button><div id="acctBody"></div></div>`;
    document.body.appendChild(box);
    box.addEventListener('click', onClick);
    box.addEventListener('submit', onSubmit);
    return box;
  }

  function open(v, msg) {
    ensureBox();
    view = v || (user ? 'account' : 'signin'); note = msg || '';
    render();
    box.classList.add('open');
    const f = box.querySelector('input:not([type=checkbox]):not([type=radio]), .gbtn');
    if (f) setTimeout(() => f.focus(), 30);
    if (!user) load().catch(() => { /* shown when they press a button */ });
  }
  function close() { if (box) box.classList.remove('open'); }

  function when(t) {
    if (!t) return '';
    const s = Math.round((Date.now() - t) / 1000);
    return s < 45 ? 'just now' : s < 3600 ? Math.round(s / 60) + ' min ago' : new Date(t).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  }

  function render() {
    if (!box) return;
    const body = box.querySelector('#acctBody');
    const err = '<p class="acct-err" role="alert"></p>';
    const noteHtml = note ? `<p class="acct-note">${I('info')}<span>${esc(note)}</span></p>` : '';
    const privacy = '<p class="small muted acct-foot">We keep your name, email, progress and saved circuits, and nothing else. <a href="privacy.html">Privacy policy</a></p>';
    if (view === 'account' && user) {
      const s = api.sync, role = api.isTeacher() ? 'teacher' : 'student';
      const sync = !canSync() ? '' : s.state === 'error' ? `<span class="bad">${I('triangle-alert')}Not synced: ${esc(s.error)}</span>`
        : s.state === 'busy' ? `${I('cloud')}Syncing progress…` : s.at ? `${I('cloud')}Progress synced ${when(s.at)}` : `${I('cloud')}Progress is saved to this account`;
      body.innerHTML = `<h2 id="acctTitle">${I('user')}Your account</h2>
        <div class="acct-who"><span class="avatar lg" aria-hidden="true">${esc((api.name()[0] || '?').toUpperCase())}</span><div><b>${esc(api.name())}</b><span class="muted small">${esc(user.email || '')}</span></div></div>
        <p class="acct-sync small">${sync}</p>
        <form data-form="profile" class="acctform">
          <label><span>Your name <span class="muted">(your teacher sees this)</span></span><input class="field" name="name" maxlength="60" autocomplete="name" value="${esc(api.name())}" required></label>
          <div class="acct-role" role="radiogroup" aria-label="I am a"><span>I am a</span>
            <label class="chk"><input type="radio" name="role" value="student" ${role === 'student' ? 'checked' : ''}> Student</label>
            <label class="chk"><input type="radio" name="role" value="teacher" ${role === 'teacher' ? 'checked' : ''}> Teacher</label></div>
          ${err}
          <div class="btnrow"><button class="tbtn" type="submit">${I('check')}Save changes</button><a class="tbtn" href="classes.html">${I('school')}${api.isTeacher() ? 'My classes' : 'Classes'}</a><button class="tbtn" type="button" data-act="signout">${I('log-out')}Sign out</button></div>
        </form>
        <p class="small muted">Signing out removes your progress from this browser. It stays in your account.</p>
        <details class="acct-danger"><summary class="small">Delete my account</summary>
          <p class="small">This deletes your account, your progress and your saved circuits. It cannot be undone.</p>
          <button class="tbtn danger" type="button" data-act="delete">${I('trash-2')}Delete my account for good</button></details>`;
    } else if (view === 'forgot') {
      body.innerHTML = `<h2 id="acctTitle">${I('key-round')}Reset your password</h2>
        <p class="small muted">Enter the email you signed up with. We will send you a link to choose a new password.</p>
        <form data-form="forgot" class="acctform">
          <label>Email<input class="field" type="email" name="email" autocomplete="email" required></label>${err}
          <button class="btn primary" type="submit">Send the reset link</button>
          <button class="linkbtn" type="button" data-view="signin">${I('arrow-right')}Back to sign in</button>
        </form>`;
    } else if (view === 'recovery') {
      body.innerHTML = `<h2 id="acctTitle">${I('key-round')}Choose a new password</h2>
        <form data-form="recovery" class="acctform">
          <label>New password<input class="field" type="password" name="password" minlength="8" autocomplete="new-password" required></label>${err}
          <button class="btn primary" type="submit">Save the new password</button>
        </form>`;
    } else if (view === 'sent') {
      body.innerHTML = `<h2 id="acctTitle">${I('mail')}Check your email</h2>
        <p>${esc(note)}</p>
        <p class="small muted">No email after a few minutes? Look in the spam folder, or try again.</p>
        <div class="btnrow">${pendingEmail ? `<button class="tbtn" type="button" data-act="resend">${I('mail')}Send the email again</button>` : ''}<button class="tbtn" type="button" data-view="signin">Back to sign in</button></div>
        <p class="acct-err" role="alert"></p>`;
    } else {
      const up = view === 'signup';
      body.innerHTML = `<h2 id="acctTitle">${I('user')}${up ? 'Create your account' : 'Sign in to PinSketch'}</h2>
        <p class="small muted">Keep your progress and circuits in an account and continue on any device. Everything also works without an account.</p>
        ${noteHtml}
        <button class="btn gbtn" type="button" data-act="google">${GOOGLE_G}Continue with Google</button>
        <div class="or"><span>or with email</span></div>
        <div class="seg" role="tablist"><button type="button" role="tab" data-view="signin" aria-selected="${!up}" class="${up ? '' : 'on'}">Sign in</button><button type="button" role="tab" data-view="signup" aria-selected="${up}" class="${up ? 'on' : ''}">Create account</button></div>
        <form data-form="${up ? 'signup' : 'signin'}" class="acctform">
          ${up ? '<label>Your name<input class="field" name="name" maxlength="60" autocomplete="name" required></label>' : ''}
          <label>Email<input class="field" type="email" name="email" autocomplete="email" required></label>
          <label><span>Password${up ? ' <span class="muted">(at least 8 characters)</span>' : ''}</span><input class="field" type="password" name="password" ${up ? 'minlength="8" autocomplete="new-password"' : 'autocomplete="current-password"'} required></label>
          ${up ? '<label class="chk"><input type="checkbox" name="teacher"> I am a teacher and want to create classes</label>' : ''}
          ${err}
          <button class="btn primary" type="submit">${up ? 'Create account' : 'Sign in'}</button>
          ${up ? '' : '<button class="linkbtn" type="button" data-view="forgot">Forgot your password?</button>'}
        </form>
        ${privacy}`;
    }
  }

  function showErr(form, e) {
    const p = (form || box).querySelector('.acct-err');
    if (p) p.textContent = accountErrorText(e);
  }
  async function busy(btn, fn) {
    const old = btn && btn.innerHTML;
    if (btn) { btn.disabled = true; btn.classList.add('busy'); }
    try { return await fn(); } finally { if (btn && btn.isConnected) { btn.disabled = false; btn.classList.remove('busy'); btn.innerHTML = old; } }
  }

  async function onClick(e) {
    if (e.target === box || e.target.closest('[data-acct-close]')) return close();
    const v = e.target.closest('[data-view]');
    if (v) { view = v.dataset.view; note = ''; render(); const f = box.querySelector('form input'); if (f) f.focus(); return; }
    const a = e.target.closest('[data-act]');
    if (!a) return;
    const act = a.dataset.act;
    try {
      if (act === 'google') await busy(a, () => api.google()); // the page then goes to Google
      else if (act === 'resend') {
        await busy(a, () => api.resendConfirm(pendingEmail));
        const p = box.querySelector('.acct-err'); if (p) { p.textContent = 'Sent again. It can take a minute; check spam too.'; p.classList.add('okmsg'); }
      }
      else if (act === 'signout') { await busy(a, () => signOut()); close(); }
      else if (act === 'delete') {
        if (!confirm('Delete your PinSketch account, progress and saved circuits? This cannot be undone.')) return;
        await busy(a, () => api.deleteAccount()); close();
      }
    } catch (err) { showErr(a.closest('form') || box.querySelector('#acctBody'), err); }
  }

  async function onSubmit(e) {
    e.preventDefault();
    const f = e.target, fd = new FormData(f), btn = f.querySelector('[type=submit]');
    const email = String(fd.get('email') || '').trim(), pw = String(fd.get('password') || '');
    const errEl = f.querySelector('.acct-err'); if (errEl) errEl.textContent = '';
    try {
      if (f.dataset.form === 'signin') { await busy(btn, () => api.signIn(email, pw)); close(); }
      else if (f.dataset.form === 'signup') {
        const r = await busy(btn, () => api.signUp(email, pw, fd.get('name'), !!fd.get('teacher')));
        if (r === 'in') close();
        else if (r === 'exists') { view = 'signin'; note = `${email} already has a PinSketch account. Sign in with its password, or press Continue with Google if you signed up with Google.`; render(); }
        else { pendingEmail = email; view = 'sent'; note = `We sent a link to ${email}. Open it on this device to finish creating your account.`; render(); }
      } else if (f.dataset.form === 'forgot') {
        await busy(btn, () => api.sendReset(email));
        pendingEmail = ''; view = 'sent'; note = `If ${email} has a PinSketch account, a reset link is on its way.`; render();
      } else if (f.dataset.form === 'recovery') {
        await busy(btn, () => api.setPassword(pw)); close();
      } else if (f.dataset.form === 'profile') {
        await busy(btn, () => api.saveProfile({ display_name: String(fd.get('name') || ''), role: fd.get('role') }));
        const p = f.querySelector('.acct-err'); p.textContent = ''; btn.innerHTML = `${I('check')}Saved`;
      }
    } catch (err) { showErr(f, err); }
  }

  api.refresh = renderButtons; // for pages that add [data-account] buttons after this file ran
  api.open = open;
  api.close = close;
  // ask to sign in first; `why` explains what needs an account
  api.require = why => { if (user) return true; open('signin', why); return false; };

  /* ---------------- start ---------------- */
  const stored = storedUser();
  if (stored) user = stored; // shown at once; the library confirms or ends the session
  else if (ls.get(GOALS_OWNER_KEY)) { ls.del(GOALS); ls.del(GOALS_OWNER_KEY); } // session gone, its progress goes too
  subs.add(what => {
    if (what === 'auth') renderButtons();
    if (!box || !box.classList.contains('open')) return;
    // never redraw a form someone is typing in
    if (user && (view === 'signin' || view === 'signup')) { view = 'account'; render(); return; }
    if (!user && view === 'account') { view = 'signin'; render(); return; }
    const typing = box.contains(document.activeElement) && document.activeElement.tagName === 'INPUT';
    if (view === 'account' && !typing) render();
  });
  const boot = () => {
    renderButtons();
    document.addEventListener('click', e => { const b = e.target.closest('[data-account]'); if (b) { e.preventDefault(); open(); } });
    document.addEventListener('keydown', e => { if (e.key === 'Escape') close(); });
    if (stored || fromLink) load().catch(() => { /* offline: keep the stored name, try again later */ });
    window.addEventListener('online', () => { if (user) (sb ? syncProgress() : load().catch(() => {})); });
    document.addEventListener('visibilitychange', () => { if (!document.hidden && user && sb && Date.now() - lastSync > 60000) syncProgress(); });
    window.addEventListener('storage', e => { if (e.key === ACCOUNT_KEY && !e.newValue && user) signOut(); }); // signed out in another tab
  };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot); else boot();
  return api;
})();

if (typeof module !== 'undefined') module.exports = Object.assign(module.exports || {}, { planProgressSync, accountErrorText, ACCOUNT_KEY, GOALS_OWNER_KEY });
