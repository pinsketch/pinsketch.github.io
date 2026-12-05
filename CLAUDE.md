# PinSketch — notes for Claude

Browser breadboard simulator for teaching electronics (beginner + advanced labs, 46 lessons, Arduino/ESP8266). Static site on GitHub Pages: plain HTML/CSS/JS, no build step, works offline. See README.md for the file layout and simulation model.

## Working rules
- Keep it build-free: plain `<script>` files that share globals; each `js/*.js` also exports via `module.exports` for the Node tests.
- Run the tests after any engine, part or lesson change: open `tests/index.html` in a browser, or `node tests/run-node.js`. GitHub Actions runs them on every push. Add a test in `tests/specs.js` for new parts/lessons (`Sim.demo(id)`, `find`, `set`, `press`, `dip`, `advance(ms)`, `lit`).
- `app.js` calls `track(...)` from `js/analytics.js`, so every page that loads `app.js` (including `tools/video-maker/tutor.html`) must load `analytics.js` first.
- Never put the Supabase account password in code. The site only needs the publishable (anon) key.

## Roadmap status (Dec 2026)
**Phase 0 — foundations: done** (PR #1, merged): test suite (210 tests), CI, anonymous Supabase analytics, `addComp` undefined-props fix.
Phase 0 follow-ups (all done):
- Analytics is on (Dec 2026): `supabase/schema.sql` has been run and `ANALYTICS.key` holds the publishable key. Read the data in the Supabase dashboard (project: https://auweozxcfzowxxxhmlbv.supabase.co).
- Videos (84 MB) stay in git for now (owner decision, Dec 2026). Don't move or remove them unless asked.
- License: all rights reserved (LICENSE file). Don't add open-source license headers.

**Phase 1 — sharing and "did I get it right?" (next)**
1. Share links: compress the circuit JSON into the URL hash (no backend). Circuits containing Arduino/ESP code must ask before running, since that code runs as JavaScript in the page (`mcu.js` uses `new AsyncFn`); longer term, run it in a Web Worker / sandboxed iframe.
2. Lesson goal checks: per-lesson conditions (e.g. "LED 2 lights when A and B are 1") checked automatically; reuse the `Sim` harness ideas. This later powers challenges and classroom grading.
3. Plain-language hints from what the solver already detects: shorts, oscillation, burnt parts, unpowered ICs, floating inputs, digitalWrite before pinMode.
4. "Start here" first lesson; test on a real phone.

**Phase 2 — learning product**: progress and badges in localStorage, weekly challenges, practicals matched to local syllabi (DAE/FSc/BS digital logic labs), Urdu subtitles, short clips from the video maker.

**Phase 3 — backend only after real usage**: Supabase accounts, cloud save, teacher classrooms, submissions graded by goal checks.

**Phase 4 — money**: classroom/institution licences first, then Pro.
