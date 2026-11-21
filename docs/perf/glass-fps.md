# Glass frame rate (Chrome, 2026-11-21)

Measured by `npm run fps` in the installed Google Chrome, 10 s per row, viewport at deviceScaleFactor 1.
Headed Chrome on this Mac; numbers vary with the machine and what else is running.

| Page | Resolution | Tier | fps | p50 frame | p95 frame | 60 fps budget (p95 ≤ 20 ms) |
|---|---|---|---|---|---|---|
| /style | 1080p | 3 | 74.1 | 16.4 ms | 17.6 ms | yes |
| /style | 1080p | 2 | 103.1 | 8.4 ms | 16.7 ms | yes |
| /style | 1080p | 1 | 120.0 | 8.3 ms | 9.2 ms | yes |
| /board | 1080p | 3 | 118.1 | 8.3 ms | 9.2 ms | yes |
| /board | 1080p | 2 | 120.0 | 8.3 ms | 9.2 ms | yes |
| /board | 1080p | 1 | 120.0 | 8.3 ms | 9.3 ms | yes |
| /style | 4K | 3 | 79.4 | 15.8 ms | 16.9 ms | yes |
| /style | 4K | 2 | 103.5 | 8.3 ms | 16.7 ms | yes |
| /style | 4K | 1 | 120.0 | 8.3 ms | 9.3 ms | yes |
| /board | 4K | 3 | 93.6 | 8.4 ms | 16.7 ms | yes |
| /board | 4K | 2 | 120.0 | 8.3 ms | 9.2 ms | yes |
| /board | 4K | 1 | 120.0 | 8.3 ms | 9.3 ms | yes |

## Safari

Open `/style?fps=1` and `/board?fps=1` in Safari and read the overlay (Safari can't be driven without enabling remote automation). Record the numbers here.
