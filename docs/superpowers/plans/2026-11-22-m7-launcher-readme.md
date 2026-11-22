# M7 Launcher and README Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Quiz night starts with a double-click: `Start Quiz.command` finds Node 22, installs and builds only when needed, runs the server in a restart loop, prints the LAN URL and opens the host and board in Chrome. A README explains router setup, joining, the TV, making games, settings, troubleshooting and the measured results (spec §13 M7, §14).

**Architecture:** One bash script at the repo root, testable through a few environment variables (no browser, temp data dir, fixed port). The server's entry point gains one env var for the data dir. The README is plain Markdown with screenshots already in `docs/screens/`.

**Tech Stack:** bash (macOS `/bin/bash` 3.2 compatible), Node 22, Vitest (script smoke test), Markdown.

## Global Constraints

- Spec §11.5 (crash → restart loop, port in use → next 10 ports), §12.6 (manual checks), §13 M7, §14 (README contents).
- macOS only. The script must run with the system `/bin/bash` (3.2): no associative arrays, no `mapfile`, no `${var,,}`.
- Node 22 is required; the shell default on this Mac is Node 18 (`/usr/local/bin/node`). Homebrew's `node@22` is keg-only at `/opt/homebrew/opt/node@22/bin` (Apple Silicon) or `/usr/local/opt/node@22/bin` (Intel).
- No new dependencies. No emojis in files. No Jeopardy name, logo, fonts or music; no Apple logos.
- Commits end with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.

---

## Execution Order

| Wave | Tasks (parallel) |
|---|---|
| 1 | Task 1 (launcher + smoke test) ‖ Task 2 (README) |
| 2 | Task 3 (controller: real double-click run, review, cleanup) |

---

### Task 1: `Start Quiz.command`

**Files:**
- Create: `Start Quiz.command` (mode 755), `server/src/launcher.test.ts`
- Modify: `server/src/main.ts` (CLI only: `QUIZ_DATA_DIR`), `package.json` (nothing unless a script helps)

**Interfaces:**
- Env vars the script honours (for tests and power users; documented in the README):
  - `QUIZ_NO_OPEN=1` — don't open browsers.
  - `QUIZ_NO_SETUP=1` — skip the install/build checks.
  - `QUIZ_DATA_DIR=<dir>` — passed through to the server (server CLI reads it; default `<repo>/data`).
  - `PORT=<n>` — already supported by the server CLI.
- Server CLI (`server/src/main.ts`, the `if (process.argv[1] …)` block only): `const dataDir = process.env.QUIZ_DATA_DIR || join(root, 'data')`.

**Behaviour (in order):**
1. `cd` to the script's own directory (`cd "$(dirname "$0")"`), so double-clicking from Finder works. Title the Terminal window (`printf '\033]0;Quiz Board\007'`).
2. **Node 22:** prepend `/opt/homebrew/opt/node@22/bin:/usr/local/opt/node@22/bin:/opt/homebrew/bin` to `PATH`; require `node` with major version ≥ 22. Otherwise print: "Quiz Board needs Node 22. Install it with: brew install node@22" (and the Homebrew install hint if `brew` is missing), wait for Enter, exit 1.
3. **Install (unless `QUIZ_NO_SETUP`):** if `node_modules` is missing, or `package-lock.json` is newer than `node_modules/.package-lock.json`, run `npm ci`. Before it, say "Installing (needs internet once)…". On failure: explain that the first run needs internet, wait for Enter, exit 1.
4. **Build (unless `QUIZ_NO_SETUP`):** if `web/dist/index.html` is missing, or any file under `web/src`, `shared/src`, `web/index.html` or `web/vite.config.ts` is newer than it (`find … -newer web/dist/index.html | head -1`), run `npm run build`. On failure: show the error, wait for Enter, exit 1.
5. **Restart loop:** run the server with `node --import tsx server/src/main.ts` (equivalent of `npm start -w server` without npm's extra process; check how `tsx` is resolved from the root — use `npx tsx server/src/main.ts` if simpler) with its output piped through `tee` to `$TMPDIR/quiz-board.log` (or a per-run file) so the script can read the URLs.
   - Trap INT/TERM: forward to the server and stop the loop (no restart after Ctrl+C or closing the window).
   - Server exit code 0 → stop. Non-zero after running ≥ 10 s → print "The server stopped unexpectedly; restarting in 2 s…" and restart. Non-zero within 10 s of starting (lock held by another server, bad data, port range exhausted) → don't loop: print "The server could not start (see the message above)." wait for Enter, exit 1.
6. **Open (unless `QUIZ_NO_OPEN`), first successful start only:** wait (max 20 s) for the log line `Host:   http://localhost:<port>/host`, then:
   - If Google Chrome is installed (`open -Ra "Google Chrome"` succeeds): `open -na "Google Chrome" --args --new-window "http://localhost:<port>/host"` and `open -na "Google Chrome" --args --new-window --app="http://localhost:<port>/board"`.
   - Otherwise `open` both URLs in the default browser and print "For the full glass effect use Google Chrome."
   - Print once: "Drag the Board window to the TV (extended display, not mirrored) and press Control+Command+F for full screen. Phones join at: <Phones URL from the log>".
7. When the loop ends (Ctrl+C), print "Quiz Board stopped. Your games and scores are saved in <data dir>." and keep the window open with "Press Enter to close." only when stdin is a terminal (`[ -t 0 ]`), so tests don't hang.

**Smoke test (`server/src/launcher.test.ts`, Vitest, `timeout: 60_000`):** requires `web/dist/index.html` (skip with a clear message if missing). Spawn `bash "Start Quiz.command"` with `QUIZ_NO_OPEN=1 QUIZ_NO_SETUP=1 QUIZ_DATA_DIR=<tmp> PORT=<free port>` and stdin not a TTY; then:
1. Wait for "Quiz Board is running" in stdout; `fetch('http://127.0.0.1:<port>/host')` → 200.
2. Find the server's node PID (e.g. `lsof -ti tcp:<port>` or read it from a line the script prints: have the script print `server pid <n>` after each start — simplest), `process.kill(pid, 'SIGKILL')` → the script prints the restart message and the server answers again within 10 s.
3. Send SIGINT to the script → it exits 0 within 5 s and the port is free.
4. A second case: start the script twice on the same data dir; the second one exits 1 quickly with "could not start" (lock held) and does not loop.

- [ ] **Step 1:** Add `QUIZ_DATA_DIR` to the server CLI. Write the smoke test; run it — fails (no script).
- [ ] **Step 2:** Write the script; `chmod +x`; run the test until green; also run the script by hand once (`./"Start Quiz.command"` with `QUIZ_NO_OPEN=1`) and Ctrl+C it.
- [ ] **Step 3:** `npx vitest run && npm run typecheck` green.
- [ ] **Step 4: Commit** `feat: Start Quiz.command launcher (Node 22 check, install/build when needed, restart loop, opens host and board)`

---

### Task 2: README

**Files:**
- Create: `README.md`
- Read for facts (don't change): spec §1–§15, `docs/perf/glass-fps.md`, `docs/captive-portal-test.md`, `shared/src/csv.ts` (CSV header and option format), `shared/src/types.ts` (settings), `web/src/host/**` (tabs, buttons), `shared/src/play.ts` (`hostKeyAction` for the key table), screenshots in `docs/screens/m4`, `m5/e2e`, `m6/e2e`.

**Sections (spec §14 plus what a host needs on the night), short and scannable, tables where comparison helps:**
1. **What it is** — one paragraph + 2–3 screenshots (board grid, phone buzzer/options, host clue panel).
2. **What you need** — Mac (Apple Silicon or Intel) with macOS, Node 22 (`brew install node@22`), Google Chrome (recommended), a Wi-Fi router, a TV as a second display, phones.
3. **Quick start** — double-click `Start Quiz.command` (first time: right-click → Open if macOS blocks it; first run needs internet to install); what it does (install/build when needed, restarts on a crash, opens host + board); stopping (Ctrl+C or close the window); where data lives (`data/`); the env vars `QUIZ_NO_OPEN`, `QUIZ_NO_SETUP`, `QUIZ_DATA_DIR`, `PORT` (one line each).
4. **Router setup** (§14): WAN unplugged, AP/client isolation off, no guest network, DHCP reservation for the Mac, Mac on Ethernet, for the captive portal: DHCP DNS pointed at the Mac. Picking the LAN IP in host settings when the Mac has several interfaces.
5. **macOS** — allow incoming connections when the firewall asks; ports 53/80 only for the captive portal.
6. **The TV** — extended display not mirrored; drag the Board window there; Control+Command+F; Chrome for the full glass effect; the board steps down its glass automatically and the host sees "Board: tier N".
7. **Players joining** — "Airplane mode on → Wi-Fi on → scan"; the two QR codes; Android "Stay connected?" → Yes; iPhone auto-lock tip; reconnecting keeps name and score; captive portal (off by default; what it does; turn on in settings after the phone test).
8. **Running the game** — host tabs (Play / Edit / Library); a typical clue flow (open → buzzers → judge; MC both modes; reveal; Daily Double; final; podium); undo; reset board and scores; single-screen fallback `/board?host=1`; host PIN for using another device. **Host keys table** from `hostKeyAction` (Space, B, O, A, Enter, Backspace, 1–9, Shift+1–9, T, Esc, F, Z/Cmd+Z).
9. **Making a game** — the editor (tiles, warnings, structure, value ladder, game settings incl. each setting in a table with default and meaning), clue panel (MC options, images: pick/drag/paste, downscale to 1920 px WebP), final round, preview; library (new, duplicate, rename, delete to trash, open rules); zip export/import; **CSV format** with the exact header `category,value,type,question,answer,options,correct`, an example file of 3 lines (one open, one choice with `A) …|B) …|C) …`, escaping `\|`), and the import rules (one new round, line-numbered errors, blank rows skipped).
10. **Timing and fairness** — 4–6 sentences: clock sync, scheduled buzzer opening, ranking by press time with ms margins, ≈ for near ties, late-press flag, early-buzz lockout.
11. **Results** — the Chrome fps table from `docs/perf/glass-fps.md` (copy the summary lines; link the file), Safari "to be measured: open `/style?fps=1`", captive-portal results "pending the phone test in `docs/captive-portal-test.md`" with an empty results table to fill in. Be honest: nothing is claimed that wasn't measured.
12. **Before the night: checklist** (§12.6) — real iOS + Android join by QR with WAN unplugged; locked screen and Wi-Fi drop keep name and score; TV extended; a test buzz round with the Buzzer Test.
13. **Troubleshooting** — phones can't open the page (same Wi-Fi, firewall, client isolation, wrong LAN IP in settings), Android uses mobile data (airplane mode), port busy (server picks the next; rescan), "another server is using this data folder", board looks flat (Safari/Firefox → Chrome; tier override in settings), scores look wrong (undo, adjust by clicking a score), editor read-only (game started → reset).
14. **For developers** — `npm test`, `npm run e2e` (installed Chrome), `npm run fps`, `npm run dev:server` / `dev:web`, repo layout (from spec §2), where the spec and plans are.

- [ ] **Step 1:** Write `README.md`; every fact checked against the code (commands, test ids aren't needed; key bindings, setting names/defaults, CSV format, env vars as specified in Task 1).
- [ ] **Step 2:** Check all links and image paths exist (`ls` each).
- [ ] **Step 3: Commit** `docs: README (setup, router, joining, TV, running and making games, CSV, results, troubleshooting)`

---

### Task 3: Controller

- [ ] Run `Start Quiz.command` for real (as a double-click would: `open "Start Quiz.command"` launches Terminal) with the default data dir; confirm Chrome opens host and board, then stop it.
- [ ] Whole-branch review (most capable model) incl. README accuracy against the code.
- [ ] Remove merged agent worktrees (`git worktree list`; for each under `.claude/worktrees/` whose branch is merged into main and whose status is clean: `git worktree remove` and delete the branch).
- [ ] Ledger; "Overall progress: 100%" with the list of what remains for the user (Safari fps, captive-portal phone test, real-device checks).
