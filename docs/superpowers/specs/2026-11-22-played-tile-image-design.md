# Played tile image — design

Date: 2026-11-22. Extends `2026-11-21-quiz-board-design.md` (§7 board grid, §7 Images, §11.3 zip). Approved by the user in conversation.

## Goal

The host can upload one image in the game settings. On the TV grid, every played tile (today empty glass where the value was) shows that image, small and centred. Without an image, played tiles stay empty as today.

Out of scope: the host page's own grid (`web/src/host/HostGrid.tsx`), phones, per-clue tile images, slicing one picture across tiles.

## 1. Data

- `shared/src/types.ts`: `SettingsSchema` gets `playedImage: z.string().optional()`. It holds an `images/<file>` ref, like `Side.image`. The field is optional with no default, so old `game.json` files and zips load unchanged.
- `shared/src/game.ts`: `imageRefs(game)` also returns `game.settings.playedImage`. Through it:
  - zip export includes the file;
  - zip import copies and checks it;
  - the PUT game API rejects unsafe or non-`images/` refs with `400 invalid`;
  - export reports a missing file with `409 missing-image`.
- `shared/src/view.ts`:
  - The public `Grid` interface gets `playedImage?: string`.
  - `grid(game)` copies it from `game.settings.playedImage`, and only when it is set, so the key is absent otherwise.
  - The image is not secret, so every role sees it.

## 2. Editor

- `web/src/editor/GameSettingsForm.tsx`:
  - The form gets a `gameId` prop; `Editor.tsx` passes `draft.id`.
  - The first fieldset (scoring and timer) gains a row with `ImageField` from `web/src/editor/ImageField.tsx`. It is labelled with the new key `editor.set.playedImage`; uk «Зображення на зіграних клітинках», en "Image on played tiles".
  - `onChange` calls `onChange({ playedImage })`. Removing the image sends `playedImage: undefined`, so the key must be dropped from settings, not saved as `undefined`/`null`. `updateSettings` must leave the game valid against `GameSchema`.
- The field is read-only exactly when the rest of the settings are (`readOnly`: outside the lobby or when locked).
- Upload, drag-drop, paste, replace and remove behave as in the clue panel, because they are the same component.

## 3. TV grid

- `web/src/board/Grid.tsx`: a played tile renders `<img src={imageUrl(view.board.gameId, view.board.playedImage)} alt="" />` when `playedImage` is set, and nothing otherwise. The tile keeps its `aria-label` («зіграно»), so the image is decorative.
- `web/src/board/board.css`: `.b-tile.played img { height: 60%; max-width: 80%; object-fit: contain; }`, centred in the tile. Glass rule: no background, opacity, filter or mask on the tile or the image.
- The board dock on `/board?host=1` uses the same `Grid`, so it shows the image too.

## 4. Testing

- Unit (`shared`):
  - `imageRefs` includes `settings.playedImage`.
  - `viewFor` puts `playedImage` on `board` for the board and player roles, and leaves it out when it is unset.
  - `GameSchema` parses a game without the field.
  - `updateSettings` with `playedImage: undefined` removes the key.
- Server: a PUT with an unsafe `settings.playedImage` gets `400 invalid`, and an export whose `settings.playedImage` file is missing gets `409 missing-image`.
- E2E (`e2e/game.spec.ts`): set `settings.playedImage` on the test game (upload through the API first), play a clue, and assert that the played tile `tile-<id>` contains a visible `img`.
- Visual: retake `docs/screens/i18n/board-grid-1080p.png` at 1920×1080 with an image set and a few tiles played.

## Done when

A host can add, replace and remove the image in game settings; played TV tiles show it, and tiles stay empty without it; it survives zip export and import; `npm run typecheck`, `npx vitest run`, `npm run build` and `npm run e2e` pass.
