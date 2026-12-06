# PinSketch — notes for Claude

Browser breadboard simulator for teaching electronics (beginner + advanced labs, 46 lessons, Arduino/ESP8266). Static site on GitHub Pages: plain HTML/CSS/JS, no build step, works offline. See README.md for the file layout and simulation model.

## Working rules
- Keep it build-free: plain `<script>` files that share globals; each `js/*.js` also exports via `module.exports` for the Node tests.
- Run the tests after any engine, part or lesson change: open `tests/index.html` in a browser, or `node tests/run-node.js`. GitHub Actions runs them on every push. Add a test in `tests/specs.js` for new parts/lessons (`Sim.demo(id)`, `find`, `set`, `press`, `dip`, `advance(ms)`, `lit`).
- `app.js` calls `track(...)` from `js/analytics.js`, so every page that loads `app.js` (including `tools/video-maker/tutor.html`) must load `analytics.js` first.
- `share.js`, `goals.js` and `hints.js` load before `app.js` on `beginner.html` and `advanced.html`. `app.js` checks they exist, so the video maker (`tutor.html`) leaves out `share.js` and `goals.js` to keep recordings free of the share button and goal checklist.
- New lesson: add goals in `js/goals.js` (`LESSON_GOALS`) with a `check` and a `solve`; the tests prove each goal is reachable and not already done at the start (a test fails if a lesson has no goals). Arduino goals use an async `solve` with `await s.boot()` / `await s.wait(ms)`.
- MCU timers go through `app.clock` (`this.T` in `mcu.js`); never call `setTimeout`/`performance.now` directly in the MCU class, or the tests' simulated clock breaks.
- Theme: new UI colors need a `[data-theme="light"]` override at the end of `css/style.css`. Check both themes with headless Chrome (`--blink-settings=preferredColorScheme=1` forces light). A new solver warning should become a hint in `js/hints.js`, with a test.
- Anything loaded from a link or a file goes through `sanitizeCircuit()`. Part `draw()` functions interpolate some props without `esc()`; that is only safe because sanitize forces each prop to the type of its default.
- Never put the Supabase account password in code. The site only needs the publishable (anon) key.

## Security rules (Dec 2026 hardening)
- Arduino/ESP code never runs in the page. `js/mcu-run.js` (`MCU_RUNTIME`) is turned into a blob Web Worker that deletes every browser API except plain JavaScript (no storage, network, importScripts, postMessage, Function/eval constructors) before compiling the code; the translator refuses `import`. The code talks to the page only through `host.call`/`host.req` ops; `MCU.exec` in `js/mcu.js` accepts only the ops in `ops()` with plain number/string arguments, clamps them, and stops the board on anything else. New Arduino API = runner function in `createRunner` + host op in `ops()`; reads that need the circuit go in `ASYNC_API` (they become `await`). Tests run the same runner in-process (`app.inProcess`).
- Every page has a meta Content-Security-Policy: scripts only from our own files (no inline `<script>` or `on…=` handlers; put page code in `js/*-page.js`). Only the two labs add `'unsafe-eval'` + `worker-src blob:` for the code worker. A new external service needs its origin in `connect-src`.
- The ESP8266 virtual browser is `vbrowser.html` in a sandboxed frame (no `allow-same-origin`) with its own `default-src 'none'` policy; the lab's `frame-src 'self'` stops it navigating elsewhere. Use `app.showPage(html)`, never `srcdoc`.
- `js/theme.js` refuses to run inside another site's frame (clickjacking).
- Text from circuits, links, accounts or classes is always `esc()`-ed before `innerHTML` (the Truth table header once was not).
- Database: wrong join codes are counted (`join_attempts`, 10/hour/account). Check policy changes with the PGlite test (teacher, students, outsider, anon).

## Design rules (Dec 2026 redesign)
- Mature, tool-like look: neutral graphite surfaces, one accent (blue), amber only for the brand mark. No emoji anywhere in the interface or in goal/hint/toast texts; use `icon('name')` from `js/icons.js` (add new names to `tools/build_icons.py` and rerun it). Name UI places in plain words ("the Code tab", "Edit mode").
- Colors only through the tokens in `css/style.css`; both themes must be checked (headless Chrome screenshots).

## Roadmap status (Dec 2026)
**Phase 0 — foundations: done** (PR #1, merged): test suite (210 tests), CI, anonymous Supabase analytics, `addComp` undefined-props fix.
Phase 0 follow-ups (all done):
- Analytics is on (Dec 2026): `supabase/schema.sql` has been run and `ANALYTICS.key` holds the publishable key. Read the data in the Supabase dashboard (project: https://auweozxcfzowxxxhmlbv.supabase.co).
- Videos (84 MB) stay in git for now (owner decision, Dec 2026). Don't move or remove them unless asked.
- License: all rights reserved (LICENSE file). Don't add open-source license headers.

**Phase 1 — sharing and "did I get it right?": built (Dec 2026), branch `phase1/share-goals-hints`**
1. Share links (`js/share.js`): LZW-compressed circuit in `#c=`, no backend; largest lesson link ≈ 2.4k chars. Code from links/files/hand-ins never starts by itself (pressing Run is the go-ahead); it runs in the sealed worker (see Security rules).
2. Lesson goals (`js/goals.js`): all 49 lessons, each proven reachable by the tests (Arduino ones on a simulated clock).
3. Hints (`js/hints.js`): shorts (names the parts), burnt parts (rating vs supply), chips without power (which pin), reversed LED/buzzer/capacitor, unconnected beginner-gate inputs, Arduino runtime warnings. Also 74HC gate chips with a used gate and an open input.
4. "Start here": lesson 1 shows a Start-here checklist; landing page button renamed. Phone layout checked in headless Chrome at 390 px (drawer ✕ / tap-outside close, top bar fits); still worth a real-phone check.

**Also done (Dec 2026):** light theme (`js/theme.js`, ☀️/🌙 button on every page).

**Phase 2 — learning product**
- Done (Dec 2026): progress page + 14 badges (`progress.html`, `js/progress.js`), ✓ marks in the lesson list, badge toast, progress link/file to move devices (merges), printout for teachers. Progress is per browser (localStorage `pinsketch-goals`); accounts come in Phase 3.
- Done (Dec 2026): weekly challenges (`js/challenges.js`; rotation starts Mon 7 Dec 2026). New challenge = `challenge({...})` with labelled inputs/outputs in `build` and goals using `g.truth(...)`; its `solve` must build a working answer (the tests run it). 11 challenges: 5 beginner, 6 advanced. Time-based goals use `g.held(mem, cond, ms)`; the editor re-checks goals every 200 ms while a board runs.
- Done (Dec 2026): Urdu subtitles for all 46 videos (`videos/*.ur.vtt`, `js/subs.js`, `tools/video-maker/make_subs.py` + `subs/ur.json`). Draft translation by Claude: **needs review by a native Urdu speaker** (owner to arrange). A narration change in `lessons.js` must be mirrored in `subs/ur.json` (same number of lines per lesson) and `make_subs.py <id>` rerun; a Node test checks every video has a valid .vtt.
- Dropped by owner: syllabus practicals. Later: short clips for social media.
- Next: practicals matched to local syllabi (DAE/FSc/BS digital logic labs), Urdu subtitles, short clips from the video maker.

**Phase 3 — accounts and classrooms (started Dec 2026, branch `phase3/accounts`)**
Owner decisions: sign-in with Google + email/password; anyone can mark themselves a teacher; classes are private, students join with a code.
- Step 0 (owner, done): Google OAuth client (Google Auth Platform, app published, no logo so no brand review yet), Supabase Google + Email providers on, Confirm email on, Site URL and redirect URLs set. Email goes through the owner's Gmail (app password, smtp.gmail.com:465, ~500/day) until there is a domain; then switch to Resend/Brevo/SES in Supabase SMTP settings (no code change). Templates in SETUP-AUTH.md part D. Steps in `supabase/SETUP-AUTH.md`.
- Step 1 (built): `supabase/phase3.sql` (profiles, progress, circuits; RLS: own rows only; `delete_my_account()`), `js/account.js`, "My circuits" dialog in the editor, sign-in button on every page, `privacy.html`. Progress stays in localStorage and is merged with the account copy (`planProgressSync`, tested); `pinsketch-goals-owner` stops one student's progress landing in the next student's account on a shared computer; sign-out clears the browser copy. Circuits from the account still go through `sanitizeCircuit()` and keep their `untrusted` flag.
- Steps 2-4 (built, branch `phase3/classes`): `supabase/phase3-classes.sql` (classes with server-made 6-letter codes, `join_class()` / `renew_class_code()`, assignments, submissions stamped by the database so they cannot be back-dated; teachers read only their own students' names/progress/hand-ins, students never see each other). `classes.html` is both the student and the teacher page; the lab lists "Assigned to you" and hands in the circuit when every goal ticks. Marking is client-side goal checks (a determined student could fake it through the API; fine for classwork, not exams).
- Testing the SQL: the access rules were checked in an in-memory Postgres (PGlite) with Supabase-like roles; keep doing that for policy changes (teacher, two students, outsider, anon).
- Next (step 5, with the owner): Google app verification (privacy page is live with a contact address), a real-phone test, a pilot class.

**Phase 4 — money**: classroom/institution licences first, then Pro.
