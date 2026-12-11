# Quiz Board — Design Spec

Date: 2026-11-21 · Status: approved design, pending spec review

A quiz-night game in the style of a TV answer-and-question board show. It runs on one Mac with **no internet**: a standalone Wi-Fi router, the Mac running a local server and the host screen, a TV (extended display) showing the board, and players' phones as buzzers and answer pads. Clues are open answer (host judges) or multiple choice (app judges). The UI follows an Apple Liquid Glass–inspired style.

No show name, logo, fonts or music; no Apple logos or icons. Reference projects (ceopardy and JParty are GPL-3.0; EricKarschner37/Jeopardy, theGrue/jeopardy and spj2401Dev/jeopardy have no license; liquid-glass-react and archisvaze/liquid-glass are MIT) are used for ideas only. No code is copied.

---

## 1. Decisions log

Agreed deviations from and additions to the original brief:

| # | Decision |
|---|---|
| D1 | Clock sync uses an **interval-intersection estimator** over the last 60 s, not the lowest RTT of the last 10 samples (§5.1). |
| D2 | Buzzers open at a **scheduled time** `openAt = now + lead` (lead ≈ 200 ms, auto ≥ the worst player RTT). Every screen arms at the same instant (§5.2). |
| D3 | A late-arriving press that would beat the already-locked #1 is placed at #2 and **flagged for the host** ("late, swap?"). The order isn't changed automatically. |
| D4 | Tier-3 glass is detected with `CSS.supports('backdrop-filter','url(#x)')` **and** `'userAgentData' in navigator`. There is no UA-string parsing, and the host can override (Auto/3/2/1). |
| D5 | Wi-Fi, LAN IP, port, host PIN, glass and captive-portal settings live in an **app-level** `data/settings.json`. Gameplay settings stay with each game. |
| D6 | The server uses plain `node:http` + `ws` (no Fastify). Images are downscaled **in the browser** with a canvas before upload, so there are no native dependencies. |
| D7 | **Node 22** is required. The machine has 18.17, so install it with `brew install node@22`. |
| D8 | Team mode is **one answer per team**: the first teammate to buzz, tap or wager locks the team in. |
| D9 | Joining uses **two QR codes plus a captive portal**. Scanning the Wi-Fi code opens the join page automatically; the Play code stays as a fallback. It is built as a spike in M2 and kept only if it works on real iOS and Android phones (§4.3). |
| D10 | Players reconnect by session token **or by known IP address** (with a "Continue as Anna?" prompt). The IP route covers captive-portal pages, whose storage may be separate or wiped. |
| D11 | Screen wake: show a "turn off auto-lock" tip and use the Wake Lock API only where the browser grants it. No looping-video trick. Reconnect covers a locked screen. |

---

## 2. Stack

| Part | Choice |
|---|---|
| Runtime | Node 22, TypeScript strict, npm workspaces |
| Server | `node:http`, `ws`, `node:dgram` (DNS for the captive portal) |
| UI | Vite + React + TypeScript strict, CSS modules, a single app with routes |
| Shared | `zod` protocol, pure reducer and scoring |
| Libraries | `qrcode` (QR codes), `fflate` (zip), `@fontsource/inter` (bundled font) |
| Tests | Vitest, Playwright (Chromium) |
| Network at runtime | LAN only: no CDNs, no remote fonts, nothing fetched from the internet |

### Repository layout

```
quiz-board/
  package.json                 workspaces: shared, server, web
  shared/src/  types.ts protocol.ts reducer.ts scoring.ts buzz.ts clock.ts view.ts csv.ts sample.ts contrast.ts
  server/src/  main.ts http.ts hub.ts store.ts lan.ts dns.ts captive.ts zip.ts
  web/src/     main.tsx routes: host/ board/ play/ style/   shared UI: glass/ net/ ui/
  e2e/         Playwright tests
  data/        (gitignored) settings.json, games/<id>/…, trash/
  Start Quiz.command
  README.md
```

`shared/` is pure code with no I/O. The server and the web app both import it.

---

## 3. Screens and roles

| Screen | URL | Role | Purpose |
|---|---|---|---|
| Host | `http://localhost:PORT/host` | host | Library, editor, game control, answers and notes, buzz queue, scoring, players, settings |
| Board | `/board` | board | Lobby with QR codes, board, clue, options, buzz order, scores, standings and podium |
| Player | `/play?room=CODE` | player | Join, buzzer, options, own score, wagers, final answer |
| Single screen | `/board?host=1` | host | The board with host controls, for when there is no second display |
| Style tile | `/style` | none | Every glass variant at every tier, plus an fps overlay |

- **Host access:** `/host` and the host WebSocket role are allowed only from loopback, or from another device after entering the host PIN (when a PIN is set).
- **Redaction:** the server builds a separate view for each role (see §10.4). The board and players never receive the answer, the correct option, other players' MC picks or secret wagers before reveal.

---

## 4. Network and joining

### 4.1 LAN setup
The router is standalone with its WAN unplugged. The Mac is on Ethernet with a DHCP reservation. `lan.ts` lists the Mac's IPv4 interfaces, and the host picks the one that goes into the QR codes (stored in app settings and defaulted to the first non-loopback address).

### 4.2 Lobby QR codes (generated locally)
1. **Wi-Fi code (large, "1"):** `WIFI:T:WPA;S:<ssid>;P:<password>;;`. `\ ; , : "` in the SSID and password are escaped with a backslash. `T:nopass` is used for open networks and `H:true` for hidden ones.
2. **Play code (smaller, "2"):** `http://<LAN-IP>:<PORT>/play?room=<CODE>`, with the URL shown as text too.
3. A tip: **"Airplane mode on → Wi-Fi on → scan"**. On Android, answer "Stay connected?" with **Yes**.

The room code is 4 letters from an unambiguous alphabet (no I/O/0/1). It is saved with the session, so it doesn't change after a restart.

### 4.3 Captive portal (M2 spike, D9)
- The router's DHCP hands out the Mac's IP as the DNS server (README step).
- `dns.ts` is a UDP DNS server on port 53. It answers every A query with the Mac's LAN IP and returns an empty answer for AAAA and other query types.
- `captive.ts` listens on port 80. Any request whose `Host` isn't the Mac's IP gets a `302` to the Play URL. That includes the OS connectivity checks (`captive.apple.com/hotspot-detect.html`, `connectivitycheck.gstatic.com/generate_204`, and so on), which makes the phone show its sign-in sheet with the join page.
- The setting `captivePortal.markOnlineAfterJoin` makes the server answer connectivity checks as "online" (Apple: the `Success` page; Android: `204`) for IPs that have already joined. The aim is to keep phones on Wi-Fi instead of falling back to mobile data.
- If ports 53 or 80 can't be bound, log a warning and carry on. The Play code still works.
- **Spike exit criteria**, tested on the user's iOS and Android phones:
  1. Does the sheet open after the Wi-Fi scan?
  2. Does the game, including its WebSocket, work inside the sheet?
  3. Does the sheet survive a screen lock?
  4. Does "online after join" stop the fallback to mobile data?

  The result is recorded in the README. The page text chosen ("keep this open" or "tap Done and open in your browser") depends on what's observed. If the portal doesn't work, the feature is disabled by default and the Play code remains the way to join.

### 4.4 Join and reconnect
- **Join:** the player types a name (trimmed, 1–16 characters, unique without regard to case) and picks a colour from a fixed palette of 12. The server issues a random 128-bit token, which is stored in `localStorage` under the room code.
- **Reconnect** happens on any socket open:
  - `hello {token}` resumes the same player.
  - With no token or an unknown token, but an IP that matches a player who isn't currently connected, the phone shows "Continue as <name>?". Confirming sends `resume {playerId}` and issues a fresh token.
- **Kick:** cancels the token and the IP link.
- **Host player controls:** rename, kick, reorder, change colour, merge a duplicate (the score and history of `from` are added into `into`; both phones stay signed in as `into`), and assign to a team.
- **Connection health:** the host sees each player as connected or not, and their RTT in green (< 50 ms), amber (< 150 ms) or red.

### 4.5 Online mode (`PUBLIC_URL`)
For remote players: the server sits behind a tunnel or reverse proxy at a public address, and the board is shared in a video call. Starting with `PUBLIC_URL=https://host` (site address only, no path) switches these LAN assumptions; without it nothing changes.
- **Start-up:** refused unless the address parses and the host PIN has at least 8 characters.
- **Host access:** loopback is not trusted (a tunnel on the Mac makes every visitor loopback), so `/host`, the host WebSocket role and `/api` always need the PIN. A wrong PIN locks for 5 s. A settings patch that removes the PIN or makes it shorter than 8 characters is refused (`short-pin`).
- **Host and Origin checks:** the public host is accepted as `Host`, and as `Origin` when a proxy rewrites `Host` to an IP. Everything else stays as on the LAN.
- **Players:** client IPs are not recorded and there is no resume-by-IP offer (every phone arrives from the proxy's address); the token is the only identity.
- **Lobby:** the join link and QR code use the public address; the Wi-Fi block is not sent; the captive portal does not start.
- **Not done:** per-visitor PIN lockout (the lock is global, so a guesser who keeps going blocks host sign-in and the editor), a settings-form field for the address, question text on phones.

---

## 5. Buzzers and timing

### 5.1 Clock sync (`shared/clock.ts`, D1)
Each client keeps an estimate of `offset`, where server time = client `performance.now()` + `offset`.

- **Sample:** the client sends `ping {t0}`, the server replies `pong {t0, ts}`, and the client receives it at `t1`. Since `ts = t0 + up + θ = t1 − down + θ`, the true offset θ lies in `[ts − t1, ts − t0]`.
- **Estimator:** keep samples from the last 60 s, intersect their intervals (`lo = max(ts − t1)`, `hi = min(ts − t0)`), and use `offset = (lo + hi) / 2` with `uncertainty = (hi − lo) / 2`.
  - If the intersection is empty (drift, or a clock jump), drop the oldest samples until it isn't.
  - Over 60 s, a drift of 50 ppm adds at most 3 ms.
- **Schedule:** one ping per second, plus bursts of 10 pings 50 ms apart on join, on reconnect, on `visibilitychange` back to visible, and when `buzzOpen` is received.
- **Why:** with 0–150 ms random delay in each direction, the interval width depends on the *smallest* upload delay and the *smallest* download delay separately. That converges to about ±7 ms after 20 samples and about ±3 ms after 60. The lowest RTT of 10 samples can still be about ±22 ms off.
- The client reports `rttMs` (the latest), `jitterMs` (standard deviation of the last 10 RTTs) and `uncertaintyMs` to the server every 5 s, for the host's health view and the Buzzer Test screen.

### 5.2 Scheduled opening (D2)
- `buzzOpen {openAt}`, where `openAt = serverNow + lead`.
  - `lead = settings.buzzLeadMs`, either a number or `auto`.
  - `auto` = clamp(1.2 × the largest current player RTT, 150, 400) ms.
- The board's "buzzers open" light and every phone's armed state switch at `openAt` on that screen's synced clock.
- **Open mode:** manual (B key or button), `onClue` (when the clue appears), or `afterSec` (N seconds after the clue appears).

### 5.3 Press (phone)
- On `pointerdown` on the buzz button, record `pressAt = performance.now() + offset` and send `buzz {pressAt, uncertaintyMs, seq}`. The phone gives immediate visual and haptic feedback (`navigator.vibrate`, which only Android supports).
- **Offline:** if the socket is closed, keep the press and send it on reconnect (see §11).

### 5.4 Ordering (server, `shared/buzz.ts`)
Given the receive time `recv` for each press:

1. **Plausibility:** if `pressAt > recv`, set `pressAt = recv`. If `pressAt < recv − 2000`, reject it (`stale`).
2. **Early buzz:** if `pressAt < openAt`, apply `earlyBuzzLockoutMs` (default 250 ms; 0 turns it off). The phone is locked until `pressAt + lockout`, and the press is not queued.
3. **Eligibility:** players locked out for this clue (already answered wrong), or whose team has already answered, are ignored.
4. **Queue:** entries are sorted by `pressAt` and broadcast live, marked provisional. The first arrival starts the grace window (`graceMs`, default 300). When it expires, the server appends `buzzLock` and #1 is fixed.
5. **Late arrival after the lock:** it is inserted in time order among positions ≥ 2. If its `pressAt` is earlier than #1's, it's marked `late` and the host sees "late, swap?" (applied with a `buzzSwap` event).
6. **Display:** `1. Anna 0.412 s` (reaction time from `openAt`), `2. Ben +0.084 s`, `3. Chris +0.310 s` (margin behind #1). The host also sees ± uncertainty. Two entries whose gap is smaller than their combined uncertainty show "≈".

### 5.5 Judging open clues
- ✓ (Enter, or a click on the entry): +value, and the clue is finished.
- ✗ (Backspace): −value if `wrongSubtracts` is on. The player is locked out for this clue. Then, depending on `afterWrong`:
  - `queue`: the next eligible entry in the queue answers.
  - `reopen`: the queue is cleared and buzzers reopen (with a new `openAt`) for players who haven't answered.

### 5.6 Buzzer Test screen
A lobby mode, toggled by the host, where every phone shows a buzz button. The host sees a table with each phone's RTT, jitter, offset uncertainty and offset stability (the spread of offset estimates over 30 s). It also shows the latest test press order with margins. Nothing is scored or logged as a game event.

### 5.7 Phone UI basics
- `touch-action: manipulation`, `user-select: none`, `overscroll-behavior: none`, and the viewport set to `user-scalable=no`.
- Full-screen controls.
- The auto-lock tip (D11).

---

## 6. Question types

Each clue has `kind: 'open' | 'choice'`. New clues default to `settings.defaultKind`.

### 6.1 Multiple choice
- 2–6 options labelled A–F. Each has text and an optional image, and exactly one is correct.
- **Shuffle:** if `shuffle` is on, the order is shuffled when the clue opens and saved with an `optionsOrder` event, so a restart keeps the same order.
- **Showing options:** the question appears first. Options appear on the board **and** the phones on `optionsShow`, triggered by the O key or automatically after `optionsAutoShowSec`. Before that, phones show nothing tappable.
- `choiceMode` is `'buzz'` or `'all'`, defaulting to `settings.defaultChoiceMode`.

| Mode | Play | Scoring |
|---|---|---|
| Buzz & choose (`buzz`) | Buzzing works as in §5. Only #1's phone shows the options; the others see "<name> is answering". The pick is judged automatically. If it's wrong, that option greys out for the rest of the clue and §5.5 `afterWrong` applies, with the next player choosing from the remaining options. | +value, or −value if `wrongSubtracts` is on |
| Everyone answers (`all`) | All eligible phones show options at the same time. One tap locks the answer (in team mode, one per team). Answers close when the timer ends, when everyone has answered, or when the host presses A. The board shows "5/7 answered" with avatars filling in, but not who picked what. | Correct = +value. Wrong = 0, or −value if `mcWrongSubtracts` is on. With `mcSpeedScoring`: `roundTo10(value × (0.5 + 0.5 × (1 − t/T)))`, where t = clamp(pick `pressAt` − `optionsShownAt`, 0, T) in seconds and T = `timerSec`. |

- **Pick message:** `pick {optionId, pressAt, uncertaintyMs}`, using the same plausibility clamp as in §5.4.
- **Reveal** (Space):
  - The correct option glows and the wrong ones dim.
  - The board shows a distribution bar per option, with a count and player colour dots.
  - Next to each name in the score strip the board shows ✓ (right) or ✗ (wrong); a player who did not answer gets no mark. The ranking by speed (`1. Ben 1.204 s · 2. Anna +0.318 s`) is on the host screen only.
- **Host override:** `judgeOverride {playerId, correct}` flips any automatic judgement. Every judgement can be undone.
- **Daily Double + MC:** only the chosen player's phone shows the options, after the wager is confirmed.
- **Final round + MC:** phones show options instead of a text box, after the secret wager.

---

## 7. Game features

| Area | Behaviour |
|---|---|
| Rounds | Any number of rounds, each C categories × R rows (default 5 × 5). Each clue has its own value. **Value ladder helper:** start + step per row; each new round defaults to double the previous one. Played tiles show as clear, empty glass and can be reopened. Reopening resumes that clue's earlier play (judgments, picks, reveal), so its points are never counted twice. The host chooses the active round (`roundSet`). |
| Clue | Question text + optional image, answer text + optional image, optional host note (host only), Daily Double flag, kind, and options. |
| Images | Upload, drag and drop, or paste. Downscaled in the browser so the long edge is ≤ 1920 px (WebP, quality 0.85; SVG is kept as is), then stored as `images/<sha256-12>.<ext>`. Clicking an image on the board zooms it to full screen. |
| Scoring | ✓/✗ per player, which can be toggled. Clicking a score lets the host adjust it (`adjust {delta}`). Unlimited undo (Cmd/Ctrl+Z or Z). |
| Daily Double | When the tile opens, the host picks the player. The wager is entered on that player's phone, from 0 to max(their score, the top value on the current round's board). The host confirms (`ddConfirm`), then the clue plays with only that player able to answer. The wagering player may change the amount until the host confirms. A wrong answer always subtracts the wager, whatever `wrongSubtracts` says. Team mode: any phone on the team can wager, and the first phone to wager owns it. |
| Final round | Players (or teams) with a score > 0 take part. The category is shown first, then each phone enters a secret wager (0 to score). The board shows "3/4 locked in". The question appears, then answers come in (text, or MC options) under the timer. The host reveals each player's answer, then their wager, one by one, and marks them. It ends on the standings: one table sorted by score, the winner on top. Without a final round the standings appear by themselves when the last clue is closed (undo goes back). |
| Timer | A per-clue countdown (default `timerSec` = 20), started with T or automatically when options are shown in `all` mode. It shows on the board and phones using `endsAt` in server time, with a WebAudio beep at zero. When it runs out, `all` mode answers close and the final round's answers lock. Starting the timer again before the reveal gives more time: answers reopen until it ends (picks already made stay locked). |
| Team mode | Teams have a name and a colour. Players are assigned by the host. The team holds the score, and each clue gets one answer per team (D8). |
| Persistence | Everything autosaves. Restarting the server restores the full state (§11). |
| Library | Several games: create, duplicate, rename, delete (moved to trash). "Reset board and scores" keeps the questions and archives the event log. |
| Import / export | `.quizboard.zip` (§11.3) and CSV (§11.4). |
| Host keys | Space reveal · B buzzers · O show options · A close answers · Enter: first in queue correct · Backspace: wrong · 1–9: mark player n correct · Shift+1–9: mark player n wrong · T timer · Esc back to the board · F fullscreen · Z or Cmd/Ctrl+Z undo |
| Sample game | 5 × 5 plus a final round, mixing open and MC clues (both modes), one Daily Double, and a few clues with images generated as SVG. It is created on first start. |

**Later (only after confirmation):** a "control" indicator for who picks next, WebAudio sound effects, audio and video clues, a printable host sheet, and USB/keyboard buzzers.

---

## 8. Editor

- The Edit tab shows the game on the board. "Edit" on a library row opens that game in the same editor without changing what is on the board; a banner says so and leads back.
- The editor *is* the board. Clicking a tile opens a glass side panel with:
  - question text and image
  - answer text and image
  - host note
  - Daily Double toggle
  - an Open / Multiple choice switch
  - value
- **MC editing:**
  - Add, remove and reorder options (drag, or up/down buttons).
  - A radio button marks the correct option.
  - Each option can have an image.
  - Mode select (Inherit / Buzz & choose / Everyone answers) and a shuffle toggle.
- **Validation:** 2–6 options, exactly one correct, no empty option (text or image required), and non-empty question text. Tiles with problems get a warning badge, and the host sees a count before starting a game.
- **Structure:** add or remove rounds, categories and rows; rename categories and rounds; apply the value ladder.
- **Navigation:** Previous/Next buttons move down a category and then on to the next one. "Preview as board" renders the clue exactly as the board would.

---

## 9. Visual style: Liquid Glass

### 9.1 Layers
- **Content layer:** a slowly moving mesh-gradient background on a canvas or with CSS gradients animated by transform. There is one palette per round, each with 4–5 vivid colours. Clue images sit in this layer.
- **Glass layer:** tiles, clue card, option buttons, score pills, buzz-order pills, toolbars and phone controls. Player-owned surfaces are tinted with the player's colour.

### 9.2 Material
- A translucent body with background blur and a saturation boost.
- Edge lensing (tier 3 only).
- A specular rim lit from the top left (inset highlight and gradient border).
- A soft inner shadow and a deep, soft drop shadow.
- **Shapes:** continuous rounded corners, capsules for pills and buttons, and concentric radii (inner radius = outer radius − padding) as a design token.

### 9.3 `<Glass>` component (`web/src/glass/`)
- **Props:** `variant: 'tile' | 'card' | 'pill' | 'button' | 'panel'`, `tint?`, `hero?`, `as?`, and the usual children.
- **Tier selection:** global, from `GlassProvider`. Each surface uses `min(globalTier, hero ? 3 : 2)`, so only hero surfaces (clue card, options, buzz pills, toolbar) ever use tier 3. Phones default to tier 2.

| Tier | Technique |
|---|---|
| 3: refraction | `backdrop-filter: url(#lens-<variant>-<bucket>) blur(…) saturate(…)`. The displacement map comes from an SVG `feImage` containing a rounded-rect edge-gradient for that size bucket (sizes rounded to 64 px), with `feDisplacementMap`. Optional subtle chromatic aberration (per-channel offset) on the clue card only. |
| 2: frosted | `backdrop-filter` and `-webkit-backdrop-filter` with `blur() saturate()`, plus the rim, inner shadow and drop shadow |
| 1: solid | Opaque tinted fill with the same shape, rim and shadows |

- **Detection (D4):** tier 3 if `CSS.supports('backdrop-filter','url(#x)') && 'userAgentData' in navigator`; otherwise tier 2 if `CSS.supports('backdrop-filter','blur(1px)') || CSS.supports('-webkit-backdrop-filter','blur(1px)')`; otherwise tier 1.
  - Forced to tier 1 by `prefers-reduced-transparency: reduce`, the host's Solid toggle, or the frame monitor.
  - The host override is Auto/3/2/1.
- **No transparent flash:** `GlassProvider` renders the hidden `<svg>` filter definitions first and applies the tier class to the root on the following animation frame.
- **Frame monitor:** a `requestAnimationFrame` sampler. If the 75th-percentile frame time stays above 20 ms for 2 s, it steps down one tier, logs it, and tells the host. It never steps back up within a session. `?fps=1` shows an overlay with fps and the p50/p95 frame times.

### 9.4 Motion
- Spring easing through CSS `linear()` curves.
- Glass squishes on `:active` (scale 0.97, plus slight scaleX/scaleY asymmetry).
- A tile morphs into the clue card with the View Transitions API, or a FLIP animation where it isn't supported.
- Buzz pills slide into order with FLIP. Options light up as players answer.
- The phone buzz button ripples and deforms on press.
- `prefers-reduced-motion` replaces all of this with fades.

### 9.5 Legibility
- **Readable at 4 m:** the minimum board text size is 2.2 vh, at weights 600–800.
- **Contrast:** each palette defines its brightest colour. `shared/contrast.ts` works out the minimum tint opacity per variant and theme so that text against (tint composited over the brightest background colour) is ≥ 4.5:1, and a unit test checks this.
- High contrast raises tint opacity by a fixed step (+0.25 alpha, capped).
- **Fonts:** `system-ui, -apple-system, "Inter", sans-serif`, with Inter bundled through `@fontsource/inter`.
- Dark theme by default, light theme optional.

### 9.6 Performance budget
60 fps on `/board` in Chrome on the Mac at 1080p and 4K. Measured in M4 and M5 and reported (§12.5).

---

## 10. Architecture

### 10.1 Data flow
```
phone/host/board ──ws──▶ hub: zod parse ─▶ guard(state, cmd) ─▶ append event (fsync)
                                                         │
                         ◀── view{seq, view} per role ◀── reduce(game, events) ─▶ server timers
```
- `guard` is a pure function in `shared/reducer.ts` that refuses commands that aren't valid in the current phase. A refused command gets `error {code, message}` back, and nothing is logged.
- After every change, the hub sends each connected client a **full snapshot** of its role's view. Views are a few KB, so diffs aren't needed for now.

### 10.2 Protocol (`shared/protocol.ts`, `v: 1`)
**Client → server:**
- `hello {v, role, room?, token?}`
- `ping {t0}`
- `join {name, color}`
- `resume {playerId}`
- `buzz {pressAt, uncertaintyMs, seq}`
- `pick {optionId, pressAt, uncertaintyMs}`
- `wager {amount}`
- `finalAnswer {text?, optionId?}`
- `health {rttMs, jitterMs, uncertaintyMs}`
- `cmd {type, …}` (host only: one per host action, including `undo`)

**Server → client:**
- `welcome {you, view}`
- `pong {t0, ts}`
- `view {seq, view}`
- `resumeOffer {playerId, name}`
- `error {code, message}`
- `kicked`

A version mismatch gets `error {code:'version'}`, and the client shows "Reload".

### 10.3 Server-driven timers
After each change, the hub derives these deadlines from the state and (re)arms them with `setTimeout`, appending server events when they fire:
- grace window (`buzzLock`)
- timer expiry (`timerEnd`, which leads to `answersClose`)
- options auto-show (`optionsShow`)
- buzzers auto-open (`buzzOpen`)
- early-buzz lockout expiry (in memory only)

### 10.4 View redaction (`shared/view.ts`)
`viewFor(role, playerId?, state)`:
- **host:** everything.
- **board:**
  - no `answer`, `correctOptionId` or `hostNote` before reveal
  - per-player picks replaced by a count until reveal
  - final-round wagers and answers hidden until each is revealed
- **player:** like the board, plus their own pick, wager and lockout state.

A property test generates random event sequences and asserts that redacted fields are never present.

### 10.5 Time base
- The server clock is `performance.now()` (monotonic), used for `ts`, `openAt`, `endsAt`, `optionsShownAt` and `recv`.
- Events store **derived** values (reaction ms, elapsed ms) plus a wall-clock `t` for display, so they don't depend on the old monotonic clock after a restart.
- **On restart:** a running timer comes back paused, and an open buzz window comes back closed with its queue kept.

---

## 11. Data model, persistence and errors

### 11.1 Types (`shared/types.ts`)
```ts
type Id = string                        // nanoid-style, 10 chars

interface Game { id: Id; version: 1; title: string; rounds: Round[]; final?: Final; settings: Settings }
interface Round { id: Id; name: string; categories: Category[] }
interface Category { id: Id; name: string; clues: Clue[] }   // clues[row]
interface Clue {
  id: Id; value: number; kind: 'open' | 'choice'
  question: Side; answer: Side
  options?: Option[]; correctOptionId?: Id; choiceMode?: 'buzz' | 'all'; shuffle?: boolean
  hostNote?: string; dailyDouble?: boolean
}
interface Option { id: Id; text: string; image?: string }
interface Side { text: string; image?: string }              // 'images/<file>'
interface Final { category: string; kind: 'open' | 'choice'; question: Side; answer: Side;
                  options?: Option[]; correctOptionId?: Id }
interface Settings {
  timerSec: number                     // 20
  wrongSubtracts: boolean              // true
  mcWrongSubtracts: boolean            // false
  mcSpeedScoring: boolean              // false
  defaultKind: 'open' | 'choice'       // 'open'
  defaultChoiceMode: 'buzz' | 'all'    // 'all'
  optionsAutoShowSec: number | null    // null = manual
  buzzOpenMode: { kind: 'manual' | 'onClue' | 'afterSec'; sec?: number }  // manual
  buzzLeadMs: number | 'auto'          // 'auto'
  graceMs: number                      // 300
  earlyBuzzLockoutMs: number           // 250, 0 = off
  afterWrong: 'queue' | 'reopen'       // 'queue'
  teamMode: boolean                    // false
}

interface AppSettings {                // data/settings.json (D5)
  port: number                         // 4000
  lanIp?: string
  wifi?: { ssid: string; password: string; security: 'WPA' | 'WEP' | 'nopass'; hidden?: boolean }
  hostPin?: string
  glass: { tier: 'auto' | 1 | 2 | 3; highContrast: boolean; theme: 'dark' | 'light' }
  captivePortal: { enabled: boolean; markOnlineAfterJoin: boolean }
  lastGameId?: Id
}

interface Session { gameId: Id; roomCode: string; createdAt: number }   // session/session.json
interface Player { id: Id; name: string; color: string; token: string; teamId?: Id; ip?: string; order: number }
interface Team { id: Id; name: string; color: string }
// Runtime only, never persisted: connected, rttMs, jitterMs, uncertaintyMs, offline-press queue

interface EventBase { seq: number; t: number; by: 'host' | 'server' | Id /* playerId */ }
type Event = EventBase & (
  | { type: 'playerJoin'; player: Omit<Player, 'order'> } | { type: 'playerRename'; playerId: Id; name: string }
  | { type: 'playerColor'; playerId: Id; color: string } | { type: 'playerKick'; playerId: Id }
  | { type: 'playerMerge'; from: Id; into: Id } | { type: 'playerReorder'; order: Id[] }
  | { type: 'playerToken'; playerId: Id; token: string; ip?: string }
  | { type: 'teamCreate'; team: Team } | { type: 'teamAssign'; playerId: Id; teamId: Id | null }
  | { type: 'roundSet'; index: number } | { type: 'gameStart' }
  | { type: 'open'; clueId: Id; ddPlayerId?: Id } | { type: 'putBack' } | { type: 'close' } | { type: 'optionsOrder'; order: Id[] }
  | { type: 'buzzOpen'; leadMs: number } | { type: 'buzz'; playerId: Id; reactionMs: number; uncertaintyMs: number; late: boolean }
  | { type: 'buzzLock' } | { type: 'buzzSwap'; a: Id; b: Id } | { type: 'buzzClose' }
  | { type: 'optionsShow' } | { type: 'choicePick'; playerId: Id; optionId: Id; elapsedMs: number; uncertaintyMs: number }
  | { type: 'answersClose'; reason: 'host' | 'timer' | 'all' }
  | { type: 'correct'; playerId: Id } | { type: 'wrong'; playerId: Id } | { type: 'judgeOverride'; scorerId: Id; correct: boolean }
  | { type: 'reveal' } | { type: 'timerStart'; durationMs: number } | { type: 'timerStop' } | { type: 'timerEnd' }
  | { type: 'ddWager'; playerId: Id; amount: number } | { type: 'ddConfirm' }
  | { type: 'finalStart' } | { type: 'finalShowQuestion' } | { type: 'finalWager'; playerId: Id; amount: number }
  | { type: 'finalAnswer'; playerId: Id; text?: string; optionId?: Id }
  | { type: 'finalReveal'; scorerId: Id; step: 'answer' | 'wager' } | { type: 'finalMark'; scorerId: Id; correct: boolean }
  | { type: 'showPodium' }
  | { type: 'adjust'; scorerId: Id; delta: number }
  | { type: 'undo'; targetSeq: number }
)
```
- In team mode, scores are keyed by the team id; otherwise by the player id. Events that act on a score (`judgeOverride`, `finalReveal`, `finalMark`, `adjust`) carry that scorer id. `gameStart` leaves the lobby, `close` finishes a clue and marks it played, `showPodium` shows the standings.
- `reduce` folds the events, skipping any event targeted by a later, non-undone `undo`.
- **Undo** targets the latest host event that hasn't been undone. Player and server events are only undone as consequences: undoing `open` removes everything after it that belongs to that clue.
- `resetBoard` isn't an event. The log is archived instead (§11.2). The new log starts with `playerJoin`, `playerToken`, `teamCreate` and `teamAssign` events for the current players and teams, so phones stay joined with the same tokens and all scores go back to 0.

### 11.2 Storage (`server/store.ts`)
```
data/settings.json
data/games/<id>/game.json
data/games/<id>/images/<hash>.<ext>
data/games/<id>/session/session.json
data/games/<id>/session/events.jsonl
data/games/<id>/session/events-<timestamp>.jsonl      (archived by "Reset board and scores")
data/trash/<id>-<timestamp>/                           (deleted games)
```
- **JSON files:** written atomically (write a temp file, `fsync`, rename). The editor autosaves with a 500 ms debounce. A save of any game carries the revision it was edited from (`X-Base`, a hash of the game the server handed out); if the server's copy is newer the save is refused with 409 `stale`, and the editor takes the server's copy and says so. This stops an out-of-date page from wiping newer edits.
- **`events.jsonl`:** one JSON line per event, appended and `fsync`ed before the change is broadcast.
- **On load:** files are checked with zod and migrated by `version`. A half-written last line is cut off and logged.
- **Startup:** the server loads `lastGameId` and replays its log.

### 11.3 Zip export / import (`server/zip.ts`)
- **Export:** `game.json` plus only the images the game references, as `<title>.quizboard.zip`.
- **Import:**
  - Reject entries with `..` or an absolute path, and cap the unpacked total at 200 MB.
  - Check `game.json` with zod. A missing image reference is an error.
  - Keep the game id unless it already exists, in which case generate a new one.
- **Round trip:** export → delete → import gives a deep-equal `game.json` and byte-identical images.

### 11.4 CSV (`shared/csv.ts`)
- **Header:** `category,value,type,question,answer,options,correct`.
  - `type` is `open` or `choice`.
  - `options` is `A text|B text|…`.
  - `correct` is a letter.
- **Format:** RFC 4180 quoting.
- **Import:** rows are grouped by category in order, with rows in value order. The result is a single new round. Errors are reported as `line N: …`.
- **Export:** the same format, one round per file.

### 11.5 Error handling
| Situation | Behaviour |
|---|---|
| Phone disconnects | The player stays in the game, marked disconnected, and their state is kept. The client reconnects with backoff (0.5 s × 2, up to a 5 s cap) and runs a sync burst. |
| Press while offline | The press is kept with its `pressAt` and sent on reconnect. It's accepted if it's ≤ 2 s old and buzzers are still open; otherwise the phone shows "Missed: connection dropped". |
| Invalid or illegal message | `error` goes back to the sender and is logged. The socket stays open. |
| Host disconnects | No effect on the game. The board and phones carry on. |
| Server crash | `Start Quiz.command` restarts it in a loop. State is restored from the log. |
| Port in use | The server tries the next 10 ports and prints the one it uses. |
| Ports 53/80 can't be bound | A warning is logged and the captive portal is turned off. Everything else runs. |
| Duplicate or invalid name | The join is refused with a reason shown on the phone. |
| `/host` from another device | 403, unless a PIN is set and entered. |

---

## 12. Testing

### 12.1 Unit (Vitest, `shared/`)
- **Reducer:** each event type, `guard` refusals, `undo` (including undoing an `open`), and `judgeOverride`.
- **Scoring:**
  - open answers, with `wrongSubtracts` on and off
  - Buzz & choose: greying out options, `queue` and `reopen`
  - Everyone answers: with and without `mcWrongSubtracts`, and the speed formula at its edges (t = 0, t = T, rounding)
  - Daily Double: wager bounds
  - Final round: wagers and marks
  - Team pooling: one answer per team
- **Redaction:** a property test over random event sequences.
- **Other:** CSV parse/serialize and its errors, the Wi-Fi QR string escaping, and the contrast check.

### 12.2 Timing simulation (Vitest, seeded random numbers)
- **Simulated phones:**
  - Clock skew is uniform within ±500 ms.
  - Drift is uniform within ±50 ppm.
  - Each message gets a uniform 0–150 ms delay in each direction, pings included.
  - Each phone runs the real `clock.ts` schedule, with a warm-up of at least 20 s.
- **The test:** presses 20 ms apart, in random order, over 100,000 trials. Ranking must be 100% correct. The same test runs for MC pick speed.
- **Report:** the test prints the distribution of offset error and the smallest gap it always ranks correctly. If 100% isn't reached, that is reported as is, not hidden.
- **Grace window:** a test checks that all presses arrive within `graceMs` under these delays.

### 12.3 Integration (Vitest, real server, in-process `ws` clients)
- A latency-injecting proxy shows that ranking follows press time, not arrival time.
- Reconnect with a token; resume by IP.
- Kill and restart the server mid-clue: each role's view after the restart equals the one before (apart from the timer pause and buzz close in §10.5).
- Zip round trip through HTTP.

### 12.4 End to end (Playwright, Chromium)
The host, the board and 3 phone contexts (iPhone-sized screens) play the sample game:
1. join
2. an open clue with a buzz race
3. MC Buzz & choose with one wrong pick
4. MC Everyone answers with speed scoring
5. a Daily Double
6. undo
7. a server restart mid-clue
8. the final round
9. the podium

`npm test` runs the unit, simulation and integration tests, and `npm run e2e` runs Playwright. Playwright's Chromium is downloaded once while setting up for development.

### 12.5 Performance
- **Chrome:** a Playwright script on `/board` and `/style` at 1920×1080 and 3840×2160, for each tier. It records 10 s of frames and reports fps and the p50/p95 frame times. The results go in the README.
- **Safari:** `?fps=1` overlay. It is read automatically if Safari's "Allow Remote Automation" is turned on (the user turns it on); otherwise the user reads it manually.

### 12.6 Manual checks (user, real devices)
A README checklist: iOS and Android phones joining by QR code with the router's WAN unplugged, the captive-portal criteria (§4.3), surviving a locked screen and a Wi-Fi drop, and the TV as an extended display.

---

## 13. Milestones

Each milestone ends with a commit and screenshots shown to the user.

| # | Deliverable |
|---|---|
| M1 | Node 22, `git init`, workspace scaffold. `shared/`: types, protocol, reducer, guard, scoring, view redaction, CSV, sample game, plus unit tests for open and MC scoring. |
| M2 | Server (`http`, `hub`, `store`, `lan`), WebSocket hub, persistence and restore, QR lobby (Wi-Fi + Play codes, IP picker), phone join and reconnect (token + IP). **Captive-portal spike** (`dns`, `captive`) with the user's phone test. |
| M3 | Buzzer engine: `clock.ts` estimator, scheduled opening, ordering, grace window, late flag, early-buzz lockout, offline press. Simulation and integration tests. Buzzer Test screen. |
| M4 | `<Glass>` with all three tiers, filter mounting, frame monitor, mesh background, `/style` page, contrast test, and fps measurements in Chrome and Safari. |
| M5 | Play mode on host, board and phones: open clues, both MC modes, reveal and distribution, Daily Double, timer, undo, team mode, final round, podium. Playwright end-to-end test. |
| M6 | Editor (including MC and validation), image upload/drop/paste with downscaling, library, zip and CSV import/export. |
| M7 | `Start Quiz.command` (installs dependencies if needed, builds if needed, runs the server in a restart loop, prints the LAN URL, opens the host and board in Chrome) and the README (§14). |

---

## 14. README contents
- **Router setup:** WAN unplugged, AP/client isolation off, no guest network, a DHCP reservation for the Mac, the Mac on Ethernet, and (for the captive portal) DHCP DNS pointed at the Mac.
- **Players:** "Airplane mode on → Wi-Fi on → scan". On Android, answer "Stay connected?" with **Yes**. The two QR codes and what the captive portal does.
- **macOS:** allow incoming connections when the firewall asks.
- **TV:** use it as an **extended** display, not mirrored. Use Chrome for the full glass effect.
- **Making a game:** the editor, MC options, the CSV format, zip import/export.
- **Results:** performance numbers and the captive-portal results.

---

## 15. Done when
- With the router's WAN unplugged, 3+ real phones (iOS and Android) join by QR code, survive a locked screen and a Wi-Fi drop, and keep their names and scores.
- The simulation ranks presses 20 ms apart correctly in 100% of trials under 0–150 ms random delay and ±500 ms skew, for buzzes and MC answer speed alike.
- A game with images and MC clues can be built and a round played covering:
  - open clues
  - both MC modes
  - a Daily Double
  - the final round

  Undo works, and restarting the server mid-game loses nothing.
- Export → delete → import gives back the identical game.
- The board holds 60 fps in Chrome at 1080p. All three tiers render correctly, and text passes 4.5:1 contrast on glass.
- `npm test` and `npm run e2e` pass.

## 16. Risks
| Risk | Mitigation |
|---|---|
| The iOS captive sheet has separate or temporary storage, or closes when the screen locks | Resume by IP (D10). The Play code is a fallback. The spike decides whether the portal is kept. |
| The tier-3 detection heuristic is wrong on some browser | Host override. The frame monitor steps down. |
| Real Wi-Fi power saving adds delay spikes that slow clock-sync convergence | Sync bursts at buzzer open. Uncertainty is shown to the host, and near-ties show "≈". |
| 4K with `backdrop-filter` drops below 60 fps | Tier 3 only on hero surfaces. Automatic step-down. Numbers are measured and reported. |
| macOS refuses to bind ports 53 or 80 | Warn and carry on without the portal. |
