/* PinSketch — progress and badges
 * Progress lives in this browser only (localStorage 'pinsketch-goals': { lessonId: [done goal indexes] }).
 * No account: a "progress code" (link or file) carries it to another device, and loading one
 * merges it with what is already here, so nothing is ever lost by loading.
 */
'use strict';

const PROGRESS_KEY = 'pinsketch-goals';
const PROGRESS_VERSION = '1';

/* ---------- status of every lesson ---------- */
function lessonStatus(store, d) {
  const goals = LESSON_GOALS[d.id] || [], done = new Set((store && store[d.id]) || []);
  const n = goals.length, k = goals.filter((g, i) => done.has(i)).length;
  return { id: d.id, title: d.title, level: d.level, group: lessonGroup(d), goals: n, done: k, complete: n > 0 && k === n, started: k > 0 };
}
function computeProgress(store) {
  const lessons = DEMOS.filter(d => !d.challenge).map(d => lessonStatus(store, d));
  const challenges = DEMOS.filter(d => d.challenge).map(d => lessonStatus(store, d));
  const sum = list => ({ total: list.length, complete: list.filter(l => l.complete).length, started: list.filter(l => l.started && !l.complete).length });
  const groups = [];
  for (const l of lessons) {
    let g = groups.find(x => x.name === l.group && x.level === l.level);
    if (!g) { g = { name: l.group, level: l.level, lessons: [] }; groups.push(g); }
    g.lessons.push(l);
  }
  groups.forEach(g => Object.assign(g, sum(g.lessons)));
  return {
    lessons, groups, all: sum(lessons), challenges, challengesSum: sum(challenges),
    beginner: sum(lessons.filter(l => l.level === 'beginner')), advanced: sum(lessons.filter(l => l.level === 'advanced')),
    goalsDone: lessons.reduce((s, l) => s + l.done, 0), goalsTotal: lessons.reduce((s, l) => s + l.goals, 0),
  };
}

/* ---------- badges ---------- */
const BADGES = [
  { id: 'first', icon: 'lightbulb', name: 'First circuit', how: 'Finish lesson 1, Simple circuit', ids: ['b-simple'] },
  { id: 'electric', icon: 'battery', name: 'Electrician', how: 'Finish all Electricity basics lessons', group: 'Electricity basics' },
  { id: 'gates', icon: 'binary', name: 'Gate keeper', how: 'Finish the AND, OR, NOT, XOR and NAND & NOR lessons', ids: ['b-and', 'b-or', 'b-not', 'b-xor', 'b-nand'] },
  { id: 'adder', icon: 'sigma', name: 'Binary adder', how: 'Build the half adder and the full adder', ids: ['b-half', 'b-full'] },
  { id: 'memory', icon: 'memory-stick', name: 'Memory maker', how: 'Finish an SR latch or flip-flop lesson', any: ['b-latch', 'a-latch', 'a-dff'] },
  { id: 'timer', icon: 'timer', name: 'Time keeper', how: 'Finish a 555 timer lesson', any: ['b-555', 'a-555', 'a-555mono'] },
  { id: 'beginner', icon: 'graduation-cap', name: 'Beginner graduate', how: 'Finish every Beginner lesson', level: 'beginner' },
  { id: 'breadboard', icon: 'layout-grid', name: 'Breadboard builder', how: 'Finish Breadboard basics and the 74HC08 AND gate IC', ids: ['a-bb', 'a-and'] },
  { id: 'chips', icon: 'cpu', name: 'Chip wizard', how: 'Finish all Breadboard & logic IC lessons', group: 'Breadboard & logic ICs' },
  { id: 'arduino', icon: 'circuit-board', name: 'Arduino starter', how: 'Finish Arduino: Blink', ids: ['u-blink'] },
  { id: 'maker', icon: 'wrench', name: 'Arduino maker', how: 'Finish all Arduino UNO lessons', group: 'Arduino UNO' },
  { id: 'iot', icon: 'wifi', name: 'IoT explorer', how: 'Finish all ESP8266 (Wi-Fi) lessons', group: 'ESP8266 (Wi-Fi)' },
  { id: 'advanced', icon: 'award', name: 'Advanced graduate', how: 'Finish every Advanced lesson', level: 'advanced' },
  { id: 'all', icon: 'trophy', name: 'PinSketch master', how: 'Finish all 49 lessons', every: true },
  { id: 'challenger', icon: 'star', name: 'Challenger', how: 'Solve 3 challenges', challenges: 3 },
];
function earnedBadges(p) {
  const done = new Set(p.lessons.concat(p.challenges).filter(l => l.complete).map(l => l.id));
  const allOf = list => list.length > 0 && list.every(l => l.complete);
  return BADGES.filter(b =>
    b.ids ? b.ids.every(id => done.has(id))
      : b.any ? b.any.some(id => done.has(id))
        : b.group ? allOf(p.lessons.filter(l => l.group === b.group))
          : b.level ? allOf(p.lessons.filter(l => l.level === b.level))
            : b.every ? allOf(p.lessons)
              : b.challenges ? p.challenges.filter(l => l.complete).length >= b.challenges : false).map(b => b.id);
}

/* ---------- moving progress between devices ---------- */
// keep only real lessons and goal indexes that exist
function cleanStore(raw) {
  const out = {};
  if (!raw || typeof raw !== 'object') return out;
  for (const d of DEMOS) {
    const list = raw[d.id], n = (LESSON_GOALS[d.id] || []).length;
    if (!Array.isArray(list)) continue;
    const ok = [...new Set(list.map(Number).filter(i => Number.isInteger(i) && i >= 0 && i < n))].sort((a, b) => a - b);
    if (ok.length) out[d.id] = ok;
  }
  return out;
}
function mergeStores(a, b) {
  const out = cleanStore(a), add = cleanStore(b);
  for (const id in add) out[id] = [...new Set([...(out[id] || []), ...add[id]])];
  return cleanStore(out); // lesson order, sorted indexes
}
function encodeProgress(store, name) {
  const payload = JSON.stringify({ g: cleanStore(store), n: typeof name === 'string' ? name.slice(0, 60) : '' });
  return PROGRESS_VERSION + '.' + toB64url(lzwCompress(new TextEncoder().encode(payload)));
}
function decodeProgress(code) {
  const m = /^(\d+)\.([A-Za-z0-9_-]+)$/.exec(String(code || '').trim());
  if (!m) throw new Error('This progress code is incomplete');
  if (m[1] !== PROGRESS_VERSION) throw new Error('This progress code was made by a newer version of PinSketch');
  let obj;
  try { obj = JSON.parse(new TextDecoder().decode(lzwDecompress(fromB64url(m[2])))); } catch (e) { throw new Error('This progress code is damaged or was cut off'); }
  return { store: cleanStore(obj && obj.g), name: obj && typeof obj.n === 'string' ? obj.n.slice(0, 60) : '' };
}

if (typeof module !== 'undefined') module.exports = Object.assign(module.exports || {}, { PROGRESS_KEY, computeProgress, lessonStatus, BADGES, earnedBadges, cleanStore, mergeStores, encodeProgress, decodeProgress });
