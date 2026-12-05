# PinSketch — notes for Claude

Browser breadboard simulator for teaching electronics (beginner + advanced labs, 46 lessons, Arduino/ESP8266). Static site on GitHub Pages: plain HTML/CSS/JS, no build step, works offline. See README.md for the file layout and simulation model.

## Working rules
- Keep it build-free: plain `<script>` files that share globals; each `js/*.js` also exports via `module.exports` for the Node tests.
- Run the tests after any engine, part or lesson change: open `tests/index.html` in a browser, or `node tests/run-node.js`. GitHub Actions runs them on every push. Add a test in `tests/specs.js` for new parts/lessons (`Sim.demo(id)`, `find`, `set`, `press`, `dip`, `advance(ms)`, `lit`).
- `app.js` calls `track(...)` from `js/analytics.js`, so every page that loads `app.js` (including `tools/video-maker/tutor.html`) must load `analytics.js` first.
- `share.js`, `goals.js` and `hints.js` load before `app.js` on `beginner.html` and `advanced.html`. `app.js` checks they exist, so the video maker (`tutor.html`) leaves out `share.js` and `goals.js` to keep recordings free of the share button and goal checklist.
- New lesson: add goals in `js/goals.js` (`LESSON_GOALS`) with a `check` and a `solve`; the tests prove each goal is reachable and not already done at the start. A new solver warning should become a hint in `js/hints.js`, with a test.
- Anything loaded from a link or a file goes through `sanitizeCircuit()`. Part `draw()` functions interpolate some props without `esc()`; that is only safe because sanitize forces each prop to the type of its default.
- Never put the Supabase account password in code. The site only needs the publishable (anon) key.

## Roadmap status (Dec 2026)
**Phase 0 — foundations: done** (PR #1, merged): test suite (210 tests), CI, anonymous Supabase analytics, `addComp` undefined-props fix.
Phase 0 follow-ups (all done):
- Analytics is on (Dec 2026): `supabase/schema.sql` has been run and `ANALYTICS.key` holds the publishable key. Read the data in the Supabase dashboard (project: https://auweozxcfzowxxxhmlbv.supabase.co).
- Videos (84 MB) stay in git for now (owner decision, Dec 2026). Don't move or remove them unless asked.
- License: all rights reserved (LICENSE file). Don't add open-source license headers.

**Phase 1 — sharing and "did I get it right?": built (Dec 2026), branch `phase1/share-goals-hints`**
1. Share links (`js/share.js`): LZW-compressed circuit in `#c=`, no backend; largest lesson link ≈ 2.4k chars. Code from links/files asks before the first run. Still open: run MCU code in a Web Worker / sandboxed iframe (`mcu.js` uses `new AsyncFn` in the page).
2. Lesson goals (`js/goals.js`): all 19 beginner lessons plus a-bb, a-and, a-half, u-blink. Still open: goals for the other advanced lessons (Arduino goals need a running board, so they can't be proven in the Node tests yet).
3. Hints (`js/hints.js`): shorts (names the parts), burnt parts (rating vs supply), chips without power (which pin), reversed LED/buzzer/capacitor, unconnected beginner-gate inputs, Arduino runtime warnings. Not yet: floating inputs on 74HC chips.
4. "Start here": lesson 1 shows a Start-here checklist; landing page button renamed. Still open: **test on a real phone** (only checked in a simulated browser).

**Phase 2 — learning product**: progress and badges in localStorage, weekly challenges, practicals matched to local syllabi (DAE/FSc/BS digital logic labs), Urdu subtitles, short clips from the video maker.

**Phase 3 — backend only after real usage**: Supabase accounts, cloud save, teacher classrooms, submissions graded by goal checks.

**Phase 4 — money**: classroom/institution licences first, then Pro.
