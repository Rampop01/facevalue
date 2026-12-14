<div align="center">

# Face Value 🟨🤔

### Everyone can see your number. Except you.

**The forehead party game, rebuilt so nobody can cheat: not your friends, not a server, not even this website.**

<img src="docs/screenshots/01-landing.jpg" alt="Face Value landing page" width="900">

**[▶ Play now](https://facevalue-nmok.onrender.com)** ·
[Contract on Sepolia](https://sepolia.etherscan.io/address/0x068812BCd5B690b29e25e2807f0b4D90f5C579C1) ·
[Verified source](https://repo.sourcify.dev/11155111/0x068812BCd5B690b29e25e2807f0b4D90f5C579C1) ·
[How to play](#play-it-step-by-step)

*Built for the Zama Developer Program, Season 5: Confidential Gaming. Runs on Sepolia with the Zama Protocol (FHEVM).*

</div>

---

## Why you'll love it

You've played this at a party. Someone sticks a note on your forehead, everyone else can read it, and you ask
questions until you work out what it says. It's loud, it's silly, and it only works because everyone in the room plays
fair.

**Face Value takes that game online without the trust problem.** Your friends write your number, it's encrypted in
their browser, and it lives on-chain as a ciphertext that **every player can decrypt except you**. You ask yes/no
questions, and the chain answers them on the encrypted number. Nobody gets to lie, peek, or quietly change the number
halfway through.

| | |
| --- | --- |
| 🙈 **A secret only you can't read** | The Zama access list grants your number to everyone at the table and skips you. That's the rule of the game, and it's enforced by cryptography, not by the UI |
| 🤖 **The chain is the quiz master** | *"Is mine bigger than Sisi's?"* compares two encrypted numbers on-chain. Only the YES/NO bit is ever opened |
| 👂 **Every question is a clue** | Other players' questions leak hints about **your** number. Listen, and your notebook crosses numbers out for you |
| 🃏 **No two games alike** | 3 random question cards each turn, so you can't just binary-search. Play the hand you're dealt |
| 🎭 **A real game show** | 3D stage, house players with personalities and voices, YES/NO stamps, a giant **YOUR TURN!**, confetti |
| ⚡ **No wallet pop-ups mid-game** | One sign-in, then a browser game key signs every move silently |
| 🍿 **Play now or with friends** | Jump into a 1v1 against a house player in seconds, or send a link to the group chat for a 5-player table |
| 🏆 **Ratings on-chain** | Every game moves your rating; the *Best Mind Readers* leaderboard reads straight from the contract |

| | |
| --- | --- |
| 🎮 Play | **https://facevalue-nmok.onrender.com** |
| 📜 Contract (Sepolia) | [`0x068812BCd5B690b29e25e2807f0b4D90f5C579C1`](https://sepolia.etherscan.io/address/0x068812BCd5B690b29e25e2807f0b4D90f5C579C1) · [verified source (Sourcify)](https://repo.sourcify.dev/11155111/0x068812BCd5B690b29e25e2807f0b4D90f5C579C1) |
| 🧪 Tests | `npx hardhat test` (8 passing, on the FHEVM mock) |

---

## Contents

1. [Play it, step by step](#play-it-step-by-step)
2. [The game in 30 seconds](#the-game-in-30-seconds)
3. [Why this game needs FHE](#why-this-game-needs-fhe)
4. [User flow](#user-flow)
5. [Full rules](#full-rules)
6. [Confidentiality design](#confidentiality-design)
7. [Fairness: what a cheater could try, and why it fails](#fairness-what-a-cheater-could-try-and-why-it-fails)
8. [The contract](#the-contract)
9. [The app](#the-app)
10. [The house players (Sisi, Miemie, Bobo)](#the-house-players-sisi-miemie-bobo)
11. [Architecture](#architecture)
12. [Run it yourself](#run-it-yourself)
13. [Repo layout](#repo-layout)

---

## Play it, step by step

Every screenshot below is from one real game on Sepolia (table #13): you against Sisi, the cleverest house player. Sisi
wrote **31** on your forehead. You wrote **42** on hers. Here's how you cracked it.

### Step 1 · Open the site

Go to **https://facevalue-nmok.onrender.com**. The title slaps onto the screen note by note, and the face beside it flips
between what **you** see on your forehead (**?**) and what **everyone else** sees (a number).

You'll need a browser wallet (MetaMask or similar) on **Sepolia**, with a little Sepolia ETH.

### Step 2 · See who sees what

Scroll down to **Who sees what?** Click any seat to sit there. You can read everybody's number except your own, and the
panel beside it shows the matching access list from the contract: `FHE.allow(note, x)` ✓ for every player, ✗ **never**
for the wearer.

<p align="center"><img src="docs/screenshots/02-who-sees-what.jpg" alt="Who sees what: sit in any seat, read every number but yours" width="800"></p>

### Step 3 · Learn the rules (it takes 20 seconds)

The rules fit on three sticky notes: **they stick it, you ask, you guess.**

<p align="center"><img src="docs/screenshots/03-rules.jpg" alt="The rules on three sticky notes" width="800"></p>

Below them are **the deck** (seven kinds of question plus the guess) and **tonight's contestants**, the three house
players who are always ready for a game:

<p align="center"><img src="docs/screenshots/04-deck-contestants.jpg" alt="The deck and the house players Sisi, Miemie and Bobo" width="800"></p>

### Step 4 · Take a seat and get your name tag

Click **▶ Take a seat**. Connect your wallet and pick a name. That's **one transaction**: `register(name, gameKey)`
links a small *game key* that lives in your browser and sends it 0.01 Sepolia ETH for gas. From now on that key signs
every move, so **no wallet pop-ups during the game**.

### Step 5 · Pick your table

<p align="center"><img src="docs/screenshots/05-pick-your-table.jpg" alt="Pick your table: play now or with friends" width="800"></p>

- **⚡ Play now**: pick one or more house players (Sisi, Miemie, Bobo) and start straight away. Here: **1v1 vs Sisi**.
- **🍿 Play with friends**: choose 2 to 5 seats, get a link, drop it in the group chat. Friends take a seat; the host
  can start early.
- **Your tables / open tables**: rejoin a game or sit down at someone else's.

### Step 6 · Stick a number on your opponent

The stage opens and the players walk on. You have 90 seconds to **write a number from 1 to 50 for the next player**.
Make it hard. Make it funny.

<p align="center"><img src="docs/screenshots/06-sticking.jpg" alt="Write a number for Sisi on the number pad" width="800"></p>

The moment you tap a number, your browser **encrypts it** with the Zama relayer SDK (with a zero-knowledge proof that
you know it). Hit **slap it on** and it goes on-chain as a ciphertext. Sisi will never see it. Everyone else can.

### Step 7 · Both notes are on

You can read Sisi's forehead: **42**. Yours just says **?**. It's encrypted on-chain, and the contract never gave your
wallet or your game key the right to decrypt it.

<p align="center"><img src="docs/screenshots/07-stuck.jpg" alt="Sisi wears 42; your note shows ?" width="800"></p>

### Step 8 · YOUR TURN!

When it's your turn, you can't miss it: **YOUR TURN!** slams onto the stage, the stage glows yellow, and the browser tab
changes to 🟡 so you notice even from another tab.

<p align="center"><img src="docs/screenshots/08-your-turn.jpg" alt="YOUR TURN splash on the stage" width="800"></p>

Underneath are your **3 question cards** (dealt at random on-chain), and on the right your **notebook**, where all 50
numbers your number could be are listed.

### Step 9 · Play a card

Pick a card and set its argument. Here: **📈 Over…?** with the slider at 25, so the question is *"Is my number over 25?"*

<p align="center"><img src="docs/screenshots/09-pick-a-card.jpg" alt="Choosing the Over card with the slider at 25" width="800"></p>

Send it, and the question goes up on stage straight away while the chain works.

### Step 10 · The chain answers

The contract compares the **encrypted** number with 25, gets an encrypted YES/NO, and makes only that single bit public.
The answer is stamped on the card for the whole table: **YES!**

<p align="center"><img src="docs/screenshots/10-answer-yes.jpg" alt="The answer stamped YES and the notebook crosses out 1 to 25" width="800"></p>

Your notebook crosses out 1 to 25 in red. **25 numbers left.**

### Step 11 · Listen to everyone else

On Sisi's turn she asks about **her** number, and the answer may teach you something too. Every question asked at the
table is listed under **At the table** in your notebook. Questions that compare against you (*"Is mine bigger than
yours?"*, *"Is mine within 5 of yours?"*) cross off your numbers automatically.

<p align="center"><img src="docs/screenshots/11-listen.jpg" alt="Sisi's question on stage; your notebook shows the table's history" width="800"></p>

### Step 12 · Narrow it down

A few turns later: *Over 38?* **NO**. *Over 32?* **NO**. *Over 29?* **YES**. Your notebook is down to **30, 31, 32**.

<p align="center"><img src="docs/screenshots/12-narrowing.jpg" alt="The notebook narrowed to 30, 31 and 32" width="800"></p>

### Step 13 · Make your guess

Switch to **🎯 Guess my number** and tap your pick. Get it right and you win. Get it wrong and you lose a ❤️, but you
learn whether you're **higher** or **lower**. You have three hearts.

<p align="center"><img src="docs/screenshots/13-guess-pad.jpg" alt="The guess pad with 31 selected" width="800"></p>

### Step 14 · CORRECT!

The contract checks the guess **on the ciphertext**. The Zama KMS opens the result with a signature, and
`settle()` posts it back on-chain, where `FHE.checkSignatures` verifies it. Nobody can fake a win.

<p align="center"><img src="docs/screenshots/14-correct.jpg" alt="You guess: is it 31? CORRECT" width="800"></p>

### Step 15 · You win 👑

Confetti. **Every number is revealed**, so anyone can replay every question and check that every answer was honest.
Your rating moves on-chain. Hit **Rematch**, **Share on X**, or start a **New game**.

<p align="center"><img src="docs/screenshots/15-you-win.jpg" alt="YOU WIN: your forehead said 31" width="800"></p>

With 3 to 5 players the game doesn't stop at the first correct guess: everyone else plays on for 🥈 and 🥉.

---

## The game in 30 seconds

You've played this at a party: someone sticks a note on your forehead, everyone else can read it, and you ask
questions until you figure out what it says.

1. **Stick.** Each player secretly writes a number from 1 to 50 and slaps it on the next player's forehead.
2. **Ask.** On your turn you get 3 random question cards (*"Is mine over 20?"*, *"Is mine bigger than Sisi's?"*,
   *"Is mine even?"*…). Play one. The whole table sees the answer: **YES** or **NO**.
3. **Listen.** When someone asks *"Is mine bigger than yours?"*, the answer is a clue about **your** number too.
4. **Guess.** When you're sure, guess. Right: you win. Wrong: you lose a ❤️ but learn *higher* or *lower*. Lose all
   three and you're out.

With friends at the table (3 to 5 players), the game doesn't stop at the first correct guess: the rest play on for 🥈
and 🥉. A 1v1 just has a winner 👑.

---

## Why this game needs FHE

The forehead game depends on one strange rule: **a number that everyone can read except one person**.

Online, that rule is impossible to trust. Somebody always holds the number in the clear: a game server, a host, a
database. The player wearing it has to trust that nobody tells them, that the answers to their questions are honest,
and that the number wasn't changed halfway through.

With Fully Homomorphic Encryption (FHE), the number is encrypted in the writer's browser and stays encrypted on-chain
for the whole game:

- **The access list *is* the rule.** The contract grants decryption rights to every player at the table and
  deliberately skips the wearer. That isn't a UI choice; the Zama key management service will refuse to decrypt it
  for them.
- **Questions are answered on the ciphertext.** *"Is mine bigger than Sisi's?"* compares two encrypted numbers and
  produces an encrypted YES/NO. Only that single bit is ever opened.
- **Nobody needs to be trusted.** There is no dealer and no game server that sees the numbers. The app and the house
  bots only ever see what any player is allowed to see.

Take the encryption away and the game stops working: there's no way to keep your number from you and still let the
chain answer questions about it honestly.

---

## User flow

### From landing page to your first game

```mermaid
flowchart TD
    A[Open the site] --> B[Landing page<br/>how it works, who sees what, the deck, the contestants]
    B --> C[Take a seat / Play]
    C --> D{Wallet connected?}
    D -- no --> E[Connect wallet<br/>MetaMask on Sepolia]
    E --> F
    D -- yes --> F{Registered on this browser?}
    F -- no --> G["Get your name tag<br/>pick a name → one transaction<br/>register(name, gameKey) + 0.01 Sepolia ETH for gas"]
    G --> H
    F -- yes --> H[Pick your table]
    H --> I["⚡ Play now<br/>1v1 vs a house player, or add more"]
    H --> J["🍿 Play with friends<br/>choose 2–5 seats → get a link"]
    H --> K[🃏 Your tables / open tables<br/>rejoin or join someone's table]
    I --> L[Table opens; the house players walk on stage]
    J --> M[Lobby: share the link,<br/>friends take a seat, host can start early]
    K --> M
    M --> N[Sticking]
    L --> N
```

After the one sign-in transaction, **every move is signed silently by your browser's game key**. No wallet pop-ups
during a game.

### Inside a game

```mermaid
flowchart TD
    S["✍️ Sticking (90 s)<br/>tap a number for the next player → it's encrypted in your browser → slap it on"] --> W{Everyone stuck?}
    W -- no, 90 s passed --> R["autoStick: random encrypted numbers<br/>for the empty foreheads"]
    R --> P
    W -- yes --> P[Playing]
    P --> T{Whose turn?}
    T -- yours --> Y["🟨 YOUR TURN! (2 min)<br/>3 random cards in your hand"]
    T -- someone else's --> O["Watch: their question, the chain's answer,<br/>your notebook updates from their clues"]
    O --> T
    Y --> Q{Ask or guess?}
    Q -- ask --> QA["Play a card → the contract computes the answer<br/>on the encrypted number(s) → YES / NO for everyone"]
    QA --> NB[Notebook crosses out impossible numbers] --> T
    Q -- guess --> G["The contract checks the guess on the ciphertext<br/>→ the signed result is posted (settle)"]
    G --> GR{Right?}
    GR -- yes --> WIN["🥇 You take the next place<br/>(1v1: you win)"]
    GR -- no --> L["Lose a ❤️, learn HIGHER or LOWER<br/>the stage laughs"]
    L --> LV{Hearts left?}
    LV -- yes --> T
    LV -- no --> OUT[Out: you take the last free place,<br/>your number is revealed]
    WIN --> E{One player or fewer left?}
    OUT --> E
    E -- no --> T
    E -- yes --> END["Game over: every number is revealed,<br/>ratings move, rematch / share on X"]
    Y -.->|2 min pass| TO[Anyone can call timeout:<br/>you lose a ❤️, turn moves on]
    TO --> T
```

### What one question looks like under the hood

```mermaid
sequenceDiagram
    autonumber
    actor You
    participant App as Browser (game key)
    participant C as FaceValue contract
    participant FHE as Zama coprocessor
    participant KMS as Zama relayer / KMS
    actor Table as Everyone at the table

    You->>App: play "Beat a friend? → Sisi"
    App->>C: ask(table, slot, seat of Sisi)
    C->>FHE: gt(yourNumber, sisisNumber) on ciphertexts
    FHE-->>C: encrypted YES/NO (ebool)
    C->>C: makePubliclyDecryptable(answer), next turn, deal 3 new cards
    App->>KMS: publicDecrypt(answer handle)
    KMS-->>App: YES (only this bit, never the numbers)
    App-->>You: stamp YES, notebook crosses out numbers
    KMS-->>Table: the same YES for every player
```

A guess works the same way, except the result changes the game (lives, places), so the decrypted result and its KMS
signature are posted back on-chain with `settle()`, and the contract checks them with `FHE.checkSignatures`.

---

## Full rules

| | |
| --- | --- |
| Players | 2 to 5 per table (people, house players, or a mix) |
| Numbers | 1 to 50. Out-of-range numbers are swapped for a random one, on the ciphertext |
| Who you stick on | The next seat (seat *i* sticks on seat *i + 1*, the last seat on seat 0) |
| Sticking time | 90 seconds; then anyone can call `autoStick` to fill empty foreheads with random encrypted numbers |
| Hearts | 3 each |
| Turn time | 2 minutes; then anyone can call `timeout` and the slow player loses a heart |
| Your hand | 3 different cards each turn, dealt on-chain |
| A wrong guess | lose a heart, learn whether your number is **higher** or **lower** |
| Finishing | a right guess takes the best free place; running out of hearts takes the worst free place |
| End | when one player (or none) is still playing; the last one takes the place that's left |
| 1v1 | no places, just a winner 👑 |
| Rating | everyone starts at 1000 and moves by finishing order (see below) |

### The cards

| Card | Question | Encrypted computation | How often it's dealt |
| --- | --- | --- | --- |
| 📈 Over…? | Is mine over *N*? (*N* = 1–49) | `gt(n, N)` | 24% |
| 🥊 Beat a friend? | Is mine bigger than *player*'s? | `gt(n, theirs)` on **two ciphertexts** | 16% |
| 🧲 Close to a friend? | Is mine within 5 of *player*'s? | `ge(n + 5, theirs) and ge(theirs + 5, n)` | 12% |
| 🔟 Which ten? | Is mine in 1–10 / 11–20 / … / 41–50? | `ge` and `le` | 14% |
| ⚖️ Even? | Is mine even? | `rem(n, 2) == 0` | 12% |
| 🔚 Last digit? | Does mine end in *d*? | `rem(n, 10) == d` | 11% |
| ✖️ 3-times table? | Is mine a multiple of 3? | `rem(n, 3) == 0` | 11% |
| 🎯 Guess | Is it *g*? | `eq(n, g)` and `gt(n, g)` | always available |

Because the cards change every turn, you can't just binary-search with "over" questions: you have to make the most of
the hand you're dealt, and listen to other people's questions.

### Ratings

When a game ends, every pair of players settles up by finishing place: the better-placed player takes points from the
other, more if the other was rated higher. Each pair moves `clamp(12 + (Rworse − Rbetter) / 30, 4, 24) × 2 / n`
points, so a 5-player game isn't five times bigger than a 1v1. Ratings never drop below 100. The leaderboard
(*Best Mind Readers*) reads straight from the contract.

---

## Confidentiality design

### What is encrypted, and who can read it

| Data | Type | Who can decrypt it | When it becomes public |
| --- | --- | --- | --- |
| The number on seat *i*'s forehead | `euint8` | every other player at the table **and their game keys**; never seat *i* or seat *i*'s game key | when seat *i* finishes (right guess or out) and at game over |
| A question's answer | `ebool` | everyone (public decryption) | immediately; that's the point of asking |
| A guess result + higher/lower | `ebool` × 2 | everyone | immediately, then posted on-chain by `settle()` |
| Your hand, turn order, hearts, places | plain | everyone | always (that's the game) |

The access list is built in one place, `_place()`:

```solidity
FHE.allowThis(v);
for (uint8 s = 0; s < t.players.length; s++) {
    if (s == target) continue;          // the wearer is skipped
    address p = t.players[s];
    FHE.allow(v, p);                    // every other player
    address k = sessionOf[p];
    if (k != address(0)) FHE.allow(v, k); // and their game key
}
```

### The life of one number

```mermaid
flowchart LR
    A["Your friend taps 42"] --> B["Encrypted in their browser<br/>(relayer SDK: add8 + input proof)"]
    B --> C["stick(): FHE.fromExternal<br/>range check on the ciphertext<br/>(out of range → random)"]
    C --> D["ACL: everyone but you"]
    D --> E["Questions computed on it,<br/>only YES/NO bits opened"]
    E --> F["You finish or the game ends:<br/>makePubliclyDecryptable"]
    F --> G["Revealed to everyone,<br/>every answer can be checked"]
```

### Encrypted inputs, not trusted inputs

- A number is encrypted **in the browser of the player who writes it** (`createEncryptedInput(contract, sender).add8(n)`),
  with a zero-knowledge proof that the sender knows it. The contract accepts it only through `FHE.fromExternal`.
- The contract never trusts the range: `select(1 ≤ v ≤ 50, v, random)` runs on the ciphertext, so a cheater who sends
  0 or 255 just gets a random number stuck on their friend, and nobody learns that they tried.
- Random numbers (`autoStick` and bad input) come from `FHE.randEuint8()`: encrypted randomness that nobody, not even
  the caller, can see.

---

## Fairness: what a cheater could try, and why it fails

| Attempt | Why it fails |
| --- | --- |
| Read my own number from the contract | The ACL doesn't include you. The KMS refuses your decryption request, with your wallet or your game key |
| Register a second "game key" that is secretly me, or use a friend's | A game key can belong to only one player (`ownerOfSession`), and a key that's already a player can't be registered. Keys get exactly the rights of their owner |
| Have a friend at the table tell me | That's the party game. It works the same at a real party, and it's why the game is fun with friends |
| Lie about the answer to my question | Nobody answers: the contract computes it on the ciphertext and the KMS opens it with a signature |
| Fake a correct guess | `settle()` only accepts a result signed by the KMS (`FHE.checkSignatures`) for the exact handles of that guess |
| Change my friend's number later | Each forehead can be stuck once (`AlreadyStuck`); the handle is stored and never replaced |
| Stick an impossible number | It's replaced with a random one on the ciphertext |
| Stall forever when losing | After 2 minutes anyone can call `timeout` and the staller loses a heart. Sticking has a 90 s limit and `autoStick` |
| Keep asking the perfect question | Your hand is 3 random cards from the chain each turn |
| Argue after the game | Every number is revealed at the end: anyone can replay every question and check every answer |

---

## The contract

`contracts/FaceValue.sol`, Solidity 0.8.27, `@fhevm/solidity` 0.11 with `ZamaEthereumConfig` (Sepolia).

### Table lifecycle

```mermaid
stateDiagram-v2
    [*] --> Lobby: createTable(seats, guests)
    Lobby --> Sticking: last seat taken (joinTable) or host calls start()
    Sticking --> Playing: every forehead stuck (stick / autoStick)
    Playing --> Playing: ask()  /  timeout()
    Playing --> Checking: guess()
    Checking --> Playing: settle() and players still left
    Checking --> Done: settle() and one or no player left
    Playing --> Done: timeout() knocks out the second-to-last player
    Done --> [*]
```

### Functions

| Function | Who | What it does |
| --- | --- | --- |
| `register(name, gameKey)` payable | any wallet | sets your name, links your browser's game key, forwards the ETH you send to the key for gas |
| `createTable(seats, guests[])` | player | opens a table with 2–5 seats; with guests it's invite-only and the guests (e.g. house players) are invited |
| `joinTable(id)` / `invite(id, who)` / `start(id)` | player / host | sit down, invite, or start early with 2+ players |
| `stick(id, externalEuint8, proof)` | player | encrypted number for the next seat; range-checked on the ciphertext |
| `autoStick(id)` | anyone, after 90 s | random encrypted numbers for empty foreheads |
| `ask(id, slot, arg)` | player on turn | plays card `slot` of their hand, computes the encrypted answer, makes it publicly decryptable, passes the turn |
| `guess(id, g)` | player on turn | computes `eq` and `gt` on the ciphertext, moves to Checking |
| `settle(id, cleartexts, proof)` | anyone | posts the KMS-signed result of the guess; applies hearts, places, ratings |
| `timeout(id)` | anyone, after 2 min | the player on turn loses a heart |
| `react(id, emoji)` | player | throws an emoji at the stage |
| `getTable`, `numberHandle`, `questions`, `questionCount`, `stuckBy`, `leaderboard`, `rosterSize` | view | everything the app and bots need |

**Events:** `Registered`, `TableCreated`, `Invited`, `Joined`, `StickingStarted`, `Stuck`, `Turn`, `Asked`,
`Guessed`, `Settled`, `Out`, `TimedOut`, `Reacted`, `Finished`, `GameOver`.

**Errors:** `WrongStatus`, `NotYourTurn`, `NotAPlayer`, `Full`, `BadArg`, `TooEarly`, `BadName`, `BadSession`,
`NotHost`, `AlreadyStuck`.

### Tests (`test/FaceValue.ts`, FHEVM mock)

1. **Everyone can read your number except you**: the ACL, checked by decrypting as every player and as the wearer.
2. **Out-of-range numbers** are swapped for a random 1–50; a forehead can't be stuck twice.
3. **Every card answers truthfully**: 24 rounds of questions across all card types, each checked against a
   plain-TypeScript version of the rule.
4. **A wrong guess** costs a heart and says higher or lower; **a right guess** wins, and ratings move (1012 / 988).
5. **Three wrong guesses** and you're out; last one standing wins.
6. **Places**: the first right guess takes 1st, the others play on for 2nd and 3rd.
7. **Timeouts**: random numbers after the sticking deadline; stalling costs a heart.
8. **Game keys**: a key plays for its owner, and can't read its owner's number.

---

## The app

React 19 + Vite, `@zama-fhe/relayer-sdk` (web), ethers 6, three.js with react-three-fiber.

| Screen | What's there |
| --- | --- |
| **Landing** | animated sticky-note title; a face whose note flips between "?" (what you see) and a number (what everyone else sees); **Who sees what?**: sit in any seat and watch which numbers you can read, next to the matching `FHE.allow` list; the rules on three sticky notes; the deck; the contestants |
| **Pick your table** | ⚡ 1v1 or more against house players, 🍿 a table for friends with a share link, your tables, open tables |
| **Lobby** | seats filling up, share link, invite house players, start early |
| **The stage** | a 3D game-show stage: toon characters with the notes on their foreheads (yours shows "?"), a question card that flies up and gets stamped YES / NO / HIGHER / LOWER, characters that nod, shake, laugh and look at whoever is talking; LIVE badge, emoji reactions |
| **Your turn** | "YOUR TURN!" slams onto the stage, the stage glows, the browser tab changes; your 3 cards, the argument pickers (number slider, friends with their visible numbers, tens, digits), or the guess pad |
| **Notebook** | lined paper with every number 1–50; numbers your number can't be are crossed out in red, using **your** questions and everyone else's questions that compare against you |
| **End** | every number revealed, places (or 👑 in a 1v1), rematch, share on X |
| **Leaderboard** | *Best Mind Readers*, straight from the contract |

Small things that matter in a party game:

- **One sign-in, then no pop-ups.** The game key signs moves in the background.
- **Encryption starts when you tap a number**, so by the time you hit "slap it on", the proof is usually ready.
- **Your question goes up on stage the moment you send it**, not a block later.
- **Sound and voices** are synthesised in the browser (drum music, slaps, dings, buzzers; each house player has a
  voice). Both can be muted in the top bar.

### Game keys

Signing every move in a wallet kills a party game. On first visit the app creates a small wallet in your browser (the
*game key*) and you register it with one transaction, `register(name, key)`, which also forwards 0.01 Sepolia ETH to
it for gas. After that the key signs every move. The contract maps the key to you (`_who()`), gives it exactly the
decryption rights you have (so it can read the other foreheads), and never your own number.

---

## The house players (Sisi, Miemie, Bobo)

Three always-on players, so you can play right away. They're ordinary players: same contract calls, same access
rules. They decrypt the numbers on **other** foreheads with their own keys and work out their own number from the
public answers, exactly like you do.

| | Personality | How they play |
| --- | --- | --- |
| 🌸 **Sisi** | cool, calm, too clever | almost always asks the best question; guesses only when nearly sure; sticks primes on people (no help from "even?" or "3-times?") |
| 🐑 **Miemie** | fluffy and excited | listens to everyone; guesses way too early |
| 🧢 **Bobo** | wild | asks whatever; sticks extreme numbers (1, 2, 49, 50…) |

How a bot thinks (`bot/house.mts`, using the same rules as the app in `web/src/logic.ts`):

1. Decrypt the numbers it's allowed to see.
2. List every number its own could still be, given every public answer at the table.
3. Score each card in its hand by how evenly it splits that list; play the best (or, now and then, a silly one).
4. Guess when the list is short enough for its nerve.

Bots keep an encrypted number ready in the background, so sticking is one transaction. They play every table at
once, with one transaction queue per bot wallet. They also settle guesses and call timeouts, so a game never gets
stuck.

---

## Architecture

```mermaid
flowchart LR
    subgraph Browser
        UI[React app<br/>3D stage, notebook, sound]
        GK[Game key<br/>localStorage]
        SDK[Zama relayer SDK<br/>encrypt, user + public decrypt]
    end
    subgraph Render["Render (always on)"]
        SRV[server.mjs<br/>serves the app, /health]
        HOUSE[house.mts<br/>Sisi, Miemie, Bobo<br/>restarted if it crashes]
    end
    subgraph Sepolia
        FV[FaceValue.sol]
        COP[Zama FHE coprocessor]
    end
    REL[Zama relayer + KMS]

    UI --> GK -->|moves| FV
    UI --> SDK -->|input proofs, decryptions| REL
    FV <--> COP
    REL <--> COP
    SRV --> UI
    HOUSE -->|moves| FV
    HOUSE -->|encrypt, decrypt| REL
```

There's no game server with secrets. The Render service only hosts the static app and runs the three house players,
who hold exactly the same rights as any player at their tables.

---

## Run it yourself

Requirements: Node 22, a Sepolia RPC (the default is publicnode), and some Sepolia ETH.

```bash
# contract
npm install
npx hardhat test                       # 8 tests on the FHEVM mock

# the app
cd web
npm install
npm run dev                            # http://localhost:5190

# the house players + the built app
cd web && npm run build
cd ../bot && npm install && npm start  # serves web/dist and runs Sisi, Miemie, Bobo
```

`web/.env`:

```
VITE_CONTRACT=0x068812BCd5B690b29e25e2807f0b4D90f5C579C1
VITE_DEPLOY_BLOCK=12321557
VITE_BOTS=<Sisi address>,<Miemie address>,<Bobo address>
```

The bots read `MNEMONIC` from `.deployer.env` (not committed): HD accounts 0, 1 and 2 are Sisi, Miemie and Bobo.

**Deploy your own contract:** put `MNEMONIC=...` (or `PRIVATE_KEY=...`) in `.deployer.env`, then
`npx hardhat deploy --network sepolia`, and update `web/.env`.

**Host it:** `render.yaml` describes the single Render web service (build the app, `npm start` in `bot/`). Set
`MNEMONIC` as a secret environment variable.

**A full game from the command line:** `cd bot && npx tsx ../scripts/e2e-sepolia.mts 1` plays a scripted player
against Sisi on Sepolia (`1,2,3` for all three).

---

## Repo layout

```
contracts/FaceValue.sol      the game (FHEVM)
test/FaceValue.ts            contract tests on the FHEVM mock
deploy/deploy.ts             hardhat-deploy script
web/src/App.tsx              landing, sign-in, pick your table, leaderboard
web/src/Table.tsx            a table: lobby, sticking, turns, notebook, end screen
web/src/Stage.tsx            the 3D stage (procedural characters, no model files)
web/src/logic.ts             the rules in plain TS: card texts, clue solver, best question (shared with the bots)
web/src/chain.ts, fhe.ts     contract reads and the Zama relayer SDK (encrypt, decrypt)
web/src/key.ts               the browser game key
web/src/sfx.ts               synthesised music, sounds and voices
bot/house.mts                the house players
bot/server.mjs               serves the app and keeps the house players running
scripts/e2e-sepolia.mts      a full game on Sepolia from the command line
render.yaml                  hosting
docs/screenshots/            the walkthrough screenshots in this README
```

---

## Credits

All 3D is procedural three.js; all sound is synthesised in the browser; voices use the browser's speech engine. Built
on the Zama Protocol: `@fhevm/solidity` and `@zama-fhe/relayer-sdk`.
