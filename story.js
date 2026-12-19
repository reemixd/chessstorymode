/* story.js - ALL the story content lives here. No other file needs editing to add chapters.
 *
 * A "script" is an array of lines. Each line is one of:
 *   "plain string"                          narration
 *   { say: 'Name', text: '...' }            someone talking
 *   { choose: [ { label, image, set, then } ] }
 *                                           buttons shown under the text. `set` stores flags, `then` is
 *                                           another script. Add `image: 'file.png'` (from assets/) to show
 *                                           a PNG instead of the text; `label` is then the fallback text
 *                                           (used if the PNG is missing) and the hover/alt text.
 *   { set: { key: value } }                 store a flag silently
 * Anywhere in text you can write {key} to insert a flag (e.g. {name}, {job}).
 *
 * speakers: everyone who talks. For each one:
 *   color  - used for their name / fallback avatar
 *   image  - avatar file in assets/ (shown next to their dialogue, on the map and above the board)
 *   elo    - rating shown after their name (just a number for display, it does not change how
 *            strong they play - that is set on the chapter's `opponent`)
 * If an image file is missing, a coloured square with their first letter is shown instead.
 *
 * Each chapter is one boss battle (one node on the map):
 *   opponent: { name, skill|uciElo, depth|movetime, quips }   `name` must match a speaker above.
 *             (see ai.js for the strength settings)
 *   fen:      optional starting position. THIS is how the player "builds up": give them
 *             extra pieces (or take some from the boss) in later chapters.
 *   intro / win / lose / draw: scripts played around the battle.
 *
 * Names and lines below are placeholders - swap in your own characters.
 */
const STORY = {
  // image/elo are optional for the player. name may contain {flags}.
  player: { name: '{name}', color: 'w', image: 'hero.png' },

  flags: { name: 'Hero', job: 'Warrior' },

  speakers: {
    'Martin':     { color: '#f2b84b', image: 'martin.png',    elo: 250 },
    'Nelson':     { color: '#7fc4f0', image: 'nelson.png',    elo: 800 },
    'Great Sage': { color: '#b6e08a', image: 'greatsage.png' },
    'Dark Lord':  { color: '#c77dff', image: 'darklord.png' },
  },

  // Button / heading text used by the game itself.
  ui: {
    mapTitle: 'Kingdom Map',
    mapNext: 'Up next',
    startBattle: 'Start battle',
    tryAgain: 'Try again',
    viewBoard: 'View current board',
    backToMap: 'Back to map',
  },

  prologue: [
    'The kingdom was peaceful, until the Dark Lord stole the faces of every chess piece in the land.',
    'Without faces nobody remembers how to move properly. Knights shuffle. Bishops get lost. Pawns have opinions.',
    { say: 'Great Sage', text: 'A hero at last! Please, we need someone brave. What are you?' },
    {
      choose: [
        // `image` swaps the text button for your own PNG (falls back to the label if the file is missing)
        { label: 'A Warrior. I hit things.', image: 'choice-warrior.png', set: { job: 'Warrior' } },
        { label: 'A Mage. I think about hitting things.', set: { job: 'Mage' } },
        { label: 'A Cat. Obviously.', set: { job: 'Cat' } },
      ],
    },
    { say: 'Great Sage', text: "A {job}! Perfect. Defeat the Dark Lord's minions at the chessboard and we'll get the faces back." },
  ],

  chapters: [
    {
      id: 'ch1',
      opponent: {
        name: 'Martin',
        skill: 0, depth: 1,
        quips: {
          playerCapture: ['Hey! That was my friend!', 'Ow. Okay, that one was fair.'],
          opponentCapture: ["Nom nom nom.", 'Thanks for the free piece!'],
          playerCheck: ['Whoa, whoa, is the king in danger?!'],
          opponentCheck: ['Check! I think? I hope?'],
        },
      },
      intro: [
        'The first minion blocks the road, looking extremely unsure about all of this.',
        { say: 'Martin', text: 'Halt! I, uh, am here to stop you. Prepare to be... stopped.' },
        { say: 'Great Sage', text: "Don't worry, {name}. He's only just learned how the pieces move." },
      ],
      win: [
        { say: 'Martin', text: 'I lose! Thanks for playing! Do you want a biscuit?' },
        'A face floats out of Martin and returns to a nearby pawn. It looks delighted.',
      ],
      lose: [{ say: 'Martin', text: 'Wait, I won?! I... did not plan this far ahead.' }],
    },
    {
      id: 'ch2',
      // Reward for chapter 1: an extra white knight on c3. Edit this FEN to change the pieces.
      fen: 'rnbqkbnr/pppppppp/8/8/8/2N5/PPPPPPPP/RNBQKBNR w KQkq - 0 1',
      opponent: {
        name: 'Nelson',
        skill: 3, depth: 2,
        quips: {
          playerCapture: ['A calculated sacrifice. Probably.'],
          opponentCapture: ['I believe that piece was undefended.'],
          opponentCheck: ['Check. I have been practising.'],
        },
      },
      intro: [
        'You found a spare Knight in the rubble. It joins your army without a single question.',
        { say: 'Nelson', text: "I've read three whole chess books. You're in trouble." },
      ],
      win: [{ say: 'Nelson', text: 'Hm. The books never mentioned the extra knight.' }],
      lose: [{ say: 'Nelson', text: 'Chapter four of my book says this is how you win!' }],
    },
  ],

  ending: [
    { say: 'Dark Lord', text: 'Impressive... but you have not seen my full-strength engine. Hehehe.' },
    '(That is the end of the demo. Add more chapters in story.js!)',
  ],
};
