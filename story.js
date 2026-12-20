/* story.js - ALL the story content lives here. No other file needs editing to add chapters.
 *
 * A "script" is an array of lines. Each line is one of:
 *   "plain string"                          narration
 *   { say: 'Name', text: '...' }            someone talking
 *   { choose: [ { label, image, set, then } ] }
 *                                           buttons (shown on the right, under the text). `set` stores flags,
 *                                           `then` is another script. Add `image: 'file.png'` (from assets/) to
 *                                           show a PNG instead of the text; `label` is then the fallback text.
 *   { askName: true }                       a box where the player types their name (stored as {name})
 *   { pickAvatar: true }                    the player picks one of `player.avatars`
 *   { set: { key: value } }                 store a flag silently
 * Anywhere in text you can write {key} to insert a flag (e.g. {name}, {job}).
 *
 * speakers: everyone who talks. For each one:
 *   color  - used for their name / fallback avatar
 *   image  - avatar file in assets/ (next to their dialogue, on the map and above the board)
 *   elo    - rating shown after their name (display only - how strong they play is set on the chapter)
 *   voice  - { pitch: Hz, wave: 'square'|'triangle'|'sawtooth'|'sine' } the Undertale-style talking beeps
 * If an image file is missing, a coloured square with their first letter is shown instead.
 *
 * chapters: one per node on the map, in order (bottom-left to top-right). Two kinds:
 *
 *   BATTLE (default)
 *     opponent: { name, skill|uciElo, depth|movetime, blunder, quips }   `name` must match a speaker
 *               (strength settings are explained in ai.js)
 *     fen:      optional starting position. THIS is how the player "builds up": give them extra pieces.
 *     boss:     true = hidden in fog until it is next in line, red "Boss" tag, and boss music plays.
 *     intro / win / lose / draw: scripts played around the battle.
 *     rematch:  optional script played when the player replays a beaten opponent from the map.
 *
 *   EVENT (a location with text, no fight)
 *     { type: 'event', name: 'Mushroom Forest', image: 'forest.png', color: '#7bbf6a', script: [ ... ] }
 *
 * Nodes two or more steps ahead of the player, and boss nodes, are covered in fog on the map.
 *
 * Names and lines below are placeholders - swap in your own characters.
 */
const STORY = {
  player: {
    name: '{name}',          // shown above/below the board; {name} is what the player typed
    color: 'w',              // 'w' = the player has White
    // The pictures the player can choose from (used by { pickAvatar: true }). Files live in assets/.
    avatars: [
      { image: 'hero1.png', label: 'The Knight', color: '#d98a6c' },
      { image: 'hero2.png', label: 'The Mage',   color: '#8a7fd9' },
      { image: 'hero3.png', label: 'The Cat',    color: '#e0b24a' },
      { image: 'hero4.png', label: 'The Chef',   color: '#6cbf9a' },
    ],
    voice: { pitch: 260, wave: 'triangle' },
  },

  flags: { name: 'Hero', job: 'Warrior' },

  speakers: {
    'Martin':     { color: '#f2b84b', image: 'martin.png',    elo: 250,  voice: { pitch: 190, wave: 'square' } },
    'Nelson':     { color: '#7fc4f0', image: 'nelson.png',    elo: 800,  voice: { pitch: 240, wave: 'triangle' } },
    'Great Sage': { color: '#b6e08a', image: 'greatsage.png',             voice: { pitch: 330, wave: 'sine' } },
    'Dark Lord':  { color: '#c77dff', image: 'darklord.png',  elo: 1500, voice: { pitch: 85,  wave: 'sawtooth' } },
  },

  // What opponents say when their own `quips` don't cover something. Kinds:
  //   idle         nothing said for 2-3 moves
  //   winningBig   the opponent is far ahead      losingBig   the opponent is getting crushed
  //   playerCapture / playerCheck / opponentCapture / opponentCheck
  defaultQuips: {
    idle: ['Hmm, let me think...', 'Your move, I think?', 'Nice day for chess.', 'I have a plan. Probably.', '*hums quietly*'],
    winningBig: ['Ha! This is going great for me!', 'I am way ahead. Is that normal?'],
    losingBig: ["Oh no. Oh no no no.", "Okay, that's... a lot of my pieces gone."],
  },

  // Optional real recordings (files in assets/). Anything missing keeps the built-in synth sound.
  audio: {
    // boss: 'boss.mp3',
    // ambient: ['calm1.mp3', 'calm2.mp3'],
    // checkmate: 'win.mp3',
  },

  // Button / heading text used by the game itself.
  ui: {
    mapTitle: 'Kingdom Map',
    mapNext: 'Up next',
    mapBoss: 'Boss',
    startBattle: 'Start battle',
    tryAgain: 'Try again',
    viewBoard: 'View current board',
    backToMap: 'Back to map',
    nameOk: 'OK',
    rematch: 'Rematch',
    rematchWon: 'Rematch won!',
  },

  prologue: [
    'The kingdom was peaceful, until the Dark Lord stole the faces of every chess piece in the land.',
    'Without faces nobody remembers how to move properly. Knights shuffle. Bishops get lost. Pawns have opinions.',
    { say: 'Great Sage', text: 'A hero at last! Please, we need someone brave. First things first: what is your name?' },
    { askName: true },
    { say: 'Great Sage', text: '{name}! What a name. And what do you look like these days?' },
    { pickAvatar: true },
    { say: 'Great Sage', text: 'Splendid. And what are you, exactly?' },
    {
      choose: [
        // `image` swaps the text button for your own PNG (falls back to the label if the file is missing)
        { label: 'A Warrior. I hit things.', image: 'choice-warrior.png', set: { job: 'Warrior' } },
        { label: 'A Mage. I think about hitting things.', set: { job: 'Mage' } },
        { label: 'A Cat. Obviously.', set: { job: 'Cat' } },
      ],
    },
    { say: 'Great Sage', text: "A {job}! Perfect. Click the glowing spot on the map to begin. Defeat the Dark Lord's minions and we'll get the faces back." },
  ],

  chapters: [
    {
      id: 'martin',
      opponent: {
        name: 'Martin',
        skill: 0, depth: 1, blunder: 0.6,     // a true beginner
        quips: {
          playerCapture: ['Hey! That was my friend!', 'Ow. Okay, that one was fair.'],
          opponentCapture: ['Nom nom nom.', 'Thanks for the free piece!'],
          playerCheck: ['Whoa, whoa, is the king in danger?!'],
          opponentCheck: ['Check! I think? I hope?'],
          idle: ['Is this the right way round?', 'I like the horsey pieces.', 'Do pawns get tired?'],
          winningBig: ['Wait, am I... winning?!', 'I have so many more pieces! Is that good?'],
          losingBig: ['Where did all my pieces go?!', 'I want a biscuit. And my pieces back.'],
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
      rematch: [{ say: 'Martin', text: 'Back again? I practised! A bit!' }],
    },

    {
      type: 'event',
      name: 'Mushroom Forest',
      image: 'forest.png',
      color: '#7bbf6a',
      script: [
        'The road bends into a quiet forest. Giant mushrooms glow softly between the trees.',
        { say: 'Great Sage', text: 'Careful, {name}. Some of these are delicious. Some of these are... educational.' },
        {
          choose: [
            { label: 'Eat a glowing mushroom', then: [
              'It tastes like blueberries and thunder.',
              { say: 'Great Sage', text: 'You feel sharper already. Probably the mushroom. Probably.' },
              { set: { shroom: 'ate' } },
            ] },
            { label: 'Politely decline', then: [
              'You nod respectfully to the mushrooms. They seem to appreciate the gesture.',
              { set: { shroom: 'declined' } },
            ] },
          ],
        },
        'You continue down the path.',
      ],
    },

    {
      id: 'nelson',
      // Reward for the earlier fights: an extra white knight on c3. Edit this FEN to change the pieces.
      fen: 'rnbqkbnr/pppppppp/8/8/8/2N5/PPPPPPPP/RNBQKBNR w KQkq - 0 1',
      opponent: {
        name: 'Nelson',
        skill: 3, depth: 2, blunder: 0.25,
        quips: {
          playerCapture: ['A calculated sacrifice. Probably.'],
          opponentCapture: ['I believe that piece was undefended.'],
          opponentCheck: ['Check. I have been practising.'],
          idle: ['I read about this opening once.', 'Interesting. Very interesting.', 'Chapter four, page nine...'],
          winningBig: ['The books were right all along!'],
          losingBig: ['The books never mentioned this...'],
        },
      },
      intro: [
        'You found a spare Knight in the rubble. It joins your army without a single question.',
        { say: 'Nelson', text: "I've read three whole chess books. You're in trouble." },
      ],
      win: [{ say: 'Nelson', text: 'Hm. The books never mentioned the extra knight.' }],
      lose: [{ say: 'Nelson', text: 'Chapter four of my book says this is how you win!' }],
      rematch: [{ say: 'Nelson', text: 'I have read a fourth book. Let us see.' }],
    },

    {
      type: 'event',
      name: 'The Crossroads',
      image: 'crossroads.png',
      color: '#c9a063',
      script: [
        'A signpost points in three directions. Two of the arrows have been scribbled over with crayon.',
        { say: 'Great Sage', text: 'Ah. The Dark Lord is close. Which way do you feel like going?' },
        {
          choose: [
            { label: 'Straight on, bravely', then: ['The path is long, but your army marches in good spirits.'] },
            { label: 'Left, quietly', then: ['You sneak along the left path. A fog rolls in behind you.'] },
          ],
        },
        'The air grows heavy. Somewhere ahead, a very dramatic laugh echoes.',
      ],
    },

    {
      id: 'darklord',
      boss: true,
      // The player has built up a bigger army by now: two extra knights.
      fen: 'rnbqkbnr/pppppppp/8/8/8/2N2N2/PPPPPPPP/RNBQKBNR w KQkq - 0 1',
      opponent: {
        name: 'Dark Lord',
        uciElo: 1500, movetime: 400,
        quips: {
          playerCapture: ['Insolent hero!', 'Hmph. A pawn. Merely a pawn.'],
          opponentCapture: ['Another face for my collection.', 'Delicious.'],
          opponentCheck: ['Your king trembles!'],
          playerCheck: ['You dare?!'],
          idle: ['Your pieces look so... faceless.', 'I could do this all night.', 'Hehehe...'],
          winningBig: ['This is the end, hero!'],
          losingBig: ['Impossible! My minions! My faces!'],
        },
      },
      intro: [
        'A cold wind blows. The Dark Lord rises from a throne made entirely of misplaced bishops.',
        { say: 'Dark Lord', text: 'So you are the hero. {name}, was it? How adorable.' },
      ],
      win: [{ say: 'Dark Lord', text: 'No! My beautiful collection of faces!' }],
      lose: [{ say: 'Dark Lord', text: 'Come back when you have more knights, hero.' }],
      rematch: [{ say: 'Dark Lord', text: 'You wish to be humbled again? Gladly.' }],
    },
  ],

  ending: [
    'Faces rain down across the kingdom. Every pawn gets exactly the face it deserves.',
    '(That is the end of the demo. Add more chapters in story.js!)',
  ],
};
