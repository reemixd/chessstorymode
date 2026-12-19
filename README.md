# Chess Story Mode

Static website: plain HTML/CSS/JS, no build step, no frameworks.

## Run it
1. Put your images in `assets/` (full list in `assets/PUT_YOUR_IMAGES_HERE.txt`).
   Different folder or file type? Change `CONFIG` at the top of `main.js`.
2. Start a local server in this folder and open the address it prints:
   `python3 -m http.server`  ->  http://localhost:8000
   (Opening index.html by double-click works too, but browsers block Web Workers from disk,
   so Stockfish can't load and the opponent plays random moves.)

Anything missing is handled gracefully: pieces become text glyphs, the board becomes a checkerboard,
avatars become a coloured square with the first letter, and a PNG choice button becomes a normal text button.

## Publish on GitHub Pages
Push this whole folder to a repo, then Settings -> Pages -> Deploy from branch -> `main` / root.
All paths are relative, so it works under `username.github.io/repo-name/`.

## How the game flows
Map (story text plays on the right) -> **Start battle** -> board -> win -> back to the map, the chapter
gets a tick and the next node becomes "Up next". On a loss you get a "Try again" button.
While you are on the map, the green tab on the left edge (**View current board**) shows the army you will
take into the next battle (read-only). Press it again (**Back to map**) to return.

## Files
| File | What it does |
|------|--------------|
| `story.js` | **All story content**: characters (picture, rating), dialogue, choices, chapters, starting positions, button text. Edit this most. |
| `main.js` | Map, board, dots, drag/click input, promotion picker, log, story runner. `CONFIG` at the top has the tweakable numbers. |
| `engine.js` | Chess rules only (legal moves, castling, en passant, promotion, check/mate, notation) |
| `ai.js` | Talks to Stockfish. Opponent strength is set per chapter in `story.js` |
| `stockfish/` | Stockfish 19 lite (single-threaded WASM, GPL-3, see LICENSE-GPL3.txt) |
| `style.css` | Look and layout |

## Characters (story.js -> `speakers`)
```js
'Martin': { color: '#f2b84b', image: 'martin.png', elo: 250 },
```
`image` is the avatar file in `assets/`. It appears next to their dialogue, on the map, and above the board.
`elo` is the rating shown after their name (display only). The name must match the chapter's `opponent.name`.

## Choice buttons with a PNG
```js
{ label: 'A Warrior', image: 'choice-warrior.png', set: { job: 'Warrior' } }
```
With `image` the PNG replaces the green text button (it is the whole button, so put any text inside the PNG).
`label` is the fallback text if the file is missing, and the hover text.

## Making opponents harder (in story.js, on the chapter's `opponent`)
`skill: 0-20` (Stockfish Skill Level), `uciElo: 1320-3190` (strength limiter, not the displayed rating),
`depth: 1-2` (very weak), `movetime: ms` (thinking time).
Examples: `{ skill: 0, depth: 1 }` beginner, `{ uciElo: 1600, movetime: 300 }`, `{ skill: 20, movetime: 1000 }` boss.

## "Building up" the player
Give each chapter a `fen` (starting position) with extra pieces for you, or fewer for the boss.
Standard rules still apply. Generate FENs on lichess.org/editor (Board editor -> copy FEN).
That same position is what "View current board" shows before the battle.

## Log position
`logAnchor` in `CONFIG` (main.js): where the newest line sits in the text log. 0 = top, 0.5 = centre,
1 = bottom. Default 0.55 = just below the centre.
