# Design: readable screens

Date: 2026-12-12
Status: APPROVED
Prototype: `data/redesign/prototypes.html` (not in the repository), style A

## Goal

Make every screen easy to read and make the host's next step obvious, without changing how a game is played. The owner looked at three prototypes and chose style A: today's dark glass look, with a clear hierarchy.

## What is wrong today

- Tabs, actions, dangerous actions and status labels all use the same dark pill, so nothing stands out as the next thing to do.
- The host lobby never shows how players join, while a technical buzzer table fills half the page and every player row has five equally loud controls.
- In a game the question and the answer are small, and the most used buttons (judge correct, judge wrong) are the smallest on the screen. Settings sit below the game the whole time.
- In the library "Open" and "Edit" look the same and "Delete" looks like "Export".
- With accounts the header holds seven unrelated items in one row.
- The colour glow behind the glass lowers the contrast of text on host screens.
- The TV board leaves most of the screen empty around a medium-sized question.

## Scope

All screens: host (lobby, game control, editor, library, settings, sign-in, invite), the TV board (lobby, question, final table) and the phones.

Not in scope: game rules, the server, the protocol, keyboard shortcuts, the editor's layout (it only takes the new button levels and header), and any new feature other than the small ones listed under "New behaviour".

## Principles

1. **One main action per screen.** It is the only filled accent button. Everything else is normal or quiet.
2. **Size follows use.** What the host reads or presses most is the largest: question, answer, the next-step button, Correct and Wrong.
3. **Rare actions fold away.** Per-row actions go into a "⋯" menu; troubleshooting and settings are collapsed.
4. **Say the state in words.** A chip in the header says "Lobby" or "Playing"; the phone says what to do now.
5. **The host's background is calm.** The glow stays on the board and the phones and is dimmed on host screens.

## Visual system

### Button levels

One class on the existing `Glass` button, chosen by a new `level` prop. The glass variants stay.

| Level | Look | Used for |
|---|---|---|
| `primary` | Filled accent (blue), dark text | The one next step: Start game, the current step in a question, Put on the board, New quiz, Sign in |
| `good` / `bad` | Filled green / red | Correct and Wrong only |
| normal (default) | Today's glass button | Ordinary actions |
| `quiet` | No fill, no border, muted text | Secondary and rare actions, "⋯" |
| `danger` | No fill, red text | Remove player, Delete quiz, shown inside menus |

Sizes: default, and `big` (larger padding and text) for the main action of a screen and for Correct and Wrong.

### Type scale on host screens

| Text | Today | New |
|---|---|---|
| Question in the game panel | about 18 px | 30 px, bold |
| Answer in the game panel | about 18 px | 24 px, bold, green, in a dashed box labelled "Answer (only you see this)" |
| Name of the first to buzz | 15 px | 24 px |
| Section titles | 22 px | 18 px |
| Labels above values | mixed | 12 px capitals, muted |

### Background

`GlassShell` gets a `calm` prop, set by the host page, the sign-in form and the invite page. It dims the mesh blobs to about a third of their strength and raises panel opacity from 75% to about 85%. The board and the phones keep today's values. Glass tiers, the light theme and high contrast keep working; the contrast test gains the new accent, green and red pairs.

## Screens

### Host header (all tabs)

One row: quiz title, a state chip ("Lobby · room CODE" or "Playing · room CODE"), the tabs as a segmented control inside the header, a board chip ("Board connected" in green, or "Board not open" as a link that opens it), "Open board", and the account menu (name ▾: Invite for the admin, Sign out). The separate tab panel is removed. With accounts off there is no account menu.

### Host lobby

Two columns, three numbered steps.

1. **Players join here** (left): the QR code, the room code in large type, the join link, "Copy link", and with accounts on a quiet "New code".
2. **Players** (right): one row per player with colour dot, name and a state chip (online, or "left N s ago"). A quiet "⋯" opens Rename, Merge with…, Move up, Move down, Remove. Teams controls stay in this panel when team mode is on.
3. **Ready?**: a checklist (the quiz has no problems; the board is open; everyone is connected) and the large "Start game", with a quiet "Test the buzzers first" beside it. A failed check is a warning, not a block: the existing "start anyway" confirmation stays for quiz problems.

Below, collapsed: "Buzzer timing (for troubleshooting)" with the current table, and "Settings".

### Host game control

Three columns, as today, with new weights.

- **Left, the grid:** larger tiles; played tiles dim; the open tile is filled accent.
- **Centre, the question:** category and value chip, state chip, the question, the answer box, the step list as one compact line, then one `primary big` button for the current step with its shortcut and a line saying what it does. Timer and Undo are normal buttons; "Put the question back" is quiet.
- **Right, who answers:** the first in the queue in a framed card with `good big` Correct and `bad big` Wrong; the rest of the queue as plain rows. In "everyone answers" mode the picks list keeps its rows, with the mark buttons as `good`/`bad` at normal size. Scores below.

Settings are folded during a game, under the game controls, so the locked language field stays visible when opened.

### Host library

Title "Your quizzes", with `primary` "New quiz" and normal "Import a file". Each row: title, a green "On the board now" chip for the active quiz, the facts line (rounds, questions, problems in amber), then `primary` "Put on the board" (hidden for the active quiz), normal "Edit", and "⋯" with Duplicate, Rename, Export and Delete (`danger`). The reason a button is unavailable is shown as that button's title and in the menu, in normal-size text.

"Reset board and scores" moves from the library to the Play tab, as a quiet "Start over" button under the game controls. It is not shown in the lobby, where there is nothing to reset. It asks once, and a second time with the current scores when anyone has points.

### Editor, settings, sign-in, invite

No layout change. They take the button levels (Save states, "Add", "Remove" as `danger`), the calm background and the header. The sign-in and invite forms use a `primary` submit.

### TV board

- **Lobby:** unchanged content; the QR card and the join text scale up to use the height of the screen.
- **Question:** the card takes about 85% of the width; the question text scales with the screen (about 4.4% of the width, clamped); category and value, and the state, are chips in the top corners; the buzz order sits inside the card under the question, first place outlined in accent.
- **Final table:** unchanged.

### Phones

- The name and score header stays.
- A status line under the main control says what to do now ("Buzzers are open: press", "Wait for the question", "Your answer: B. You can change it."), using the existing texts where they exist.
- The picked option gets an accent outline in addition to today's highlight.

## New behaviour

Small, and only what the layout needs:

| Addition | How |
|---|---|
| QR code and join link on the host lobby | The existing `Qr` component and `runtime.joinUrl` |
| "Copy link" | `navigator.clipboard.writeText`, with the button text changing to "Copied" for two seconds |
| "Ready?" checklist | Problem count, `runtime.connected` against the player list, and a new `runtime.host.boards` (the number of connected board screens: the one server addition) |
| "⋯" menus | One small `Menu` component built on `<details>`; closes on outside click and Escape; items are real buttons |
| Board chip in the header | `runtime.host.boards` |
| "Start over" on the Play tab | Calls the same `api.reset` |

## What must not change

- Every `data-testid`, every keyboard shortcut, every visible label that a browser test selects by text (for example "Start game", "Join", "Your name"). A label may change only together with its test.
- Server, protocol, reducer, and the phone's timing code, except the one field `runtime.host.boards`.
- Glass tiers 1 to 3, the light theme and high contrast.
- Ukrainian and English texts for everything new, through the existing dictionaries. Ukrainian labels are longer: buttons wrap inside their container and never push a row wider than its panel.

## Layout rules

- Host: three columns from 1100 px wide, one column below that. The lobby's two columns collapse at the same width.
- Minimum touch target on the host: 40 px high; Correct and Wrong at least 52 px.
- Nothing on a host screen is smaller than 13 px.

## Testing

- All existing unit and browser tests pass. Tests that locate elements by structure (for example `.host-bar b` for the room code) are moved to `data-testid` in the same change.
- New browser checks: the lobby shows the join link and copies it; the "⋯" menu removes a player and deletes a quiz; Correct and Wrong are reachable and at least 52 px high; "Start over" on the Play tab resets scores.
- The contrast test covers the new filled buttons in dark, light and high-contrast themes.
- Screenshots of every screen before and after, reviewed by eye, in Ukrainian and in English.

## Build order

Each step ships on its own and leaves every screen usable.

1. Button levels, type scale, calm background, the `Menu` component.
2. Host header and lobby.
3. Host game control.
4. Library, and "Start over" on the Play tab.
5. Editor, settings, sign-in and invite pick up the levels.
6. TV board.
7. Phones.

## Decided

1. The host lobby's QR code stays visible for the whole lobby, also after players have joined.
2. "Start over" during a game asks a second time and names the current scores.
