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
Title screen (Play / Settings) -> the Great Sage asks your **name** and you pick a **picture** (answers appear
on the right as green bubbles) -> the **map**. Click the glowing node to continue. Battle nodes open a board;
**event nodes** (e.g. Mushroom Forest) are text scenes with choices. Winning a battle ticks the node and
the next one becomes "Up next". Lose and you get "Try again".

Map details: the path climbs from bottom-left to top-right. Nodes 2+ ahead of you (`fogAhead` in `CONFIG`)
are hidden in fog, and **boss nodes stay fogged until they are next in line**. Click any finished battle
to **rematch** it (no progress changes). The green side tab (**View current board**) shows the army you take
into the next battle.

Move list: white and black share one line (`1. e4  e5`). If a character speaks between the two moves the
black move starts a new line.

## Files
| File | What it does |
|------|--------------|
| `story.js` | **All story content**: characters (picture, rating), dialogue, choices, chapters, starting positions, button text. Edit this most. |
| `main.js` | Map, board, dots, drag/click input, promotion picker, log, story runner. `CONFIG` at the top has the tweakable numbers. |
| `engine.js` | Chess rules only (legal moves, castling, en passant, promotion, check/mate, notation) |
| `ai.js` | Talks to Stockfish. Opponent strength is set per chapter in `story.js` |
| `audio.js` | All sound: speaking blips, move/capture/check sounds, ambient, boss music, checkmate fanfare, volume settings |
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
`depth: 1-2` (very weak), `movetime: ms` (thinking time), `blunder: 0-1` (chance of a random move instead).
Prefer `depth` over `movetime` for weak bots: `movetime` gives different strength on fast and slow devices.
The ELO number on a speaker is cosmetic. Real strength comes from the fields above.
Examples: `{ skill: 0, depth: 1 }` beginner, `{ uciElo: 1600, movetime: 300 }`, `{ skill: 20, movetime: 1000 }` boss.

## "Building up" the player
Give each chapter a `fen` (starting position) with extra pieces for you, or fewer for the boss.
Standard rules still apply. Generate FENs on lichess.org/editor (Board editor -> copy FEN).
That same position is what "View current board" shows before the battle.

## Log position
`logAnchor` in `CONFIG` (main.js): where the newest line sits in the text log. 0 = top, 0.5 = centre,
1 = bottom. Default 0.55 = just below the centre.

## Player, quips and material counter
`story.js -> player.avatars` lists the pictures to choose from (`hero1.png` ... `hero4.png`).
`defaultQuips` and each battle's `quips` hold what characters say when nothing has been said for a few moves
(`idle`), when they are winning big (`winningBig`) or losing big (`losingBig`). `bigSwing` in `CONFIG` is how many
points of material counts as "big". The +N counter next to each player shows the material lead like chess.com.

## Sound
Everything is synthesised in the browser, so there are no audio files to supply. Settings (title screen or the
Settings button) has sliders for master, music, voices and effects plus an ambient toggle; choices are remembered.
Ambient plays in occasional windows, not constantly. Each speaker has a `voice` (Undertale-style blips).
Browsers only allow sound after a click, which is why there is a title screen.
To use your own music, uncomment/fill `STORY.audio` in `story.js` (`boss`, `checkmate`, `ambient: [...]`) and put the files in `assets/`.

## Troubleshooting: "Martin is too good" / random moves
Opening `index.html` by double-click blocks Stockfish (browsers forbid workers from disk), so the opponent
falls back to random moves and a warning line appears in the log. Always test via a server or GitHub Pages.
