# Glass frame rate (Chrome, 2026-11-21)

Measured by `npm run fps` in the installed Google Chrome, 10 s per row, viewport at deviceScaleFactor 1.
Headed Chrome on this Mac; numbers vary with the machine and what else is running.
The board cases after the lobby play the sample game live: the grid (25 clue tiles and 5 category tiles), then an open clue with 3 buzz pills injected over WebSocket.

| Page | Resolution | Tier | fps | p50 frame | p95 frame | 60 fps budget (p95 ≤ 20 ms) |
|---|---|---|---|---|---|---|
| /style | 1080p | 3 | 80.6 | 9.2 ms | 16.8 ms | yes |
| /style | 1080p | 2 | 120.0 | 8.3 ms | 8.8 ms | yes |
| /style | 1080p | 1 | 120.0 | 8.3 ms | 9.2 ms | yes |
| /style | 4K | 3 | 38.1 | 25.0 ms | 33.4 ms | NO |
| /style | 4K | 2 | 120.0 | 8.3 ms | 9.3 ms | yes |
| /style | 4K | 1 | 119.9 | 8.3 ms | 9.2 ms | yes |
| /board (lobby) | 1080p | 3 | 120.0 | 8.3 ms | 9.1 ms | yes |
| /board (lobby) | 1080p | 2 | 120.0 | 8.3 ms | 9.3 ms | yes |
| /board (lobby) | 1080p | 1 | 119.3 | 8.3 ms | 9.3 ms | yes |
| /board (lobby) | 4K | 3 | 92.5 | 8.4 ms | 16.7 ms | yes |
| /board (lobby) | 4K | 2 | 120.0 | 8.3 ms | 9.1 ms | yes |
| /board (lobby) | 4K | 1 | 120.0 | 8.3 ms | 9.2 ms | yes |
| /board (grid, 30 tiles) | 1080p | 3 | 76.0 | 16.6 ms | 17.1 ms | yes |
| /board (grid, 30 tiles) | 1080p | 2 | 76.2 | 16.0 ms | 17.1 ms | yes |
| /board (grid, 30 tiles) | 1080p | 1 | 120.0 | 8.3 ms | 9.2 ms | yes |
| /board (grid, 30 tiles) | 4K | 3 | 119.3 | 8.3 ms | 8.8 ms | yes |
| /board (grid, 30 tiles) | 4K | 2 | 119.5 | 8.3 ms | 8.9 ms | yes |
| /board (grid, 30 tiles) | 4K | 1 | 120.0 | 8.3 ms | 9.2 ms | yes |
| /board (clue, 3 buzz pills) | 1080p | 3 | 117.8 | 8.3 ms | 9.0 ms | yes |
| /board (clue, 3 buzz pills) | 1080p | 2 | 120.0 | 8.3 ms | 8.6 ms | yes |
| /board (clue, 3 buzz pills) | 1080p | 1 | 120.0 | 8.3 ms | 9.3 ms | yes |
| /board (clue, 3 buzz pills) | 4K | 3 | 41.2 | 25.0 ms | 33.4 ms | NO |
| /board (clue, 3 buzz pills) | 4K | 2 | 120.0 | 8.3 ms | 9.2 ms | yes |
| /board (clue, 3 buzz pills) | 4K | 1 | 120.0 | 8.3 ms | 9.3 ms | yes |

- 1080p: every page holds p95 ≤ 20 ms at every tier.
- 4K, /style: tier 2 is the highest tier that holds 60 fps.
- 4K, /board (lobby): tier 3 is the highest tier that holds 60 fps.
- 4K, /board (grid, 30 tiles): tier 3 is the highest tier that holds 60 fps.
- 4K, /board (clue, 3 buzz pills): tier 2 is the highest tier that holds 60 fps.

## Safari

Open `/style?fps=1` and `/board?fps=1` in Safari and read the overlay (Safari can't be driven without enabling remote automation). Record the numbers here.
