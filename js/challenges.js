/* PinSketch — weekly challenges ("build it yourself")
 * A challenge is a lesson (in DEMOS, with challenge: true) that starts almost empty: only the
 * labelled inputs and outputs are placed. Its goals check what the circuit DOES (truth tables,
 * brightness), not how it looks, so any working design passes. Rule goals ("only NAND gates")
 * give a stretch target. Each goal's solve() builds a working answer, so the tests prove every
 * challenge can be solved. Load after demos.js and goals.js.
 */
'use strict';

// the week the challenge rotation starts (a Monday); one beginner + one advanced challenge per week
const CHALLENGE_EPOCH = Date.UTC(2026, 11, 7);
function weeklyChallenge(level, now) {
  const list = DEMOS.filter(d => d.challenge && d.level === level);
  if (!list.length) return null;
  const w = Math.floor(((now === undefined ? Date.now() : now) - CHALLENGE_EPOCH) / (7 * 864e5));
  return list[((w % list.length) + list.length) % list.length];
}

/* ---------- helpers for starting circuits and for the tests' solutions ---------- */
const CH_IN_X = 4, CH_OUT_X = 34;
function chInputs(b, labels) { labels.forEach((l, i) => b.add('logicin', CH_IN_X, 2 + i * 5, { label: l })); }
function chOutput(b, label, y) { b.add('probe', CH_OUT_X, y === undefined ? 7 : y, { label }); }
// tests only: add a part and wire pins together
const chPart = (s, type, x, y, props) => s.circ.addComp(type, x, y, props);
const chPin = (s, ref, pin) => { const c = typeof ref === 'string' ? s.circ.comps.find(k => k.props.label === ref) : ref; return pinWorld(c, pinByName(c, pin)); };
const chWire = (s, a, pa, b, pb) => s.circ.addWire([chPin(s, a, pa), chPin(s, b, pb)]);
const chGate = (s, type, x, y, inA, inB) => { // inA/inB: [ref, pin]
  const g = chPart(s, type, x, y);
  chWire(s, inA[0], inA[1], g, 'A');
  if (inB) chWire(s, inB[0], inB[1], g, 'B');
  return g;
};
const BUILD_TIP = '<p class="tip">Turn on <b>✏️ Edit</b> (E), drag gates from <b>🧩 Parts</b>, and drag from pin to pin to wire them. Your goals tick themselves when the circuit works for <i>every</i> input combination. Stuck? The <b>🔢 Truth table</b> tab shows what your circuit does.</p>';

function challenge(d) { demo(Object.assign({ challenge: true }, d)); LESSON_GOALS[d.id] = d.goals; delete d.goals; }

/* ============================== BEGINNER ============================== */
challenge({
  id: 'c-parallel', level: 'beginner', title: 'Challenge: two bright bulbs', desc: 'One switch, two bulbs, both at full brightness',
  info: `<h3>⭐ Challenge: two bright bulbs</h3>
  <p>Wire the battery, the switch and the two bulbs so that <b>the switch turns both bulbs on and off</b>, and both shine at <b>full brightness</b>.</p>
  <p>Hint: think back to lesson 2, <i>Series vs parallel</i>.</p>${BUILD_TIP}`,
  build: b => {
    b.add('battery', 4, 6); b.add('switch', 9, 2, { label: 'Switch' });
    b.add('bulb', 18, 2, { label: 'Bulb 1' }); b.add('bulb', 18, 8, { label: 'Bulb 2' });
    b.note(4, -2, 'Wire it up: one switch controls both bulbs');
  },
  goals: [
    { text: 'The switch turns BOTH bulbs on and off.', check: g => g.truth(['Switch'], ['Bulb 1', 'Bulb 2'], s => [s, s]),
      solve: s => { // a series answer: passes goal 1 only
        const bat = s.find('battery');
        chWire(s, bat, '+', 'Switch', 'A'); chWire(s, 'Switch', 'B', 'Bulb 1', 'A'); chWire(s, 'Bulb 1', 'B', 'Bulb 2', 'A'); chWire(s, 'Bulb 2', 'B', bat, '-'); s.run();
      } },
    { text: 'Both bulbs shine at FULL brightness when the switch is on.', check: g => g.withInputs({ Switch: 1 }, () => ['Bulb 1', 'Bulb 2'].every(l => g.level(g.outputPart(l)) >= 0.9)) && g.truth(['Switch'], ['Bulb 1', 'Bulb 2'], s => [s, s]),
      solve: s => { // rewire in parallel
        s.circ.wires.slice().forEach(w => s.circ.remove(w));
        const bat = s.find('battery');
        chWire(s, bat, '+', 'Switch', 'A'); chWire(s, 'Switch', 'B', 'Bulb 1', 'A'); chWire(s, 'Switch', 'B', 'Bulb 2', 'A');
        chWire(s, 'Bulb 1', 'B', bat, '-'); chWire(s, 'Bulb 2', 'B', bat, '-'); s.run();
      } },
  ],
});

challenge({
  id: 'c-alarm', level: 'beginner', title: 'Challenge: burglar alarm', desc: 'Armed AND (door OR window)',
  info: `<h3>⭐ Challenge: burglar alarm</h3>
  <p>The <b>Alarm</b> lamp must light only when the alarm is <b>Armed</b> and the <b>Door</b> or the <b>Window</b> (or both) is open.</p>
  <ul><li>Armed = 0: the alarm never sounds.</li><li>Armed = 1: it sounds if Door = 1 or Window = 1.</li></ul>${BUILD_TIP}`,
  build: b => { chInputs(b, ['Armed', 'Door', 'Window']); chOutput(b, 'Alarm'); },
  goals: [
    { text: 'Alarm = Armed AND (Door OR Window), for all 8 combinations.', check: g => g.truth(['Armed', 'Door', 'Window'], ['Alarm'], (a, d, w) => a && (d || w)),
      solve: s => { const o = chGate(s, 'g_or', 12, 6, ['Door', 'Y'], ['Window', 'Y']); const a = chGate(s, 'g_and', 22, 3, ['Armed', 'Y'], [o, 'Y']); chWire(s, a, 'Y', 'Alarm', 'A'); s.run(); } },
    { text: 'Bonus: use only 2 gates.', check: g => g.gates().length <= 2 && g.truth(['Armed', 'Door', 'Window'], ['Alarm'], (a, d, w) => a && (d || w)), solve: s => s.run() },
  ],
});

challenge({
  id: 'c-majority', level: 'beginner', title: 'Challenge: majority vote', desc: 'Light up when at least 2 of 3 vote yes',
  info: `<h3>⭐ Challenge: majority vote</h3>
  <p>Three judges vote with <b>A</b>, <b>B</b> and <b>C</b>. The <b>Pass</b> lamp lights when <b>at least two</b> of them vote 1.</p>
  <p>Hint: "at least two" means A and B, or B and C, or A and C.</p>${BUILD_TIP}`,
  build: b => { chInputs(b, ['A', 'B', 'C']); chOutput(b, 'Pass'); },
  goals: [
    { text: 'Pass = 1 when two or three inputs are 1, for all 8 combinations.', check: g => g.truth(['A', 'B', 'C'], ['Pass'], (a, b, c) => a + b + c >= 2),
      solve: s => {
        const ab = chGate(s, 'g_and', 12, 1, ['A', 'Y'], ['B', 'Y']), bc = chGate(s, 'g_and', 12, 7, ['B', 'Y'], ['C', 'Y']), ac = chGate(s, 'g_and', 12, 13, ['A', 'Y'], ['C', 'Y']);
        const o1 = chGate(s, 'g_or', 20, 3, [ab, 'Y'], [bc, 'Y']), o2 = chGate(s, 'g_or', 27, 6, [o1, 'Y'], [ac, 'Y']);
        chWire(s, o2, 'Y', 'Pass', 'A'); s.run();
      } },
    { text: 'Bonus: use 5 gates or fewer.', check: g => g.gates().length <= 5 && g.truth(['A', 'B', 'C'], ['Pass'], (a, b, c) => a + b + c >= 2), solve: s => s.run() },
  ],
});

challenge({
  id: 'c-2way', level: 'beginner', title: 'Challenge: staircase light', desc: 'Two switches, either one flips the light',
  info: `<h3>⭐ Challenge: staircase light</h3>
  <p>A staircase light has one switch <b>Down</b>stairs and one <b>Up</b>stairs. Flipping <i>either</i> switch must change the <b>Light</b>.</p>
  <p>That is XOR, but here you may only use <b>AND</b>, <b>OR</b> and <b>NOT</b> gates. Hint: Light = (Down AND NOT Up) OR (NOT Down AND Up).</p>${BUILD_TIP}`,
  build: b => { chInputs(b, ['Down', 'Up']); chOutput(b, 'Light', 5); },
  goals: [
    { text: 'Flipping either switch changes the Light (all 4 combinations).', check: g => g.truth(['Down', 'Up'], ['Light'], (d, u) => d !== u),
      solve: s => {
        const nd = chGate(s, 'g_not', 10, 9, ['Down', 'Y']), nu = chGate(s, 'g_not', 10, 13, ['Up', 'Y']);
        const a1 = chGate(s, 'g_and', 18, 1, ['Down', 'Y'], [nu, 'Y']), a2 = chGate(s, 'g_and', 18, 9, [nd, 'Y'], ['Up', 'Y']);
        const o = chGate(s, 'g_or', 26, 4, [a1, 'Y'], [a2, 'Y']); chWire(s, o, 'Y', 'Light', 'A'); s.run();
      } },
    { text: 'Use only AND, OR and NOT gates (no XOR, XNOR, NAND or NOR).', check: g => g.onlyGates(['g_and', 'g_or', 'g_not']) && g.truth(['Down', 'Up'], ['Light'], (d, u) => d !== u), solve: s => s.run() },
  ],
});

challenge({
  id: 'c-xor-nand', level: 'beginner', title: 'Challenge: XOR from NAND', desc: 'Build XOR with only NAND gates',
  info: `<h3>⭐ Challenge: XOR from NAND only</h3>
  <p>Make <b>Y = A XOR B</b> (Y is 1 when the inputs are different) using <b>only NAND gates</b>. Lesson 10 showed that NAND can build every gate.</p>
  <p>Expert target: it can be done with just <b>4</b> NAND gates.</p>${BUILD_TIP}`,
  build: b => { chInputs(b, ['A', 'B']); chOutput(b, 'Y', 5); },
  goals: [
    { text: 'Y = A XOR B for all 4 combinations.', check: g => g.truth(['A', 'B'], ['Y'], (a, b) => a !== b),
      solve: s => {
        const n1 = chGate(s, 'g_nand', 10, 4, ['A', 'Y'], ['B', 'Y']);
        const n2 = chGate(s, 'g_nand', 18, 1, ['A', 'Y'], [n1, 'Y']), n3 = chGate(s, 'g_nand', 18, 8, [n1, 'Y'], ['B', 'Y']);
        const n4 = chGate(s, 'g_nand', 26, 4, [n2, 'Y'], [n3, 'Y']); chWire(s, n4, 'Y', 'Y', 'A'); s.run();
      } },
    { text: 'Use only NAND gates.', check: g => g.onlyGates(['g_nand']) && g.truth(['A', 'B'], ['Y'], (a, b) => a !== b), solve: s => s.run() },
    { text: 'Expert: only 4 NAND gates.', check: g => g.onlyGates(['g_nand']) && g.gates().length <= 4 && g.truth(['A', 'B'], ['Y'], (a, b) => a !== b), solve: s => s.run() },
  ],
});

/* ============================== ADVANCED ============================== */
challenge({
  id: 'c-led', level: 'advanced', title: 'Challenge: safe LED', desc: 'Put an LED and its resistor on the breadboard',
  info: `<h3>⭐ Challenge: a safe LED</h3>
  <p>The breadboard rails are powered. Move the <b>LED</b> and the <b>resistor</b> onto the board and wire them so the LED lights, with the resistor <b>in series</b> to limit the current.</p>
  <ul><li>The LED's long leg (anode, A) must face the <b>+</b> side.</li><li>Each column of 5 holes is connected inside the board.</li></ul>${BUILD_TIP}`,
  build: b => {
    const bb = b.add('breadboard', 0, 0, { cols: 30 }); bbPower(b, bb);
    b.add('led', 8, 24, { color: 'green', label: 'LED' }); b.add('resistor', 14, 24, { ohms: '330' });
    b.note(6, 21, 'Move these onto the breadboard ↓');
  },
  goals: [
    { text: 'Make the LED light.', check: g => g.lit('led', 'LED'),
      solve: s => {
        const bb = s.find('breadboard'), led = s.find('led'), r = s.find('resistor');
        const H = (row, col) => [bb.x + col + 1, bb.y + BB_ROWS[row]], R = (rail, col) => [bb.x + col + 1, bb.y + BB_RAILS[rail]];
        [led.x, led.y] = H('e', 10); [r.x, r.y] = H('d', 11);
        s.circ.addWire([R('t+', 10), H('a', 10)]); s.circ.addWire([H('a', 15), R('t-', 15)]); s.run();
      } },
    { text: 'The resistor is in series with the LED, protecting it.', check: g => { const l = g.outputPart('LED'); return g.isLit(l) && g.parts('resistor').some(r => ['A', 'K'].some(p => g.connected(l, p, r, 'A') || g.connected(l, p, r, 'B'))); }, solve: s => s.run() },
  ],
});

challenge({
  id: 'c-and-chip', level: 'advanced', title: 'Challenge: wire the 74HC08', desc: 'Connect DIP switches, chip and LED yourself',
  info: `<h3>⭐ Challenge: wire a logic chip</h3>
  <p>The 74HC08 (four AND gates) is powered and the LED is ready. Add the <b>three signal wires</b> so that the LED shows <b>DIP 1 AND DIP 2</b>.</p>
  <ul><li>Gate 1 uses pin 1 (1A), pin 2 (1B) and output pin 3 (1Y).</li><li>Hover over a pin or a hole to see what it is.</li></ul>${BUILD_TIP}`,
  build: b => {
    // the 74HC08 lesson without the wires that touch chip pins 1, 2 and 3
    const full = buildDemo(DEMOS.find(d => d.id === 'a-and')), S = new Solver(full); S.run();
    const ic = full.comps.find(c => c.type === 'ic7408'), sig = ['1', '2', '3'].map(p => S.root(ic, p));
    for (const c of full.comps) b.add(c.type, c.x, c.y, clone(c.props), c.rot);
    for (const w of full.wires) if (!sig.includes(S.uf.find(pkey(...w.pts[0]))) && !sig.includes(S.uf.find(pkey(...w.pts[w.pts.length - 1])))) b.circ.addWire(w.pts, w.color);
    for (const n of b.circ.comps.filter(c => c.type === 'note')) n.props.text = 'Add 3 wires: DIP 1 → pin 1, DIP 2 → pin 2, pin 3 → LED';
  },
  goals: [
    { text: 'The LED shows DIP 1 AND DIP 2 for all 4 switch settings.', check: g => g.truth([{ dip: 0, sw: 0 }, { dip: 0, sw: 1 }], ['Y'], (a, b) => a && b),
      solve: s => { // copy the missing wires from the full lesson
        const have = new Set(s.circ.wires.map(w => JSON.stringify(w.pts)));
        for (const w of buildDemo(DEMOS.find(d => d.id === 'a-and')).wires) if (!have.has(JSON.stringify(w.pts))) s.circ.addWire(w.pts, w.color);
        s.run();
      } },
  ],
});

// start a challenge from an existing lesson's circuit (same parts, wires and code)
function copyLesson(b, id, note) {
  const src = buildDemo(DEMOS.find(d => d.id === id));
  for (const c of src.comps) b.add(c.type, c.x, c.y, clone(c.props), c.rot);
  for (const w of src.wires) b.circ.addWire(w.pts, w.color);
  if (note) for (const n of b.circ.comps.filter(c => c.type === 'note')) n.props.text = note;
}
// blink rate of a 555 astable from its parts: f = 1.44 / ((R1 + 2·R2) · C)
function astableHz(g) {
  const t = g.one('ne555'); if (!t) return 0;
  const on = (c, p, pin) => g.connected(c, p, t, pin);
  const rs = g.parts('resistor'), r2 = rs.find(r => (on(r, 'A', '7') && on(r, 'B', '6')) || (on(r, 'A', '6') && on(r, 'B', '7')));
  const r1 = rs.find(r => r !== r2 && (on(r, 'A', '7') || on(r, 'B', '7')));
  const cap = g.parts('capacitor').find(c => on(c, '+', '6'));
  if (!r1 || !r2 || !cap) return 0;
  return 1.44 / ((ohmsOf(r1.props.ohms) + 2 * ohmsOf(r2.props.ohms)) * (+cap.props.uf || 0) * 1e-6);
}
const blinking = (g, m, label) => { (g.lit('led', label) ? m.on = 1 : m.off = 1); return !!(m.on && m.off); };
const setCode = (s, type, fn) => { const c = s.find(type); c.props.code = fn(c.props.code); };
const tap = async (s, label) => { s.press(s.find('button', label), true); await s.wait(80); s.press(s.find('button', label), false); await s.wait(300); };

challenge({
  id: 'c-555-speed', level: 'advanced', title: 'Challenge: speed up the 555', desc: 'Retune R2 or C for a faster blink',
  info: `<h3>⭐ Challenge: speed up the 555</h3>
  <p>This 555 blinks about <b>1.4 times per second</b>. Change parts in <b>⚙ Properties</b> (select a resistor or the capacitor) so it blinks <b>between 2.5 and 5 times per second</b>.</p>
  <p>The formula: <b>f = 1.44 / ((R1 + 2·R2) × C)</b>. R1 is the 10k resistor, R2 runs from pin 7 to pin 6, and C sits on pin 6.</p>
  <p class="tip">Work it out on paper first, then check it on the breadboard. A smaller R2 or C means a faster blink.</p>`,
  build: b => copyLesson(b, 'a-555', 'Make it blink 2.5 to 5 times per second'),
  goals: [
    { text: 'Make the LED blink between 2.5 and 5 times per second.', check: (g, m) => { const f = astableHz(g); return blinking(g, m, 'OUT') && f >= 2.5 && f <= 5; },
      solve: s => { s.circ.comps.find(c => c.type === 'resistor' && c.props.ohms === '47k').props.ohms = '22k'; s.run(); s.advance(1200); } },
    { text: 'Expert: make it about 10 times per second (9 to 11 Hz).', check: (g, m) => { const f = astableHz(g); return blinking(g, m, 'OUT') && f >= 9 && f <= 11; },
      solve: s => { s.circ.comps.find(c => c.type === 'resistor' && c.props.ohms === '22k').props.ohms = '2.2k'; s.run(); s.advance(600); } },
  ],
});

challenge({
  id: 'c-toggle', level: 'advanced', title: 'Challenge: toggle button', desc: 'One press on, next press off (Arduino)',
  info: `<h3>⭐ Challenge: a toggle button</h3>
  <p>Right now the LED is only on <b>while</b> you hold the button. Change the sketch in <b>💻 Code</b> so that each <b>press</b> switches the LED: press once, it stays on; press again, it stays off.</p>
  <ul><li>Keep a variable <code>bool ledOn</code>, and flip it with <code>ledOn = !ledOn;</code></li>
  <li>Flip it only when the button <i>changes</i> from HIGH to LOW (an <b>edge</b>), or it will flicker while held. Lesson <i>Arduino: Button + LED</i> shows how.</li></ul>
  <p class="tip">After editing, press <b>▶ Run code</b>, then try the button.</p>`,
  build: b => copyLesson(b, 'u-button'),
  goals: [
    { text: 'Press and release the button: the LED turns on and STAYS on.', check: (g, m) => { if (g.pressed()) m.p = 1; return g.held(m, !!m.p && !g.pressed() && g.lit('led') && g.running('uno'), 150); },
      solve: async s => {
        setCode(s, 'uno', () => `const int buttonPin = 2;
const int ledPin = 13;
bool ledOn = false;
int lastState = HIGH;

void setup() {
  pinMode(buttonPin, INPUT_PULLUP);
  pinMode(ledPin, OUTPUT);
}

void loop() {
  int state = digitalRead(buttonPin);
  if (state == LOW && lastState == HIGH) {
    ledOn = !ledOn;
    digitalWrite(ledPin, ledOn ? HIGH : LOW);
  }
  lastState = state;
  delay(10);
}
`);
        await s.boot(); await s.wait(100); await tap(s, 'Pin 2');
      } },
    { text: 'Press it again: the LED turns off and stays off.', check: (g, m) => { if (g.pressed()) m.p = 1; return g.held(m, !!m.p && !g.pressed() && !g.lit('led') && g.running('uno'), 150); }, solve: async s => tap(s, 'Pin 2') },
  ],
});

challenge({
  id: 'c-countdown', level: 'advanced', title: 'Challenge: countdown', desc: 'Make the 7-segment count 9 → 0 (Arduino)',
  info: `<h3>⭐ Challenge: countdown</h3>
  <p>The sketch counts <b>up</b> from 0 to 9. Change it in <b>💻 Code</b> so the display counts <b>down</b>: 9, 8, 7 … 0, like a launch countdown.</p>
  <p>Hint: only the <code>for</code> loop in <code>loop()</code> needs to change: where it starts, when it stops, and which way it steps.</p>
  <p class="tip">Press <b>▶ Run code</b> after editing and watch the display.</p>`,
  build: b => copyLesson(b, 'u-7seg'),
  goals: [
    { text: 'The display counts down (9, 8, 7 …) for at least 4 steps in a row.', check: (g, m) => {
      const d = g.digit();
      if (d >= 0 && d !== m.last) { if (m.last !== undefined) m.down = d === m.last - 1 ? (m.down || 0) + 1 : 0; m.last = d; }
      return (m.down || 0) >= 4 && g.running('uno');
    }, solve: async s => { setCode(s, 'uno', c => c.replace('for (int n = 0; n <= 9; n++)', 'for (int n = 9; n >= 0; n--)')); await s.boot(); await s.wait(4500); } },
  ],
});

challenge({
  id: 'c-595-pattern', level: 'advanced', title: 'Challenge: shift register pattern', desc: 'Light every other LED with the 74HC595',
  info: `<h3>⭐ Challenge: every other LED</h3>
  <p>Change the sketch in <b>💻 Code</b> so the eight LEDs show <b>10101010</b>: every other LED on, and they <b>stay</b> like that.</p>
  <ul><li><code>show(pattern)</code> sends 8 bits to the 74HC595: bit 0 → Q0 … bit 7 → Q7.</li>
  <li>Binary 10101010 is 170 in decimal. You can also write it as <code>B10101010</code>.</li></ul>
  <p class="tip">Replace what is inside <code>loop()</code> with a single <code>show(...)</code> and a short <code>delay</code>, then press <b>▶ Run code</b>.</p>`,
  build: b => copyLesson(b, 'u-595'),
  goals: [
    { text: 'The LEDs show every other one on (10101010 or 01010101).', check: g => {
      const bits = [0, 1, 2, 3, 4, 5, 6, 7].map(i => g.lit('led', 'Q' + i) ? 1 : 0).join('');
      return g.running('uno') && (bits === '01010101' || bits === '10101010');
    }, solve: async s => { setCode(s, 'uno', c => c.replace(/void loop\(\) \{[\s\S]*$/, 'void loop() {\n  show(B10101010);\n  delay(200);\n}\n')); await s.boot(); await s.wait(300); } },
  ],
});

if (typeof module !== 'undefined') module.exports = Object.assign(module.exports || {}, { weeklyChallenge, CHALLENGE_EPOCH });
