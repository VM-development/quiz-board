# Ukrainian language, Wi-Fi as text, centred clues — design

Date: 2026-11-22. Extends `2026-11-21-quiz-board-design.md`. Approved by the user in conversation (parts 1–5 below).

## Goal

Quiz Board speaks Ukrainian by default, with English selectable by the host before the game. The lobby shows the Wi-Fi name and password as text instead of a Wi-Fi QR code. On the TV, the open clue sits in the middle of the screen.

Out of scope (dropped by the user): running the host page from a phone; a host-phone layout; host-access changes. The README stays English.

## 1. Language setting

- `AppSettings.language: 'uk' | 'en'`, default `'uk'` (app-level, `data/settings.json`, like `glass`).
- `SettingsPatch.language` is accepted only while the session phase is `lobby`; otherwise the server answers error `locked-language` and keeps the setting. It unlocks again after "Reset board and scores" (which returns to the lobby).
- `Runtime.lang` carries the language to every client (host, board, players) with every view, so changing it switches all screens at once without a reload.
- Clients cache the last language in `localStorage` (`quiz:lang`, try/catch) and use it for screens shown before the first server message (connecting, join form); default `'uk'`.
- `<html lang>` follows the current language.
- Host UI: a "Мова / Language" select at the top of the Settings form on the Play tab, disabled outside the lobby with the hint "Можна змінити до початку гри" / "Can be changed before the game".

## 2. Translation

- One dictionary module: `shared/src/i18n/` with one file per area (`common`, `errors`, `phone`, `board`, `host`, `library`, `editor`), each defining `{ uk: {...}, en: {...} }` with identical keys. `t(lang, key, values?)` interpolates `{name}` placeholders. TypeScript makes a key missing in either language a compile error.
- Plurals use `Intl.PluralRules` (`uk`: one/few/many/other; `en`: one/other) through `tp(lang, key, count, values?)`, where plural entries are objects `{ one, few, many, other }`.
- Every user-visible text in the host page (lobby, settings, buzzer test, teams, game control, dock), the TV board, the phone, the editor and clue panel, the library, confirm/prompt dialogs and error messages goes through the dictionary.
- Shared functions that produce text return keys plus values instead of sentences: `phoneScreen` (`wait`/`lockedIn` carry `key`, `answering` keeps `name`), `progressLine` (`{ key, done, total }`), and error codes map through the `errors` dictionary (`errorText`, `apiErrorText`).
- Not translated: user-authored content (questions, names), the README, server Terminal output, CSV column names (the import keeps accepting the English header), the developer `/style` page and the fps overlay.
- Glossary (binding, for consistency): host — ведучий; board/TV — табло; player — гравець; team — команда; round — раунд; final round — фінальний раунд; category — категорія; question — питання; answer — відповідь; option — варіант; buzzer — кнопка; buzz — натиснути; Daily Double — «Подвійна ставка»; wager — ставка; score — рахунок; podium — п'єдестал; reveal — показати відповідь; undo — скасувати; library — бібліотека; editor — редактор; settings — налаштування; lobby — очікування гравців; room — кімната.

## 3. Sample game and Wi-Fi

- The sample game (`shared/src/sample.ts`) is translated to Ukrainian: title, round, categories, 25 clues, options, answers, host notes, the final. Ids, values, kinds, modes, the Daily Double and the SVG images stay the same. Existing data folders keep their old sample; a fresh `data/` (or deleting the sample) gets the Ukrainian one.
- `AppSettings.wifi` becomes `{ ssid, password }`. The schema still accepts and ignores the old `security`/`hidden` fields so existing `settings.json` files load.
- `Runtime.wifi: { ssid: string; password: string } | null` replaces `Runtime.wifiQr` (hosts and the board get it; players get null). The lobby on the TV shows "Wi-Fi: <ssid>" and "Пароль: <password>" in large text (no password line when empty) next to the "open the game" QR code and its URL. The Wi-Fi QR code and `wifiQrString` are removed. Host settings keep the network name and password only.
- The captive portal is unchanged.

## 4. Clue centred on the TV

- The clue card is centred horizontally and vertically, width fitting its content up to ~80vw, text centred: category · value above the question; an image centred under it; MC options in a centred grid under the question.
- Buzz order: a centred row under the card. Countdown, "Buzzers open" and "n/m answered" stay small in the top-right corner.
- Reveal (correct option, distribution, speed ranking) stays in the same centred column. The final-round stages and the Daily Double splash are centred the same way. The tile→card morph ends in the centre.
- Board text rules unchanged (≥ 2.2vh, weight 600–800, text only on glass).

## 5. Testing

- Unit: every dictionary file has identical keys in both languages and identical `{placeholders}` per key; `tp` gives the right Ukrainian forms for 1, 2, 5, 11, 21, 22; `t` interpolation; language patch refused outside the lobby; old `settings.json` with `wifi.security` still loads; `Runtime.wifi` only for host and board.
- Existing e2e specs set `language: 'en'` in the temp data dir's settings so their English assertions keep working.
- New e2e check (Ukrainian): fresh data dir → TV lobby shows Ukrainian text and the Wi-Fi name and password; a joined phone shows Ukrainian; switching to English in host settings switches the TV and the phone; after Start game the language select is disabled.
- Visual check of the centred clue at 1080p and 4K, Ukrainian strings fitting tiles/buttons on the phone (390 px) and the board.

## Done when

All interface text is Ukrainian by default and English after switching in the lobby; the lobby shows the Wi-Fi name and password as text; the clue is centred on the TV; `npm test` and `npm run e2e` pass.
