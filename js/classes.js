/* PinSketch classes (Phase 3, steps 2-4): join codes, assignments, hand-ins, teacher results.
 * Tables and access rules: supabase/phase3-classes.sql. Needs js/account.js (signed-in client).
 * Marking is automatic: an assignment is done when every goal of its lesson is ticked
 * (the student's synced progress), and the editor hands in the circuit when that happens.
 * The pure helpers at the top are tested in tests/specs.js.
 */
'use strict';

function normalizeClassCode(s) { return String(s || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6); }

function lessonTitle(id) {
  const d = typeof DEMOS !== 'undefined' && DEMOS.find(x => x.id === id);
  return d ? d.title : id;
}

/* One student's state for one assignment.
 * store: their progress { lessonId: [goal indexes] }; sub: their submission row or null;
 * due: ISO date or null. States: done, late (finished after the due date), missing (past due,
 * not finished), partial (started), none. */
function assignmentStatus(store, lesson, sub, due, now) {
  const total = (typeof LESSON_GOALS !== 'undefined' && LESSON_GOALS[lesson] || []).length;
  const list = Array.isArray(store && store[lesson]) ? store[lesson] : [];
  const fromProgress = new Set(list.filter(i => Number.isInteger(i) && i >= 0 && i < total)).size;
  const fromSub = sub && Number.isInteger(sub.goals_done) ? Math.min(sub.goals_done, total) : 0;
  const complete = total > 0 && (Math.max(fromProgress, fromSub) >= total || !!(sub && sub.complete));
  const done = complete ? total : Math.max(fromProgress, fromSub);
  const dueT = due ? Date.parse(due) : NaN, t = now == null ? Date.now() : now;
  const fin = sub && sub.completed_at ? Date.parse(sub.completed_at) : NaN;
  let state;
  if (complete) state = !isNaN(dueT) && !isNaN(fin) && fin > dueT ? 'late' : 'done';
  else if (!isNaN(dueT) && t > dueT) state = 'missing';
  else state = done > 0 ? 'partial' : 'none';
  return { state, done, total, handedIn: !!(sub && sub.has_circuit), completedAt: sub && sub.completed_at || null };
}

/* The goal most students who started but did not finish are stuck on. */
function stuckGoal(stores, lesson) {
  const goals = typeof LESSON_GOALS !== 'undefined' && LESSON_GOALS[lesson] || [];
  const counts = goals.map(() => 0);
  for (const st of stores) {
    const done = new Set(Array.isArray(st && st[lesson]) ? st[lesson] : []);
    if (!done.size) continue;
    const i = goals.findIndex((g, k) => !done.has(k));
    if (i >= 0) counts[i]++;
  }
  let best = -1;
  counts.forEach((c, i) => { if (c && (best < 0 || c > counts[best])) best = i; });
  return best < 0 ? null : { index: best, text: goals[best].text, count: counts[best] };
}

/* CSV for spreadsheets. Names come from students, so a cell that starts like a formula is defused. */
function toCsv(rows) {
  const cell = v => {
    let s = v == null ? '' : String(v);
    if (/^[=+\-@\t\r]/.test(s)) s = "'" + s;
    return /[",\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
  };
  return rows.map(r => r.map(cell).join(',')).join('\r\n') + '\r\n';
}

/* due date input (yyyy-mm-dd, local) → end of that day as ISO; and back */
function dueFromInput(v) { return /^\d{4}-\d{2}-\d{2}$/.test(v || '') ? new Date(v + 'T23:59:59').toISOString() : null; }
function dueToInput(iso) {
  if (!iso) return '';
  const d = new Date(iso), p = n => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}
function dueText(iso, now) {
  if (!iso) return 'No due date';
  const d = new Date(iso), t = now == null ? Date.now() : now;
  const day = d.toLocaleDateString([], { weekday: 'short', day: 'numeric', month: 'short' });
  const left = Math.ceil((d - t) / 86400000);
  return left < 0 ? `Was due ${day}` : left === 0 ? 'Due today' : left === 1 ? 'Due tomorrow' : `Due ${day}`;
}

const Classes = (() => {
  if (typeof window === 'undefined' || typeof Account === 'undefined' || !Account) return null;
  const db = () => Account.load();
  const run = async p => { const { data, error } = await p; if (error) throw error; return data; };
  const uid = () => { if (!Account.user) throw new Error('Sign in first.'); return Account.user.id; };
  const byId = rows => Object.fromEntries((rows || []).map(r => [r.id, r]));

  const api = {
    /* ---------- teacher ---------- */
    async teaching() {
      const sb = await db();
      return run(sb.from('classes').select('id, name, code, joining_open, archived, created_at').eq('teacher_id', uid()).order('created_at'));
    },
    async create(name) {
      const sb = await db();
      return run(sb.from('classes').insert({ name: String(name).trim().slice(0, 80) }).select('id, name, code, joining_open, archived, created_at').single());
    },
    async update(id, changes) {
      const sb = await db(), row = {};
      if (typeof changes.name === 'string') row.name = changes.name.trim().slice(0, 80);
      if (typeof changes.joining_open === 'boolean') row.joining_open = changes.joining_open;
      if (typeof changes.archived === 'boolean') row.archived = changes.archived;
      return run(sb.from('classes').update(row).eq('id', id).select('id, name, code, joining_open, archived, created_at').single());
    },
    async renewCode(id) { const sb = await db(); return run(sb.rpc('renew_class_code', { cid: id })); },
    async remove(id) { const sb = await db(); await run(sb.from('classes').delete().eq('id', id)); },
    async removeStudent(cid, sid) { const sb = await db(); await run(sb.from('class_members').delete().eq('class_id', cid).eq('student_id', sid)); },

    // everything the results page needs for one class
    async roster(cid) {
      const sb = await db();
      const [members, assignments] = await Promise.all([
        run(sb.from('class_members').select('student_id, joined_at').eq('class_id', cid).order('joined_at')),
        run(sb.from('assignments').select('id, lesson, note, due_at, created_at').eq('class_id', cid).order('created_at')),
      ]);
      const ids = members.map(m => m.student_id), aids = assignments.map(a => a.id);
      const [profiles, progress, subs] = await Promise.all([
        ids.length ? run(sb.from('profiles').select('id, display_name').in('id', ids)) : [],
        ids.length ? run(sb.from('progress').select('user_id, goals, updated_at').in('user_id', ids)) : [],
        aids.length ? run(sb.from('submissions').select('assignment_id, student_id, goals_done, goals_total, complete, completed_at, has_circuit, updated_at').in('assignment_id', aids)) : [],
      ]);
      const names = byId(profiles), prog = Object.fromEntries(progress.map(p => [p.user_id, p]));
      const students = members.map(m => ({
        id: m.student_id, joined_at: m.joined_at,
        name: (names[m.student_id] && names[m.student_id].display_name) || 'Student without a name',
        store: typeof cleanStore === 'function' ? cleanStore(prog[m.student_id] && prog[m.student_id].goals) : {},
        seen: prog[m.student_id] && prog[m.student_id].updated_at || null,
      })).sort((a, b) => a.name.localeCompare(b.name));
      const sub = {};
      for (const s of subs) sub[s.assignment_id + '/' + s.student_id] = s;
      return { students, assignments, sub };
    },
    async addAssignment(cid, lesson, due, note) {
      const sb = await db();
      return run(sb.from('assignments').insert({ class_id: cid, lesson, due_at: due || null, note: String(note || '').slice(0, 500) }).select().single());
    },
    async updateAssignment(id, changes) {
      const sb = await db();
      return run(sb.from('assignments').update({ due_at: changes.due_at || null, note: String(changes.note || '').slice(0, 500) }).eq('id', id).select().single());
    },
    async deleteAssignment(id) { const sb = await db(); await run(sb.from('assignments').delete().eq('id', id)); },
    async handedIn(aid, sid) {
      const sb = await db();
      const row = await run(sb.from('submissions').select('circuit, updated_at').eq('assignment_id', aid).eq('student_id', sid).maybeSingle());
      if (!row || !row.circuit) throw new Error('Nothing handed in yet.');
      return row;
    },

    /* ---------- student ---------- */
    async join(code) {
      const sb = await db();
      const rows = await run(sb.rpc('join_class', { join_code: normalizeClassCode(code) }));
      if (!rows || !rows[0]) throw new Error('No class has this code. Check it with your teacher.');
      return rows[0];
    },
    async leave(cid) { const sb = await db(); await run(sb.from('class_members').delete().eq('class_id', cid).eq('student_id', uid())); },
    // the classes I joined, their teachers' names, their assignments and my hand-ins
    async mine() {
      const sb = await db(), me = uid();
      const members = await run(sb.from('class_members').select('class_id, joined_at, classes(id, name, teacher_id, archived)').eq('student_id', me));
      const classes = members.filter(m => m.classes && !m.classes.archived).map(m => Object.assign({ joined_at: m.joined_at }, m.classes));
      const cids = classes.map(c => c.id), tids = [...new Set(classes.map(c => c.teacher_id))];
      const [teachers, assignments] = await Promise.all([
        tids.length ? run(sb.from('profiles').select('id, display_name').in('id', tids)) : [],
        cids.length ? run(sb.from('assignments').select('id, class_id, lesson, note, due_at, created_at').in('class_id', cids).order('created_at')) : [],
      ]);
      const aids = assignments.map(a => a.id);
      const subs = aids.length ? await run(sb.from('submissions').select('assignment_id, goals_done, goals_total, complete, completed_at, has_circuit, updated_at').eq('student_id', me).in('assignment_id', aids)) : [];
      const tn = byId(teachers);
      classes.forEach(c => { c.teacher = (tn[c.teacher_id] && tn[c.teacher_id].display_name) || 'your teacher'; });
      return { classes, assignments, sub: Object.fromEntries(subs.map(s => [s.assignment_id, s])) };
    },
    async handIn(aid, s) {
      const sb = await db();
      const row = { assignment_id: aid, student_id: uid(), goals_done: s.goals_done, goals_total: s.goals_total, complete: !!s.complete };
      if (s.circuit) row.circuit = s.circuit;
      return run(sb.from('submissions').upsert(row, { onConflict: 'assignment_id,student_id' }).select('assignment_id, complete, completed_at, has_circuit').single());
    },
  };
  return api;
})();

if (typeof module !== 'undefined') module.exports = Object.assign(module.exports || {}, { normalizeClassCode, assignmentStatus, stuckGoal, toCsv, dueFromInput, dueToInput, dueText, lessonTitle });
