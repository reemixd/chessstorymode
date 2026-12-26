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
 *   { give: 'itemId', count: 1 }            put an item from `items` (below) in the player's bag
 *   { unlock: 'unlockId' }                  give the player an unlock right now (see `unlocks`)
 *   { task: 'taskId' }                      hand the player a task (see `tasks`)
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
 *     opponent: { name, skill, depth, movetime, blunder, time, increment, quips }   `name` must match a speaker
 *               (strength settings are explained in ai.js)
 *               time:      seconds each side gets on the clock. 0 (or leaving it out) = no clock.
 *               increment: seconds added to a side's clock after each of its moves (optional)
 *     fen:      OPTIONAL override of the starting position (puzzles, handicaps). Normally leave it out: the player's
 *               start position comes from their army (extra pieces they unlocked and switched on in "Customise board").
 *     grants:   ['unlockId', ...] things the player keeps for good after beating this chapter for the first time
 *               (see `unlocks` below). Also works on event chapters (granted when the event ends).
 *     boss:     true = hidden in fog until it is next in line, red "Boss" tag, and boss music plays.
 *     intro / win / lose / draw: scripts played around the battle.
 *     rematch:  optional script played when the player replays a beaten opponent from the map.
 *     rematchWin: optional replacement for `win` when the player beats them again in a rematch.
 *               (When someone wins a rematch / loses a rematch, the matching `win` / `lose` line is played again.)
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
    'Zach':       { color: '#e58f6a', image: 'zach.png',      elo: 600,  voice: { pitch: 215, wave: 'triangle' } },
    'ChatGPT':    { color: '#3fbf9a', image: 'chatgpt.png',   elo: 3600, voice: { pitch: 500, wave: 'square' } },
    'Harry Kane': { color: '#e8ecf5', image: 'harrykane.png', elo: 2500, voice: { pitch: 170, wave: 'triangle' } },
    'L':          { color: '#cfd3d8', image: 'l.png',         elo: 2600, voice: { pitch: 200, wave: 'sine' } },
    'Stockfish':  { color: '#4a90c2', image: 'stockfish.png', voice: { pitch: 120, wave: 'sine' } },
    'Martin':     { color: '#f2b84b', image: 'martin.png',    elo: 400,  voice: { pitch: 190, wave: 'square' } },
    'Nelson':     { color: '#7fc4f0', image: 'nelson.png',    elo: 1200,  voice: { pitch: 240, wave: 'triangle' } },
    'Great Sage': { color: '#b6e08a', image: 'greatsage.png',             voice: { pitch: 330, wave: 'sine' } },
    'Naoya Zenin': { color: '#78c6f0', image: 'naoya.png',   elo: 2200, voice: { pitch: 310, wave: 'square' } },
    'David Laid': { color: '#ffb36b', image: 'david.png',     elo: 2000, voice: { pitch: 150, wave: 'triangle' } },
    'The Twins':  { color: '#ff8fb1', image: 'twins.png',     elo: 1900 },
    'Vex':        { color: '#ff8fb1', image: 'vex.png',       elo: 1900, voice: { pitch: 370, wave: 'square' } },
    'Vix':        { color: '#8fe0d0', image: 'vix.png',       elo: 1900, voice: { pitch: 420, wave: 'sine' } },
    'Magnus':     { color: '#8fb8ff', image: 'magnus.png',  voice: { pitch: 210, wave: 'sine' } },
    'Hikaru':     { color: '#ff9f6b', image: 'hikaru.png',  voice: { pitch: 290, wave: 'square' } },
    'Levy':       { color: '#8fd98a', image: 'levy.png', elo: 2900, voice: { pitch: 240, wave: 'triangle' } },
    'Evil Levy':  { color: '#8b1e2d', image: 'evil_levy.png', elo: 2900, voice: { pitch: 150, wave: 'sawtooth' } },
    'Rey Enigma': { color: '#d8d8d8', image: 'reyenigma.png', elo: 3000, voice: { pitch: 110, wave: 'square' } },
    'Mittens':    { color: '#d9c2a0', image: 'mittens.png', elo: 3200, voice: { pitch: 520, wave: 'sine' } },
    'Bobby':      { color: '#c9c9c9', image: 'bobby.png',   voice: { pitch: 130, wave: 'square' } },
    'Dark Lord':  { color: '#c77dff', image: 'darklord.png',  elo: 2800, voice: { pitch: 85,  wave: 'sawtooth' } },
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

  // The chess club. Coaches are shown in this order. A line written *like this* is an action, not speech.
  //   hello/join/leave: bubbles in the club. `leaves: true` = walks out instead of joining.
  //   reactions: bubbles next to you during fights while this coach is selected (lostPiece, tookPiece, inCheck).
  club: {
    coaches: [
      { id: 'magnus', abilityName: 'Brilliant?', abilityText: 'shows a brilliant move when there is one', name: 'Magnus',
        ask: ['Tap me. If there is a brilliant here, I will find it.', 'Stuck? Let me look for something brilliant.', 'You have not asked me in a while. Go on.'],
        readyLine: 'There is a brilliant on the board! Tap me now!', usedLine: '', image: 'magnus.png', color: '#5b7fc7',
        lines: { hello: '*Magnus adjusts his collar and studies the ceiling.*', join: '*Magnus shrugs, stands up and takes his coat.*' },
        reactions: { lostPiece: ['*Magnus winces.*', '*Magnus stares at you.*'], tookPiece: ['*Magnus gives a small nod.*'], inCheck: ['*Magnus folds his arms.*'] } },
      { id: 'hikaru', abilityName: 'Slow clock', abilityText: 'your clock runs 15% slower', name: 'Hikaru',
        ask: ['Tap me and your clock slows down.', 'Time is ticking. Let me slow it down!', 'Do not flag. Tap the button!'],
        readyLine: '', usedLine: 'Your clock is running 15% slower.', image: 'hikaru.png', color: '#c96a3d',
        lines: { hello: '*Hikaru looks up from three games at once.*', join: '*Hikaru grins and pockets his mouse.*' },
        reactions: { lostPiece: ['*Hikaru winces and leans in.*'], tookPiece: ['*Hikaru drums on the table.*'], inCheck: ['*Hikaru is already calculating.*'] } },
      { id: 'levy', name: 'Levy', image: 'levy.png', evilImage: 'evil_levy.png', color: '#4f9a54',
        abilityName: 'Blunder check', abilityText: 'circles your pieces that could be lost',
        ask: ['Tap me and I will check what you are hanging.', 'Wait! Before you move, let me look.', 'Blunder check? Tap the button.'],
        readyLine: '', usedLine: '',
        reactions: { lostPiece: ['*Levy puts his head in his hands.*'], tookPiece: ['*Levy slaps the desk, delighted.*'], inCheck: ['*Levy points urgently at your king.*'] },
        lines: { hello: '*Levy looks up, a whiteboard marker already in hand.*', evil: '*Levy\'s eyes narrow. The room gets colder.*', leave: "I didn't want to coach you anyway." } },
      { id: 'mittens', name: 'Mittens', image: 'mittens.png', color: '#a98a5f', leaves: true,
        abilityName: 'Hiss', abilityText: "makes the opponent's next move a poor one (every 6 moves)",
        ask: ['Meow. Tap me and they will lose their nerve.', 'Shall I hiss at them?', 'Purr. You look like you need help.'],
        readyLine: '', usedLine: 'Mittens is resting after that hiss.',
        reactions: { lostPiece: ['*Mittens licks a paw, unbothered.*'], tookPiece: ['*Mittens purrs.*'], inCheck: ['*Mittens flattens her ears.*'] },
        lines: { hello: 'Meow. I have been expecting you.', leave: 'All is well.' } },
      // secret: fished out of the water after the Dark Lord
      { id: 'stockfish', secret: true, abilityName: 'Their move', abilityText: "shows the opponent's engine move", name: 'Stockfish',
        ask: ['Tap me. I will show you what their engine wants.', 'Blub. Want to see their plan before it happens?', 'Do not guess. Ask the fish.'],
        readyLine: '', usedLine: '', image: 'stockfish.png', color: '#4a90c2', lines: {} },
    ],
    outro: [
      'On your way out, an old regular in the corner stands up, mutters something about patience, and drops a fishing rod at your feet.',
      { say: 'Bobby', text: 'Keep it. Some things only bite at the very end.' },
      { give: 'rod' },
    ],
  },

  // Things the player can carry (shown in the bag, opened with the "Use" button). Give one with { give: 'sandwich' }.
  // Items can't be used yet - effects arrive with the modifiers update.
  items: {
    rod: { name: 'Fishing Rod', desc: 'A bit of string on a stick.', use: 'fish', useText: 'You cast the line. Not even a nibble.' },
    sandwich: { name: 'Sandwich', desc: 'Tastes like tomorrow.', useText: 'You eat the sandwich. Nothing happens yet.' },
  },

  // Things the player can unlock for good. Open "Customise board" on the map to use them.
  //   type 'piece'   an extra piece that starts on `square` (switch it on/off in Customise board)
  //   type 'ability' a rule-breaking power the player gives to one of their pieces (`pieces`: which kind)
  unlocks: {
    gamble: { type: 'power', name: 'Lucky Promotion', desc: 'Every 5 turns, a pawn of your choice becomes a random piece.' },
    knightC3: { type: 'piece', name: 'Extra Knight (c3)', piece: 'n', square: 'c3' },
    knightF3: { type: 'piece', name: 'Extra Knight (f3)', piece: 'n', square: 'f3' },
    longshot: { type: 'power', name: 'Long Shot', desc: 'Every 4 turns, a rook, bishop or queen may move or capture through one piece.' },
    lockdown: { type: 'power', name: 'Surveillance', desc: 'Every 5 turns, pick an enemy piece. It cannot move for 2 turns.' },
    rookspawn: { type: 'power', name: 'Rook Spawner', desc: 'Every 3 turns, conjure a rook in your corner (a1 as White, a8 as Black) if it is empty. Free action.' },
    projection: {
      type: 'ability', ability: 'projection', pieces: ['b'], name: 'Projection Bishop',
      desc: 'Plan up to 3 bishop hops. The bishop makes one after each of your next moves (2 moves a turn). If it lands on an attacked square it freezes there. 2-move cooldown.',
    },
  },

  // (type 'power' needs no piece: it is simply yours, used from the Act button.)
  // Ability tuning. Projection: hops = planned moves, cooldown = player moves before it can be used again,
  // freezeAt: 'arrival' = frozen on the (covered) square it landed on, 'start' = it never leaves its square.
  abilities: {
    projection: { hops: 3, cooldown: 2, freezeAt: 'arrival' },
    longshot: { every: 4 },
    lockdown: { every: 5 },
    rookspawn: { every: 3 },
    // Lucky promotion: every `every` turns. Odds are weights (these add to 95, so a Rook is 30 in 95).
    // Without the Projection Bishop unlocked, its share goes to the ordinary Bishop.
    gamble: { every: 5, odds: { r: 30, b: 25, proj: 5, n: 25, q: 10 } },
  },

  // Tasks: little quests. Give one with { task: 'id' }. Their card sits in the log and pins to the top once scrolled past.
  //   on:    what to count: 'win' (with `target: 'chapterId'`), 'check' (you check the enemy king), 'capture',
  //          'brilliant' (a good sacrifice), 'hop' (projection moves)
  //   goal:  how many (default 1)    scope: 'total' (default) or 'game' (must happen within one game)
  //   reward: optional script played when it is done (after the fight if one is running)
  tasks: {
    beatMartin: { title: 'Beat Martin', desc: 'Win your very first fight.', on: 'win', target: 'martin', goal: 1,
      reward: [{ say: 'Great Sage', text: 'Your first victory! I am only a little surprised.' }] },
    checks: { title: 'Check, please', desc: 'Put the enemy king in check 6 times.', on: 'check', goal: 6, scope: 'total',
      reward: [{ say: 'Great Sage', text: 'Six checks! You do like to poke things.' }, { give: 'sandwich' }] },
    brilliant: { title: 'Something brilliant', desc: 'Find a brilliant move: a clever sacrifice that is still a great idea.', on: 'brilliant', goal: 1,
      reward: [{ say: 'Great Sage', text: 'A brilliant move! Frame that one.' }, { give: 'sandwich' }] },
  },
  bagEmpty: 'Your bag is empty. Items you find on your adventure will turn up here.',

  // The "Help" button. Until the story sets the flag helpReady (e.g. { set: { helpReady: true } } near the end)
  // it just insults the player. After that it says one of the `real` lines instead.
  help: {
    speaker: 'Great Sage',
    insults: [
      'Help? You have a whole army of pieces and you want HELP?',
      'Have you tried... not losing pieces? Just a thought.',
      "I would help, but I'm busy being disappointed.",
      'The pawns can see you looking for help. They are embarrassed for you.',
      'Press the buttons on the board, {name}. The ones with the little horsey on.',
      'Oh sure, let me just play your game for you. Wait. No.',
      "That's not a button for people who are winning, {name}.",
      'My advice: think harder. You are welcome.',
      'Even Martin did not ask for help. Martin!',
      "I'd tell you the best move, but you'd ignore it. Probably.",
      'Hint: the king is the one you cannot lose. Go on, take it from there.',
      'Ask again later. Or never. Never is nice.',
    ],
    real: [
      // used once flags.helpReady is true
      "Alright, {name}. Okay. Enough jokes. This one is serious. Watch the king's escape squares.",
    ],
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
      id: 'zach',
      noRematch: true,       // the tutorial: once beaten it cannot be replayed
      // the game is already half played: one move wins it
      fen: 'r4rk1/ppp2ppp/2n1b3/3q4/8/2BP2Q1/PPP2PPP/R4RK1 w - - 0 18',
      opponent: {
        name: 'Zach',
        skill: 20, depth: 9,                  // miss the mate and he punishes you
        time: 180, increment: 2,
        quips: { idle: ['Are you going to move, or admire it?', 'I was winning a minute ago.'] },
      },
      intro: [
        'At the side of the road, someone is hunched over a game that is already half played. His opponent has wandered off.',
        { say: 'Zach', text: 'Take the empty seat if you like. White to move. I doubt you will see it.' },
        { say: 'Great Sage', text: 'A quick lesson, {name}. Tap one of your pieces and dots show where it can go. Tap a dot, or drag the piece there.' },
        { say: 'Great Sage', text: 'Checkmate means their king is attacked and cannot escape. Use opens your bag, and Act is for special powers later on.' },
        { say: 'Great Sage', text: 'There is a checkmate on this board right now. One move. Look at what your queen and bishop are both pointing at.' },
      ],
      win: [{ say: 'Zach', text: 'Oh. That was there the whole time?' }],
      lose: [{ say: 'Zach', text: 'Told you. You did not see it.' }],
    },

    {
      type: 'event',
      club: true,
      name: 'Chess Club',
      image: 'club.png',
      color: '#d9a441',
      script: [
        'A little wooden chess club leans beside the road. Four possible coaches sit inside.',
        { say: 'Great Sage', text: 'You will want a coach, {name}. Meet them all before you decide. You may only take one.' },
      ],
    },

    {
      id: 'martin',
      opponent: {
        name: 'Martin',
        skill: 10, depth: 8, blunder: 0.05,   // still the friendliest, but he means it
        time: 300,                            // 5+0 blitz
        // personality: aggression 0-10, favourite pieces (bias), pet opening (written for Black) - see ai.js
        style: { aggression: 2, bias: { n: 30, p: 10 } },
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
        'A minion of the Dark Lord blocks the road, looking extremely unsure about all of this.',
        { say: 'Martin', text: 'Halt! I, uh, am here to stop you. Prepare to be... stopped.' },
        { say: 'Great Sage', text: "Don't worry, {name}. He's only just learned how the pieces move." },
        { say: 'Great Sage', text: 'Here, a couple of little tasks while you are at it.' },
        { task: 'beatMartin' },
        { task: 'checks' },
      ],
      grants: ['knightC3'], // Martin hands over a spare knight: it stays in your army for every later fight and rematch
      win: [
        { say: 'Martin', text: 'I lose! Thanks for playing! Do you want a biscuit?' },
        'A face floats out of Martin and returns to a nearby pawn. It looks delighted.',
        { say: 'Martin', text: 'Oh, and I found a spare knight in a bush. You can have it!' },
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
        'A huge, mushroom-shaped shadow drops from the canopy. There is a yelp, a rustle, and then one coach fewer.',
        { kidnap: true },
        { say: 'Great Sage', text: 'They have taken your coach! We cannot follow in there. Press on, {name}.' },
        'You continue down the path.',
      ],
    },

    {
      id: 'nelson',
      opponent: {
        name: 'Nelson',
        skill: 20, depth: 13, movetime: 1500, // no free gifts
        time: 180, increment: 2,              // 3+2 blitz
        style: { aggression: 10, bias: { q: 45 }, bookLoss: 60, opening: ['e7e5', 'd8f6', 'f8c5', 'd8h4'] }, // early queen, every time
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
        'Nelson sets down a stack of chess books. The top one is titled "Openings For Winners".',
        { task: 'brilliant' },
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
      grants: ['knightF3'], // a second spare knight, found at the crossroads
      script: [
        'A signpost points two ways. To the left, the clank of iron. To the right, a blur and a sigh of boredom.',
        'You find a second knight at the foot of the signpost. It is wearing a tiny sash that says SPARE.',
        { say: 'Great Sage', text: 'Choose carefully, {name}. Each road has a different fighter, and a different trick to win. You only get one.' },
        {
          choose: [
            { label: 'Left, towards the iron', set: { road: 'left' }, then: ['The clanking grows louder.'] },
            { label: 'Right, towards the blur', set: { road: 'right' }, then: ['Something very fast is waiting for you, and it is already tired of waiting.'] },
          ],
        },
      ],
    },

    {
      id: 'david',
      fork: 'crossroads', when: { road: 'left' },
      grants: ['gamble'],
      opponent: {
        name: 'David Laid',
        powers: { gamble: true },             // every 5 turns one of his pawns becomes something else
        skill: 20, depth: 17, movetime: 2500, // engine moves from here on
        time: 180, increment: 2,
        style: { aggression: 6, maxLoss: 8, noise: 4, bias: { p: 35 }, opening: ['d7d5', 'e7e5', 'c7c5', 'f7f5'] }, // a wall of big pawns
        quiet: true,                          // his quips are shown as narration, not speech
        quips: {
          playerCapture: ['David Laid nods slowly and chalks his hands.'],
          opponentCapture: ['David Laid racks your piece like a spare plate.'],
          opponentCheck: ['David Laid points at your king.'],
          playerCheck: ['David Laid raises one eyebrow.'],
          idle: ['David Laid does a set of curls while you think.', 'David Laid adjusts his lifting belt.'],
          winningBig: ['David Laid looks like he is just warming up.'],
          losingBig: ['David Laid takes a very long drink of water.'],
        },
      },
      intro: [
        'David Laid sets down a barbell and drags a chessboard onto the bench. He gestures for you to sit.',
        { say: 'Great Sage', text: 'Watch his pawns, {name}. Every few turns, one of them bulks up into something bigger.' },
      ],
      win: [
        'David Laid offers a fist bump. Your pawns look suddenly, noticeably stronger.',
        { say: 'Great Sage', text: 'Lucky Promotion is yours! Every 5 turns, press Act and pick a pawn to transform.' },
      ],
      lose: ['David Laid gives you a sympathetic pat on the shoulder and reloads the bar.'],
      rematch: ['David Laid slides the chessboard back onto the bench.'],
    },

    {
      id: 'naoya',
      fork: 'crossroads', when: { road: 'right' },
      grants: ['projection'], // the first rule-breaking piece power
      opponent: {
        name: 'Naoya Zenin',
        powers: { projection: ['c8', 'f8'] }, // BOTH his bishops project
        skill: 20, depth: 17, movetime: 2000,
        time: 120, increment: 1,              // 2+1 bullet: he does not like waiting
        style: { aggression: 9, maxLoss: 8, noise: 4, bias: { b: 45 }, opening: ['g7g6', 'f8g7', 'b7b6', 'c8b7'] }, // shows off both bishops
        quips: {
          playerCapture: ['Tch. Take it. I do not care.'],
          opponentCapture: ['Too slow.', 'Did you blink?'],
          opponentCheck: ['Check. Already. Obviously.'],
          playerCheck: ['Hm. You are not as slow as you look.'],
          idle: ['Two bishops. Two. Try to keep up.', 'You may admire my fianchetto.', 'I move at twenty-four frames a second. You?', 'Hurry up. My tea is getting old.', 'Are you thinking, or just staring?'],
          winningBig: ['Look at all that empty board where your pieces were.'],
          losingBig: ['...how are you still moving?'],
        },
      },
      intro: [
        'A blur crosses the road, then stops dead still. A man with a very smug haircut looks you over.',
        { say: 'Naoya Zenin', text: 'Look at these bishops. No, really look. You will not own anything this good.' },
        { say: 'Naoya Zenin', text: 'Three moves ago I decided to fight you. You are only now noticing. Slow, slow, slow.' },
        { say: 'Great Sage', text: "Be careful, {name}. His bishops don't move like normal bishops." },
      ],
      win: [
        { say: 'Naoya Zenin', text: 'Tch! You caught me standing still. ...Fine. Take the trick. Do not make me regret it.' },
        { say: 'Great Sage', text: 'You can now give one of your bishops the Projection power! Open "Customise board" on the map, pick the ability, then tap a bishop.' },
        { say: 'Great Sage', text: 'In a fight, press Act to plan up to three hops. Land on an attacked square and it freezes, so choose well.' },
      ],
      lose: [{ say: 'Naoya Zenin', text: 'Over before you finished your first thought.' }],
      rematch: [{ say: 'Naoya Zenin', text: 'Again? Fine. I will start before you sit down.' }],
    },

    {
      id: 'twins',
      opponent: { name: 'The Twins' },        // the map node; the two real opponents are in `boards`
      boards: [
        { name: 'Vex', skill: 20, depth: 16, movetime: 2000, time: 300, increment: 3,   // 5+3
          style: { aggression: 9, maxLoss: 8, noise: 4, bias: { n: 35 }, opening: ['b8c6', 'g8f6', 'c6d4'] },  // the attacker
          quips: { idle: ['My sister is watching your other board.', 'Take your time. She will not.'], opponentCapture: ['One for me!'], playerCapture: ['Vix, they took my piece!'] } },
        { name: 'Vix', skill: 20, depth: 16, movetime: 2000, time: 300, increment: 3,
          style: { aggression: 1, maxLoss: 8, noise: 4, bias: { castle: 80 }, opening: ['c7c6', 'd7d5', 'c8f5', 'e7e6'] }, // the wall
          quips: { idle: ['Did you forget about my brother?', 'Two boards, one brain. Unlucky.'], opponentCapture: ['One each, Vex!'], playerCapture: ['Rude.'] } },
      ],
      intro: [
        'Two identical figures slide two identical chessboards across one long table.',
        { say: 'Vex', text: 'You have been collecting tricks.' },
        { say: 'Vix', text: 'So we brought a second board.' },
        { say: 'Great Sage', text: 'Both at once, {name}. Lose either and you lose. Use everything you have.' },
      ],
      win: [{ say: 'Vex', text: 'Both of us?' }, { say: 'Vix', text: 'At the same time. Embarrassing.' }],
      lose: [{ say: 'Vix', text: 'Half your brain was not enough.' }],
      rematch: [{ say: 'Vex', text: 'Again. We practised. Separately.' }],
    },

    {
      type: 'event',
      name: 'The Second Crossroads',
      image: 'crossroads2.png',
      color: '#c9a063',
      script: [
        'Another signpost. To the left, the thud of a football. To the right, a single desk lamp and the crinkle of sweet wrappers.',
        { say: 'Great Sage', text: 'One more power before the Dark Lord, {name}. Choose who you will take it from.' },
        {
          choose: [
            { label: 'Left: Harry Kane', set: { road2: 'kane' }, then: ['A ball rolls to your feet.'] },
            { label: 'Right: L', set: { road2: 'l' }, then: ['Someone has been watching you since the first fight.'] },
          ],
        },
      ],
    },

    {
      id: 'kane',
      fork: 'crossroads2', when: { road2: 'kane' },
      grants: ['longshot'],
      opponent: {
        name: 'Harry Kane',
        powers: { longshot: true },
        skill: 20, depth: 18, movetime: 2500,
        time: 180, increment: 2,
        quiet: true,
        quips: {
          playerCapture: ['Harry Kane claps politely.'], opponentCapture: ['Harry Kane slots it away.'],
          opponentCheck: ['Harry Kane points at your king.'], playerCheck: ['Harry Kane ties his boot.'],
          idle: ['Harry Kane does a few keepy-uppies.', 'Harry Kane checks the offside line.'],
        },
      },
      intro: [
        'Harry Kane places the board on the penalty spot and nods.',
        { say: 'Great Sage', text: 'Careful, {name}. Every few turns, one of his pieces can strike straight through another.' },
      ],
      win: ['Harry Kane shakes your hand and passes you the ball.', { say: 'Great Sage', text: 'Long Shot is yours! Press Act in a fight to use it.' }],
      lose: ['Harry Kane wheels away to celebrate.'],
      rematch: ['Harry Kane sets the ball on the spot again.'],
    },

    {
      id: 'l',
      fork: 'crossroads2', when: { road2: 'l' },
      grants: ['lockdown'],
      opponent: {
        name: 'L',
        powers: { lockdown: true },
        skill: 20, depth: 18, movetime: 2500,
        time: 180, increment: 2,
        quips: {
          playerCapture: ['Interesting. I will note that.'], opponentCapture: ['As I expected.'],
          idle: ['I would put the chance that you blunder next at quite high.', 'Keep going. I am watching.'],
          playerCheck: ['A check. Noted.'],
        },
      },
      intro: [
        'A barefoot figure crouches on a chair, stacking sugar cubes beside a chessboard.',
        { say: 'L', text: 'Sit. I have been observing your games.' },
        { say: 'Great Sage', text: 'When he watches a piece, {name}, it cannot move. Plan for that.' },
      ],
      win: [{ say: 'L', text: 'I was wrong. That is rare. Take the method.' }, { say: 'Great Sage', text: 'Surveillance is yours! Press Act in a fight to use it.' }],
      lose: [{ say: 'L', text: 'As calculated.' }],
      rematch: [{ say: 'L', text: 'Again. I have new data.' }],
    },

    {
      id: 'darklord',
      boss: true,
      opensSideRoad: true,   // meeting him re-opens the road you did not take
      opponent: {
        name: 'Dark Lord',
        skill: 20, depth: 22, movetime: 5000, // full strength: nothing held back (movetime is a safety cap)
        time: 180, increment: 2,              // 3+2 blitz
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
        { say: 'Dark Lord', text: 'And only one trick in your pocket. Go back down your other roads and fetch the rest. It will not save you.' },
        { say: 'Great Sage', text: 'The other road is open again, {name}. With both tricks, your lucky pawns can even become Projection Bishops.' },
      ],
      win: [{ say: 'Dark Lord', text: 'No! My beautiful collection of faces!' }],
      lose: [{ say: 'Dark Lord', text: 'Come back when you have more knights, hero.' }],
      rematch: [{ say: 'Dark Lord', text: 'You wish to be humbled again? Gladly.' }],
    },

    {
      type: 'event',
      id: 'moat',
      moat: true,            // the Act button glows here: cast the rod, then call for help
      name: 'The Still Moat',
      image: 'moat.png',
      color: '#5aa9c9',
      script: [
        'Behind the fallen throne lies a moat of perfectly still water. Something down there is calculating.',
        { say: 'Great Sage', text: 'This is not over, {name}. If you carry anything useful, now is the time. And there is no shame in calling for help.' },
      ],
    },

    {
      id: 'levy',
      boss: true,
      opponent: {
        name: 'Evil Levy',
        puzzles: { every: 3, clockSpeed: 2 },                // a puzzle before every 3rd move of yours
        skill: 20, depth: 20, movetime: 4000,
        time: 300, increment: 3,
        quiet: true,
        quips: {
          playerCapture: ['Levy stares at the board in silence.'], opponentCapture: ['Levy caps his marker with a loud click.'],
          opponentCheck: ['Levy taps your king twice.'], playerCheck: ['Levy frowns.'],
          idle: ['Levy draws an arrow on his whiteboard.', 'Levy flips through a stack of puzzles.'],
        },
      },
      intro: [
        'A whiteboard rolls out of the mist. Levy is behind it, eyes glowing, holding a very thick stack of puzzles.',
        { say: 'Great Sage', text: 'Something is wrong with him. He will not let you move until you solve his puzzles, {name}. Each one gives up a rook.' },
      ],
      win: [
        'The glow fades from his eyes. Levy blinks and looks around.',
        { say: 'Levy', text: 'Idk what came over me there.' },
        { say: 'Levy', text: 'Come and play me again some time. Properly, this time.' },
      ],
      lose: ['Evil Levy adds your position to his puzzle stack.'],
      rematch: ['Evil Levy shuffles the stack.'],
      redeemed: {
        flag: 'levyGood', coach: 'levy',     // beat him a second time and he coaches you
        opponent: {
          name: 'Levy',
          quips: {
            playerCapture: ['Oh, that is a good one.'], opponentCapture: ['I will take that, thank you.'],
            opponentCheck: ['Check! Careful now.'], playerCheck: ['A check! I like the energy.'],
            idle: ['Take your time. Look for checks and captures.', 'This is a really instructive position.'],
          },
        },
        rematch: [{ say: 'Levy', text: 'You came back! Same strength, much better mood. There will still be puzzles.' }],
        win: [{ say: 'Levy', text: 'Brilliantly played. Fine, you have earned it: I will coach you if you like.' }],
        lose: [{ say: 'Levy', text: 'Good game. Go over that one and try again.' }],
      },
    },

    {
      id: 'mittens',
      boss: true,
      coachReward: { needs: 'levy', coach: 'mittens', hint: 'Mittens stares past you, as if waiting to see a certain teacher by your side.' },
      opponent: {
        name: 'Mittens',
        skill: 20, depth: 22, movetime: 5000,
        time: 300, increment: 3,
        quips: {
          playerCapture: ['Meow. Keep it. I have others.'], opponentCapture: ['Mine now. Purr.'],
          opponentCheck: ['Where will your little king go?'], playerCheck: ['Hiss.'],
          idle: ['I am in no hurry. Are you?', 'Your pieces look so tired.', 'Purr.'],
        },
      },
      intro: [
        'A small cat sits on the far side of a board, perfectly still.',
        { say: 'Mittens', text: 'You again, more or less. Sit. This will be slow and very gentle.' },
        { say: 'Great Sage', text: 'Do not be fooled, {name}. That cat does not miss.' },
      ],
      win: ['Mittens knocks her own king off the table and watches it fall.'],
      lose: [{ say: 'Mittens', text: 'All is well.' }],
      rematch: [{ say: 'Mittens', text: 'Meow. Back so soon?' }],
    },

    {
      id: 'reyenigma',
      boss: true,
      opponent: {
        name: 'Rey Enigma',
        skill: 20, depth: 23, movetime: 5500,
        time: 180, increment: 2,
        quiet: true,
        quips: {
          playerCapture: ['Rey Enigma tilts his head.'], opponentCapture: ['Rey Enigma removes your piece without a sound.'],
          opponentCheck: ['Rey Enigma taps the clock twice.'], playerCheck: ['The checkered mask does not move.'],
          idle: ['Rey Enigma folds his gloved hands.', 'Behind the mask, someone is calculating.'],
        },
      },
      intro: [
        'A figure in a black and white checkered suit and mask steps out of the dark and sets up the pieces.',
        { say: 'Great Sage', text: 'Nobody knows who is under there, {name}. Only that he is very, very good.' },
      ],
      win: ['Rey Enigma bows, leaves the mask exactly where it is, and walks into the mist.'],
      lose: ['Rey Enigma gives a polite nod. The mask stays on.'],
      rematch: ['The checkered figure is already waiting.'],
    },

    {
      id: 'chatgpt',
      grants: ['rookspawn'],
      boss: true,
      opponent: {
        name: 'ChatGPT',
        skill: 20, depth: 26, movetime: 7000, // as strong as this Stockfish gets
        time: 180, increment: 2,
        // never a weak move: every turn is full engine strength, except when it cheats
        cheat: { illegal: 0.18, rooks: { cooldown: 2 } },
        quips: {
          playerCapture: ['Great move! I have removed it from my memory.', 'You are absolutely right. I still have rooks.'],
          opponentCapture: ['Certainly! Here is me taking your piece.'],
          idle: ['I am confident this position is legal.', 'Would you like me to explain the rules I just invented?'],
          losingBig: ['I apologise for the confusion. Let me add a rook.'],
        },
      },
      intro: [
        'The water boils. A cheerful voice offers to help, and a chessboard assembles itself out of thin air.',
        { say: 'ChatGPT', text: 'Great question, {name}! I would be delighted to beat you.' },
        { say: 'Great Sage', text: 'It does not care about the rules. Watch its rook corner, and listen to your coach.' },
      ],
      win: [{ say: 'ChatGPT', text: 'You are absolutely right, and I apologise. That was checkmate.' }],
      lose: [{ say: 'ChatGPT', text: 'Happy to help! Is there anything else I can checkmate for you?' }],
      rematch: [{ say: 'ChatGPT', text: 'Sure! Let us try that again, with more rooks.' }],
    },
  ],

  // Levy's puzzles: White to play, mate in 2, the first move gives up a rook (each checked: exactly one solution).
  puzzles: [
    'r6k/p2BRppp/1ppp3Q/2r5/4R3/5Bq1/5PPP/6K1 w - - 0 24',
    '1r4k1/3p1ppp/pp3qQ1/6b1/r3R3/4RBB1/5PPP/6K1 w - - 0 24',
    '2r1N1k1/2rn1ppR/p1pp3p/3B2Q1/8/2q1R3/5PPP/6K1 w - - 0 24',
    '3BQrk1/ppp4p/3p1pp1/6RR/5b2/6Nq/5PPP/6K1 w - - 0 24',
    '3Br2k/2p2pp1/1p1pN1R1/8/6Q1/4Rn1r/PPP1q3/1K6 w - - 0 24',
    '4rB1k/1p1p2p1/p1p2pRp/8/6QR/4N3/4qPPP/6K1 w - - 0 24',
    '3r3k/pppB2pp/q3Bp2/7R/4nQ2/6R1/PPP5/1K6 w - - 0 24',
    '4rr1k/p1p2Bp1/1p4Bp/8/1qRn4/4Q2R/PPP5/1K6 w - - 0 24',
    '2r4k/p5pp/2pp4/4BRq1/4BQ2/7R/3rbPPP/6K1 w - - 0 24',
    '1r5k/2p1Nppp/1p1pn3/3Q1NR1/7R/3q4/5PPP/6K1 w - - 0 24',
    '5rk1/1ppp1p2/4NRpp/3qQ1N1/8/3R4/PPP3b1/1K6 w - - 0 24',
    '2r3k1/1pp2ppp/p7/3R1N1N/8/3Q4/1qRb1PPP/6K1 w - - 0 24',
  ],

  ending: [
    'Faces rain down across the kingdom. Every pawn gets exactly the face it deserves.',
    'THE END. Thank you for playing, {name}.',
  ],
};
