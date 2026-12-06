/* PinSketch — tests
 * Every lesson must build and run cleanly; key lessons must behave like the real circuit.
 */
'use strict';

const bits = (n, w) => Array.from({ length: w }, (_, i) => (n >> i) & 1);

/* ============ every part ============ */
for (const type of Object.keys(PARTS)) {
  test(`part ${type}: places, simulates and draws`, () => {
    const circ = new Circuit();
    const c = circ.addComp(type, 10, 10);
    new Solver(circ).run();
    const svg = PARTS[type].draw(c);
    assert(typeof svg === 'string' && svg.length > 0, 'draw() returned nothing');
  });
}

/* ============ every lesson ============ */
for (const d of DEMOS) {
  test(`lesson ${d.id}: builds and runs without warnings`, () => {
    const sim = Sim.demo(d.id);
    assert(sim.circ.comps.length > 0, 'lesson has no parts');
    assertEq(sim.problems(), [], 'warnings');
  });
  test(`lesson ${d.id}: save → open gives the same circuit`, () => {
    const a = buildDemo(d).toJSON();
    const circ = new Circuit(); circ.load(JSON.parse(JSON.stringify(a)));
    assertEq(circ.toJSON(), a);
  });
  test(`lesson ${d.id}: Arduino code compiles`, () => {
    for (const c of buildDemo(d).comps) {
      if (c.props.code === undefined) continue;
      const js = transpileArduino(c.props.code);
      try { new AsyncFn(js); } catch (e) { throw new Error(c.type + ': ' + e.message); }
    }
  });
}

/* ============ beginner behaviour ============ */
test('b-simple: bulb lights only when the switch is closed', () => {
  const sim = Sim.demo('b-simple'), sw = sim.find('switch'), bulb = sim.find('bulb');
  assert(!sim.lit(bulb), 'bulb should be off with the switch open');
  sim.set(sw, true);
  assert(sim.lit(bulb), 'bulb should light with the switch closed');
});

test('b-series: series bulbs are dimmer than parallel bulbs', () => {
  const sim = Sim.demo('b-series');
  for (const s of sim.all('switch')) sim.set(s, true);
  const [s1, s2, p1, p2] = sim.all('bulb').map(b => sim.level(b));
  assert(s1 > 0 && p1 > 0, 'all bulbs should light');
  assert(s1 < p1 && s2 < p2, `series ${s1} should be dimmer than parallel ${p1}`);
});

test('b-bell: buzzer sounds only while the button is held', () => {
  const sim = Sim.demo('b-bell'), btn = sim.find('button'), bz = sim.find('buzzer');
  assert(!sim.lit(bz), 'buzzer should be silent');
  sim.press(btn, true); assert(sim.lit(bz), 'buzzer should sound while pressed');
  sim.press(btn, false); assert(!sim.lit(bz), 'buzzer should stop when released');
});

test('b-half: half adder truth table', () => {
  const sim = Sim.demo('b-half'), A = sim.find('logicin', 'A'), B = sim.find('logicin', 'B');
  const S = sim.find('probe', 'Sum'), C = sim.find('probe', 'Carry');
  for (let n = 0; n < 4; n++) {
    const [a, b] = bits(n, 2);
    sim.set(A, a).set(B, b);
    assertEq([sim.level(S), sim.level(C)], [a ^ b, a & b], `A=${a} B=${b}`);
  }
});

test('b-full: full adder truth table', () => {
  const sim = Sim.demo('b-full');
  const A = sim.find('logicin', 'A'), B = sim.find('logicin', 'B'), Ci = sim.find('logicin', 'Cin');
  const S = sim.find('probe', 'Sum'), Co = sim.find('probe', 'Cout');
  for (let n = 0; n < 8; n++) {
    const [a, b, c] = bits(n, 3), sum = a + b + c;
    sim.set(A, a).set(B, b).set(Ci, c);
    assertEq([sim.level(S), sim.level(Co)], [sum & 1, sum >> 1], `A=${a} B=${b} Cin=${c}`);
  }
});

test('b-latch: SR latch remembers its last set/reset', () => {
  const sim = Sim.demo('b-latch'), S = sim.find('logicin', 'S'), R = sim.find('logicin', 'R'), Q = sim.find('probe', 'Q');
  sim.set(S, 1).set(S, 0); assertEq(sim.level(Q), 1, 'Q after SET');
  sim.set(R, 1).set(R, 0); assertEq(sim.level(Q), 0, 'Q after RESET');
  sim.set(S, 1).set(S, 0); assertEq(sim.level(Q), 1, 'Q after SET again');
});

/* ============ advanced behaviour ============ */
test('a-half: half adder on 74HC86 + 74HC08', () => {
  const sim = Sim.demo('a-half'), dip = sim.find('dip4');
  const S = sim.find('led', 'Sum'), C = sim.find('led', 'Carry');
  for (let n = 0; n < 4; n++) {
    const [a, b] = bits(n, 2);
    sim.dip(dip, 0, a).dip(dip, 1, b);
    assertEq([+sim.lit(S), +sim.lit(C)], [a ^ b, a & b], `A=${a} B=${b}`);
  }
});

test('a-add4: 74HC283 adds every pair of 4-bit numbers', () => {
  const sim = Sim.demo('a-add4'), [dA, dB] = sim.all('dip4');
  const out = ['Σ1', 'Σ2', 'Σ3', 'Σ4', 'C4'].map(l => sim.find('led', l));
  for (let a = 0; a < 16; a++) for (let b = 0; b < 16; b++) {
    for (let i = 0; i < 4; i++) { dA.props.sw[3 - i] = !!((a >> i) & 1); dB.props.sw[3 - i] = !!((b >> i) & 1); } // switch 1 = MSB
    sim.run();
    const got = out.reduce((s, led, i) => s | (sim.lit(led) ? 1 << i : 0), 0);
    assertEq(got, a + b, `${a} + ${b}`);
  }
});

/* ============ timing (analog solver) ============ */
// 555 astable: f = 1.44 / ((R1 + 2·R2)·C) = 1.44 / (104 kΩ · 10 µF) ≈ 1.38 Hz
function period555(id) {
  const sim = Sim.demo(id), t = sim.find('ne555'), edges = [];
  let q = t.st.q;
  for (let i = 0; i < 2000; i++) { // 8 s in 4 ms steps
    sim.advance(4);
    if (t.st.q !== q) { q = t.st.q; if (q) edges.push(sim.now); }
  }
  assert(edges.length >= 4, `555 should keep oscillating (saw ${edges.length} rising edges)`);
  const per = edges.slice(-3).map((e, i, a) => i ? e - a[i - 1] : 0).slice(1);
  return per.reduce((s, x) => s + x, 0) / per.length;
}
for (const id of ['b-555', 'a-555']) {
  test(`${id}: 555 blinks at about 1.38 Hz`, () => {
    const ms = period555(id), want = 1000 / 1.385;
    assert(Math.abs(ms - want) / want < 0.15, `period ${Math.round(ms)} ms, expected about ${Math.round(want)} ms`);
  });
}

/* ============ Arduino translator ============ */
function runArduinoExpr(src, expr) {
  const body = transpileArduino(src).replace(/\bawait\s+/g, '') + '\nreturn ' + expr + ';';
  return new Function('__i', body)(x => typeof x === 'number' ? Math.trunc(x) : x); // __i comes from the MCU runtime
}
test('arduino: int division truncates like C', () => {
  assertEq(runArduinoExpr('int a = 7 / 2;', 'a'), 3);
  assertEq(runArduinoExpr('float f = 7 / 2.0;', 'f'), 3.5);
});
test('arduino: // inside a string is not treated as a comment', () => {
  assertEq(runArduinoExpr('String s = "http://x"; // real comment', 's'), 'http://x');
});
test('arduino: #define and binary literals', () => {
  assertEq(runArduinoExpr('#define LED 13\nbyte b = B101;', '[LED, b]'), [13, 5]);
});
test('arduino: arrays and sizeof', () => {
  assertEq(runArduinoExpr('int pins[] = {2, 3, 4};\nint n = sizeof(pins) / sizeof(pins[0]);', 'n'), 3);
});
test('arduino: functions become async and get awaited', () => {
  const js = transpileArduino('void blink(int p) { delay(100); }\nvoid loop() { blink(13); }');
  assert(/async function blink\(p\)/.test(js), 'blink should be async: ' + js);
  assert(/await blink\(13\)/.test(js) && /await delay\(100\)/.test(js), 'calls should be awaited: ' + js);
});

/* ============ share links ============ */
test('share: LZW + base64url round-trips text, unicode and empty input', () => {
  for (const s of ['', 'a', 'abababababababab', 'Q̅ Σ1 µF − ✓ 💥', JSON.stringify(DEMOS.map(d => d.id))]) {
    const b = new TextEncoder().encode(s);
    assertEq(new TextDecoder().decode(lzwDecompress(fromB64url(toB64url(lzwCompress(b))))), s);
  }
  // long input crosses every code width up to 16 bits and the dictionary limit
  let big = ''; for (let i = 0; i < 40000; i++) big += String.fromCharCode(32 + ((i * 7919) % 90));
  const bb = new TextEncoder().encode(big);
  assertEq(new TextDecoder().decode(lzwDecompress(lzwCompress(bb))), big);
});
for (const d of DEMOS) {
  test(`share ${d.id}: link opens the same circuit`, () => {
    const a = buildDemo(d).toJSON();
    const r = decodeShare(encodeShare(d.level, a, d.id));
    assertEq([r.level, r.lesson], [d.level, d.id]);
    const circ = new Circuit(); circ.load(r.circuit);
    assertEq(circ.toJSON(), a);
  });
}
test('share: links stay short enough for chat apps', () => {
  for (const d of DEMOS) {
    const len = encodeShare(d.level, buildDemo(d).toJSON(), d.id).length;
    assert(len < 8000, `${d.id} link is ${len} characters`);
  }
});
test('share: damaged, cut-off and foreign links are rejected with a message', () => {
  const ok = encodeShare('beginner', buildDemo(DEMOS[0]).toJSON(), DEMOS[0].id);
  for (const bad of ['', 'hello', '9.' + ok.slice(2), ok.slice(0, ok.length / 2), '1.!!!']) {
    let msg = '';
    try { decodeShare(bad); } catch (e) { msg = e.message; }
    assert(msg, 'should reject ' + bad.slice(0, 20));
  }
});
test('share: sanitize removes script injection and bad values', () => {
  const evil = {
    comps: [
      { id: 'c1"><script>', type: 'clock', x: '3', y: 1e99, rot: 7, props: { hz: '<img src=x onerror=alert(1)>' } },
      { id: 'c2', type: 'pot', x: 0, y: 0, props: { pos: '"><svg onload=alert(1)>' } },
      { id: 'c3', type: 'bulb', x: 0, y: 0, props: { rated: '5"/><script>', label: 42 } },
      { id: 'c4', type: '__proto__', x: 0, y: 0 },
      { id: 'c5', type: 'dip4', x: 0, y: 0, props: { sw: 'yes' } },
    ],
    wires: [{ id: 'w9', pts: [[0, 0], ['1', 2]], color: 'red" onmouseover="alert(1)' }, { id: 'w10', pts: [[0, 0]] }],
  };
  const s = sanitizeCircuit(evil), txt = JSON.stringify(s);
  assert(!/[<>"]script|onerror|onload|onmouseover/.test(txt.replace(/\\"/g, '')), 'still contains injection: ' + txt);
  assertEq(s.comps.map(c => c.type), ['clock', 'pot', 'bulb', 'dip4']);
  assert(/^c\d+$/.test(s.comps[0].id), 'bad id kept: ' + s.comps[0].id);
  assertEq([s.comps[0].x, s.comps[0].rot, s.comps[0].props.hz], [3, 3, 1]);
  assertEq([s.comps[2].props.rated, s.comps[2].props.label], [5, '42']);
  assertEq(s.comps[3].props.sw, [false, false, false, false]);
  assertEq(s.wires.length, 1); assertEq(s.wires[0].color, '#2563eb'); assertEq(s.wires[0].pts, [[0, 0], [1, 2]]);
});
test('share: hasCode spots Arduino and ESP8266 circuits', () => {
  assert(hasCode(buildDemo(DEMOS.find(d => d.id === 'u-blink')).toJSON()), 'u-blink has code');
  assert(!hasCode(buildDemo(DEMOS.find(d => d.id === 'b-simple')).toJSON()), 'b-simple has no code');
});

/* ============ lesson goals ============ */
test('goals: every goal list belongs to a real lesson', () => {
  for (const id in LESSON_GOALS) assert(DEMOS.some(d => d.id === id), 'no lesson ' + id);
});
test('goals: every lesson has goals', () => {
  assertEq(DEMOS.filter(d => !LESSON_GOALS[d.id]).map(d => d.id), []);
});
for (const id in LESSON_GOALS) {
  test(`goals ${id}: not done at the start, each one reachable in order`, async () => {
    const sim = Sim.demo(id), tr = new GoalTracker(id);
    assertEq(tr.evaluate(sim.circ, sim.S, sim.now), [], 'goals already done at the start');
    // like the editor, check the goals after every change in the circuit
    const fresh = [];
    sim.onRun = () => fresh.push(...tr.evaluate(sim.circ, sim.S, sim.now));
    try {
      for (let i = 0; i < tr.goals.length; i++) {
        await tr.goals[i].solve(sim);
        fresh.push(...tr.evaluate(sim.circ, sim.S, sim.now));
        assert(fresh.includes(i), `goal ${i + 1} ("${tr.goals[i].text}") did not tick` + (sim.serial ? '\n    serial: ' + sim.serial.slice(-200) : ''));
      }
    } finally { sim.stopBoards(); }
    assert(tr.complete, 'lesson should be complete');
  });
}
test('goals: a later goal does not tick before the earlier ones', () => {
  const sim = Sim.demo('b-simple'), tr = new GoalTracker('b-simple');
  tr.evaluate(sim.circ, sim.S, sim.now); // bulb is off: goal 2 ("turn it off") is true but must wait
  assertEq([...tr.done], []);
  assertEq(tr.current(), 0);
});

/* ============ hints ============ */
const hintsOf = sim => diagnose(sim.circ, sim.S);
for (const d of DEMOS) {
  test(`hints ${d.id}: no hints on the untouched lesson`, () => {
    assertEq(hintsOf(Sim.demo(d.id)).map(h => h.text), []);
  });
}
function mini(build) { const b = builder(); build(b); return new Sim(b.circ); }
test('hints: battery shorted by a wire names the battery', () => {
  const sim = mini(b => { b.add('battery', 4, 4); b.w([4, 4], [6, 4], [6, 6], [4, 6]); });
  const h = hintsOf(sim);
  assert(h.length && h[0].kind === 'error' && /Battery's \+ and −/.test(h[0].text), JSON.stringify(h));
});
test('hints: burnt bulb explains its rating and the battery voltage', () => {
  const sim = Sim.demo('b-volts');
  sim.set(sim.all('switch').sort((a, b) => a.x - b.x)[2], true);
  const h = hintsOf(sim).find(x => /burnt out/.test(x.text));
  assert(h && /rated for 5 V/.test(h.text) && /12 V/.test(h.text), JSON.stringify(hintsOf(sim)));
});
test('hints: unpowered chip says which pins to connect', () => {
  const sim = Sim.demo('a-and');
  sim.circ.wires.filter(w => w.color === '#dc2626').forEach(w => sim.circ.remove(w)); sim.run();
  const h = hintsOf(sim).find(x => /no power/.test(x.text));
  assert(h && /pin 14 \(VCC\) to \+/.test(h.text) && !/GND/.test(h.text), JSON.stringify(hintsOf(sim)));
});
test('hints: reversed LED', () => {
  const sim = mini(b => { b.add('battery', 0, 0); b.add('led', 4, 0, { label: 'L' }); b.w([0, 0], [5, 0]); b.w([4, 0], [4, 2], [0, 2]); });
  const h = hintsOf(sim);
  assert(h.some(x => /LED "L" is the wrong way round/.test(x.text)), JSON.stringify(h));
});
test('hints: gate with an unconnected input', () => {
  const sim = mini(b => { b.add('logicin', 4, 2, { label: 'A' }); b.add('g_and', 8, 2); b.add('probe', 16, 3); b.w([4, 2], [8, 2]); b.w([13, 3], [16, 3]); });
  const h = hintsOf(sim);
  assertEq(h.map(x => x.kind), ['info']);
  assert(/Input B of the AND Gate/.test(h[0].text), h[0].text);
});
test('hints: a freshly placed gate with nothing connected stays quiet', () => {
  assertEq(hintsOf(mini(b => b.add('g_or', 8, 2))), []);
});
test('hints: 74HC chip with a used gate and an open input names the pin', () => {
  const sim = mini(b => {
    const ic = b.add('ic7408', 10, 10);
    b.add('vcc', 2, 4); b.add('gnd', 2, 20); b.add('logicin', 4, 16, { label: 'A' }); b.add('probe', 30, 16);
    b.w([2, 4], b.pin(ic, '14')); b.w([2, 20], b.pin(ic, '7'));
    b.w([4, 16], b.pin(ic, '1')); b.w(b.pin(ic, '3'), [30, 16]);
  });
  const h = hintsOf(sim);
  assertEq(h.map(x => x.kind), ['info'], JSON.stringify(h.map(x => x.text)));
  assert(/Pin 2 \(1B\) of the 74HC08/.test(h[0].text), h[0].text);
});

/* ============ progress and badges ============ */
const allDone = ids => Object.fromEntries(ids.map(id => [id, LESSON_GOALS[id].map((g, i) => i)]));
test('progress: empty store means nothing done and no badges', () => {
  const p = computeProgress({});
  assertEq([p.all.total, p.all.complete, p.goalsDone], [DEMOS.filter(d => !d.challenge).length, 0, 0]);
  assertEq(p.all.total, 49, 'challenges must not count as lessons');
  assertEq(earnedBadges(p), []);
});
test('progress: a finished lesson counts, a half-done one is "started"', () => {
  const p = computeProgress({ 'b-simple': [0, 1], 'b-series': [0] });
  assertEq([p.beginner.complete, p.beginner.started, p.goalsDone], [1, 1, 3]);
  assertEq(earnedBadges(p), ['first']);
});
test('progress: badges for groups, levels and everything', () => {
  const beg = DEMOS.filter(d => d.level === 'beginner').map(d => d.id);
  const b1 = earnedBadges(computeProgress(allDone(beg)));
  for (const id of ['first', 'electric', 'gates', 'adder', 'memory', 'timer', 'beginner']) assert(b1.includes(id), 'missing ' + id);
  assert(!b1.includes('advanced') && !b1.includes('all'), 'too many badges: ' + b1);
  assertEq(earnedBadges(computeProgress(allDone(DEMOS.map(d => d.id)))), BADGES.map(b => b.id));
});
test('progress: every badge names real lessons and groups', () => {
  const groups = new Set(DEMOS.map(lessonGroup));
  for (const b of BADGES) {
    for (const id of b.ids || b.any || []) assert(DEMOS.some(d => d.id === id), `${b.id}: no lesson ${id}`);
    if (b.group) assert(groups.has(b.group), `${b.id}: no group ${b.group}`);
  }
});
test('progress: code round-trips and loading merges instead of replacing', () => {
  const r = decodeProgress(encodeProgress({ 'b-simple': [0, 1], 'b-and': [0] }, 'Ali'));
  assertEq([r.store, r.name], [{ 'b-simple': [0, 1], 'b-and': [0] }, 'Ali']);
  assertEq(mergeStores({ 'b-and': [1], 'b-or': [0] }, r.store), { 'b-simple': [0, 1], 'b-and': [0, 1], 'b-or': [0] });
});
test('progress: junk in a code or in storage is ignored', () => {
  assertEq(cleanStore({ 'b-simple': [0, 1, 7, -1, 'x', 1.5, 1], 'nope': [0], '__proto__': [0], 'b-and': 'all' }), { 'b-simple': [0, 1] });
  for (const bad of ['', '1.', '2.abc', '1.!!']) { let msg = ''; try { decodeProgress(bad); } catch (e) { msg = e.message; } assert(msg, 'should reject ' + bad); }
});

/* ============ challenges ============ */
test('challenges: one per level each week, rotating, and every one comes round', () => {
  for (const level of ['beginner', 'advanced']) {
    const list = DEMOS.filter(d => d.challenge && d.level === level), seen = new Set();
    assert(list.length >= 2, level + ' needs challenges');
    for (let w = -3; w < list.length * 2; w++) seen.add(weeklyChallenge(level, CHALLENGE_EPOCH + w * 7 * 864e5 + 3600e3).id);
    assertEq(seen.size, list.length, level + ' rotation');
    assert(weeklyChallenge(level, CHALLENGE_EPOCH).id !== weeklyChallenge(level, CHALLENGE_EPOCH + 7 * 864e5).id, 'changes every week');
  }
});
test('challenges: the truth check leaves the student\'s switches as they were', () => {
  const sim = Sim.demo('c-xor-nand'), g = new GoalCtx(sim.circ, sim.S);
  sim.set(sim.find('logicin', 'A'), 1);
  g.truth(['A', 'B'], ['Y'], (a, b) => a !== b);
  assertEq([sim.find('logicin', 'A').props.on, sim.find('logicin', 'B').props.on], [true, false]);
});
test('challenges: an XOR gate does not pass the NAND-only rule', () => {
  const sim = Sim.demo('c-xor-nand'), tr = new GoalTracker('c-xor-nand');
  const x = sim.circ.addComp('g_xor', 12, 2);
  sim.circ.addWire([[4, 2], pinWorld(x, pinByName(x, 'A'))]); sim.circ.addWire([[4, 7], pinWorld(x, pinByName(x, 'B'))]);
  sim.circ.addWire([pinWorld(x, pinByName(x, 'Y')), [34, 5]]); sim.run();
  assertEq(tr.evaluate(sim.circ, sim.S, sim.now), [0], 'XOR works, so goal 1 ticks, but not the NAND-only goals');
});
test('challenges: a series answer lights the bulbs but is not bright enough', () => {
  const sim = Sim.demo('c-parallel'), tr = new GoalTracker('c-parallel');
  LESSON_GOALS['c-parallel'][0].solve(sim);
  assertEq(tr.evaluate(sim.circ, sim.S, sim.now), [0]);
});
test('challenges: the unchanged lesson code does not solve the Arduino challenges', async () => {
  const run = async (id, act) => {
    const sim = Sim.demo(id), tr = new GoalTracker(id), fresh = [];
    sim.onRun = () => fresh.push(...tr.evaluate(sim.circ, sim.S, sim.now));
    try { await sim.boot(); await act(sim); } finally { sim.stopBoards(); }
    return fresh;
  };
  assertEq(await run('c-countdown', s => s.wait(9000)), [], 'counting up is not a countdown');
  assertEq(await run('c-595-pattern', s => s.wait(9000)), [], 'running light / counter never holds 10101010');
  assertEq(await run('c-toggle', async s => { s.press(s.find('button'), true); await s.wait(100); s.press(s.find('button'), false); await s.wait(200); }), [], 'hold-to-light is not a toggle');
});
test('challenges: the 555 speed check reads the real parts', () => {
  const sim = Sim.demo('c-555-speed'), g = new GoalCtx(sim.circ, sim.S);
  assert(Math.abs(astableHz(g) - 1.385) < 0.01, 'start ≈ 1.38 Hz, got ' + astableHz(g));
  sim.find('capacitor').props.uf = 47; sim.run();
  assert(Math.abs(astableHz(g) - 0.295) < 0.01, '47 µF ≈ 0.29 Hz, got ' + astableHz(g));
});

/* ============ Urdu subtitles (Node only: reads the files) ============ */
if (typeof __read === 'function' && typeof VIDEOS !== 'undefined') {
  const secs = t => { const [h, m, s] = t.split(':'); return +h * 3600 + +m * 60 + +s; };
  test('subtitles: every tutorial video has a valid Urdu .vtt', () => {
    for (const v of VIDEOS) {
      const vtt = __read('videos/' + v.id + '.ur.vtt').replace(/\r\n/g, '\n'); // git on Windows may check out CRLF
      assert(vtt.startsWith('WEBVTT'), v.id + ': not a WebVTT file');
      const cues = [...vtt.matchAll(/^(\d\d:\d\d:\d\d\.\d{3}) --> (\d\d:\d\d:\d\d\.\d{3}).*\n(.+)$/gm)];
      assert(cues.length >= 4, v.id + ': only ' + cues.length + ' cues');
      let last = 0;
      for (const [, a, b, text] of cues) {
        assert(secs(a) >= last - 0.001 && secs(b) > secs(a), `${v.id}: cue ${a} out of order`);
        assert(/[\u0600-\u06FF]/.test(text), `${v.id}: cue without Urdu text: ${text}`);
        last = secs(b);
      }
    }
  });
}

/* ============ accounts: progress sync ============ */
test('account: signing in adds this browser\'s progress to the account', () => {
  const r = planProgressSync({ 'b-simple': [0, 1] }, '', 'u1', { 'b-and': [0] });
  assertEq(r, { store: { 'b-simple': [0, 1], 'b-and': [0] }, upload: true });
});
test('account: nothing is uploaded when the account already has it all', () => {
  assertEq(planProgressSync({ 'b-and': [0] }, 'u1', 'u1', { 'b-simple': [0], 'b-and': [0] }), { store: { 'b-simple': [0], 'b-and': [0] }, upload: false });
});
test('account: another student\'s progress on a shared computer is not merged', () => {
  assertEq(planProgressSync({ 'b-simple': [0, 1] }, 'someone-else', 'u1', { 'b-and': [0] }), { store: { 'b-and': [0] }, upload: false });
});
test('account: a reset lesson stays reset, a full reset replaces the account copy', () => {
  assertEq(planProgressSync({ 'b-and': [0] }, 'u1', 'u1', { 'b-simple': [0, 1], 'b-and': [0] }, { reset: ['b-simple'] }).store, { 'b-and': [0] });
  assertEq(planProgressSync({}, 'u1', 'u1', { 'b-simple': [0, 1] }, { replace: true }), { store: {}, upload: true });
});
test('account: junk from the server is cleaned, errors are explained in plain words', () => {
  assertEq(planProgressSync({}, '', 'u1', { 'b-simple': [0, 99], nope: [1] }).store, { 'b-simple': [0] });
  assertEq(planProgressSync({}, '', 'u1', null), { store: {}, upload: false });
  assertEq(accountErrorText({ message: 'Invalid login credentials' }), 'Wrong email or password.');
  assertEq(accountErrorText(new TypeError('Failed to fetch')), 'No connection to the sign-in service. Check your internet connection.');
});
if (typeof __read === 'function') {
  test('account: every page with the account button loads account.js, after analytics.js', () => {
    for (const f of ['index.html', 'beginner.html', 'advanced.html', 'tutorials.html', 'progress.html', 'privacy.html', 'classes.html']) {
      const h = __read(f), a = h.indexOf('js/analytics.js'), b = h.indexOf('js/account.js');
      assert(a > 0 && b > a, f + ': account.js must load after analytics.js');
      const app = h.indexOf('js/app.js'), pp = h.indexOf('js/progress-page.js');
      if (app > 0) assert(b < app, f + ': account.js must load before app.js');
      if (pp > 0) assert(b < pp, f + ': account.js must load before progress-page.js');
    }
  });
}

/* ============ classes: marking and results ============ */
test('classes: codes are cleaned up the way students type them', () => {
  assertEq(['k7m 3qp', ' K7-M3QP ', 'k7m3qpxx'].map(normalizeClassCode), ['K7M3QP', 'K7M3QP', 'K7M3QP']);
});
test('classes: an assignment is done when every goal of the lesson ticked', () => {
  const n = LESSON_GOALS['b-simple'].length, all = [...Array(n).keys()];
  assertEq(assignmentStatus({ 'b-simple': all }, 'b-simple', null, null).state, 'done');
  assertEq(assignmentStatus({ 'b-simple': [0] }, 'b-simple', null, null), { state: 'partial', done: 1, total: n, handedIn: false, completedAt: null });
  assertEq(assignmentStatus({}, 'b-simple', null, null).state, 'none');
  assertEq(assignmentStatus({}, 'b-simple', { complete: true, has_circuit: true, completed_at: '2026-12-01T10:00:00Z' }, null).state, 'done');
});
test('classes: due dates give late and missing', () => {
  const n = LESSON_GOALS['b-and'].length, all = [...Array(n).keys()];
  const due = '2026-12-10T18:59:59Z', after = Date.parse('2026-12-11T00:00:00Z'), before = Date.parse('2026-12-09T00:00:00Z');
  assertEq(assignmentStatus({ 'b-and': all }, 'b-and', { complete: true, completed_at: '2026-12-12T08:00:00Z' }, due, after).state, 'late');
  assertEq(assignmentStatus({ 'b-and': all }, 'b-and', { complete: true, completed_at: '2026-12-09T08:00:00Z' }, due, after).state, 'done');
  assertEq(assignmentStatus({ 'b-and': [0] }, 'b-and', null, due, after).state, 'missing');
  assertEq(assignmentStatus({ 'b-and': [0] }, 'b-and', null, due, before).state, 'partial');
  assertEq(assignmentStatus({ 'b-and': [0, 99, -1, 'x'] }, 'b-and', null, null).done, 1);
});
test('classes: the goal most of the class is stuck on', () => {
  const stores = [{ 'b-series': [0] }, { 'b-series': [0, 1] }, { 'b-series': [0] }, {}, { 'b-series': [0, 1, 2, 3] }];
  const s = stuckGoal(stores, 'b-series');
  assertEq([s.index, s.count], [1, 2]);
  assertEq(s.text, LESSON_GOALS['b-series'][1].text);
  assertEq(stuckGoal([{}, {}], 'b-series'), null);
});
test('classes: CSV quotes commas and defuses formulas in student names', () => {
  assertEq(toCsv([['Student', 'Lesson'], ['Khan, Ali', '=HYPERLINK("x")'], ['@cmd', 'Done "late"']]),
    'Student,Lesson\r\n"Khan, Ali","\'=HYPERLINK(""x"")"\r\n\'@cmd,"Done ""late"""\r\n');
});
test('classes: a due date picked in the form round-trips', () => {
  assertEq(dueToInput(dueFromInput('2026-12-18')), '2026-12-18');
  assertEq([dueFromInput(''), dueFromInput('18/12/2026'), dueToInput(null)], [null, null, '']);
});
if (typeof __read === 'function') {
  test('classes: pages load classes.js after account.js, and the SQL locks tables to signed-in users', () => {
    for (const f of ['beginner.html', 'advanced.html', 'classes.html']) {
      const h = __read(f), a = h.indexOf('js/account.js'), c = h.indexOf('js/classes.js');
      assert(a > 0 && c > a, f + ': classes.js must load after account.js');
    }
    const sql = __read('supabase/phase3-classes.sql');
    for (const t of ['classes', 'class_members', 'assignments', 'submissions']) {
      assert(sql.includes(`alter table public.${t} enable row level security`), t + ': no RLS');
      assert(new RegExp(`revoke all on [^;]*public\\.${t}\\b[^;]*from anon`).test(sql), t + ': anon not revoked');
    }
  });
}

/* ============ sandbox and page safety ============ */
test('sandbox: the translator refuses import and awaits pin reads and time', () => {
  let msg = ''; try { transpileArduino('void setup() { import("x"); }'); } catch (e) { msg = e.message; }
  assert(/import/.test(msg), 'import should be refused');
  assert(!/import/.test(transpileArduino('void setup() { Serial.println("import ok in a string"); }').replace(/"[^"]*"/g, '')), 'a string may say import');
  const js = transpileArduino('void loop() { if (digitalRead(2) == HIGH && millis() > 5) { int v = analogRead(A0); } }');
  assert(/await digitalRead\(2\)/.test(js) && /await millis\(\)/.test(js) && /await analogRead\(A0\)/.test(js), js);
});
test('sandbox: a board stops when its code sends a command the simulator does not know', async () => {
  const sim = Sim.demo('u-blink'); await sim.boot();
  const m = sim.mcus[0];
  assert(m.alive, 'board should run');
  let threw = null; try { m.exec('eval', ['alert(1)']); } catch (e) { threw = e; }
  assert(threw === MCU_RT.STOP && !m.alive, 'unknown command must stop the board');
  assert(/does not accept/.test(sim.serial), sim.serial);
  await sim.boot(); const m2 = sim.mcus[0];
  threw = null; try { m2.exec('digitalWrite', [{ toString() { return 13; } }, 1]); } catch (e) { threw = e; }
  assert(threw === MCU_RT.STOP && !m2.alive, 'objects as arguments must stop the board');
});
test('sandbox: the worker lockdown leaves only plain JavaScript', () => {
  const proto = { fetch() {}, importScripts() {}, indexedDB: {}, postMessage() {} };
  const g = Object.assign(Object.create(proto), { Math, JSON, Promise, setTimeout() {}, localStorage: {}, navigator: {} });
  const F = Function.prototype.constructor;
  // run on a copy of the global shape; the real Function.prototype is restored afterwards
  const fp = Object.getOwnPropertyDescriptor(Function.prototype, 'constructor');
  const protos = [function () { }, async function () { }, function* () { }, async function* () { }].map(f => Object.getPrototypeOf(f));
  const saved = protos.map(p => Object.getOwnPropertyDescriptor(p, 'constructor'));
  const realDefine = Object.defineProperty;
  Object.defineProperty = (o, k, d) => protos.includes(o) && k === 'constructor' ? o : realDefine(o, k, d); // keep the test runner working
  try { MCU_RT.lockdown(g); } finally { Object.defineProperty = realDefine; }
  for (const k of ['fetch', 'importScripts', 'indexedDB', 'postMessage', 'setTimeout', 'localStorage', 'navigator']) assert(g[k] === undefined, k + ' left');
  assert(g.Math === Math && g.JSON === JSON && g.Promise === Promise, 'plain JavaScript kept');
  assert(Function.prototype.constructor === F && fp && saved.length === 4, 'test runner untouched');
});
if (typeof __read === 'function') {
  test('safety: every page has a Content Security Policy and no inline script', () => {
    for (const f of ['index.html', 'beginner.html', 'advanced.html', 'tutorials.html', 'progress.html', 'privacy.html', 'classes.html']) {
      const h = __read(f);
      const m = /http-equiv="Content-Security-Policy" content="([^"]+)"/.exec(h);
      assert(m, f + ': no policy');
      assert(/script-src 'self'/.test(m[1]) && !/unsafe-inline'?[^;]*;?/.test(m[1].split(';').find(d => d.trim().startsWith('script-src'))), f + ': scripts must be own files only');
      assert(/object-src 'none'/.test(m[1]) && /base-uri 'none'/.test(m[1]), f + ': object/base');
      assert(!/<script>/.test(h) && !/ on[a-z]+="/.test(h), f + ': inline script or handler');
      if (/unsafe-eval/.test(m[1])) assert(/beginner|advanced/.test(f), f + ': only the labs compile Arduino code');
    }
    const vb = __read('vbrowser.html');
    assert(/default-src 'none'/.test(vb) && /form-action 'none'/.test(vb), 'virtual browser must not reach the network');
    assert(/sandbox="allow-scripts allow-forms"/.test(__read('js/app.js')), 'virtual browser frame must stay sandboxed (no allow-same-origin)');
  });
}
