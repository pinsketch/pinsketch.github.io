/* PinSketch — Classes page (classes.html).
 * Students: join with a code, see assignments and whether each is done.
 * Teachers: create classes, assign lessons, see results (marked by the goal checks), open hand-ins.
 */
'use strict';
(function () {
  const $ = s => document.querySelector(s);
  const root = $('#clsRoot');
  const I = (n, c) => icon(n, c);
  const JOIN_KEY = 'pinsketch-join', CUR_KEY = 'pinsketch-class';
  const ss = { get(k) { try { return sessionStorage.getItem(k) || ''; } catch (e) { return ''; } }, set(k, v) { try { if (v) sessionStorage.setItem(k, v); else sessionStorage.removeItem(k); } catch (e) { /* ignore */ } } };
  const ls = { get(k) { try { return localStorage.getItem(k) || ''; } catch (e) { return ''; } }, set(k, v) { try { localStorage.setItem(k, v); } catch (e) { /* ignore */ } } };
  const errText = e => {
    const m = String(e && e.message || e || '');
    if (/could not find the (table|function)|schema cache/i.test(m)) return 'Classes are not switched on yet: the site owner still needs to run supabase/phase3-classes.sql.';
    return accountErrorText(e);
  };
  const S = { mode: '', classes: [], cur: '', roster: null, mine: null };

  // a join link (classes.html#join=CODE) is kept for this tab, so it survives signing in with Google
  function readJoinLink() {
    const m = /[#&]join=([A-Za-z0-9-]+)/.exec(location.hash || '');
    if (m) { ss.set(JOIN_KEY, normalizeClassCode(m[1])); try { history.replaceState(null, '', location.pathname + location.search); } catch (e) { /* ignore */ } }
    return ss.get(JOIN_KEY);
  }
  let joinCode = readJoinLink();

  const STATUS = {
    done: ['circle-check', 'Done'], late: ['timer', 'Done late'], missing: ['triangle-alert', 'Missing'],
    partial: ['target', null], none: ['minus', 'Not started'],
  };
  const chipText = s => s.state === 'partial' ? `${s.done}/${s.total}` : STATUS[s.state][1];
  const levelOf = id => { const d = DEMOS.find(x => x.id === id); return d ? d.level : 'beginner'; };
  const localStore = () => { try { return cleanStore(JSON.parse(localStorage.getItem(PROGRESS_KEY) || '{}')); } catch (e) { return {}; } };
  const shortDate = iso => iso ? new Date(iso).toLocaleDateString([], { day: 'numeric', month: 'short' }) : '';

  /* ======================= which view ======================= */
  function render(force) {
    const mode = !Account ? 'none' : !Account.signedIn ? 'out' : (Account.isTeacher() ? 'teacher:' : 'student:') + Account.user.id;
    if (mode === S.mode && !force) return;
    S.mode = mode;
    if (mode === 'none') root.innerHTML = '<p>Accounts are not available on this copy of PinSketch.</p>';
    else if (mode === 'out') signedOut();
    else if (mode.startsWith('teacher')) teacher();
    else student();
  }

  function head(title, lead, side) {
    return `<header class="pg-head"><div><h1>${title}</h1><p class="lead">${lead}</p></div>${side || ''}</header><p class="small cls-msg" id="clsMsg" aria-live="polite"></p>`;
  }
  function say(t, bad) { const n = $('#clsMsg'); if (n) { n.textContent = t || ''; n.classList.toggle('bad', !!bad); } }

  function signedOut() {
    root.innerHTML = head('Classes', 'Teachers create a class and assign lessons. Students join with a 6-letter code. Marking is automatic: an assignment is done when every goal of its lesson ticks.')
      + (joinCode ? `<div class="pg-notice"><div>${I('school')} You have the join code <b class="mono">${esc(joinCode)}</b>. Sign in, then press <b>Join</b>.</div></div>` : '')
      + `<div class="btnrow"><button class="btn primary" data-signin>${I('log-in')}Sign in to continue</button></div>
      <div class="features cls-how">
        <div class="feat"><div class="ic">${I('school', 'lg')}</div><h4>For teachers</h4><p>Create a class, share its join code, and pick lessons or challenges with a due date.</p></div>
        <div class="feat"><div class="ic">${I('users', 'lg')}</div><h4>For students</h4><p>Enter the code once. Assigned lessons show up in your lesson list with their due dates.</p></div>
        <div class="feat"><div class="ic">${I('list-checks', 'lg')}</div><h4>Marked automatically</h4><p>When every goal of a lesson ticks, the work is handed in with the circuit, on time or late.</p></div>
        <div class="feat"><div class="ic">${I('gauge', 'lg')}</div><h4>See who is stuck</h4><p>Results show each student's progress and the step most of the class gets stuck on.</p></div>
      </div>`;
  }

  /* ======================= students ======================= */
  function student() {
    root.innerHTML = head('My classes', 'Join your teacher\'s class with the code they give you. Assignments also show in the lesson list of the lab, and are handed in by themselves when every goal ticks.')
      + `<form class="cls-join" id="joinForm"><label for="joinCode">Class code</label><input class="field mono" id="joinCode" name="code" maxlength="8" autocomplete="off" autocapitalize="characters" spellcheck="false" placeholder="K7M3QP" value="${esc(joinCode)}" required><button class="tbtn run" type="submit">${I('log-in')}Join</button></form>
      <div id="clsMine" class="cls-mine"><p class="muted">${I('hourglass')} Loading your classes…</p></div>
      <p class="small muted cls-teacher-hint">Are you a teacher? <button class="linkbtn" data-signin>Choose Teacher in your account</button> to create classes.</p>`;
    if (joinCode) { say('Press Join to join this class.'); $('#joinCode').focus(); }
    loadMine();
  }
  async function loadMine() {
    try { S.mine = await Classes.mine(); drawMine(); } catch (e) { const el = $('#clsMine'); if (el) el.innerHTML = `<p class="bad">${I('triangle-alert')} ${esc(errText(e))}</p>`; }
  }
  function drawMine() {
    const el = $('#clsMine'); if (!el || !S.mine) return;
    const m = S.mine, store = localStore();
    if (!m.classes.length) { el.innerHTML = `<div class="cls-empty">${I('inbox', 'lg')}<p>You have not joined a class yet. Ask your teacher for the code.</p></div>`; return; }
    el.innerHTML = m.classes.map(c => {
      const list = m.assignments.filter(a => a.class_id === c.id);
      const items = list.map(a => {
        const s = assignmentStatus(store, a.lesson, m.sub[a.id], a.due_at);
        return `<li class="as-item"><span class="st st-${s.state}">${I(STATUS[s.state][0], 'sm')}${chipText(s)}</span>
          <div class="as-main"><a href="${levelOf(a.lesson)}.html#demo=${encodeURIComponent(a.lesson)}">${esc(lessonTitle(a.lesson))}</a>
          <span class="muted small">${esc(dueText(a.due_at))}${s.handedIn ? ' · circuit handed in' : ''}</span>${a.note ? `<span class="small as-note">${esc(a.note)}</span>` : ''}</div>
          <a class="tbtn" href="${levelOf(a.lesson)}.html#demo=${encodeURIComponent(a.lesson)}">${s.state === 'done' || s.state === 'late' ? 'Open' : 'Start'}${I('arrow-right')}</a></li>`;
      }).join('');
      return `<section class="cls-card"><div class="cls-card-h"><div><h2>${esc(c.name)}</h2><span class="muted small">Teacher: ${esc(c.teacher)} · joined ${shortDate(c.joined_at)}</span></div>
        <button class="linkbtn danger-link" data-leave="${esc(c.id)}" data-name="${esc(c.name)}">Leave class</button></div>
        ${list.length ? `<ul class="as-list">${items}</ul>` : '<p class="muted small">No assignments yet.</p>'}</section>`;
    }).join('');
  }

  /* ======================= teachers ======================= */
  async function teacher() {
    root.innerHTML = head('Your classes', 'Give students the join code, then assign lessons or challenges. A lesson is marked done when all of its goals tick, and the student\'s circuit is handed in with it.',
      `<button class="tbtn run" data-new>${I('plus')}New class</button>`)
      + `<form class="cls-new" id="newClass" hidden><input class="field" name="name" maxlength="80" placeholder="Class name, for example FSc Part 2, Section B" required aria-label="Class name">
        <button class="tbtn run" type="submit">Create class</button><button class="tbtn" type="button" data-cancel>Cancel</button></form>
      <nav class="cls-tabs" id="clsTabs" aria-label="Your classes"></nav><section id="clsPanel"><p class="muted">${I('hourglass')} Loading…</p></section>`;
    try {
      S.classes = await Classes.teaching();
      const want = S.cur || ls.get(CUR_KEY);
      S.cur = (S.classes.find(c => c.id === want) || S.classes[0] || {}).id || '';
      drawTabs();
      if (S.cur) openClass(S.cur); else $('#clsPanel').innerHTML = `<div class="cls-empty">${I('school', 'lg')}<p>No classes yet. Press <b>New class</b> to make your first one.</p></div>`;
    } catch (e) { $('#clsPanel').innerHTML = `<p class="bad">${I('triangle-alert')} ${esc(errText(e))}</p>`; }
  }
  function drawTabs() {
    const t = $('#clsTabs'); if (!t) return;
    t.innerHTML = S.classes.map(c => `<button class="${c.id === S.cur ? 'on' : ''}" data-class="${esc(c.id)}">${esc(c.name)}</button>`).join('');
  }
  async function openClass(id, quiet) {
    S.cur = id; ls.set(CUR_KEY, id); drawTabs();
    const panel = $('#clsPanel');
    if (!quiet) panel.innerHTML = `<p class="muted">${I('hourglass')} Loading the class…</p>`;
    try { S.roster = await Classes.roster(id); if (S.cur === id) drawPanel(); } catch (e) { panel.innerHTML = `<p class="bad">${I('triangle-alert')} ${esc(errText(e))}</p>`; }
  }
  const curClass = () => S.classes.find(c => c.id === S.cur);
  const joinLink = k => location.origin + location.pathname + '#join=' + k.code;

  function lessonOptions(taken) {
    const used = new Set(taken.map(a => a.lesson));
    const groups = {};
    for (const d of DEMOS) {
      if (!(LESSON_GOALS[d.id] || []).length) continue;
      const g = (d.level === 'beginner' ? 'Beginner' : 'Advanced') + ' · ' + lessonGroup(d);
      (groups[g] = groups[g] || []).push(d);
    }
    return '<option value="">Choose a lesson or challenge…</option>' + Object.keys(groups).map(g => `<optgroup label="${esc(g)}">${groups[g].map(d => `<option value="${esc(d.id)}" ${used.has(d.id) ? 'disabled' : ''}>${esc(d.title)}${used.has(d.id) ? ' (assigned)' : ''}</option>`).join('')}</optgroup>`).join('');
  }

  function cells() { // status of every student for every assignment
    const r = S.roster, out = {};
    for (const a of r.assignments) for (const s of r.students) out[a.id + '/' + s.id] = assignmentStatus(s.store, a.lesson, r.sub[a.id + '/' + s.id], a.due_at);
    return out;
  }

  function drawPanel() {
    const k = curClass(), r = S.roster, panel = $('#clsPanel');
    if (!k || !r) return;
    const st = cells(), n = r.students.length;
    const asRows = r.assignments.map(a => {
      const list = r.students.map(s => st[a.id + '/' + s.id]);
      const done = list.filter(x => x.state === 'done' || x.state === 'late').length;
      const stuck = stuckGoal(r.students.filter((s, i) => !['done', 'late'].includes(list[i].state)).map(s => s.store), a.lesson);
      return `<div class="as-row">
        <div class="as-main"><b>${esc(lessonTitle(a.lesson))}</b><span class="muted small">${levelOf(a.lesson) === 'beginner' ? 'Beginner' : 'Advanced'} lab · ${esc(dueText(a.due_at))}${a.note ? ' · ' + esc(a.note) : ''}</span>
          ${stuck ? `<span class="small as-stuck" title="${esc(stuck.text)}">${I('octagon-alert', 'sm')}${stuck.count} stuck on step ${stuck.index + 1}: ${esc(stuck.text.split('.')[0])}</span>` : ''}</div>
        <span class="as-count"><b>${done}</b>/${n} done</span>
        <label class="as-due"><span class="sr">Due date</span><input class="field" type="date" data-due="${esc(a.id)}" value="${dueToInput(a.due_at)}" title="Change the due date"></label>
        <button class="tbtn icon" data-unassign="${esc(a.id)}" title="Remove this assignment" aria-label="Remove ${esc(lessonTitle(a.lesson))}">${I('trash-2')}</button></div>`;
    }).join('');
    const grid = !n ? `<div class="cls-empty">${I('users', 'lg')}<p>No students yet. Give them the code <b class="mono">${esc(k.code)}</b> or the join link.</p></div>`
      : !r.assignments.length ? '<p class="muted">Assign a lesson above to see results here.</p>'
        : `<div class="cls-grid-wrap"><table class="cls-grid"><thead><tr><th class="nm">Student</th>${r.assignments.map(a => `<th title="${esc(lessonTitle(a.lesson))}">${esc(lessonTitle(a.lesson).replace(/^\d+\.\s*/, '').replace(/^Challenge: /, ''))}<span>${a.due_at ? 'due ' + shortDate(a.due_at) : 'no due date'}</span></th>`).join('')}<th>All lessons</th></tr></thead>
          <tbody>${r.students.map(s => `<tr><td class="nm">${esc(s.name)}</td>${r.assignments.map(a => { const c = st[a.id + '/' + s.id]; return `<td><button class="st st-${c.state}" data-open="${esc(a.id)}" data-student="${esc(s.id)}" ${c.handedIn ? `title="Open the handed-in circuit"` : 'disabled title="No circuit handed in"'}>${I(STATUS[c.state][0], 'sm')}${chipText(c)}${c.handedIn ? I('external-link', 'sm') : ''}</button></td>`; }).join('')}
            <td class="tot">${computeProgress(s.store).all.complete}/${computeProgress({}).all.total}</td></tr>`).join('')}</tbody></table></div>`;
    panel.innerHTML = `
      <div class="cls-head">
        <div class="cls-title"><h2>${esc(k.name)}</h2><span class="muted">${n} student${n === 1 ? '' : 's'} · ${r.assignments.length} assignment${r.assignments.length === 1 ? '' : 's'}</span>
          <div class="cls-opts"><label class="chk"><input type="checkbox" data-joining ${k.joining_open ? 'checked' : ''}> New students can join</label>
            <button class="linkbtn" data-rename>${I('pencil', 'sm')}Rename</button><button class="linkbtn" data-renew>${I('rotate-cw', 'sm')}New code</button><button class="linkbtn danger-link" data-delete>${I('trash-2', 'sm')}Delete class</button></div></div>
        <div class="cls-code"><span>Join code</span><b class="mono">${esc(k.code)}</b>
          <div class="btnrow"><button class="tbtn" data-copy="code">${I('copy')}Copy code</button><button class="tbtn" data-copy="link">${I('link')}Copy join link</button></div></div>
      </div>
      <section class="pg-sec"><h3>Assignments</h3>
        <form class="as-add" id="asAdd"><select class="field" name="lesson" required aria-label="Lesson">${lessonOptions(r.assignments)}</select>
          <label class="as-due"><span class="sr">Due date</span><input class="field" type="date" name="due" title="Due date (optional)"></label>
          <input class="field" name="note" maxlength="500" placeholder="Note for students (optional)" aria-label="Note for students">
          <button class="tbtn run" type="submit">${I('plus')}Assign</button></form>
        <div class="as-rows">${asRows || '<p class="muted small">Nothing assigned yet.</p>'}</div></section>
      <section class="pg-sec"><div class="cls-sec-h"><h3>Results</h3>${n && r.assignments.length ? `<button class="tbtn" data-csv>${I('file-down')}Download CSV</button>` : ''}<button class="tbtn" data-refresh>${I('rotate-ccw')}Refresh</button></div>
        ${grid}
        <p class="small muted">Done means every goal of the lesson ticked. Click a result with ${I('external-link', 'sm')} to open the student's circuit in the lab (a copy: nothing changes for the student).</p></section>
      ${n ? `<section class="pg-sec"><details class="cls-students"><summary>Students (${n})</summary><ul>${r.students.map(s => `<li><b>${esc(s.name)}</b><span class="muted small">joined ${shortDate(s.joined_at)}${s.seen ? ' · last active ' + shortDate(s.seen) : ''}</span><button class="linkbtn danger-link" data-kick="${esc(s.id)}" data-name="${esc(s.name)}">Remove</button></li>`).join('')}</ul></details></section>` : ''}`;
  }

  function csv() {
    const k = curClass(), r = S.roster, st = cells();
    const rows = [['Student', ...r.assignments.map(a => lessonTitle(a.lesson) + (a.due_at ? ` (due ${dueToInput(a.due_at)})` : '')), 'Lessons complete']];
    for (const s of r.students) rows.push([s.name, ...r.assignments.map(a => { const c = st[a.id + '/' + s.id]; return c.state === 'partial' ? `${c.done} of ${c.total} goals` : STATUS[c.state][1] + (c.completedAt ? ' ' + dueToInput(c.completedAt) : ''); }), computeProgress(s.store).all.complete]);
    const blob = new Blob(['﻿' + toCsv(rows)], { type: 'text/csv;charset=utf-8' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob); a.download = `${k.name.replace(/[^\w\- ]+/g, '').trim() || 'class'} results.csv`;
    document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    track('class_csv', { students: r.students.length });
  }

  function copy(text, what) {
    const done = () => say(what + ' copied.');
    if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(text).then(done, () => say(text)); else say(text);
  }

  /* ======================= actions ======================= */
  async function act(fn, okMsg) {
    try { say(''); await fn(); if (okMsg) say(okMsg); } catch (e) { say(errText(e), true); }
  }
  root.addEventListener('click', e => {
    const t = e.target.closest('button, [data-class]'); if (!t) return;
    const d = t.dataset, k = curClass();
    if ('signin' in d) Account.open();
    else if ('new' in d) { const f = $('#newClass'); f.hidden = false; f.name.focus(); }
    else if ('cancel' in d) $('#newClass').hidden = true;
    else if (d.class) openClass(d.class);
    else if (d.copy === 'code') copy(k.code, 'Code');
    else if (d.copy === 'link') copy(joinLink(k), 'Join link');
    else if ('rename' in d) {
      const name = prompt('New name for this class:', k.name);
      if (name && name.trim()) act(async () => { Object.assign(k, await Classes.update(k.id, { name })); drawTabs(); drawPanel(); }, 'Renamed.');
    } else if ('renew' in d) {
      if (confirm('Make a new join code? The old code stops working. Students already in the class stay in it.')) act(async () => { k.code = await Classes.renewCode(k.id); drawPanel(); }, 'New code made.');
    } else if ('delete' in d) {
      if (confirm(`Delete the class "${k.name}"? Its assignments and hand-ins are deleted too. Students keep their own progress.`)) act(async () => {
        await Classes.remove(k.id); S.classes = S.classes.filter(c => c.id !== k.id); S.cur = ''; render(true);
      }, 'Class deleted.');
    } else if (d.unassign) {
      if (confirm('Remove this assignment? Hand-ins for it are deleted too.')) act(async () => { await Classes.deleteAssignment(d.unassign); await openClass(k.id, true); });
    } else if (d.kick) {
      if (confirm(`Remove ${d.name} from this class? They can join again with the code while joining is open.`)) act(async () => { await Classes.removeStudent(k.id, d.kick); await openClass(k.id, true); }, 'Student removed.');
    } else if ('csv' in d) csv();
    else if ('refresh' in d) openClass(k.id, true);
    else if (d.open) act(async () => {
      const w = window.open('', '_blank');
      try {
        const row = await Classes.handedIn(d.open, d.student);
        const a = S.roster.assignments.find(x => x.id === d.open), level = levelOf(a.lesson);
        const url = `${level}.html#c=` + encodeShare(level, row.circuit.circuit || row.circuit, a.lesson);
        if (w) w.location = url; else location.href = url;
        track('class_open_handin', { lesson: a.lesson });
      } catch (err) { if (w) w.close(); throw err; }
    });
    else if (d.leave) {
      if (confirm(`Leave the class "${d.name}"? Your own progress stays.`)) act(async () => { await Classes.leave(d.leave); await loadMine(); }, 'You left the class.');
    }
  });
  root.addEventListener('change', e => {
    const t = e.target, k = curClass();
    if ('joining' in t.dataset) act(async () => { Object.assign(k, await Classes.update(k.id, { joining_open: t.checked })); }, t.checked ? 'Students can join with the code.' : 'Joining is closed. Students already in the class stay.');
    else if (t.dataset.due) act(async () => { await Classes.updateAssignment(t.dataset.due, { due_at: dueFromInput(t.value), note: (S.roster.assignments.find(a => a.id === t.dataset.due) || {}).note }); await openClass(k.id, true); }, 'Due date changed.');
  });
  root.addEventListener('submit', e => {
    e.preventDefault();
    const f = e.target;
    if (f.id === 'newClass') act(async () => {
      const k = await Classes.create(f.name.value);
      S.classes.push(k); f.reset(); f.hidden = true; await openClass(k.id);
      track('class_create');
    }, 'Class created. Give your students the join code.');
    else if (f.id === 'asAdd') act(async () => {
      if (!f.lesson.value) return;
      await Classes.addAssignment(S.cur, f.lesson.value, dueFromInput(f.due.value), f.note.value);
      track('class_assign', { lesson: f.lesson.value });
      await openClass(S.cur, true);
    }, 'Assigned.');
    else if (f.id === 'joinForm') act(async () => {
      const c = await Classes.join(f.code.value);
      joinCode = ''; ss.set(JOIN_KEY, ''); f.code.value = '';
      track('class_join');
      await loadMine();
      say(`You joined ${c ? c.name : 'the class'}.`);
    });
  });

  // a join link pasted into a tab that already shows this page
  window.addEventListener('hashchange', () => {
    const before = joinCode; joinCode = readJoinLink();
    if (!joinCode || joinCode === before && !/join=/.test(location.hash)) return;
    const inp = $('#joinCode');
    if (inp) { inp.value = joinCode; inp.focus(); say('Press Join to join this class.'); }
    else if (S.mode === 'out') signedOut();
    else if (S.mode.startsWith('teacher')) say(`That join link is for students. Your own class codes are shown below.`);
  });
  if (Account) Account.on(what => {
    if (what === 'auth') render();
    if (what === 'progress' && S.mode.startsWith('student')) drawMine();
  });
  render(true);
})();
