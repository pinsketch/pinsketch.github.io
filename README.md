# PinSketch

A breadboard circuit simulator for teaching electronics and digital logic. It runs entirely in the browser: open `index.html` by double-clicking it. No server, build step or internet connection is needed.

| Page | What it is |
|---|---|
| `index.html` | Landing page |
| `progress.html` | My progress: lessons done, goals ticked, 14 badges, move progress to another device (link or file), printout for a teacher |
| `beginner.html` | Beginner level: battery, bulbs, LEDs, switches, buttons, buzzer, motor, logic gates (AND/OR/NOT/NAND/NOR/XOR/XNOR), 16×2 LCD, 7-segment display, truth tables, NE555, capacitors, battery voltage (1.5–24 V), 19 lessons |
| `advanced.html` | Advanced level: breadboard, 74HC00/02/04/08/32/74/86/138/283/393/595, CD4017/4060/4511 and NE555 chips, 32.768 kHz crystal, capacitors, DIP switches, potentiometer, I2C LCD, Arduino UNO and ESP8266 programmed in C++, Serial Monitor, virtual Wi-Fi browser, 30 lessons (555 timers, crystal 1 Hz timer, counters, flip-flops, decoder, shift register, 2-bit and 4-bit adders, BCD decoder, SR latch, Arduino and ESP8266 projects) |

## Files
- `js/core.js`: circuit engine. Grid points are joined into nets, each net gets a logic level, and lamps light when there is a current path from + to −.
- `js/parts.js`: every component (pins, drawing and behaviour). Add a new part with `defPart(...)`, or a new chip with `defIC(...)`.
- `js/mcu-run.js`: Arduino C++ → JavaScript translator and the Arduino/ESP8266 API (pins, PWM, Serial, LiquidCrystal_I2C, WiFi, ESP8266WebServer). In the browser it runs inside a locked-down Web Worker, so code from links or hand-ins cannot reach the page, storage or the network. `js/mcu.js` is the page's side: it starts the worker, checks every command, and drives the simulated circuit. `vbrowser.html` is the sealed page that shows an ESP8266's web pages.
- `js/demos.js`: lessons and demo circuits. Add one with `demo({...})`.
- `js/goals.js`: lesson goals that tick themselves when the student gets a step right (`LESSON_GOALS`). Each goal has a `check` (reads the live circuit) and a `solve` (used by the tests to prove the goal can be reached).
- `js/hints.js`: `diagnose()` turns what the solver detects (short circuits, burnt parts, chips without power, reversed LEDs, unconnected gate inputs) into plain-language hints shown on the canvas.
- `js/share.js`: share links. The whole circuit is compressed into the link (`#c=...`), so no server is needed. Circuits from links and files are cleaned by `sanitizeCircuit()` before they load.
- `js/challenges.js`: weekly "build it yourself" challenges (5 beginner, 6 advanced). They start with only labelled inputs and outputs; goals check what the circuit does with a truth-table check (`g.truth`), plus rule goals like "only NAND gates". `weeklyChallenge(level)` picks this week's one.
- `js/progress.js`: progress and badges from the saved goals (`computeProgress`, `BADGES`, `earnedBadges`) and progress codes (`encodeProgress`/`decodeProgress`; loading merges, never removes). `js/progress-page.js` runs `progress.html`.
- `js/account.js`: accounts (Google or email sign-in through Supabase), progress synced to the account, circuits saved to the account (`Account.circuits`). Loads `js/vendor/supabase.js` (supabase-js 2.120.0, MIT) only when needed. Tables and access rules: `supabase/phase3.sql`; one-time setup: `supabase/SETUP-AUTH.md`. `privacy.html` is the privacy policy.
- `js/classes.js`: classrooms (Phase 3): join codes, assignments, hand-ins, and the marking helpers (`assignmentStatus`, `stuckGoal`, `toCsv`, tested). `classes.html` + `js/classes-page.js` is the Classes page (students join and see assignments; teachers create classes, assign lessons and see results). The lab shows "Assigned to you" lessons and hands in the circuit when every goal ticks. Tables and access rules: `supabase/phase3-classes.sql`.
- `js/icons.js`: the interface icons (Lucide, ISC licence, see `THIRD-PARTY-NOTICES.md`), inserted into each page by script so they also work from `file://`. `icon('save')` returns an inline SVG. Regenerate with `tools/build_icons.py` (it holds the list of names).
- `css/style.css`: one set of design tokens per theme (`--surface`, `--line`, `--text`, `--accent`…); components only use tokens.
- `js/theme.js`: light/dark theme. Loaded in `<head>` on every page; the visitor's choice is remembered, otherwise the device setting is used. Light colors are one block at the end of `css/style.css`.
- `js/app.js`: editor UI (drag and drop, wiring, undo, panels, autosave to localStorage, share dialog, goal checklist, hint banner).
- `css/style.css`: all styles.

## Simulation model (simplified, for teaching)
- Signals are HIGH (1), LOW (0), floating, or short-circuit.
- Unconnected inputs read LOW.
- Animated yellow dots show current flowing from + to −, and white dashes show logic signals.
- Buzzers really beep (Web Audio, about 2 kHz, pitch editable, Arduino `tone()` sets the pitch). The 🔊 button mutes them.
- **Edit mode** (E): ON to place parts and draw wires, OFF (play mode) to only use switches, buttons and knobs.
- Every net carries a real voltage. Batteries can be 1.5–24 V, bulbs burn out above their rating, and 74HC chips stop above 6 V.
- Capacitors use a small analog RC solver (backward Euler), so RC delays, fading LEDs and NE555 timing follow the real formulas.
- Bulbs in series share brightness, LEDs conduct one way only, and resistors pass a "weak" level (for pull-ups and pull-downs).
- 74HC chips need VCC and GND connected before they work.

## Share links
- **🔗 Share** in the toolbar copies a link that contains the whole circuit. Opening it loads a copy; the student's own previous circuit stays one Undo away.
- Arduino/ESP8266 code from a link, a file or a hand-in never starts by itself. When it runs, it runs in a sealed sandbox (a Web Worker with no access to the page, sign-in, storage or network). Every page also has a Content Security Policy that only allows PinSketch's own script files.
- Links work across the beginner and advanced pages (the page redirects to the right level). Links made from a `file://` copy only work on that computer.

## Video tutorials
- `tutorials.html` lists all 46 videos (17 beginner, 29 advanced). Each lesson's video also appears at the top of its Lesson panel.
- The videos are in `videos/` (`<lesson-id>.mp4` plus a `.jpg` poster) and listed in `js/videos.js`.
- **Urdu subtitles:** every video has `videos/<id>.ur.vtt`, shown with the **اردو** button next to each video (off by default, remembered). `js/subs.js` attaches them. Translations live in `tools/video-maker/subs/ur.json` (one line per narration step); `python tools/video-maker/make_subs.py` times them from each video's soundtrack and writes the .vtt files. Subtitles only load over http(s), not from a `file://` page.
- `tools/video-maker/` regenerates them. You don't need to upload it to the web server.

## Tests
- Open `tests/index.html` in a browser (double-click works). It runs the real circuit engine on every part and every lesson: each lesson must build without warnings and survive save → open; key lessons are checked against real behaviour (truth tables, every 4-bit sum on the 74HC283, the SR latch, 555 timing, Arduino translation).
- `node tests/run-node.js` runs the same tests in Node. Arduino/ESP8266 lessons run their real code on a simulated clock (`sim.boot()`, `await sim.wait(ms)`, `sim.type(text)`, `await sim.http(path)`), so seconds of `delay()` take milliseconds. Besides behaviour, the tests check that every share link round-trips, every lesson goal can be reached in order, and no lesson shows a hint when untouched. GitHub runs them on every push (`.github/workflows/tests.yml`).
- Add a test in `tests/specs.js`. `Sim.demo(id)` builds a lesson; `find`, `set`, `press`, `dip`, `advance(ms)` and `lit` drive it.

## Analytics
- `js/analytics.js` sends anonymous events (`page_view`, `lesson_open`, `first_wire`, `part_add`, `board_run`, `file_save`, `file_open`, `video_play`, `share_create`, `share_open`, `goal_done`, `lesson_complete`, `hint_shown`, `badge_earned`, `progress_export`, `progress_import`, `theme`, `account_start`, `account_signin`, `cloud_open`, `cloud_save`, `cloud_load`) to Supabase. Only a random per-tab id is stored, never names or circuits.
- Setup: run `supabase/schema.sql` once in the Supabase SQL Editor, then put the project's **publishable (anon) key** in `ANALYTICS.key`. It is off until the key is set, on `localhost`/`file://` (add `?track=1` to test) and when Do Not Track is on.
- Example queries (funnel, top lessons, phone vs computer) are at the bottom of `supabase/schema.sql`.
