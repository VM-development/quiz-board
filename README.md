# Quiz Board

An offline quiz-night app. One Mac runs the game. A TV shows the board. Everyone's phone is a buzzer. It needs no internet on the night, only a Wi-Fi router.

![The board](docs/screens/m5/board-grid.png)

| Host screen | Phone buzzer and options |
|---|---|
| ![Host clue panel](docs/screens/m5/host-clue-queue.png) | ![Phone options](docs/screens/m5/phone-options.png) |

You pick clues on the board, players buzz in on their phones, and you judge the answers from the host screen. The app supports open questions, multiple choice (two modes), Daily Doubles, a final round with secret wagers, teams, images, and a built-in game editor.

## Install and run on a Mac

The first install takes about 15 minutes, most of it downloads. It needs internet. After that the quiz runs with no internet at all.

### What you need

- A Mac with macOS, Apple Silicon or Intel, with about 1 GB of free disk space.
- The Mac's administrator password. Homebrew asks for it once.
- Google Chrome (recommended; the TV board looks best there).
- For the quiz night itself: a Wi-Fi router (it does not need internet), a TV as a second display, and the players' phones. See Router setup and The TV below.

### Step 1: open Terminal

Press Command+Space, type `Terminal` and press Return. In the steps below, paste each command into the Terminal window and press Return.

### Step 2: install Homebrew

Homebrew is the tool that installs Node. Check whether you already have it:

```bash
brew --version
```

If this prints a version number, go to step 3. If it says `command not found`, install Homebrew (see https://brew.sh):

```bash
/bin/bash -c "$(curl -fsSL https://raw.githubusercontent.com/Homebrew/install/HEAD/install.sh)"
```

- It asks for your Mac password. Nothing appears on screen while you type it; type it and press Return.
- It also installs Apple's Command Line Tools, which include `git`. This can take several minutes.
- When it finishes it prints a "Next steps" block with two or three commands. Copy them, paste them and press Return. They make the `brew` command available.
- Close the Terminal window, open a new one, and run `brew --version` again. It should now print a version number.

### Step 3: install Node 22

```bash
brew install node@22
```

Check it:

```bash
"$(brew --prefix node@22)/bin/node" --version
```

This should print `v22` followed by more numbers. Typing just `node --version` may still say `command not found`. That is fine: Homebrew does not put `node@22` on the search path, and the launcher finds it by itself.

### Step 4: install Google Chrome

Download it from https://www.google.com/chrome/ or run:

```bash
brew install --cask google-chrome
```

Without Chrome the app opens in your default browser and the board looks flatter.

### Step 5: download Quiz Board

```bash
cd ~
git clone https://github.com/VM-development/quiz-board.git
```

This downloads about 150 MB into a folder named `quiz-board` in your home folder. Keep it there. Do not move it into Desktop, Documents or Downloads: macOS guards those folders and asks for extra permissions.

No `git`? On the GitHub page click **Code**, then **Download ZIP**. Unzip it and move the folder into your home folder.

### Step 6: start it

1. In Finder choose Go, Home (Shift+Command+H) and open the `quiz-board` folder.
2. Double-click `Start Quiz.command`. A Terminal window opens.
   - If macOS says it cannot open or verify the file (likely after a ZIP download), open System Settings, Privacy & Security, scroll down and click **Open Anyway**. Then double-click the file again.
3. The first run prints `Installing (needs internet once)…` and then builds the web app. This takes a minute or two. Later runs start in a few seconds and need no internet.
4. If macOS asks whether to allow incoming connections for Node, click **Allow**. Phones cannot join without it.

When it is ready the Terminal window shows something like this (your addresses will differ):

```
Quiz Board is running
  Host:   http://localhost:4000/host
  Board:  http://localhost:4000/board
  Phones: http://192.168.1.10:4000/play?room=ABCD
```

Two windows open (in Chrome if it is installed, otherwise your default browser): the host screen and the board.

You can also start it from Terminal:

```bash
cd ~/quiz-board && ./Start\ Quiz.command
```

### Step 7: check that it works

- The host window shows the lobby with three tabs. The app is in Ukrainian by default; see Language below to switch to English.
- The board window shows a QR code and the address for phones.
- A sample quiz with 25 questions is already there, so you can try a round at once.
- Connect a phone to the same Wi-Fi as the Mac and scan the QR code. The phone shows the join page.
- For the TV: drag the Board window to the TV and press Control+Command+F.

### Stopping and starting again

Keep the Terminal window open all evening; it is the quiz. To stop, press Ctrl+C in it (or close it). To start again, double-click `Start Quiz.command`.

Games, scores and settings are saved in the `data` folder inside `quiz-board`, so starting again picks up where you were.

### Updating

```bash
cd ~/quiz-board
git pull
```

Then start it as usual. The launcher installs and rebuilds what changed, so this run needs internet. Your `data` folder is not touched.

If you installed from a ZIP: download the new ZIP, unzip it, and copy the `data` folder from the old `quiz-board` folder into the new one.

### What the launcher does

- Checks that Node 22 is installed.
- Installs packages and builds the web app when needed.
- Starts the server and restarts it if it crashes.
- Keeps the Mac awake while the quiz runs.
- Opens the host screen and the board, and prints the address phones use.

Optional environment variables, mostly for testing:

| Variable | Effect |
|---|---|
| `QUIZ_NO_OPEN=1` | Do not open the browser windows. |
| `QUIZ_NO_SETUP=1` | Skip the install and build checks. |
| `QUIZ_DATA_DIR=<folder>` | Keep games and settings in this folder instead of `data/`. |
| `PORT=<number>` | Use this port (default 4000). |

### Running it by hand

The launcher is the easy way. These are the same steps without it:

```bash
cd ~/quiz-board
export PATH="$(brew --prefix node@22)/bin:$PATH"
npm ci
npm run build
npm start
```

Then open `http://localhost:4000/host` and `http://localhost:4000/board` in Chrome. Run this way, the server does not restart after a crash and the Mac is not kept awake.

### Removing it

Copy the `data` folder somewhere safe if you want to keep your games, then delete the `quiz-board` folder. To remove Node as well, run `brew uninstall node@22`.

### Install problems

| Problem | What to try |
|---|---|
| `command not found: brew` right after installing Homebrew | Run the "Next steps" commands the installer printed, then open a new Terminal window. |
| `command not found: git` | Run `xcode-select --install`, wait for it to finish, and try again. |
| "Quiz Board needs Node 22" | Run `brew install node@22` and start again. |
| macOS will not open `Start Quiz.command` | System Settings, Privacy & Security, **Open Anyway**. |
| "The file could not be executed because you do not have appropriate access privileges" | Run `chmod +x ~/quiz-board/Start\ Quiz.command` and try again. |
| "Installing failed" | The first run needs internet. Connect and start again. |
| "The server could not start" | Read the message printed above it. Most often another copy is already running; see Troubleshooting. |

## Router setup

Do this once, in the router's admin page.

- Unplug the WAN (internet) cable. The router is only a local network.
- Turn off AP isolation / client isolation. Otherwise phones cannot reach the Mac.
- Do not use a guest network. Guest networks usually isolate devices.
- Give the Mac a DHCP reservation, so its address does not change.
- Connect the Mac to the router with Ethernet.
- Only for the captive portal (see Players joining): set the router's DHCP DNS server to the Mac's address.

If the Mac has several network interfaces (Wi-Fi, Ethernet, VPN), open the host screen, Play tab, Settings, and choose the right address under "Address in the QR code". Pick the one on the router's network, then save.

## macOS

- When the firewall asks whether to allow incoming connections for Node, choose Allow. Phones cannot join without it.
- Ports 53 and 80 are only used by the captive portal, which is off by default. If macOS refuses them, everything else still works.

## The TV

1. In System Settings, Displays, make the TV an extended display, not a mirror.
2. Drag the Board window onto the TV.
3. Press Control+Command+F in that window for full screen.
4. Use Chrome for the full glass effect. Safari and Firefox show a flatter look.

The board checks its own frame rate and lowers the glass effect when the TV or Mac struggles. The host bar then shows "Board: tier N, X fps". You can force a level in Settings under "Glass effect": Automatic, Refraction (Chrome), Frosted, or Solid (fastest).

No second display? Open `http://localhost:4000/board?host=1` on the Mac. It is the board with host controls on one screen.

## Players joining

The board's lobby shows two steps.

1. Wi-Fi: the network name and password, as text. Players type them in their phone's Wi-Fi settings. You enter them in Settings first (Play tab, "Wi-Fi for players"). There is no Wi-Fi QR code.
2. Play code: a QR code that opens the join page. The address and room code are printed under it too.

Tell players: Airplane mode on, then Wi-Fi on, then scan. This stops the phone from jumping to mobile data. On Android, answer "Stay connected?" with Yes.

Then each player types a name and picks a colour. Tip for players: turn off auto-lock so the screen stays on. If a phone locks or drops off Wi-Fi, it reconnects as the same player and keeps its name and score. A phone that lost its saved session is asked "Continue as <name>?".

Captive portal (experimental, off by default):

- What it does: after joining the Wi-Fi, the phone shows its Wi-Fi sign-in sheet with the join page in it, so players skip the Play code.
- It needs the router's DNS set to the Mac, and ports 53 and 80.
- To turn it on: Play tab, Settings, tick "Open the join page after joining the Wi-Fi", save, then restart Quiz Board (Ctrl+C in the Terminal window, then double-click `Start Quiz.command` again). The same box shows "DNS: ... HTTP: ..." so you can see whether the ports were granted.
- "Report 'online' to phones that joined" tries to keep phones on Wi-Fi instead of mobile data.
- Do not rely on it until you have run the phone test in `docs/captive-portal-test.md`. Joining with the Play code always works.

## Playing online (remote players)

Quiz Board can also run for players who are not on your Wi-Fi. You share the board in a video call (Meet, Zoom), and players join on their phones from anywhere.

You need a public `https://` address that forwards to port 4000 on the Mac: a tunnel (Cloudflare Tunnel, Tailscale Funnel) or your own reverse proxy. It must pass WebSockets through.

1. Once: start Quiz Board the normal way, open Settings on the host screen and set a host PIN of at least 8 characters. Online, this PIN is the only thing that protects the host screen.
2. Start the tunnel and copy its address. For example, `cloudflared tunnel --url http://localhost:4000` prints an address ending in `trycloudflare.com`.
3. Start Quiz Board with that address:

   ```bash
   PUBLIC_URL=https://your-address ./Start\ Quiz.command
   ```

4. Enter the host PIN in the host window. Online it is asked on the Mac too.
5. Share the Board window in the call. Players scan the QR code, or you paste the link printed under it into the chat.

What is different online:

- The QR code and the join link use the public address. The Wi-Fi step is hidden and the captive portal is off.
- A wrong host PIN blocks the next attempt for 5 seconds. The PIN cannot be removed or shortened below 8 characters.
- A phone that lost its saved session is not asked "Continue as <name>?" (online the app cannot tell phones apart by address). The player joins again under a new name, and you merge the two on the host screen.
- The shared video arrives a little late, and not equally for everyone. Buzzers do not depend on it: they open on every phone directly.
- Anyone who has the address can open the board, and with the room code can join. Share it only with your players.

Without `PUBLIC_URL` nothing changes: the app runs for your Wi-Fi only.

### On an always-on machine, for another host

Quiz Board can stay running on a small Linux machine (a Raspberry Pi), so that other people host quizzes with only a browser. Each host signs in with a name and a password and gets a library and a room code of their own; several hosts can run a game at the same time. You are the admin and you invite the others.

1. On the machine: unpack Node 22 for its processor from nodejs.org into `~/quiz/node`.
2. On the Mac: `QUIZ_HOST=user@machine pi/deploy.sh` builds the app, copies it to `~/quiz` and installs its packages. Run it again after every update; everything in `~/quiz/data` stays.
3. Fill in `pi/quiz.service` (the user name and the public `https://` address), copy it to `/etc/systemd/system/quiz.service`, then `sudo systemctl enable --now quiz`.
4. Publish port 4000 at that address. With Tailscale Funnel: `sudo tailscale funnel --bg --https=8443 4000`. The name can take some minutes to appear on the internet.
5. Read the start-up message: `sudo journalctl -u quiz -n 20 --no-pager`. The first time it prints a link that creates the admin account. Open it, choose your name and a password.
6. On the host screen press "Invite" and send the link to the person you are inviting. A link works once and for 7 days.

What a host should know:

- The admin of the server can see their quizzes.
- Players need no account: they join with the room code on the board, as always.
- The board address contains the room: open it with "Open board" on the host screen.
- "New room code" in the lobby makes the old code stop working.
- A forgotten password cannot be reset yet: invite the person again under a new name.

Without the `QUIZ_ACCOUNTS=1` line in the service file the server has one host PIN and one library, as described in "Playing online" above; in that case put a host PIN of at least 8 characters in `~/quiz/data/settings.json` as `{"hostPin": "..."}` before the first start.

To take it offline: `sudo tailscale funnel --https=8443 off`.

## Language

The app is in Ukrainian by default. To switch to English, open the host screen, Play tab, Settings, and pick English under "Мова / Language" before the game starts. It applies at once to every screen: host, board and phones. Once the game has started the choice is locked; to change it later, use "Reset board and scores" in the Library tab. Your questions, answers and player names are shown as you typed them.

## Running the game

The host screen has three tabs: Play, Edit and Library.

- Play: before the game it shows players, the Buzzer Test, and Settings (language, Wi-Fi, address, host PIN, captive portal, look). During the game it shows the grid, the current clue, the buzz queue and the scores.
- Edit: the game editor (see Making a game).
- Library: your games.

Before you start, run the Buzzer Test in the lobby. Everyone presses their buzzer, and you see each phone's round trip, jitter, uncertainty and clock drift. Nothing is scored.

When everyone has joined, click **Start game** in the host bar (it warns you if some clues have problems). After the last clue, click **Final round** under the host grid; when the final is marked, click **Podium**.

A typical clue:

1. Click a tile on the host grid. The board shows the clue.
2. Open the buzzers with B (or automatically, depending on the game settings).
3. Players buzz. The queue shows who was first and by how many milliseconds.
4. Judge with Enter (correct) or Backspace (wrong). A wrong answer passes to the next player, or reopens the buzzers, depending on the game settings.
5. Press Space to reveal the answer. Esc returns to the board.

Multiple choice:

- Press O to show the options on the board and phones (or set them to appear automatically).
- Buzz and choose: the first buzzer sees the options and the pick is judged for you.
- Everyone answers: all phones pick at the same time. Answers close when the timer ends, when everyone has answered, or when you press A. Space then reveals the correct option and how many picked each.

Daily Double: when you open the tile, you pick who plays it. That player enters a wager on their phone, you confirm, and only they can answer. A wrong answer always loses the wager.

Final round: players with a score above 0 take part. The category appears, everyone enters a secret wager, then answers. You reveal each answer and wager and mark them. The game ends on the podium.

Undo: press Z or Cmd+Z, or click Undo. You can undo as many steps as you like. Click a player's score to adjust it by hand.

Host keys:

| Key | Action |
|---|---|
| Space | Reveal the answer |
| B | Open the buzzers |
| O | Show the options |
| A | Close the answers |
| Enter | Mark the first player in the queue correct |
| Backspace | Mark that player wrong |
| 1 to 9 | Mark player n correct |
| Shift + 1 to 9 | Mark player n wrong |
| T | Start or stop the timer |
| Esc | Back to the board |
| F | Full screen (this window) |
| Z or Cmd/Ctrl+Z | Undo |

Keys are ignored while you type in a text box.

Reset: in the Library tab, "Reset board and scores" sets scores to 0, keeps players joined, and archives the old log.

Host PIN: the host screen only opens on the quiz Mac. To use it from another device, set a PIN in Settings and enter it there.

## Making a game

The Edit tab is the board itself. Click a tile to open the clue panel on the right.

The editor:

- Tiles with a problem (empty question, bad multiple choice) show a warning badge. The header counts clues with problems, and the lobby warns you before you start.
- Structure bar: round name, add or remove rounds, categories and rows.
- Value ladder: set the first row value and the step per row, then "Apply values".
- Everything saves by itself. If a save fails, click the status pill to retry.
- Once a game has started the editor is read-only. Reset the board and scores to edit again.

The clue panel:

- Question and answer, each with optional text and image. Host note (only you see it).
- Value, and the Daily Double checkbox.
- Open or multiple choice. Choice clues have 2 to 6 options, a radio button for the correct one, up and down buttons, and an optional image per option. Mode is Inherit, Buzz and choose, or Everyone answers. "Shuffle options" mixes them when the clue opens.
- Images: pick a file, drop it on the panel, or paste. PNG, JPEG, WebP, GIF (first frame only) and SVG work. Images are scaled down in the browser to at most 1920 px on the long edge and saved as WebP.
- "Preview as board" shows the clue as the board will show it. "Revealed" shows the answer view.
- Previous and Next move through the clues.
- The Final round tile opens its own panel: category, question, answer, and options if it is multiple choice.

![The editor](docs/screens/m6/editor-board.png)

Game settings (at the bottom of the Edit tab; they belong to each game):

| Setting | Default | Meaning |
|---|---|---|
| Timer (seconds) | 20 | Countdown per clue (1 to 600). |
| A wrong answer subtracts the value | on | Wrong answers cost points. |
| A wrong multiple-choice pick subtracts the value | off | Same, for Everyone answers. |
| Speed scoring | off | In Everyone answers, faster correct picks earn more. |
| Team mode | off | Players are grouped into teams, one answer per team. |
| Default clue type | Open | Type of new clues. |
| Default multiple-choice mode | Everyone answers | Used when a clue's mode is Inherit. |
| Show the options | When the host presses O | Or automatically after N seconds. |
| Open the buzzers | When the host presses B | Or when the clue opens, or N seconds after. |
| Buzzer lead time | Automatic | Delay before buzzers open, so every screen opens together. Automatic uses the slowest phone (150 to 400 ms). Or set 0 to 2000 ms. |
| Grace window (ms) | 300 | After the first press, how long other presses can still take the lead (0 to 5000). |
| Early-buzz lockout (ms) | 250 | A phone that buzzes before the buzzers open is locked for this long (0 to 5000; 0 turns it off). |
| After a wrong answer | Next in the queue answers | Or reopen the buzzers. |

The Library tab:

![The library](docs/screens/m6/library-list.png)

- New game, Duplicate, Rename, Export, Delete (moves it to the trash; the active game cannot be deleted).
- Open makes a game the active one. Players stay joined. Only possible in the lobby or on the podium.
- Export saves a `.quizboard.zip` with the game and its images. "Import .quizboard.zip" adds one back.

CSV import and export (Edit tab, structure bar: "Import CSV round" and "Export round CSV"). One CSV file is one round.

The header must be exactly:

```
category,value,type,question,answer,options,correct
```

Example:

```
category,value,type,question,answer,options,correct
Geography,100,open,Capital of France?,Paris,,
Geography,200,choice,Longest river in Europe?,Volga,A) Danube|B) Volga|C) Rhine,B
Science,100,choice,"Which symbol means ""sodium""?",Na,A) So|B) Na|C) Sd,B
Music,300,choice,Which is a band?,Pipe Dream,A) Pipe \| Dream|B) ABBA,A
```

Rules:

- `type` is `open` or `choice`. `value` is a whole number, 0 or more.
- For `choice`, `options` are separated by `|`. The `A) ` prefix is optional. To put a literal `|` or `\` in an option, write `\|` or `\\`. `correct` is one letter (A to F). Two to six options.
- Fields with commas, quotes or line breaks go in double quotes, and a quote inside is doubled (`""`), as in any spreadsheet export.
- Rows are grouped by category in file order, and each category's clues are sorted by value.
- The import adds one new round to the game. If anything is wrong, nothing is imported and you get errors like `line 3: correct letter C but only 2 options`.
- Rows with no question and no answer are skipped, and blank lines are ignored.

## Timing and fairness

The phones and the server keep a running estimate of each phone's clock offset, using a rolling 60-second window of ping samples, so a press is timed on the phone and not by when it arrives. The buzzers open at a scheduled moment shortly in the future, so the board and every phone arm at the same instant, even on slower phones. Presses are ranked by their press time. The queue shows the first player's reaction time and the others' margins in milliseconds. When two presses are closer than the timing uncertainty, the queue shows an "approximately" sign instead of a firm order. A press that arrives late but was earlier than the first place is placed second and flagged for you, so you can swap it. Buzzing before the buzzers open locks that phone for a short moment instead of counting.

## Results

Glass frame rate, measured with `npm run fps` in headed Google Chrome on the dev Mac, 10 seconds per row (full table in [docs/perf/glass-fps.md](docs/perf/glass-fps.md)). "Tier" is the glass level: 3 is the full refraction effect, 1 is solid.

| Resolution | Page | Highest tier that holds 60 fps |
|---|---|---|
| 1080p | every page, every tier | 3 |
| 4K | /style | 2 |
| 4K | /board (lobby) | 3 |
| 4K | /board (grid, 30 tiles) | 3 |
| 4K | /board (clue, 3 buzz pills) | 2 |

At 4K the full effect (tier 3) measured 38 fps on /style and 41 fps on a clue with 3 buzz pills. This is why the board steps down by itself. Numbers vary with the machine.

Safari: not measured yet. To fill it in, open `/style?fps=1` and `/board?fps=1` in Safari, read the overlay, and add the numbers to `docs/perf/glass-fps.md`.

Captive portal on real phones: not tested yet. Follow `docs/captive-portal-test.md` and record the results here and there.

| Phone (model, OS) | Sheet opens | Works in sheet | Survives lock | Resume offer | Stays on Wi-Fi | Notes |
|---|---|---|---|---|---|---|
|  |  |  |  |  |  |  |

Decision: pending the phone test.

## Before the night: checklist

- [ ] Router: WAN unplugged, isolation off, the Mac has its reserved address.
- [ ] The Mac is on Ethernet and the right address is picked in Settings.
- [ ] The Mac is plugged in and will not sleep.
- [ ] A real iPhone and a real Android phone join by QR code with the WAN unplugged.
- [ ] Lock a phone's screen, and switch its Wi-Fi off and on. It comes back with the same name and score.
- [ ] The TV is an extended display and the Board window fills it.
- [ ] Run the Buzzer Test in the lobby with everyone's phone and check the timing table.
- [ ] Play the sample game's first clue through once, then reset the board and scores.

## Troubleshooting

| Problem | What to try |
|---|---|
| Phones cannot open the page | Same Wi-Fi as the Mac? Firewall allowed for Node? Router client isolation off? Is the address in Settings ("Address in the QR code") the Mac's address on that network? |
| An Android phone does not load the page | It may be using mobile data. Turn on Airplane mode, then Wi-Fi, and scan again. Answer "Stay connected?" with Yes. |
| Port busy | The server tries up to ten ports (4000 to 4009) and prints the one it used. The launcher opens the right one. Phones that joined before must scan the QR code again. |
| "Another Quiz Board server is already using" the data folder | Another copy is running. Close it, or use another folder with `QUIZ_DATA_DIR`. |
| The board looks flat | Use Chrome, not Safari or Firefox. Check Settings, "Glass effect". A lowered tier shown in the host bar is deliberate: the TV was too slow. |
| Scores look wrong | Undo with Z. To fix a score by hand, click it and enter a change. |
| The editor is read-only | The game has started. Reset the board and scores in the Library tab. |
| Another device shows "The host screen only opens on the quiz Mac" | Set a host PIN in Settings on the Mac, then enter it on the other device. |

## For developers

TypeScript monorepo with npm workspaces:

```
shared/   pure game logic: types, reducer, scoring, buzz ordering, clock, CSV
server/   node http + ws server, storage, LAN, captive portal, zip
web/      React app: host, board, play, style tile
e2e/      Playwright tests and the fps script
data/     your games and settings (not in git)
```

Commands:

| Command | What it does |
|---|---|
| `npm test` | Unit and integration tests (Vitest). |
| `npm run typecheck` | Type-check shared, server and web. |
| `npm run e2e` | Browser tests with Playwright, using the installed Chrome. |
| `npm run fps` | Measure glass frame rates (writes the table in `docs/perf`). |
| `npm run build` | Build the web app into `web/dist`. |
| `npm start` | Run the server (after a build). |
| `npm run dev:server` / `npm run dev:web` | Development servers. |

The design spec is `docs/superpowers/specs/2026-11-21-quiz-board-design.md`. The milestone plans are in `docs/superpowers/plans/`. Screenshots are in `docs/screens/`.
