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
Title screen (Play / **Load game** / Settings) -> the Great Sage asks your **name** and you pick a **picture**
(answers appear on the right as green bubbles) -> the **map**. Click the glowing node to continue. Battle nodes
open a board; **event nodes** (e.g. Mushroom Forest) are text scenes with choices. Winning a battle ticks the node
and the next one becomes "Up next". Lose and you get "Try again".

Map: the path climbs from bottom-left to top-right. **Drag** it to look around, **scroll wheel / pinch / + and -**
to zoom, the round button re-centres on where you are. Nodes 2+ ahead (`fogAhead` in `CONFIG`) are hidden in fog and
**boss nodes stay fogged until they are next in line**. Click any finished battle to **rematch** it (progress does not
change, but the opponent still says their win/lose lines). The green side tab (**Customise board**) is where you edit your army (see below).

Move list: white and black share one line (`1. e4  e5`). If a character speaks between the two moves, the black move
starts a new line.

After every game a **Save a screenshot** button appears in the log (PNG of the final position, last move highlighted).

## Saving
Press **Save** (top right, any time) to get a short code like `CSM1nTdMcjwhCvo4vg...`. Copy it, or download it as a
file. On the title screen press **Load game**, paste the code (or choose the file) and press **Continue**. Loading
also works from the Save box while you are on the map. The code stores progress, your name and picture, story choices
(flags), the bag, unlocked extras and abilities, your Customise board choices, task progress and which intros you have seen. It is scrambled so it looks random and has a checksum so typos are
caught, but it is **not secure** - anyone determined can edit one. Sound settings are stored separately in the browser.

## Clocks
On a chapter's `opponent`: `time: 300` = 5 minutes per side, `increment: 3` = +3 s per move. `time: 0` (or leaving it
out) = no clock. Clocks start once both sides have moved once, pause while a dialog (Settings, Save) is open, and
whoever runs out loses. The opponent never thinks for longer than ~1/25 of its remaining time.

## Use and Act buttons
Bottom right of the text box. **Use** opens the bag (`items` in `story.js`; give one with `{ give: 'itemId' }`; items
can't be used yet). **Act** opens a menu of what you can do right now: activate abilities (e.g. plan the Projection
Bishop) and **Ask for help**, which still makes `help.speaker` insult the player (`help.insults`). Near the end of the
story do `{ set: { helpReady: true } }` and it switches to the sincere `help.real` lines.

## Army, unlocks and Customise board
Your starting position follows **story progress**, not the current fight. `story.js -> unlocks` defines things you can
win: `type:'piece'` (an extra `piece` on a `square`) or `type:'ability'` (an `ability` for certain `pieces`).
Give them with `grants: ['knightC3']` on a chapter (applied on first win / event completion) or `{ unlock: 'id' }` in a
script. Extra pieces then appear in **every** later fight, including rematches, until you switch them off in
**Customise board** (tap the chip). Abilities: pick the ability chip, then tap a piece on the board; tap **Remove** to
un-assign. A chapter with its own `fen` overrides the army (handy for puzzles/tests).

## Tasks
`story.js -> tasks` are quests shown as cards in the log (give one with `{ task: 'id' }`). When the card scrolls
above the top of the log a small chip pins itself there. Fields: `on` (`win`, `check`, `capture`, `brilliant`, `hop`...),
`target` (e.g. a chapter id for `win`), `goal` (count), `scope` (`total` or `game`), `reward` (item id). Rewards are paid
once the fight is over. **Brilliant move** = a sound sacrifice that keeps the evaluation (checked by Stockfish depth 10).

## Projection Bishop (the right-hand road: Naoya Zenin)
Assign it to one of your bishops. In battle **double-click that bishop** (or Act -> Projection Bishop), tap up to 3
squares, **Lock in**, then make your normal move: the bishop follows with hop 1, and the next hops come on your next
turns. From the 2nd hop it may return to the square it started on. If a hop lands on an attacked square the bishop
**freezes there**, then cooldown. Numbers: `story.js -> abilities.projection`.
Opponents can have it too: `opponent.powers: { projection: 'f8' }`. Their planned squares show in purple.

## Lucky Promotion (the left-hand road: David Laid)
Every 5 turns, Act -> Lucky promotion -> tap a pawn. After your next normal move it becomes a random piece.
`story.js -> abilities.gamble`: `every`, and `odds` as **weights** (rook 30, bishop 25, projection bishop 5,
knight 25, queen 10; they add to 95). The projection share goes to Bishop if you don't have it unlocked.
Opponents: `powers: { gamble: true }`.

## Roads, the Twins and skipping
* `fork: 'name'` on neighbouring chapters puts them side by side on the map; `when: { road: 'left' }` makes a chapter
  appear only if that flag was set (the Crossroads choice sets `road`). The other road is greyed out.
* `boards: [opponentA, opponentB]` on a chapter is a two-board fight: you move on each in turn and must win both.
* **Skip to battle** (bottom left of the text box) rushes the dialogue. Real choices still wait for you.
* Saves from before the fork load fine; a save made just after the old crossroads goes back to choose a road.

## Files
| File | What it does |
|------|--------------|
| `story.js` | **All story content**: characters, dialogue, choices, chapters, unlocks, tasks, abilities, button text. Edit this most. |
| `main.js` | Map, board, dots, drag/click input, promotion picker, log, story runner. `CONFIG` at the top has the tweakable numbers. |
| `engine.js` | Chess rules only (legal moves, castling, en passant, promotion, check/mate, notation) |
| `ai.js` | Talks to Stockfish. Opponent strength is set per chapter in `story.js` |
| `audio.js` | All sound: speaking blips, move/capture/check sounds, ambient, boss music, checkmate fanfare, volume settings |
| `stockfish/` | Stockfish 19 lite (single-threaded WASM, GPL-3, see LICENSE-GPL3.txt) |
| `stockfish/big/` | Stockfish 10, used only when there are more than 32 pieces (or 16 a side), which 19 refuses. GPL-3 |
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
`skill: 0-20` (Stockfish Skill Level), `depth: 1-20` (how many moves ahead it looks), `movetime: ms` (thinking cap),
`blunder: 0-1` (chance of a random move instead). `depth` and `movetime` can be combined: whichever comes first stops the search.

Measured in this game's own engine (round-robin, 6 games per pair; each row beat everything above it):

| Setting | Feels like |
|---|---|
| `{ skill: 0, depth: 1, blunder: 0.6 }` | Martin - a clueless beginner |
| `{ skill: 5, depth: 3 }` | beats `uciElo: 1500` 5-1! |
| `{ skill: 10, depth: 3, blunder: 0.08 }` | decent, slips occasionally |
| `{ skill: 20, depth: 4 }` | clearly stronger again (beat skill 5/depth 3 by 5.5-0.5) |
| `{ skill: 20, depth: 5, blunder: .04 }` | Nelson - strong club player |
| `{ skill: 20, depth: 8, movetime: 1500 }` | Naoya Zenin - very hard |
| `{ skill: 20, depth: 12, movetime: 2500 }` | Dark Lord - boss; slow and brutal |

**`uciElo` is not recommended**: Stockfish's rating limiter plays far weaker than its number in this small, fast
browser build (a "1500" lost to plain skill 5 / depth 3). The rating you display on a speaker (`elo`) is cosmetic.
Prefer `depth` over `movetime` for weak bots: the same depth plays the same on a slow phone and a fast PC.

## Part 2 (not built yet)
The plan: after ~8 fights the story enters Part 2 where fights are near impossible (bot settings above `depth: 12`).
The data hooks (`grants`, tasks, abilities) are ready for it.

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

## Latest additions

- **Speech bubbles** beside the avatars show the current line during fights.
- **Move highlights:** yellow for the last normal move, blue for projection hops. An opponent's planned hops are hidden.
- **Personalities:** each opponent has a `style` in `story.js` (`aggression` 0-10, `bias` per piece, `opening` moves written for Black).
- **Clocks:** every fight is bullet or blitz (`time` and `increment`, in seconds).
- **Twins:** both boards run at once. Tap the small board to swap.
- **Chess Club:** coaches, their lines and reactions are under `club` in `story.js`.
- **Items:** the Fishing Rod works on the map just before the final fight. The Stockfish shows the best move once per fight.
- **Side road:** meeting the Dark Lord re-opens the road you skipped.

Extra images (all optional): `club.png`, `magnus.png`, `hikaru.png`, `levy.png`, `evil_levy.png`, `mittens.png`, `bobby.png` in `assets/`.

## Story order and final boss

- Chess Club, Zach (mate in one), Martin, Mushroom Forest (a coach is kidnapped), Nelson, Crossroads, David or Naoya, Twins, Dark Lord, The Still Moat, ChatGPT.
- **Coaches** (tap the button under the board): Magnus shows a brilliant move, Hikaru slows your clock by 15%, Stockfish shows the opponent's engine move.
- **The Still Moat:** use the Fishing Rod, then Act > Call for help.
- **ChatGPT:** tune `cheat` in `story.js`.
- More optional images: `zach.png`, `chatgpt.png`, `stockfish.png`, `moat.png`.

## Latest changes

- Runs on a PC by double-clicking `index.html` (keep the `stockfish` folder, including `offline.js`, next to it).
- Levy starts as Evil Levy, turns good when beaten; beat him again to get him as a coach. Beat Mittens with Levy coaching to get Mittens.
- New fights: Mittens and Rey Enigma, between Levy and ChatGPT. New pictures: `evil_levy.png`, `reyenigma.png`.

- You are White 75% of the time and Black 25%. ChatGPT's rooks appear in its own corner. Beating it gives you the Rook Spawner.
- Saves download as `.csm` files.
- Levy's puzzles run your clock at double speed (`clockSpeed` in `story.js`).
- Upload every file when you update, and check Settings shows the new version number.

- Order: Zach (tutorial, no rematch), Chess Club, Martin, Forest, Nelson, Crossroads, David or Naoya, Twins, Second Crossroads, Harry Kane or L, Dark Lord, Still Moat, Levy, ChatGPT.
- One coach only. The forest takes them; the other joins when you first beat the Dark Lord.
- New powers (Act button): Long Shot (from Harry Kane), Surveillance (from L).
- Levy's puzzles are under `puzzles` in `story.js`.
- Bot strength: `depth` and `movetime` on each opponent in `story.js`. Lower them if a fight is too hard.
- More optional images: `crossroads2.png`, `harrykane.png`, `l.png`.
